"use client";
/** A run's spending. While the run goes, it follows what the server last said (RUN_NOW), cent by cent. */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { RunSummary } from "@/agent/types";
import { usd } from "@/lib/format";
import { RUN_NOW, type RunNow } from "./RunLive";

/** The run as last heard, or null before that. */
function useHeard(): RunSummary | null {
  const [run, set] = useState<RunSummary | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const r = (e as CustomEvent<RunNow>).detail.run;
      if (r) set(r);
    };
    addEventListener(RUN_NOW, on);
    return () => removeEventListener(RUN_NOW, on);
  }, []);
  return run;
}

export function LiveCost({ runId, cost }: { runId: string; cost: number }) {
  const heard = useHeard();
  return usd(heard?.runId === runId ? Math.max(heard.costUsd, cost) : cost);
}

/** What the server adds up (totals, charts, counts) is drawn again as the run moves on, at most every 3 seconds. */
export const totalsOf = (r: RunSummary) => [r.portals.length, r.tendersNew, r.tendersUpdated, r.processed, r.costUsd, r.alerts.length, r.stage, r.progress.done, r.pause].join();
export function LiveTotals() {
  const router = useRouter(), heard = useHeard(), was = useRef("");
  const now = heard ? totalsOf(heard) : "";
  useEffect(() => {
    if (!now || now === was.current) return;
    const first = !was.current;
    was.current = now;
    if (first) return;
    const t = setTimeout(() => router.refresh(), 200);
    return () => clearTimeout(t);
  }, [now, router]);
  return null;
}
