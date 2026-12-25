"use client";
/**
 * The conversation on the Ask page: Enter sends (Shift + Enter for a new line, never while an IME is
 * composing), a stop button while the agent reads, an input that grows with the text, scrolling that
 * follows only a reader who is already at the bottom, copy and retry.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { css } from "../web/page";
import { Icon } from "./Icon";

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

export function Chat({ ids, subtitle, bar, initial, preset, suggestions }: Props) {
  const multi = ids.length > 1;
  const [turns, setTurns] = useState(initial);
  const [text, setText] = useState(preset);
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ question: string; message: string } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [status, setStatus] = useState("");
  const [atBottom, setAtBottom] = useState(true);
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
      {bar}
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
                <div className="msg-body"><div className="thinking" role="status"><span className="shimmer">Reading the documents</span><span className="elapsed">{elapsed}s</span></div></div>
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
            placeholder={`Ask about ${multi ? "these tenders" : "this tender"}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send();
            }}
          />
          <div className="composer-row">
            <span className="composer-hint">Shift + Enter for a new line</span>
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
        <p className="composer-note">Answers come only from the tender documents. Check the cited page before you rely on one.</p>
        {failed && (
          <div className="chat-error" role="alert">
            <span>The agent could not answer: {failed.message}. Check the model keys in Settings.</span>
            <button type="button" className="btn sm" onClick={() => ask(failed.question)}><Icon name="refresh" size={13} />Try again</button>
          </div>
        )}
        <span className="visually-hidden" aria-live="polite">{status}</span>
      </form>
    </div>
  );
}
