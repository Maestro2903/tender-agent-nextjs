"use client";
/**
 * The agent's work on this tender, shown on the tender itself. Reading and scoring start here, report here and
 * end here; the person can leave and come back, and the page is up to date when they do.
 */
import { usd } from "@/lib/format";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Reading } from "@/agent/reading";
import { active, ask, onEnded, useActivity } from "@/lib/activity";
import { toast } from "@/lib/toast";
import type { Activity } from "@/lib/views";
import { Icon } from "./Icon";

const DOC: Record<string, string> = { bid: "bid document", atc: "buyer's terms", spec: "specification", nit: "tender notice", other: "document", doc: "document" };
const docName = (file: string) => DOC[file.split("-")[0]] ?? "document";
const go = async (id: string, method: "POST" | "DELETE", what: "read" | "rerun") => {
  const wrong = await ask(id, method, what);
  if (wrong) toast(method === "DELETE" ? "It could not be stopped" : "It did not start", { text: wrong, tone: "bad" });
};

/** Redraws the page when the work ends. Once per page. */
export function ActivityWatch({ id, first }: { id: string; first: Activity }) {
  const router = useRouter();
  useActivity(id, first);
  useEffect(() => onEnded(id, () => router.refresh()), [id, router]);
  return null;
}

const STEPS = [
  { stage: "pages", label: "Read the pages" },
  { stage: "items", label: "List the products" },
  { stage: "details", label: "Read the details and terms, and check them" },
] as const;

function Steps({ r }: { r: Reading }) {
  const at = STEPS.findIndex((s) => s.stage === r.stage);
  return (
    <ol className="rsteps">
      {STEPS.map((s, i) => (
        <li key={s.stage} className={r.status === "queued" ? "" : i < at ? "done" : i === at ? "now" : ""}>
          <i aria-hidden="true">{i < at && r.status !== "queued" && <Icon name="check" size={12} />}</i>
          <span>{s.label}{i === 0 && i === at && r.total > 0 && <small>{r.done} of {r.total} in the {docName(r.file)}</small>}</span>
          {i === at && r.status === "running" && <span className="visually-hidden">in progress</span>}
        </li>
      ))}
    </ol>
  );
}

/** In place of the items or terms while there are none: start, progress, and what to do when it fails. */
export function ReadPanel({ id, first, viewer, documents, problem }: { id: string; first: Activity; viewer: boolean; documents: number; problem?: string | null }) {
  const now = useActivity(id, first);
  const r = now.read;
  const box = useRef<HTMLDivElement>(null);
  // Nobody should have to ask: with automatic reading on, looking at a tender that was never read starts it. A stop or a failure waits for a click.
  const waiting = now.auto && !r && !viewer && documents > 0;
  useEffect(() => {
    if (!waiting) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      void go(id, "POST", "read");
    });
    if (box.current) io.observe(box.current);
    return () => io.disconnect();
  }, [waiting, id]);
  const button = (label: string) => !viewer && <button type="button" className="btn primary" disabled={now.busy} aria-busy={now.busy || undefined} onClick={() => go(id, "POST", "read")}><span className="spin" aria-hidden="true" />{label}</button>;
  if (!documents) return (
    <div className="card empty dotted">
      <span className="glyph"><Icon name="file" size={20} /></span>
      <h2>No documents yet</h2>
      <p>The portal did not give the agent this tender&apos;s PDFs. Download them there and add them here.</p>
      {!viewer && <div className="actions"><button type="button" className="btn primary" onClick={() => dispatchEvent(new Event("tender:add-files"))}><Icon name="upload" size={14} />Add documents</button></div>}
    </div>
  );
  if (r?.status === "queued" || r?.status === "running") return (
    <section className="card reading" aria-live="polite">
      <header>
        <div><h2>{r.status === "queued" ? "Next in line to be read" : "Reading the documents"}</h2><p>{now.lost ? "Connection lost. The agent keeps reading, and this page catches up when you are back online." : "You can leave this page. You get a notification when it is done."}{!viewer && r.costUsd > 0 && <span className="spentnow"> {usd(r.costUsd)} so far.</span>}</p></div>
        {!viewer && <button type="button" className="btn sm" disabled={now.busy} onClick={() => go(id, "DELETE", "read")}>{r.status === "queued" ? "Cancel" : "Stop"}</button>}
      </header>
      <Steps r={r} />
    </section>
  );
  const failed = r?.status === "failed" ? r.error : !r && problem ? problem : null;
  const kept = r && r.read > 0 ? ` The ${r.read} scanned page${r.read === 1 ? "" : "s"} read so far ${r.read === 1 ? "is" : "are"} kept and not paid for again.` : "";
  const money = failed && /budget/i.test(failed);
  return (
    <div ref={box} className="card empty dotted">
      <span className={`glyph${failed ? " bad" : ""}`}><Icon name={failed ? "alert" : "layers"} size={20} /></span>
      <h2>{failed ? "The documents were not read" : r?.status === "stopped" ? "Reading was stopped" : "Not read yet"}</h2>
      <p>{failed ? `${failed}.${kept}` : r?.status === "stopped" ? `Nothing was changed.${kept}` : "The agent reads every page, scans included, and checks each detail against its page. It usually takes 1 to 3 minutes and costs $0.15 to $1."}</p>
      <div className="actions">{button(failed ? "Try again" : r?.status === "stopped" ? "Go on reading" : "Read documents")}{money && !viewer && <a className="btn" href="/settings/scoring">Change the budget</a>}</div>
    </div>
  );
}

