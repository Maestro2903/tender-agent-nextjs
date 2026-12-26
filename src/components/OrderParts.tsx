"use client";
/** What the Orders page and an order's own page share: the forms, the menu of a deposit and the steps. */
import { useState } from "react";
import type { DepositRow } from "@/agent/orders";
import { useAct } from "@/lib/act";
import type { Field } from "@/lib/company-schema";
import { fmtIst, inr, tidyTitle } from "@/lib/format";
import { FORM, KIND, nextStep, owed, STEPS, type Order, type Step } from "@/lib/orders";
import { toast } from "@/lib/toast";
import type { OrdersView } from "@/lib/views";
import { FieldForm, type Values } from "./FieldForm";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { Sheet } from "./Sheet";

export const day = (d: string | null) => (d ? fmtIst(`${d}T12:00:00+05:30`, { time: false, year: true }) : "–");
export const full = (n: number | null) => (n === null ? "–" : `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n)}`);
export const sum = (n: number) => (n ? inr(n) : "₹0");

const ORDER: Field[] = [
  { k: "order_no", label: "Order number", type: "text", half: true, hint: "On GeM it starts with GEMC" }, { k: "ordered_on", label: "Order date", type: "date", half: true },
  { k: "amount", label: "Order amount", type: "rupees", half: true, hint: "With GST" }, { k: "deliver_by", label: "Deliver by", type: "date", half: true, hint: "You are reminded 7, 3 and 1 days before" },
  { k: "delivered_on", label: "Delivered on", type: "date", half: true }, { k: "inspected_on", label: "Accepted on", type: "date", half: true, hint: "Inspection passed, or CRAC given on GeM" },
  { k: "invoice_no", label: "Invoice number", type: "text", half: true }, { k: "invoiced_on", label: "Invoice date", type: "date", half: true },
  { k: "pay_by", label: "Payment due", type: "date", half: true }, { k: "paid_on", label: "Paid on", type: "date", half: true },
  { k: "paid_amount", label: "Amount received", type: "rupees", hint: "All of it so far, after any cuts. Leave it empty if it was paid in full" },
  { k: "contact", label: "Buyer's contact", type: "text", hint: "Name and phone of the person who receives it" }, { k: "note", label: "Note", type: "textarea" },
];
/** What one press on "next step" asks for. */
export const ASK: Record<Step, { button: string; keys: string[] }> = {
  ordered_on: { button: "Add the order", keys: ["order_no", "ordered_on", "amount", "deliver_by", "contact"] },
  delivered_on: { button: "Mark delivered", keys: ["delivered_on", "note"] },
  inspected_on: { button: "Mark accepted", keys: ["inspected_on", "note"] },
  invoiced_on: { button: "Add the invoice", keys: ["invoice_no", "invoiced_on", "pay_by"] },
  paid_on: { button: "Add the payment", keys: ["paid_on", "paid_amount", "note"] },
};
const cleaned = (v: Values) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === "" || x === undefined ? null : x]));

export function OrderSheet({ order, tenderId, title, step, today, close }: { order: Order | null; tenderId: string; title: string; step: Step | null; today: string; close: () => void }) {
  const { act, busy } = useAct();
  const [dirty, setDirty] = useState(false);
  const fields = step ? ASK[step].keys.map((k) => ({ ...ORDER.find((f) => f.k === k)!, ...(k === step ? { required: true } : {}) })) : ORDER;
  const had: Values = { ...order };
  return (
    <Sheet title={step ? ASK[step].button : "Order"} about={tidyTitle(title).slice(0, 120)} close={close} dirty={() => dirty} wide={!step} side={!step}>
      <FieldForm fields={fields} values={step && !had[step] ? { ...had, [step]: today } : had} busy={busy} cancel={close} onDirty={setDirty} save={async (changed, all) => {
        const body = cleaned(step ? Object.fromEntries(fields.map((f) => [f.k, all[f.k]])) : changed);
        if (Object.keys(body).length && !(await act("PUT", `/api/tenders/${encodeURIComponent(tenderId)}/order`, body))) return false;
        toast("Order saved");
        close();
        return true;
      }} />
    </Sheet>
  );
}

