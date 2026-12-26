"use client";
/**
 * What the agent did in a run, as a table: one line a step, filters that say how many they hold, and the whole
 * step on a press. New steps come from run-log.ts while the run is going.
 */
import { saveCsv } from "@/lib/csv";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import type { RunEvent } from "@/agent/types";
import { PORTAL_NAME } from "@/lib/format";
import { FORWARD } from "@/lib/motion";
import type { RunView } from "@/lib/views";
import { Icon } from "./Icon";
import { ListPager } from "./ListPager";

/** The agent's own names for its steps, in the words a person would use. */
const STEP: Record<string, string> = {
  run: "Run", memory: "Prepare", collect: "Search portals", plan: "Plan", triage: "First score", download: "Download", read: "Read PDF", extract: "Pull out facts",
  classify: "Score", explain: "Write-up", brief: "Items and terms", finalize: "Finish",
};
const step = (s: string) => STEP[s] ?? s.charAt(0).toUpperCase() + s.slice(1);
const LEVELS = [{ id: "", label: "All" }, { id: "warning", label: "Warnings" }, { id: "error", label: "Errors" }] as const;
const LEVEL = { info: "Info", warning: "Warning", error: "Error" } as const;
const SIZES = [25, 50, 100];
const clock = (ts: string) => new Date(ts).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" });
/** How far into the run a step came. */
const into = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m ? `${m} min ${s % 60} s` : `${s} s`;
};

function Mark({ text, term }: { text: string; term: string }) {
  if (!term) return text;
  const at = text.toLowerCase().indexOf(term);
  return at < 0 ? text : <>{text.slice(0, at)}<mark>{text.slice(at, at + term.length)}</mark><Mark text={text.slice(at + term.length)} term={term} /></>;
}