/** Above items and terms that are there: being read again, out of date, or incomplete. */
export function ReadStatus({ id, first, viewer, stale }: { id: string; first: Activity; viewer: boolean; stale: boolean }) {
  const now = useActivity(id, first);
  const r = now.read;
  const again = (label: string) => !viewer && <button type="button" className="btn sm" disabled={now.busy} onClick={() => go(id, "POST", "read")}>{label}</button>;
  if (r?.status === "queued" || r?.status === "running") return <div className="notice readline" aria-live="polite"><span className="spin on" aria-hidden="true" /><span>{r.status === "queued" ? "Waiting to read the documents again." : `Reading the documents again: ${STEPS.find((s) => s.stage === r.stage)!.label.toLowerCase()}${r.total ? `, ${r.done} of ${r.total}` : ""}.`} What you see stays until the new reading is ready.</span>{!viewer && <button type="button" className="btn sm" disabled={now.busy} onClick={() => go(id, "DELETE", "read")}>Stop</button>}</div>;
  if (r?.status === "failed") return <div className="notice warn readline"><Icon name="alert" /><span>Reading again did not work: {r.error?.toLowerCase()}. This is the earlier reading.</span>{again("Try again")}</div>;
  if (stale) return <div className="notice warn readline"><Icon name="alert" /><span>The documents changed after they were read, so this can be out of date.</span>{again("Read again")}</div>;
  if (r?.status === "done" && r.unread) return <div className="notice warn readline"><Icon name="alert" /><span>{r.note ?? `${r.unread} pages were not read`}. Something may be missing here.</span>{again("Try those pages again")}</div>;
  return null;
}

/** Score again, and what it is doing meanwhile. */
export function ScoreAgain({ id, first }: { id: string; first: Activity }) {
  const now = useActivity(id, first);
  if (now.score) return (
    <div className="rescore on" aria-live="polite">
      <span className="spin on" aria-hidden="true" />
      <span>{now.lost ? "Connection lost, still scoring" : now.score.state === "queued" ? "Waiting for the current run" : "Scoring this tender"}</span>
      <a href={`/runs/${now.score.runId}`}>View log</a>
    </div>
  );
  return <div className="rescore"><button className="btn" type="button" disabled={now.busy || active(now)} title={active(now) ? "The documents are being read. Score when that is done" : "Reads the documents again with today's settings, products and models"} onClick={() => go(id, "POST", "rerun")}><Icon name="refresh" size={14} />Score again</button></div>;
}
