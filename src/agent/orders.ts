/** Orders we won, the money left with buyers, and the reminders for both. */
import { depositState, FORM, KIND, orderState, daysTo, owed, type Deposit, type Order } from "../lib/orders";
import { fmtIst, inr, tidyTitle } from "../lib/format";
import { getDb } from "./db";
import { notify } from "./notify";
import type { Settings } from "./settings";
import { istDate, nowIso } from "./time";

export interface OrderRow extends Order { title: string; ref_no: string; buyer: string }
export interface DepositRow extends Deposit { title: string | null; ref_no: string | null; buyer: string | null; over: boolean; since: string | null }

export async function listOrders(env: Env): Promise<OrderRow[]> {
  return (await (await getDb(env)).prepare("SELECT o.*, t.title, t.ref_no, t.buyer_org AS buyer FROM orders o JOIN tenders t ON t.tender_id = o.tender_id WHERE t.deleted_at IS NULL ORDER BY o.paid_on IS NOT NULL, COALESCE(o.deliver_by, o.pay_by, o.created_at)").all<OrderRow>()).results;
}
export async function listDeposits(env: Env): Promise<DepositRow[]> {
  const rows = (await (await getDb(env)).prepare(
    `SELECT d.*, t.title, t.ref_no, t.buyer_org AS buyer, b.outcome, b.status AS bid, b.updated_at AS since, o.paid_on AS order_paid, o.paid_amount AS order_in, o.amount AS order_amount
     FROM deposits d LEFT JOIN tenders t ON t.tender_id = d.tender_id LEFT JOIN orders o ON o.tender_id = d.tender_id
     LEFT JOIN LATERAL (SELECT outcome, status, updated_at FROM bids WHERE tender_id = d.tender_id ORDER BY created_at DESC LIMIT 1) b ON TRUE
     WHERE d.deleted_at IS NULL ORDER BY d.returned_on IS NOT NULL, COALESCE(d.expires_on, d.back_by, d.paid_on, d.created_at)`,
  ).all<DepositRow & { outcome: string | null; bid: string | null; order_paid: string | null; order_in: number | null; order_amount: number | null }>()).results;
  return rows.map(({ outcome, bid, order_paid, order_in, order_amount, ...d }) => ({ ...d, over: outcome === "lost" || bid === "withdrawn" || (!!order_paid && (order_in ?? Infinity) >= (order_amount ?? 0)) }));
}

/** A bid marked won gets an order to fill in. Undoing that takes away only one nobody has touched. */
export async function orderForBid(env: Env, bidId: string, outcome: "won" | "lost" | null, by: string): Promise<void> {
  const db = await getDb(env);
  if (outcome === "won") await db.prepare("INSERT INTO orders (tender_id, amount, by, created_at, updated_at) SELECT tender_id, amount, ?2, ?3, ?3 FROM bids WHERE id = ?1 ON CONFLICT (tender_id) DO NOTHING").bind(bidId, by, nowIso()).run();
  else await db.prepare("DELETE FROM orders WHERE tender_id = (SELECT tender_id FROM bids WHERE id = ?1) AND order_no = '' AND note = '' AND contact = '' AND COALESCE(ordered_on, deliver_by, delivered_on, inspected_on, invoiced_on, paid_on) IS NULL").bind(bidId).run();
}

/** Checked every 10 minutes; each one goes out once. Late things come back weekly until they are dealt with. */
export async function orderReminders(env: Env, settings: Settings, baseUrl: string, now: Date): Promise<string[]> {
  const today = istDate(now), log: string[] = [], day = (d: string) => fmtIst(`${d}T12:00:00+05:30`, { time: false });
  const mark = (n: number) => (n < 0 ? `late${Math.floor(-n / 7)}` : [0, 1, 3, 7].find((d) => n <= d));
  const tell = async (key: string, title: string, body: string, tenderId: string | null) => {
    if (await notify(env, settings, { key, kind: "deadline", title: title.slice(0, 160), body, tenderId: tenderId ?? undefined }, baseUrl)) log.push(title);
  };
  for (const o of await listOrders(env)) {
    const s = orderState(o, today), name = tidyTitle(o.title).slice(0, 80);
    if (!s.due) continue;
    const n = daysTo(s.due, today), m = o.delivered_on && n >= 0 ? undefined : mark(n); // money that is not late yet needs no chasing
    if (m === undefined) continue;
    if (!o.delivered_on) await tell(`deliver:${o.tender_id}:${s.due}:${m}`, `${s.text}: ${name}`, `Due ${day(s.due)}${o.order_no ? `, order ${o.order_no}` : ""}.`, o.tender_id);
    else await tell(`pay:${o.tender_id}:${s.due}:${m}`, `${s.text}: ${name}`, `${inr(owed(o))} was due ${day(s.due)}${o.invoice_no ? `, invoice ${o.invoice_no}` : ""}. Ask the buyer about it.`, o.tender_id);
  }
  for (const d of await listDeposits(env)) {
    if (d.returned_on) continue;
    const what = `${KIND[d.kind]} of ${inr(d.amount)}`, of = d.title ? ` for ${tidyTitle(d.title).slice(0, 60)}` : "";
    if (d.expires_on) {
      const n = daysTo(d.expires_on, today), m = n < 0 ? "over" : [1, 7, 30].find((x) => n <= x);
      if (m !== undefined) await tell(`expires:${d.id}:${d.expires_on}:${m}`, `${what} ${n < 0 ? "has expired" : n === 0 ? "expires today" : `expires in ${n} day${n === 1 ? "" : "s"}`}`, `${FORM[d.form]}${d.reference ? ` ${d.reference}` : ""}${of}, ${day(d.expires_on)}. Extend it, or ask for it back if it is no longer needed.`, d.tender_id);
    }
    const s = depositState(d, d.over, today), from = d.back_by && d.back_by < today ? d.back_by : d.since && istDate(new Date(d.since));
    const waited = s.ask && from ? daysTo(today, from) : 0;
    if (waited >= 14) await tell(`back:${d.id}:${Math.floor((waited - 14) / 30)}`, `Ask for your ${what} back`, `It has been with the buyer${d.buyer ? `, ${d.buyer},` : ""} ${waited} days longer than needed${of}.`, d.tender_id);
  }
  return log;
}