const DEPOSIT = (tenders: OrdersView["tenders"]): Field[] => [
  ...(tenders.length ? [{ k: "tender_id", label: "Tender", type: "select" as const, options: tenders.map((t) => ({ value: t.tender_id, label: `${tidyTitle(t.title).slice(0, 60)} (${t.ref_no})` })) }] : []),
  { k: "kind", label: "What for", type: "select", required: true, half: true, options: Object.entries(KIND).map(([value, label]) => ({ value, label })) },
  { k: "form", label: "How it was given", type: "select", required: true, half: true, options: Object.entries(FORM).map(([value, label]) => ({ value, label })) },
  { k: "amount", label: "Amount", type: "rupees", required: true, half: true }, { k: "reference", label: "Number", type: "text", half: true, hint: "Of the guarantee, draft or payment" },
  { k: "bank", label: "Bank", type: "text", half: true }, { k: "paid_on", label: "Given on", type: "date", half: true },
  { k: "expires_on", label: "Valid until", type: "date", half: true, hint: "You are reminded 30, 7 and 1 days before" }, { k: "back_by", label: "Expected back", type: "date", half: true },
  { k: "note", label: "Note", type: "textarea" },
];
type DepositStart = Partial<DepositRow>;
function DepositSheet({ row, tenders, close }: { row: DepositStart; tenders: OrdersView["tenders"]; close: () => void }) {
  const { act, busy } = useAct();
  const [dirty, setDirty] = useState(false);
  return (
    <Sheet title={row.id ? "Change deposit" : "Add deposit"} about="Money the buyer holds and has to give back." close={close} dirty={() => dirty} wide side>
      <FieldForm fields={DEPOSIT(tenders)} values={{ kind: "emd", form: "online", ...row }} busy={busy} cancel={close} onDirty={setDirty} save={async (changed, all) => {
        const keys = ["tender_id", "kind", "form", "amount", "reference", "bank", "paid_on", "expires_on", "back_by", "note"];
        const ok = row.id ? await act("PATCH", `/api/deposits/${row.id}`, cleaned(changed)) : await act("POST", "/api/deposits", cleaned(Object.fromEntries(keys.map((k) => [k, all[k]]))));
        if (ok) { toast(row.id ? "Deposit changed" : "Deposit added"); close(); }
        return !!ok;
      }} />
    </Sheet>
  );
}
function BackSheet({ row, today, close }: { row: DepositRow; today: string; close: () => void }) {
  const { act, busy } = useAct();
  return (
    <Sheet title="It came back" about={`${KIND[row.kind]} of ${full(row.amount)}`} close={close}>
      <FieldForm label="Save" busy={busy} cancel={close} values={{ returned_on: today, returned_amount: row.amount }}
        fields={[{ k: "returned_on", label: "Came back on", type: "date", required: true, half: true }, { k: "returned_amount", label: "Amount", type: "rupees", required: true, half: true, hint: "Less, if the buyer kept a part" }]}
        save={async (_, all) => {
          const ok = await act("PATCH", `/api/deposits/${row.id}`, all);
          if (ok) { toast("Marked as returned"); close(); }
          return !!ok;
        }} />
    </Sheet>
  );
}

export function useSheets(tenders: OrdersView["tenders"], today: string) {
  const [dep, setDep] = useState<DepositStart | null>(null), [back, setBack] = useState<DepositRow | null>(null);
  return { setDep, setBack, sheets: <>{dep && <DepositSheet row={dep} tenders={tenders} close={() => setDep(null)} />}{back && <BackSheet row={back} today={today} close={() => setBack(null)} />}</> };
}
export function DepositMenu({ d, edit, back }: { d: DepositRow; edit: () => void; back: () => void }) {
  const { act, remove } = useAct();
  return <Menu label="Deposit actions" items={[
    !d.returned_on && { label: "It came back", icon: "check", run: back },
    !!d.returned_on && { label: "Not back yet", icon: "undo", run: async () => void ((await act("PATCH", `/api/deposits/${d.id}`, { returned_on: null, returned_amount: null })) && toast("Marked as not back yet")) },
    { label: "Change", icon: "pencil", run: edit },
    { label: "Delete", icon: "trash", danger: true, run: () => void remove("deposit", [d.id], "Deposit") },
  ]} />;
}

export function Steps({ o }: { o: Order }) {
  const part = !!o.paid_on && owed(o) > 0, next = part ? "paid_on" : nextStep(o);
  return <ol className="osteps">{STEPS.map((s) => <li key={s.id} className={o[s.id] && !(part && s.id === "paid_on") ? "done" : s.id === next ? "now" : ""} aria-current={s.id === next ? "step" : undefined}><i>{o[s.id] && !(part && s.id === "paid_on") && <Icon name="check" size={12} />}</i><span><b>{part && s.id === "paid_on" ? "Part paid" : s.label}</b><small>{o[s.id] ? day(o[s.id]) : s.id === "delivered_on" && o.deliver_by ? `By ${day(o.deliver_by)}` : s.id === "paid_on" && o.pay_by ? `Due ${day(o.pay_by)}` : ""}</small></span></li>)}</ol>;
}
