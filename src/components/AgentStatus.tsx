"use client";
/** What the agent is doing: ready, working (with its progress and Stop), or in need of a look. */
import Link from "next/link";
import { useState } from "react";
import { fmtIst } from "@/agent/time";
import { duration, since, usd } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { Shell } from "@/lib/views";
import { Icon } from "./Icon";
import { RunButtons } from "./RunButtons";

const STAGE: Record<string, string> = { starting: "Starting", collecting: "Searching portals", scoring: "Scoring listings", processing: "Reading tenders" };

/** "Tomorrow, 08:00" */
function next(iso: string): string {
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const at = iso.slice(11, 16);
  const date = iso.slice(0, 10);
  if (date === day(new Date())) return `Today, ${at}`;
  if (date === day(new Date(Date.now() + 86_400_000))) return `Tomorrow, ${at}`;
  return `${fmtIst(iso, { time: false })}, ${at}`;
}

export function AgentStatus({ shell, refresh }: { shell: Shell; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const { run, lastRun, nextRun } = shell;
  const viewer = !(shell.can ?? []).includes("activity.edit");
  const paused = run?.pause === "paused";
  const failed = !run && lastRun?.status === "failed";
  const alerts = run ? 0 : lastRun?.alerts.length ?? 0;

  const post = async (path: string, failure: string, then: (d: { runId?: string }) => void) => {
    setBusy(true);
    try {
      const r = await fetch(path, { method: "POST", headers: { accept: "application/json" } });
      const d = (await r.json().catch(() => ({}))) as { runId?: string; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Try again in a moment");
      await refresh();
      then(d);
    } catch (e) {
      toast(failure, { text: (e as Error).message, tone: "bad" });
    } finally {
      setBusy(false);
    }
  };

  const { done, total } = run?.progress ?? { done: 0, total: 0 };
  const latest = run ?? lastRun;
  return (
    <section className="agent" aria-label="Agent">
      <Link className="agent-head" href={latest ? `/runs/${latest.runId}` : "/runs"} data-tip={run ? (paused ? "The run is paused" : "Agent is working") : failed || alerts ? "The last run needs a look" : "Agent is ready"}>
        <span className={`livedot ${paused ? "paused" : run ? "running" : failed || alerts ? "bad" : lastRun ? "" : "idle"}`} />
        <span>{paused ? "Run paused" : run?.pause ? "Pausing" : run ? "Agent is working" : failed ? "Last run failed" : "Agent is ready"}</span>
        <span className="more">{run && !paused ? "Watch" : "Log"}<Icon name="chevronRight" size={12} /></span>
      </Link>
      {run ? (
        <>
          <dl>
            <div><dt>{STAGE[run.stage] ?? "Working"}</dt><dd>{total ? `${done} of ${total}` : ""}</dd></div>
          </dl>
          <span className={`meter${total ? "" : " unknown"}`} role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={total || undefined} aria-valuenow={total ? done : undefined}><i style={total ? { width: `${Math.max(3, (done / total) * 100)}%` } : undefined} /></span>
          <dl><div><dt suppressHydrationWarning>{paused ? "Spent so far" : duration(run.startedAt, new Date().toISOString())}</dt><dd>{usd(run.costUsd)}</dd></div></dl>
        </>
      ) : (
        <>
          {alerts > 0 && <Link className="agent-problem" href={`/runs/${lastRun!.runId}`}>{alerts} alert{alerts === 1 ? "" : "s"} from the last run</Link>}
          <dl>
            <div><dt>Last run</dt><dd suppressHydrationWarning>{lastRun ? since(lastRun.finishedAt ?? lastRun.startedAt) : "None yet"}</dd></div>
            <div><dt>Next run</dt><dd suppressHydrationWarning>{nextRun ? next(nextRun) : "Not scheduled"}</dd></div>
          </dl>
        </>
      )}
      {!viewer && (run ? (
        <RunButtons pause={run.pause} small after={refresh} />
      ) : (
        <button className="btn" type="button" disabled={busy} data-tip="Run now" onClick={() => post("/api/run", "The run did not start", (d) => d.runId && toast("Run started", { text: "Progress shows here in the sidebar.", action: { label: "Watch", href: `/runs/${d.runId}` } }))}><Icon name="play" size={12} /><span className="txt">{busy ? "Starting" : "Run now"}</span></button>
      ))}
    </section>
  );
}
