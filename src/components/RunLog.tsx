"use client";
/**
 * What the agent did in a run, as a log: time first, a line for each portal and each tender, amber for a warning
 * and red for an error. A line opens into its own steps, and only when it holds more than it already says. While the run is going the server is asked every second.
 */
import { saveCsv } from "@/lib/csv";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { Doing } from "@/agent/now";
import type { RunEvent, RunSummary } from "@/agent/types";
import { FORWARD } from "@/lib/motion";
import { inside, jobsOf, plain, step, withDoing, type Job } from "@/lib/run-steps";
import type { RunView } from "@/lib/views";
import { Icon } from "./Icon";
import { totalsOf } from "./LiveCost";
import { ListPager } from "./ListPager";
import { RUN_NOW, type RunNow } from "./RunLive";

const LEVELS = [{ id: "", label: "All levels" }, { id: "warning", label: "Warnings" }, { id: "error", label: "Errors" }] as const;
const LEVEL = { info: "Info", warning: "Warning", error: "Error" } as const;
const SIZES = [25, 50, 100];
const GROUP = { portals: "Search portal", tenders: "Read tender" } as const;
const clock = (ts: string) => new Date(ts).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" });
const took = (a: string, b: string) => {
  const s = Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 1000)), m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m ? `${m} min ${s % 60} s` : s ? `${s} s` : "< 1 s";
};

/** The time a line has taken so far, counting. */
function Counting({ from }: { from: string }) {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date().toISOString()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="counting"><span className="rspin" role="img" aria-label="Working" />{now ? took(from, now) : ""}</span>;
}

interface Heard { runId: string | null; run: RunSummary | null; events: RunEvent[]; names?: RunView["tenders"]; doing?: Doing | null }
const EVERY = 1000;

