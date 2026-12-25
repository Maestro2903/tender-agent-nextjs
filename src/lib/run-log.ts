import type { RunEvent } from "@/agent/types";

/** The log of a run that is going: new steps appear as they happen, and the page reloads when the run ends. */
export function initRunLog(): () => void {
  let gone = false;
  let timer = 0;
  const log = document.querySelector<HTMLElement>("[data-log]");
    if (log?.dataset.running) {
      let after = Number(log.dataset.after);
      const runId = log.dataset.run!;
      const poll = async () => {
        try {
          const r = await fetch(`/api/run/status?run=${encodeURIComponent(runId)}&after=${after}`);
                    type Run = { progress: { done: number; total: number }; stage: string; costUsd: number };
          if (gone) return;
          if (!r.ok) throw new Error();
          const s = (await r.json()) as { runId: string | null; run: Run | null; watched: Run | null; events: RunEvent[] };
          if (s.events.length) {
            dispatchEvent(new CustomEvent("run:steps", { detail: s.events })); // RunLog.tsx draws them
            after = s.events.at(-1)!.n;
          }
          const run = s.runId === runId ? s.run : s.watched;
          if (run) {
            const stage = document.querySelector("[data-stage]");
            const bar = document.querySelector<HTMLElement>("[data-bar]");
            if (stage) stage.textContent = run.progress.total ? `${run.stage === "scoring" ? "Scoring listings" : "Reading tenders"}: ${run.progress.done} of ${run.progress.total}` : run.stage === "collecting" ? "Searching the portals" : "Starting";
            if (bar && run.progress.total) bar.style.width = `${Math.round((run.progress.done / run.progress.total) * 100)}%`;
            const cost = document.querySelector("[data-cost]");
            if (cost) cost.textContent = `$${Number(run.costUsd || 0).toFixed(2)}`;
          }
          if (s.runId !== runId) {
            location.reload();
            return;
          }
        } catch {}
        if (!gone) timer = window.setTimeout(poll, 2500);
      };
      timer = window.setTimeout(poll, 2500);
    }
  return () => {
    gone = true;
    clearTimeout(timer);
  };
}
