"use client";
/** The bar above a run that is going. RunLog asks the server every second and tells this what it heard. */
import { useEffect, useState } from "react";
import type { RunSummary } from "@/agent/types";

export const RUN_NOW = "run:now";
export interface RunNow { run: RunSummary | null; online: boolean }

export function RunLive({ run: first }: { run: RunSummary }) {
  const [{ run: heard, online }, set] = useState<RunNow>({ run: null, online: true });
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<RunNow>).detail;
      set((old) => ({ run: d.run ?? old.run, online: d.online }));
    };
    addEventListener(RUN_NOW, on);
    return () => removeEventListener(RUN_NOW, on);
  }, []);
  const { progress: { done, total }, stage, pause } = heard ?? first;
  return (
    <div className="card card-body runlive" id="live">
      <div>
        <span><span className={`livedot ${pause === "paused" ? "paused" : "running"}`} /><b>{total ? `${stage === "scoring" ? "Scoring listings" : "Reading tenders"}: ${done} of ${total}` : stage === "collecting" ? "Searching the portals" : "Starting"}</b></span>
        <span className="faint small" role="status">{!online ? "No connection, trying again" : pause === "paused" ? "Paused. Resume goes on from here" : pause ? "Pausing after this step" : "Live"}</span>
      </div>
      <div className="progress"><i style={{ width: `${total ? Math.round((done / total) * 100) : 4}%` }} /></div>
    </div>
  );
}
