"use client";
/** No bid or Hold on one or many tenders, with one reason, and Undo. */
import { useState } from "react";
import { useAct } from "@/lib/act";
import { toast } from "@/lib/toast";
import { Sheet } from "./Sheet";

export function DecideSheet({ ids, decision, close, done }: { ids: string[]; decision: "no_bid" | "hold"; close: () => void; done?: () => void }) {
  const { act, busy } = useAct();
  const [reason, setReason] = useState("");
  const what = `${ids.length} tender${ids.length === 1 ? "" : "s"}`;
  const hold = decision === "hold";
  return (
    <Sheet title={hold ? `Hold ${what}` : `No bid on ${what}`} about={ids.length > 1 ? "One reason is saved on all of them." : "For the team, and for next time."} close={close}>
      <form className="fform" onSubmit={async (e) => {
        e.preventDefault();
        if (!(await act("POST", "/api/tenders/decide", { ids, decision, reason }))) return;
        toast(hold ? `${what} on hold` : `No bid on ${what}`, { ms: 8000, action: { label: "Undo", run: () => void act("POST", "/api/tenders/undecide", { ids }) } });
        close();
        done?.();
      }}>
        <div className="fform-body"><div className="ffield"><label htmlFor="bulk-reason">Reason</label><textarea id="bulk-reason" data-first rows={3} value={reason} placeholder="Outside the states we serve" onChange={(e) => setReason(e.target.value)} /></div></div>
        <footer className="fform-foot"><button type="button" className="btn" onClick={close}>Cancel</button><button type="submit" className="btn primary" disabled={!reason.trim() || busy}>{hold ? "Hold" : "No bid"}</button></footer>
      </form>
    </Sheet>
  );
}
