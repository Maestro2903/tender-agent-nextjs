"use client";
/**
 * The conversation on the Ask page: Enter sends (Shift + Enter for a new line, never while an IME is
 * composing), a stop button while the agent reads, an input that grows with the text, scrolling that
 * follows only a reader who is already at the bottom, copy and retry.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { istDate } from "@/agent/time";
import { deadline, tidyTitle } from "@/lib/format";
import type { AskView } from "@/lib/views";
import { css } from "@/web/page";
import { Icon } from "./Icon";
import { ChatMenu } from "./ListActions";
import { ScoreRing } from "./ScoreRing";
import { FORWARD } from "@/lib/motion";

export interface Turn {
  id: string;
  question: string;
  asked: string; // "Asha, 5 min ago"
  html: string;
  answer: string; // the markdown, sent back as history
  sources: { tenderId: string; fileId: string; page: number; href: string }[];
  meta: string;
  metaTitle?: string;
}
interface Props {
  thread: string;
  fresh: string;
  chats: AskView["chats"];
  about: AskView["about"];
  ids: string[];
  subtitle: string;
  bar: ReactNode; // the tenders it is about
  initial: Turn[];
  preset: string;
  suggestions: { title: string; sub: string; q: string }[];
}
type Reply = { id: string; html: string; answer: string; sources: Turn["sources"]; meta: string; error?: string };

function CopyButton() {
  const [done, setDone] = useState(false);
  const copy = async (btn: HTMLElement) => {
    const clone = btn.closest(".msg-body")!.querySelector(".answer")!.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".cite").forEach((c) => c.replaceWith(` [${c.textContent}]`));
    // one line for each paragraph, heading and list item; a detached copy has no layout to take breaks from
    const text = [...clone.querySelectorAll("p, h4, li")].map((x) => `${x.tagName === "LI" ? "- " : ""}${x.textContent!.trim()}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    } catch {}
  };
  return (
    <button type="button" className={`act${done ? " done" : ""}`} aria-label="Copy answer" title="Copy" onClick={(e) => copy(e.currentTarget)}>
      <Icon name={done ? "check" : "copy"} size={14} />
    </button>
  );
}

const DAY = 86_400_000;
function groups(chats: AskView["chats"]): [string, AskView["chats"]][] {
  const midnight = Date.parse(`${istDate()}T00:00:00+05:30`); // the same day on the server and in the browser
  const out: [string, AskView["chats"]][] = [["Today", []], ["Last 7 days", []], ["Older", []]];
  for (const c of chats) out[Date.parse(c.at) >= midnight ? 0 : Date.parse(c.at) >= midnight - 7 * DAY ? 1 : 2][1].push(c);
  return out.filter(([, list]) => list.length);
}

export function Chat({ thread, fresh, chats, about, ids, subtitle, bar, initial, preset, suggestions }: Props) {
  const multi = ids.length !== 1; // name the tender beside each page unless there is only one
  const [turns, setTurns] = useState(initial);
  const [text, setText] = useState(preset);
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ question: string; message: string } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [status, setStatus] = useState("");
  const [atBottom, setAtBottom] = useState(true);
  const [listOpen, setListOpen] = useState(false);
  const router = useRouter();
  // its own address: a link to plain /ask does nothing once this chat has replaced that address with its own
  const newChat = `/ask?c=${fresh}`;
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const empty = !turns.length && !pending && !failed;

  const nearBottom = () => {
    const s = scroller.current;
    return !s || s.scrollHeight - s.scrollTop - s.clientHeight < 120;
  };
  const scrollDown = (smooth: boolean) => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: smooth ? "smooth" : "auto" });

  useEffect(() => {
    scrollDown(false);
    if (preset) input.current?.focus();
    return () => abort.current?.abort();
  }, [preset]);
  useEffect(() => {
    if (pending) scrollDown(true);
  }, [pending]);
  useEffect(() => {
    if (atBottom) scrollDown(true);
    // only a new answer moves the page, never the reader's own scrolling
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns]);
  useLayoutEffect(() => {
    const t = input.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 200)}px`;
  }, [text]);

  const ask = async (question: string) => {
    if (abort.current) return;
    const ctl = new AbortController();
    abort.current = ctl;
    const started = Date.now();
    const seconds = () => Math.round((Date.now() - started) / 1000);
    setFailed(null);
    setElapsed(0);
    setPending(question);
    setStatus("The agent is reading the documents");
    const tick = setInterval(() => setElapsed(seconds()), 1000);
    try {
      const r = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          thread,
          tenderIds: ids,
          question,
          history: turns.slice(-4).flatMap((t) => [{ role: "user", content: t.question }, { role: "assistant", content: t.answer }]),
        }),
        signal: ctl.signal,
      });
      const d = (await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as Reply;
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setAtBottom(nearBottom());
      setTurns((t) => [...t, { id: d.id, question, asked: "You, just now", html: d.html, answer: d.answer, sources: d.sources, meta: `${d.meta} · ${seconds()}s` }]);
      setStatus("Answer ready");
      // the address now opens this chat; the refresh updates the lists beside it, and the key keeps this one mounted
      window.history.replaceState(null, "", `/ask?c=${thread}`);
      router.refresh();
    } catch (e) {
      if (ctl.signal.aborted) {
        setText(question); // stopped: put the question back to edit or send again
        setStatus("Stopped");
      } else {
        setFailed({ question, message: (e as Error).message });
        setStatus("The agent could not answer");
      }
    } finally {
      clearInterval(tick);
      abort.current = null;
      setPending(null);
      input.current?.focus();
    }
  };
  const send = () => {
    const q = text.trim();
    if (!q || abort.current) return;
    setText("");
    void ask(q);
  };
  const waiting = pending ?? failed?.question;

  return (
    <div className={`chatpage${empty ? " is-empty" : ""}`}>
      <aside className={`chatlist${listOpen ? " open" : ""}`} aria-label="Your chats">
        <Link className="btn newchat" href={newChat}><Icon name="plus" size={14} />New chat</Link>
        <div className="chatlist-scroll">
          {groups(chats).map(([name, list]) => (
            <div key={name}>
              <h2>{name}</h2>
              {list.map((c) => <div key={c.thread} className="chatrow"><Link href={`/ask?c=${c.thread}`} aria-current={c.thread === thread ? "page" : undefined} title={c.title}>{c.title}</Link><ChatMenu thread={c.thread} title={c.title} open={c.thread === thread} /></div>)}
            </div>
          ))}
          {!chats.length && <p>Your chats are kept here.</p>}
        </div>
      </aside>
      {listOpen && <div className="chatlist-scrim" onClick={() => setListOpen(false)} />}
      <div className="chatmain">
      <header className="chatbar">
        <button className="iconbtn" type="button" aria-label="Your chats" aria-expanded={listOpen} onClick={() => setListOpen(true)}><Icon name="clock" size={16} /></button>
        <span>{chats.find((c) => c.thread === thread)?.title ?? turns[0]?.question ?? "New chat"}</span>
        <Link className="iconbtn" href={newChat} aria-label="New chat"><Icon name="plus" size={16} /></Link>
      </header>
      <div className="chatscroll" ref={scroller} onScroll={() => setAtBottom(nearBottom())}>
        <div className="chatinner">
          {empty && (
            <div className="greeting">
              <span className="greet-mark"><Icon name="sparkle" size={18} /></span>
              <h1>What do you want to know?</h1>
              <p>{subtitle}</p>
            </div>
          )}
          <div className="messages" role="log" aria-live="polite" aria-relevant="additions">
            {turns.map((t) => (
              <div key={t.id} style={css("display:contents")}>
                <div className="msg user"><div className="bubble">{t.question}</div><div className="msg-meta">{t.asked}</div></div>
                <div className="msg agent">
                  <span className="avatar-ai" aria-hidden="true"><Icon name="sparkle" size={14} /></span>
                  <div className="msg-body">
                    {/* renderAnswer escapes everything the model wrote */}
                    <div className="answer" dangerouslySetInnerHTML={{ __html: t.html }} />
                    {t.sources.length > 0 && (
                      <details className="sources">
                        <summary><Icon name="file" size={13} />{t.sources.length} source{t.sources.length === 1 ? "" : "s"}<Icon name="chevronDown" size={13} className="chev" /></summary>
                        <ul>
                          {t.sources.map((s, i) => (
                            <li key={i}><a href={s.href} target="_blank" rel="noopener"><span className="src-n">{i + 1}</span>{multi ? `${s.tenderId}, ` : ""}{s.fileId}, page {s.page}</a></li>
                          ))}
                        </ul>
                      </details>
                    )}
                    <div className="msg-actions"><CopyButton /><span className="act-meta" title={t.metaTitle}>{t.meta}</span></div>
                  </div>
                </div>
              </div>
            ))}
            {waiting && <div className="msg user enter"><div className="bubble">{waiting}</div><div className="msg-meta">You, just now</div></div>}
            {pending && (
              <div className="msg agent enter">
                <span className="avatar-ai" aria-hidden="true"><Icon name="sparkle" size={14} /></span>
                <div className="msg-body"><div className="thinking" role="status"><span className="shimmer">{ids.length ? "Reading the documents" : "Looking things up"}</span><span className="elapsed">{elapsed}s</span></div></div>
              </div>
            )}
          </div>
        </div>
        <button type="button" className="tobottom" aria-label="Scroll to the latest message" hidden={atBottom} onClick={() => scrollDown(true)}><Icon name="arrowDown" size={14} /></button>
      </div>

      <form
        className="composer2"
        data-busy={pending ? "" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          if (pending) abort.current?.abort();
          else send();
        }}
      >
        <div className="composer-box">
          <label htmlFor="question" className="visually-hidden">Your question</label>
          <textarea
            id="question"
            ref={input}
            rows={1}
            enterKeyHint="send"
            autoComplete="off"
            placeholder={`Ask about ${ids.length === 0 ? "any tender" : multi ? "these tenders" : "this tender"}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send();
            }}
          />
          <div className="composer-row">
            {bar}
            <button className="sendbtn" type="submit" aria-label={pending ? "Stop" : "Send"} disabled={!pending && !text.trim()}>
              <Icon name="arrowUp" size={16} className="i-send" />
              <Icon name="square" size={14} className="i-stop" />
            </button>
          </div>
        </div>
        {empty && (
          <div className="suggest">
            {suggestions.map((s, i) => (
              <button type="button" className="suggest-card" key={s.title} style={css(`--i:${i}`)} onClick={() => ask(s.q)}><b>{s.title}</b><span>{s.sub}</span></button>
            ))}
          </div>
        )}
        <p className="composer-note">Answers come from your own data. Check the cited page before you rely on one.</p>
        {failed && (
          <div className="chat-error" role="alert">
            <span>The agent could not answer: {failed.message}. Check the model keys in Settings.</span>
            <button type="button" className="btn sm" onClick={() => ask(failed.question)}><Icon name="refresh" size={13} />Try again</button>
          </div>
        )}
        <span className="visually-hidden" aria-live="polite">{status}</span>
      </form>
      </div>
      {about.length > 0 && !empty && (
        <aside className="chatabout" aria-label="Tenders in this chat">
          <h2>Tenders in this chat</h2>
          {about.map((t) => {
            const d = deadline(t.bid_end_at);
            return (
              <Link transitionTypes={FORWARD} key={t.tender_id} href={`/tenders/${encodeURIComponent(t.tender_id)}`}>
                <ScoreRing score={t.score} size={32} />
                <span><b>{tidyTitle(t.title)}</b><small>{t.ref_no}</small><small className={d?.tone === "bad" || d?.tone === "severe" ? "st-bad" : undefined} suppressHydrationWarning>{d ? `Closes ${d.text}` : "No closing date"}{t.human_decision === "bid" ? ", marked Bid" : ""}</small></span>
              </Link>
            );
          })}
        </aside>
      )}
    </div>
  );
}
