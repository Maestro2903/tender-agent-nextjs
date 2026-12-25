"use client";
/**
 * The conversation on the Ask page: Enter sends (Shift + Enter for a new line, never while an IME is
 * composing; with a touch keyboard Enter is a new line and the button sends, as in Open WebUI), each look-up as it happens and the answer as it is written, a stop button, an input that grows
 * with the text, scrolling that follows only a reader who is already at the bottom. A question can be
 * reworded or asked again; what came after it goes, once the new answer is in.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { istDate } from "@/agent/time";
import { deadline, renderAnswer, tidyTitle } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { Live } from "@/agent/assistant";
import type { Proposal, Step } from "@/agent/tools";
import type { AskView } from "@/lib/views";
import { css } from "@/web/page";
import { Icon } from "./Icon";
import { Card, Steps } from "./ChatParts";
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
  steps: Step[];
  proposals: Proposal[];
  next: string[];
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
type Reply = Omit<Turn, "question" | "asked" | "steps" | "proposals" | "next"> & Partial<Pick<Turn, "steps" | "proposals" | "next">>;
type Line = Live | { t: "ping" } | ({ t: "done" } & Reply) | { t: "error"; error: string };

/** One object for each line, as they arrive. */
async function* lines(r: Response): AsyncGenerator<Line> {
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const parts = (rest + value).split("\n");
    rest = parts.pop()!;
    for (const p of parts) if (p) yield JSON.parse(p) as Line;
  }
}
/** An answer half written: without its page marks, which are checked at the end, or the line of next questions. */
const draft = (s: string) => {
  const t = s.replace(/\n+\**N(E(X(T(:[^]*)?)?)?)?$/, "").replace(/\s?\[\[[^\]]*(\]\]?|$)/g, ""), last = t.slice(t.lastIndexOf("\n") + 1);
  return renderAnswer((last.split("**").length - 1) % 2 ? `${t.replace(/\*+$/, "")}${/\*\*$/.test(t) ? "" : "**"}` : t, [], false); // bold that is still open is closed
};

