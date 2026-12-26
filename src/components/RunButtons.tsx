"use client";
/** Pause or resume the run that is going, and stop it. The sidebar and the run's own page use the same ones. */
import { useEffect, useState } from "react";
import type { RunSummary } from "@/agent/types";
import { confirmDialog } from "@/lib/confirm";
import { toast } from "@/lib/toast";
import { useCan } from "./Can";
import { Icon } from "./Icon";
import { RUN_NOW, type RunNow } from "./RunLive";

export function RunButtons({ pause: first, small, after }: { pause: RunSummary["pause"]; small?: boolean; after?: () => unknown }) {
  const can = useCan();
  const [pause, setPause] = useState(first);
  useEffect(() => setPause(first), [first]);
  useEffect(() => {
    const on = (e: Event) => { const r = (e as CustomEvent<RunNow>).detail.run; if (r) setPause(r.pause); };
    addEventListener(RUN_NOW, on);
    return () => removeEventListener(RUN_NOW, on);
  }, []);
  const [busy, setBusy] = useState("");
  const post = async (what: "pause" | "resume" | "cancel", ok: string, text?: string) => {
    setBusy(what);
    try {
      const r = await fetch(`/api/run/${what}`, { method: "POST", headers: { accept: "application/json" } });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Try again in a moment");
      if (what !== "cancel") setPause(what === "pause" ? "asked" : undefined);
      toast(ok, { text });
    } catch (e) {
      toast("That did not work", { text: (e as Error).message, tone: "bad" });
    } finally {
      await after?.();
      setBusy("");
    }
  };
  const stop = async () => {
    if (await confirmDialog({ title: "Stop this run?", text: "Finished tenders keep their results. A stopped run cannot be resumed; pause it if you want to go on later.", action: "Stop run", danger: true })) await post("cancel", "Stopping the run");
  };
  const size = small ? 13 : 14;
  if (!can("activity.edit")) return null;
  return (
    <div className="runbuttons">
      {pause
        ? <button className="btn primary" type="button" disabled={!!busy} data-tip="Resume the run" onClick={() => post("resume", "The run goes on")}><Icon name="play" size={size - 1} /><span className="txt">{busy === "resume" ? "Resuming" : "Resume"}</span></button>
        : <button className="btn" type="button" disabled={!!busy} data-tip="Pause the run" onClick={() => post("pause", "Pausing the run", "It finishes the step it is on first.")}><Icon name="pause" size={size} /><span className="txt">{busy === "pause" ? "Pausing" : "Pause"}</span></button>}
      <button className="btn" type="button" disabled={!!busy} data-tip="Stop the run" onClick={stop}><Icon name="stop" size={size} /><span className="txt">{busy === "cancel" ? "Stopping" : "Stop"}</span></button>
    </div>
  );
}