function Mark({ text, term }: { text: string; term: string }) {
  if (!term) return text;
  const at = text.toLowerCase().indexOf(term);
  return at < 0 ? text : <>{text.slice(0, at)}<mark>{text.slice(at, at + term.length)}</mark><Mark text={text.slice(at + term.length)} term={term} /></>;
}
export function RunLog({ runId, running, events: first, tenders: given = {} }: { runId: string; running: boolean; events: RunEvent[]; tenders?: RunView["tenders"] }) {
  const router = useRouter();
  const [events, setEvents] = useState(first);
  const [names, setNames] = useState(given);
  const [doing, setDoing] = useState<Doing | null>(null);
  const last = useRef(first.at(-1)?.n ?? 0);
  const [level, setLevel] = useState("");
  const [q, setQ] = useState("");
  const [newest, setNewest] = useState(false);
  const [size, setSize] = useState(SIZES[0]);
  const [page, setPage] = useState(0); // 0: nobody chose one, so the first, or the last while it runs
  const [open, setOpen] = useState<Set<string>>(new Set());
  const box = useRef<HTMLDivElement>(null), stuck = useRef(true);

  useEffect(() => {
    if (!running) return setDoing(null);
    let gone = false, timer = 0, totals = "", drawn = 0;
    const tell = (d: RunNow) => dispatchEvent(new CustomEvent(RUN_NOW, { detail: d }));
    const ask = async () => {
      clearTimeout(timer);
      if (document.hidden) return; // nobody is looking; it catches up when they are back
      try {
        const r = await fetch(`/api/run/status?run=${encodeURIComponent(runId)}&after=${last.current}`, { signal: AbortSignal.timeout(20_000) });
        if (!r.ok) throw new Error();
        const s = (await r.json()) as Heard;
        if (gone) return;
        const fresh = s.events.filter((e) => e.n > last.current);
        if (fresh.length) {
          last.current = fresh.at(-1)!.n;
          setNames((old) => ({ ...old, ...s.names }));
          setEvents((old) => [...old, ...fresh]);
        }
        if (s.runId !== runId) {
          router.refresh(); // it has ended: the server draws the final page, which stops this
          timer = window.setTimeout(ask, 3 * EVERY);
          return;
        }
        setDoing(s.doing ?? null);
        tell({ run: s.run, online: true });
        // the numbers on top and the other tabs come from the server, drawn again when they change
        const now = s.run ? totalsOf(s.run) : totals;
        if (now !== totals && Date.now() - drawn > 3000) {
          if (totals) router.refresh();
          totals = now;
          drawn = Date.now();
        }
      } catch {
        if (gone) return;
        tell({ run: null, online: false });
      }
      timer = window.setTimeout(ask, EVERY);
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      gone = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [running, runId, router]);
  // while it runs, the newest row stays in view, until someone scrolls up to read
  useEffect(() => {
    if (running && !newest && stuck.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [events, doing?.tenderId, doing?.portal, running, newest]);

  const tenders = useMemo(() => ({ ...names, ...given }), [names, given]);
  const done = useMemo(() => jobsOf(events, tenders), [events, tenders]);
  const { jobs, live } = withDoing(done, running ? doing : null);
  const term = q.trim().toLowerCase();
  const ref = (j: Job) => (j.tenderId ? tenders[j.tenderId]?.ref ?? (doing?.tenderId === j.tenderId ? doing.ref : "") : "");
  const hits = (j: Job) => !term || [j.name, ref(j), j.result, j.group && GROUP[j.group], ...j.steps.flatMap((e) => [plain(e.message), e.message, step(e.stage)])].join(" ").toLowerCase().includes(term);
  const found = jobs.filter(hits);
  const shown = found.filter((j) => !level || j.level === level);
  if (newest) shown.reverse();
  const pages = Math.max(1, Math.ceil(shown.length / size)), at = Math.min(page || (running && !newest ? pages : 1), pages);
  const rows = shown.slice((at - 1) * size, at * size);
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(0);
  };
  const flip = (key: string) => setOpen((o) => {
    const n = new Set(o);
    if (!n.delete(key)) n.add(key);
    return n;
  });
  // the file keeps the agent's own words, for whoever has to look into a problem
  const save = () => saveCsv(runId, ["Time (IST)", "Step", "Level", "Tender", "What happened", "Agent's own note"], events.map((e) => [clock(e.ts), step(e.stage), LEVEL[e.level], (e.tenderId && tenders[e.tenderId]?.ref) ?? e.tenderId ?? "", plain(e.message), e.message]));

  return (
    <>
      <div className="toolbar logbar">
        <label className="inputicon"><span className="visually-hidden">Search the log</span><Icon name="search" size={15} /><input type="search" value={q} placeholder="Search the log" onChange={(e) => reset(setQ)(e.target.value)} /></label>
        <label className="visually-hidden" htmlFor="log-level">Level</label>
        <select id="log-level" value={level} onChange={(e) => reset(setLevel)(e.target.value)}>{LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label} ({l.id ? found.filter((j) => j.level === l.id).length : found.length})</option>)}</select>
        <label className="visually-hidden" htmlFor="log-order">Order</label>
        <select id="log-order" value={newest ? "new" : "old"} onChange={(e) => reset(setNewest)(e.target.value === "new")}><option value="old">Oldest first</option><option value="new">Newest first</option></select>
        <button className="btn" type="button" onClick={save} disabled={!events.length}><Icon name="download" size={14} />Export</button>
      </div>
      <section className="card scrollcard runlog" id="run-log" aria-label="Log">
        {!rows.length ? (
          <div className="empty">
            <span className="glyph"><Icon name={events.length ? "search" : "clock"} size={20} /></span>
            <h2>{term ? "Nothing matches" : level ? `No ${level}s in this run` : running ? "Waiting for the first step" : "No steps were recorded"}</h2>
            {(term || level) && <div className="actions"><button className="btn" type="button" onClick={() => { setQ(""); setLevel(""); setPage(0); }}>Show everything</button></div>}
          </div>
        ) : (
          <div className="logwrap scrollbody" ref={box} onScroll={(e) => { const b = e.currentTarget; stuck.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }}>
            <table className="loglines">
              <colgroup><col className="c-time" /><col className="c-step" /><col className="c-from" /><col /><col className="c-took" /><col className="c-open" /></colgroup>
              <thead><tr><th>Time</th><th>Step</th><th>Source</th><th>Message</th><th className="num">Took</th><th><span className="visually-hidden">Details</span></th></tr></thead>
              <tbody>{rows.map((j) => {
                const more = inside(j), on = more.length > 0 && (open.has(j.key) || (!!term && more.some((e) => plain(e.message).toLowerCase().includes(term)) && !j.result.toLowerCase().includes(term)));
                return (
                  <Fragment key={j.key}>
                    <tr className={`line lv-${j.level}${more.length ? " opens" : ""}`} onClick={(x) => { if (more.length && !(x.target as HTMLElement).closest("a, button") && !String(getSelection())) flip(j.key); }}>
                      <td className="l-time"><time dateTime={j.start}>{clock(j.start)}</time></td>
                      <td className="l-step">{j.group ? GROUP[j.group] : j.name}</td>
                      <td className="l-from">{j.tenderId ? <Link href={`/tenders/${encodeURIComponent(j.tenderId)}`} transitionTypes={FORWARD} title={j.name}><Mark text={ref(j) || j.tenderId} term={term} /></Link> : j.group && <Mark text={j.name} term={term} />}</td>
                      <td className="l-msg">{j.level !== "info" && <span className="visually-hidden">{LEVEL[j.level]}: </span>}{j.tenderId && j.name !== j.tenderId && <><b><Mark text={j.name} term={term} /></b>{" "}</>}<span><Mark text={j.result} term={term} /></span></td>
                      <td className="num">{j.key === live ? <Counting from={doing!.tenderId || doing!.portal ? j.start : doing!.since} /> : took(j.start, j.end)}</td>
                      <td className="l-open">{more.length > 0 && <button className="iconbtn" type="button" aria-expanded={on} aria-label={`${more.length} steps of ${j.name}`} title={`${more.length} steps`} onClick={() => flip(j.key)}><Icon name="chevronRight" size={14} /></button>}</td>
                    </tr>
                    {on && more.map((e) => (
                      <tr key={e.n} className={`line in lv-${e.level}`}><td className="l-time"><time dateTime={e.ts}>{clock(e.ts)}</time></td><td className="l-step">{step(e.stage)}</td><td className="l-from" /><td className="l-msg" colSpan={3}><span><Mark text={plain(e.message)} term={term} /></span></td></tr>
                    ))}
                  </Fragment>
                );
              })}</tbody>
            </table>
          </div>
        )}
        <ListPager at={at} pages={pages} size={size} total={shown.length} turn={setPage} resize={reset(setSize)} sizes={SIZES} noun={shown.length === 1 ? "line" : "lines"} />
      </section>
    </>
  );
}