function CopyButton() {
  const [done, setDone] = useState(false);
  const copy = async (btn: HTMLElement) => {
    const clone = btn.closest(".msg-body")!.querySelector(".answer")!.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".cite").forEach((c) => c.replaceWith(` [${c.textContent}]`));
    // one line for each paragraph, heading and list item; a detached copy has no layout to take breaks from
    const text = [...clone.querySelectorAll("p, h4, li, tr")].map((x) => (x.tagName === "TR" ? [...x.children].map((c) => c.textContent!.trim()).join("\t") : `${x.tagName === "LI" ? "- " : ""}${x.textContent!.trim()}`)).join("\n");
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

/** A phone or tablet: its keyboard covers half the screen, so it opens only when someone taps the box. */
const touch = () => matchMedia("(hover: none) and (pointer: coarse)").matches;

export function Chat({ thread, fresh, chats, about, ids, subtitle, bar, initial, preset, suggestions }: Props) {
  const multi = ids.length !== 1; // name the tender beside each page unless there is only one
  const [turns, setTurns] = useState(initial);
  const [text, setText] = useState(preset);
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ question: string; message: string } | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [writing, setWriting] = useState("");
  const [cut, setCut] = useState<number | null>(null); // the question being asked again, and all after it, step aside
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [find, setFind] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [status, setStatus] = useState("");
  const [atBottom, setAtBottom] = useState(true);
  const [listOpen, setListOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [byTouch, setByTouch] = useState(false);
  const router = useRouter();
  // its own address: a link to plain /ask does nothing once this chat has replaced that address with its own
  const newChat = `/ask?c=${fresh}`;
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const empty = !turns.length && !pending && !failed;

  useEffect(() => {
    setByTouch(touch());
    // Safari on an iPhone lays the keyboard over the page instead of shrinking it: the chat takes the height that is left.
    const vv = window.visualViewport, root = document.documentElement;
    if (!vv || !touch()) return;
    const fit = () => {
      root.style.setProperty("--seen", `${Math.round(vv.height)}px`);
      if (vv.scale === 1 && scrollY > 0 && document.activeElement === input.current) scrollTo(0, 0);
    };
    fit();
    vv.addEventListener("resize", fit);
    return () => { vv.removeEventListener("resize", fit); root.style.removeProperty("--seen"); };
  }, []);
  useEffect(() => {
    if (!listOpen && !aboutOpen) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setListOpen(false); setAboutOpen(false); } };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [listOpen, aboutOpen]);

  const nearBottom = () => {
    const s = scroller.current;
    return !s || s.scrollHeight - s.scrollTop - s.clientHeight < 120;
  };
  const scrollDown = (smooth: boolean) => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: smooth ? "smooth" : "auto" });

  useEffect(() => {
    scrollDown(false);
    if (preset && !touch()) input.current?.focus();
    return () => abort.current?.abort();
  }, [preset]);
  useEffect(() => {
    if (pending) scrollDown(true);
  }, [pending]);
  useEffect(() => {
    if (atBottom) scrollDown(true);
    // only a new answer moves the page, never the reader's own scrolling
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns, about.length]);
  useEffect(() => {
    if (atBottom && (writing || steps.length)) scrollDown(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [writing, steps]);
  useLayoutEffect(() => {
    const t = input.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 200)}px`;
  }, [text]);

  const ask = async (question: string, again?: Turn) => {
    if (abort.current) return;
    const ctl = new AbortController(), at = again ? turns.indexOf(again) : -1, before = at < 0 ? turns : turns.slice(0, at);
    abort.current = ctl;
    const started = Date.now();
    const seconds = () => Math.round((Date.now() - started) / 1000);
    setFailed(null);
    setEditing(null);
    setElapsed(0);
    setSteps([]);
    setWriting("");
    setCut(at < 0 ? null : at);
    setAtBottom(true);
    setPending(question);
    setStatus("The agent is looking things up");
    const tick = setInterval(() => setElapsed(seconds()), 1000);
    try {
      const r = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ thread, tenderIds: ids, question, replaces: again?.id, history: before.slice(-4).flatMap((t) => [{ role: "user", content: t.question }, { role: "assistant", content: t.answer }]) }),
        signal: ctl.signal,
      });
      if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || `HTTP ${r.status}`);
      let words = "", answered = false;
      for await (const e of lines(r)) {
        if (e.t === "step") setSteps((l) => (l.some((x) => x.id === e.step.id) ? l.map((x) => (x.id === e.step.id ? e.step : x)) : [...l, e.step]));
        else if (e.t === "text") setWriting((words += e.d));
        else if (e.t === "reset") setWriting((words = ""));
        else if (e.t === "error") throw new Error(e.error);
        else if (e.t === "done") {
          answered = true;
          setAtBottom(nearBottom());
          setTurns([...before, { ...e, question, asked: "You, just now", steps: e.steps ?? [], proposals: e.proposals ?? [], next: e.next ?? [], meta: `${e.meta}, ${seconds()}s` }]);
        }
      }
      if (!answered) throw new Error("The connection was lost before the answer was finished");
      setStatus("Answer ready");
      // the address now opens this chat; the refresh updates the lists beside it, and the key keeps this one mounted
      window.history.replaceState(null, "", `/ask?c=${thread}`);
      router.refresh();
    } catch (e) {
      if (ctl.signal.aborted) {
        if (!again) setText(question); // stopped: put the question back to edit or send again
        setStatus("Stopped");
      } else {
        if (!again) setFailed({ question, message: (e as Error).message });
        else toast("The old answer stays", { text: (e as Error).message, tone: "bad" });
        setStatus("The agent could not answer");
      }
    } finally {
      clearInterval(tick);
      abort.current = null;
      setPending(null);
      setCut(null);
      if (!touch()) input.current?.focus();
    }
  };
  const send = () => {
    const q = text.trim();
    if (!q || abort.current) return;
    setText("");
    if (touch()) input.current?.blur(); // the keyboard makes room for the answer
    void ask(q);
  };
  const drafting = writing.trim().length > 80 ? writing : ""; // a short remark between look-ups is not shown
  const waiting = pending ?? failed?.question;
  const shown = cut === null ? turns : turns.slice(0, cut);
  const listed = chats.filter((c) => c.title.toLowerCase().includes(find.trim().toLowerCase()));

  return (
    <div className={`chatpage${empty ? " is-empty" : ""}${ids.length ? " about-some" : ""}`}>
      <aside className={`chatlist${listOpen ? " open" : ""}`} aria-label="Your chats">
        <Link className="btn newchat" href={newChat}><Icon name="plus" size={14} />New chat</Link>
        {chats.length > 7 && <label className="chatfind"><Icon name="search" size={13} /><input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search chats" aria-label="Search chats" /></label>}
        <div className="chatlist-scroll">
          {groups(listed).map(([name, list]) => (
            <div key={name}>
              <h2>{name}</h2>
              {list.map((c) => <div key={c.thread} className="chatrow"><Link href={`/ask?c=${c.thread}`} aria-current={c.thread === thread ? "page" : undefined} title={c.title}>{c.title}</Link><ChatMenu thread={c.thread} title={c.title} open={c.thread === thread} /></div>)}
            </div>
          ))}
          {!chats.length ? <p>Your chats are kept here.</p> : !listed.length && <p>No chat has that in its name.</p>}
        </div>
      </aside>
      {(listOpen || aboutOpen) && <div className="chatlist-scrim" onClick={() => { setListOpen(false); setAboutOpen(false); }} />}
      <div className="chatmain">
      <header className="chatbar">
        <button className="iconbtn" type="button" aria-label="Your chats" aria-expanded={listOpen} onClick={() => setListOpen(true)}><Icon name="menu" size={18} /></button>
        <span>{chats.find((c) => c.thread === thread)?.title ?? turns[0]?.question ?? "New chat"}</span>
        {about.length > 0 && !empty && <button className="btn sm chatbar-about" type="button" aria-expanded={aboutOpen} onClick={() => setAboutOpen(true)}><Icon name="file" size={13} />{about.length}<span className="visually-hidden"> tenders in this chat</span></button>}
        <Link className="iconbtn" href={newChat} aria-label="New chat"><Icon name="pencil" size={16} /></Link>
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
            {shown.map((t, i) => (
              <div key={t.id} style={css("display:contents")}>
                {editing?.id === t.id ? (
                  <form className="msg user editing" onSubmit={(e) => { e.preventDefault(); if (editing.text.trim()) void ask(editing.text.trim(), t); }}>
                    <textarea aria-label="Your question" autoFocus rows={3} value={editing.text} onChange={(e) => setEditing({ id: t.id, text: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} />
                    <div>{i < shown.length - 1 && <small>The answers after this one are replaced</small>}<button className="btn sm ghost" type="button" onClick={() => setEditing(null)}>Cancel</button><button className="btn sm primary" type="submit" disabled={!editing.text.trim() || !!pending}>Ask again</button></div>
                  </form>
                ) : (
                  <div className="msg user"><div className="bubble" translate="no">{t.question}</div><div className="msg-meta">{t.asked}<button type="button" className="act" aria-label="Edit the question" title="Edit" disabled={!!pending} onClick={() => setEditing({ id: t.id, text: t.question })}><Icon name="pencil" size={13} /></button></div></div>
                )}
                <div className="msg agent">
                  <span className="avatar-ai" aria-hidden="true"><Icon name="sparkle" size={14} /></span>
                  <div className="msg-body">
                    <Steps steps={t.steps} />
                    {/* renderAnswer escapes everything the model wrote */}
                    <div className="answer" translate="no" dangerouslySetInnerHTML={{ __html: t.html }} />
                    {t.proposals.map((p) => <Card key={p.id} ask={t.id} p={p} />)}
                    {t.sources.length > 0 && (
                      <details className="sources">
                        <summary><Icon name="file" size={13} />{t.sources.length} source{t.sources.length === 1 ? "" : "s"}<Icon name="chevronDown" size={13} className="chev" /></summary>
                        <ul>
                          {t.sources.map((s, k) => (
                            <li key={k}><a href={s.href} target="_blank" rel="noopener"><span className="src-n">{k + 1}</span>{multi ? `${s.tenderId}, ` : ""}{s.fileId}, page {s.page}</a></li>
                          ))}
                        </ul>
                      </details>
                    )}
                    <div className="msg-actions"><CopyButton />{i === shown.length - 1 && <button type="button" className="act" aria-label="Answer again" title="Answer again" disabled={!!pending} onClick={() => void ask(t.question, t)}><Icon name="refresh" size={14} /></button>}<span className="act-meta">{t.meta}</span></div>
                    {i === shown.length - 1 && !pending && t.next.length > 0 && <div className="asknext" role="group" aria-label="Ask next">{t.next.map((q) => <button key={q} type="button" onClick={() => void ask(q)}>{q}<Icon name="arrowUp" size={13} /></button>)}</div>}
                  </div>
                </div>
              </div>
            ))}
            {waiting && <div className="msg user enter"><div className="bubble" translate="no">{waiting}</div><div className="msg-meta">You, just now</div></div>}
            {pending && (
              <div className="msg agent enter">
                <span className="avatar-ai" aria-hidden="true"><Icon name="sparkle" size={14} /></span>
                <div className="msg-body"><Steps steps={steps} live writing={!!drafting} elapsed={elapsed} />{drafting && <div className="answer drafting" translate="no" aria-hidden="true" dangerouslySetInnerHTML={{ __html: draft(drafting) }} />}</div>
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
            enterKeyHint={byTouch ? "enter" : "send"}
            autoComplete="off"
            placeholder={`Ask about ${ids.length === 0 ? "any tender" : multi ? "these tenders" : "this tender"}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || (byTouch && !e.metaKey && !e.ctrlKey)) return;
              e.preventDefault();
              send();
            }}
          />
          <div className="composer-row">
            {bar}
            {/* keeps the box in focus until the tap is done: the keyboard closing would move the button away from under the finger */}
            <button className="sendbtn" type="submit" onMouseDown={(e) => e.preventDefault()} aria-label={pending ? "Stop" : "Send"} disabled={!pending && !text.trim()}>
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
        <p className="composer-note">Check the cited page before you rely on an answer.</p>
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
        <aside className={`chatabout${aboutOpen ? " open" : ""}`} aria-label="Tenders in this chat">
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