export function RunLog({ runId, startedAt, running, events: first, tenders = {} }: { runId: string; startedAt: string; running: boolean; events: RunEvent[]; tenders?: RunView["tenders"] }) {
  const [events, setEvents] = useState(first);
  const [level, setLevel] = useState("");
  const [stage, setStage] = useState("");
  const [q, setQ] = useState("");
  const [newest, setNewest] = useState(running); // while it runs, the latest step matters most
  const [size, setSize] = useState(SIZES[0]);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    const more = (e: Event) => setEvents((old) => {
      const last = old.at(-1)?.n ?? 0;
      return [...old, ...(e as CustomEvent<RunEvent[]>).detail.filter((x) => x.n > last)];
    });
    addEventListener("run:steps", more);
    return () => removeEventListener("run:steps", more);
  }, []);

  const term = q.trim().toLowerCase();
  const tender = (id: string | null) => (id ? tenders[id] : undefined);
  const found = useMemo(() => events.filter((e) => !term || [e.message, step(e.stage), e.tenderId, e.tenderId && tenders[e.tenderId]?.ref, e.tenderId && tenders[e.tenderId]?.title].join(" ").toLowerCase().includes(term)), [events, term, tenders]);
  const levelled = found.filter((e) => !level || e.level === level);
  const staged = found.filter((e) => !stage || e.stage === stage);
  const shown = levelled.filter((e) => !stage || e.stage === stage);
  if (newest) shown.reverse();
  const pages = Math.max(1, Math.ceil(shown.length / size)), at = Math.min(page, pages);
  const rows = shown.slice((at - 1) * size, at * size);
  const stages = [...new Set(events.map((e) => e.stage))];
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
    setOpen(null);
  };
  const turn = (to: number) => {
    setPage(to);
    setOpen(null);
    document.getElementById("run-log")?.scrollIntoView({ block: "nearest" });
    document.querySelector("#run-log .scrollbody")?.scrollTo({ top: 0 });
  };
  const save = () => saveCsv(runId, ["Time (IST)", "Step", "Level", "Tender", "Message"], shown.map((e) => [clock(e.ts), step(e.stage), LEVEL[e.level], tender(e.tenderId)?.ref ?? e.tenderId ?? "", e.message]));

  return (
    <section className="card runlog" id="run-log" data-log data-after={events.at(-1)?.n ?? 0} data-run={runId} data-running={running ? "1" : ""}>
      <div className="pbar">
        <div className="tabs intool" role="group" aria-label="Level">
          {LEVELS.map((l) => <button key={l.id} type="button" aria-pressed={level === l.id} onClick={() => reset(setLevel)(l.id)}>{l.id && <i className={`lv-${l.id}`} />}{l.label}<span className="count">{l.id ? staged.filter((e) => e.level === l.id).length : staged.length}</span></button>)}
        </div>
        <label className="inputicon"><span className="visually-hidden">Search the log</span><Icon name="search" size={15} /><input type="search" value={q} placeholder="Search the log" onChange={(e) => reset(setQ)(e.target.value)} /></label>
        <label className="visually-hidden" htmlFor="log-step">Step</label>
        <select id="log-step" value={stage} onChange={(e) => reset(setStage)(e.target.value)}>
          <option value="">All steps</option>
          {stages.map((s) => <option key={s} value={s}>{step(s)} ({levelled.filter((e) => e.stage === s).length})</option>)}
        </select>
        <button className="btn" type="button" onClick={save} disabled={!shown.length}><Icon name="download" size={14} />Export</button>
      </div>
      {!rows.length ? (
        <div className="empty">
          <span className="glyph"><Icon name={events.length ? "search" : "clock"} size={20} /></span>
          <h2>{events.length ? "No steps match" : running ? "Waiting for the first step" : "No steps were recorded"}</h2>
          {events.length > 0 && <div className="actions"><button className="btn" type="button" onClick={() => { setQ(""); setLevel(""); setStage(""); }}>Clear filters</button></div>}
        </div>
      ) : (
        <div className="logwrap scrollbody">
          <table className="logtable">
            <colgroup><col className="c-time" /><col className="c-step" /><col className="c-level" /><col className="c-tender" /><col /><col className="c-open" /></colgroup>
            <thead><tr>
              <th aria-sort={newest ? "descending" : "ascending"}><button type="button" onClick={() => reset(setNewest)(!newest)} title={newest ? "Newest first" : "Oldest first"}>Time<Icon name={newest ? "arrowDown" : "arrowUp"} size={12} /></button></th>
              <th>Step</th><th>Level</th><th>Tender</th><th>Message</th><th><span className="visually-hidden">Details</span></th>
            </tr></thead>
            <tbody>{rows.map((e) => {
              const t = tender(e.tenderId), on = open === e.n;
              const link = e.tenderId && <Link href={`/tenders/${encodeURIComponent(e.tenderId)}`} transitionTypes={FORWARD} title={t?.title}>{t?.ref || e.tenderId}</Link>;
              return (
                <Fragment key={e.n}>
                  <tr className={`${e.level !== "info" ? `lv-${e.level} ` : ""}${on ? "on" : ""}`} onClick={(x) => { if (!(x.target as HTMLElement).closest("a, button") && !String(getSelection())) setOpen(on ? null : e.n); }}>
                    <td className="mono"><time dateTime={e.ts}>{clock(e.ts)}</time></td>
                    <td>{step(e.stage)}</td>
                    <td><span className={`lvtag lv-${e.level}`}><i />{LEVEL[e.level]}</span></td>
                    <td className="mono">{link || <span className="faint">–</span>}</td>
                    <td className="msg"><Mark text={e.message} term={term} /></td>
                    <td><button className="iconbtn" type="button" aria-expanded={on} aria-label="The whole step" onClick={() => setOpen(on ? null : e.n)}><Icon name="chevronRight" size={14} /></button></td>
                  </tr>
                  {on && <tr className="logmore"><td colSpan={6}>
                    <p>{e.message}</p>
                    <dl>
                      <div><dt>Time</dt><dd>{clock(e.ts)} IST, {into(Date.parse(e.ts) - Date.parse(startedAt))} into the run</dd></div>
                      {t && <div><dt>Tender</dt><dd>{link}{`, ${t.title}`}</dd></div>}
                      {e.portal && <div><dt>Portal</dt><dd>{PORTAL_NAME[e.portal] ?? e.portal}</dd></div>}
                    </dl>
                    <button className="btn sm" type="button" data-copy={`${clock(e.ts)} ${step(e.stage)} ${LEVEL[e.level]}: ${e.message}`} data-copy-note="This step"><Icon name="copy" size={13} />Copy</button>
                  </td></tr>}
                </Fragment>
              );
            })}</tbody>
          </table>
        </div>
      )}
      <ListPager at={at} pages={pages} size={size} total={shown.length} turn={turn} resize={reset(setSize)} sizes={SIZES} noun="steps" />
    </section>
  );
}
