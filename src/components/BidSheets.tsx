"use client";
/** What a person writes down about a submitted bid: how far the buyer is, and how it ended. */
import { useState } from "react";
import type { Bid } from "@/agent/bids/store";
import { useAct } from "@/lib/act";
import { bidHref, LOST, STAGES } from "@/lib/bids";
import type { Field } from "@/lib/company-schema";
import { orderHref } from "@/lib/orders";
import { toast } from "@/lib/toast";
import { FieldForm, type Values } from "./FieldForm";
import { Menu } from "./Menu";
import { Sheet } from "./Sheet";

const list = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));
const RANK: Field = { k: "rank", label: "Our position", type: "number", half: true, hint: "By price: 1 is L1, the lowest" };
const PROGRESS: Field[] = [{ k: "stage", label: "Where it stands", type: "select", required: true, half: true, options: list(STAGES) }, RANK, { k: "note", label: "Note", type: "textarea", placeholder: "What the portal says" }];
const RESULT: Field[] = [
  { k: "reason", label: "Why it was lost", type: "select", required: true, options: list(LOST) },
  { k: "winner", label: "Who won", type: "text", half: true }, { k: "winning_amount", label: "Winning amount", type: "rupees", half: true, hint: "Kept under Past prices too" }, RANK,
  { k: "note", label: "Note", type: "textarea", placeholder: "What to do differently next time" },
];
const sent = (fields: Field[], v: Values) => Object.fromEntries(fields.map((f) => [f.k, v[f.k] === "" || v[f.k] === undefined ? null : v[f.k]]));

type Row = Pick<Bid, "id" | "tender_id" | "status" | "outcome" | "stage" | "rank" | "lost_reason" | "result_note" | "winner" | "winning_amount">;
export function useBidResult(b: Row | null) {
  const { act, busy } = useAct();
  const [open, setOpen] = useState<"progress" | "lost" | null>(null), [dirty, setDirty] = useState(false);
  const close = () => { setOpen(null); setDirty(false); };
  const result = async (body: object) => (b ? act<{ kept: boolean }>("POST", `/api/bids/${b.id}/outcome`, body) : null);
  const won = async () => { if (b && (await result({ outcome: "won" }))) toast("Marked as won", { text: "Its order is ready to fill in.", ms: 9000, action: { label: "Open order", href: orderHref(b.tender_id) } }); };
  const clear = async () => { if (await result({ outcome: null })) toast("Result cleared"); };
  const had: Values = b ? { reason: b.lost_reason ?? "", stage: b.stage ?? "opening", rank: b.rank ?? undefined, winner: b.winner, winning_amount: b.winning_amount === null ? undefined : Number(b.winning_amount), note: b.result_note } : {};
  const sheets = b && open && (
    <Sheet title={open === "lost" ? "Why was it lost?" : "Update progress"} about={open === "lost" ? "The result page on the portal shows the winner and the price." : "What the buyer is doing with your bid now."} close={close} dirty={() => dirty}>
      <FieldForm fields={open === "lost" ? RESULT : PROGRESS} values={had} busy={busy} cancel={close} onDirty={setDirty} label={open === "lost" ? "Save result" : "Save"} save={async (_, all) => {
        const ok = open === "lost" ? await result({ outcome: "lost", ...sent(RESULT, all) }) : await act("POST", `/api/bids/${b.id}/progress`, sent(PROGRESS, all));
        if (ok) { toast(open === "lost" ? "Result saved" : "Progress saved"); close(); }
        return !!ok;
      }} />
    </Sheet>
  );
  return { won, clear, lost: () => setOpen("lost"), progress: () => setOpen("progress"), sheets, busy };
}

export function BidMenu({ bid, tenderId }: { bid: Row | null; tenderId: string }) {
  const r = useBidResult(bid), sent = bid?.status === "submitted", o = bid?.outcome;
  return <><Menu label="Bid actions" items={[
    { label: "Open bid", icon: "gavel", href: bidHref(tenderId) },
    sent && !o && { label: "Update progress", icon: "activity", run: r.progress },
    sent && o !== "won" && { label: "Mark as won", icon: "trophy", run: () => void r.won() },
    sent && { label: o === "lost" ? "Change the reason" : "Mark as lost", icon: o === "lost" ? "pencil" : "x", run: r.lost },
    o === "won" && { label: "Open order", icon: "truck", href: orderHref(tenderId) },
    sent && !!o && { label: "Clear the result", icon: "undo", run: () => void r.clear() },
    { label: "Open tender", icon: "file", href: `/tenders/${encodeURIComponent(tenderId)}` },
  ]} />{r.sheets}</>;
}

/** The same reason for several lost bids at once, such as papers that had run out. */
export function LostSheet({ ids, close, done }: { ids: string[]; close: () => void; done: () => void }) {
  const { act, busy } = useAct();
  const fields = RESULT.filter((f) => f.k === "reason" || f.k === "note");
  return (
    <Sheet title={`Mark ${ids.length} bids as lost`} about="The same reason goes on each. Winners and prices are added on a bid's own page." close={close}>
      <FieldForm fields={fields} values={{ reason: "" }} busy={busy} cancel={close} label="Save result" save={async (_, all) => {
        for (const id of ids) if (!(await act("POST", `/api/bids/${id}/outcome`, { outcome: "lost", ...sent(fields, all) }))) return false;
        toast(`${ids.length} bids marked as lost`);
        done();
        close();
        return true;
      }} />
    </Sheet>
  );
}
