/** An order we won, and money we left with a buyer. Days are YYYY-MM-DD in India; every state here is worked out, never stored. */
export interface Order {
  tender_id: string; order_no: string; ordered_on: string | null; amount: number | null;
  deliver_by: string | null; delivered_on: string | null; inspected_on: string | null;
  invoice_no: string; invoiced_on: string | null; pay_by: string | null; paid_on: string | null; paid_amount: number | null;
  contact: string; note: string; by: string; updated_at: string;
}
export interface Deposit {
  id: string; tender_id: string | null; kind: "emd" | "security"; form: "online" | "dd" | "fdr" | "bg"; amount: number; reference: string; bank: string;
  paid_on: string | null; expires_on: string | null; back_by: string | null; returned_on: string | null; returned_amount: number | null; note: string; by: string; created_at: string;
}
export const KIND = { emd: "EMD", security: "Performance security" } as const;
export const FORM = { online: "Paid online", dd: "Demand draft", fdr: "Fixed deposit", bg: "Bank guarantee" } as const;
export type Tone = "" | "ok" | "warn" | "bad" | "hot" | "info";

export const STEPS = [
  { id: "ordered_on", label: "Order" }, { id: "delivered_on", label: "Delivered" }, { id: "inspected_on", label: "Accepted" }, { id: "invoiced_on", label: "Invoiced" }, { id: "paid_on", label: "Paid" },
] as const;
export type Step = (typeof STEPS)[number]["id"];
export const daysTo = (day: string, today: string) => Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : n < 0 ? `${-n} day${n === -1 ? "" : "s"} late` : `in ${n} days`);

/** What is still owed: the order's amount less what came in. */
export const owed = (o: Order) => (o.amount === null || !o.invoiced_on ? 0 : Math.max(0, o.amount - (o.paid_amount ?? (o.paid_on ? o.amount : 0))));
export const nextStep = (o: Order): Step | null => STEPS.find((s) => !o[s.id])?.id ?? null;

export function orderState(o: Order, today: string): { text: string; tone: Tone; due: string | null } {
  if (o.paid_on && owed(o) <= 0) return { text: "Paid", tone: "ok", due: null };
  if (!o.delivered_on) {
    if (!o.deliver_by) return { text: o.ordered_on ? "To deliver" : "Waiting for the order", tone: "", due: null };
    const n = daysTo(o.deliver_by, today);
    return { text: n < 0 ? `Delivery ${inDays(n)}` : `Deliver ${inDays(n)}`, tone: n < 0 ? "bad" : n <= 7 ? "warn" : "info", due: o.deliver_by };
  }
  if (!o.invoiced_on) return { text: o.inspected_on ? "Send the invoice" : "Waiting for inspection", tone: "warn", due: null };
  const part = (o.paid_amount ?? 0) > 0;
  if (!o.pay_by) return { text: part ? "Part paid" : "Waiting for payment", tone: "info", due: null };
  const n = daysTo(o.pay_by, today);
  return { text: n < 0 ? `Payment ${inDays(n)}` : part ? "Part paid" : `Payment due ${inDays(n)}`, tone: n < 0 ? "bad" : "info", due: o.pay_by };
}

/** `over`: the bid was lost or withdrawn, or the order is finished, so the buyer has no reason to keep it. */
export function depositState(d: Deposit, over: boolean, today: string): { text: string; tone: Tone; ask: boolean } {
  if (d.returned_on) return { text: d.returned_amount !== null && d.returned_amount < d.amount ? "Part returned" : "Returned", tone: d.returned_amount !== null && d.returned_amount < d.amount ? "warn" : "ok", ask: false };
  if (d.back_by && d.back_by < today) return { text: `Return ${inDays(daysTo(d.back_by, today))}`, tone: "bad", ask: true };
  if (d.kind === "emd" && over) return { text: "Ask for it back", tone: "warn", ask: true };
  if (d.expires_on) {
    const n = daysTo(d.expires_on, today);
    if (n < 0) return { text: "Expired", tone: "bad", ask: false };
    if (n <= 30) return { text: `Expires ${inDays(n)}`, tone: "warn", ask: false };
  }
  return { text: "With the buyer", tone: "info", ask: false };
}
