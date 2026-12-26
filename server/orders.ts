/** After a win: the order, its delivery and payment. And deposits with buyers, won or not. */
import { Hono } from "hono";
import { z } from "zod";
import { differences, type Diff } from "../src/agent/audit";
import { getDb } from "../src/agent/db";
import { parseIstDatetime } from "../src/agent/extract/parsers";
import { listDeposits, listOrders } from "../src/agent/orders";
import { loadSettings } from "../src/agent/settings";
import { TenderStore } from "../src/agent/store";
import { istDate, nowIso } from "../src/agent/time";
import type { Tender } from "../src/agent/types";
import { canWatch, checkTender, lookedMyself, type Watch } from "../src/agent/watch";
import { buyerLine, DOC_LABEL, inr, titleLine } from "../src/lib/format";
import { FORM, KIND, type Order } from "../src/lib/orders";
import type { AfterView, OrdersView, OrderView } from "../src/lib/views";
import { can, env, publicUrl, checked, read, Refused, type App } from "./context";

export const orders = new Hono<App>();
const found = async (id: string): Promise<Tender> => {
  const t = await new TenderStore(env).get(id);
  if (!t) throw new Refused("That tender does not exist", 404);
  return t;
};
const day = z.iso.date("Write the date as 2026-12-31").nullish().transform((v) => v ?? null), text = (n: number) => z.string().trim().max(n).nullish().transform((v) => v ?? "");
const money = z.number({ error: "Write an amount" }).finite().positive("An amount is more than zero").max(1e10, "That amount is too large");

orders.get("/data/orders", async (c) => c.json({
  viewer: !can(c, "orders.edit"), today: istDate(), orders: await listOrders(env), deposits: await listDeposits(env),
  tenders: (await (await getDb(env)).prepare("SELECT tender_id, title, ref_no FROM tenders WHERE human_decision = 'bid' AND deleted_at IS NULL ORDER BY human_at DESC LIMIT 200").all<OrdersView["tenders"][number]>()).results,
} satisfies OrdersView));

orders.get("/data/orders/:id", async (c) => {
  const id = c.req.param("id"), t = await found(id), db = await getDb(env);
  const [all, deposits, bid, lines] = await Promise.all([
    listOrders(env), listDeposits(env), db.prepare("SELECT status, outcome FROM bids WHERE tender_id = ?1 ORDER BY created_at DESC LIMIT 1").bind(id).first<{ status: string; outcome: string | null }>(),
    db.prepare("SELECT at, by, what, diff FROM audit WHERE tender_id = ?1 AND area = 'Orders' ORDER BY id DESC LIMIT 30").bind(id).all<{ at: string; by: string; what: string; diff: string | null }>(),
  ]);
  const order = all.find((o) => o.tender_id === id) ?? null, mine = deposits.filter((d) => d.tender_id === id);
  if (!order && !mine.length && bid?.status !== "submitted") throw new Refused("There is no order here", 404);
  const l = t.listing;
  return c.json({
    viewer: !can(c, "orders.edit"), today: istDate(), order, won: bid?.outcome === "won", deposits: mine, ids: all.map((o) => o.tender_id),
    tender: { id, title: titleLine(l.title) || l.refNo, ref: l.refNo, buyer: buyerLine(l.buyerOrg), dept: [l.buyerDept, l.buyerOffice].filter((x) => x && x !== l.buyerOrg).join(", "), place: t.fields.deliveryLocation || l.location, emd: t.fields.emdAmountInr, docs: t.documents.slice(0, 6).map((d) => ({ id: d.fileId, label: DOC_LABEL[d.kind] ?? "Document" })) },
    items: t.fields.boq.slice(0, 200).map(({ item, description, quantity, unit }) => ({ item, description, quantity, unit })),
    history: lines.results.map((x) => ({ ...x, diff: x.diff ? (JSON.parse(x.diff) as Diff[]) : [] })),
  } satisfies OrderView);
});

const NAMES: Record<string, string> = { order_no: "Order number", ordered_on: "Order date", amount: "Amount", deliver_by: "Deliver by", delivered_on: "Delivered", inspected_on: "Accepted", invoice_no: "Invoice number", invoiced_on: "Invoiced", pay_by: "Payment due", paid_on: "Paid", paid_amount: "Received", contact: "Contact", note: "Note", form: "How", kind: "Kind", reference: "Reference", bank: "Bank", expires_on: "Expires", back_by: "Expected back", returned_on: "Returned", returned_amount: "Returned amount" };
const OrderBody = z.object({ order_no: text(120), ordered_on: day, amount: money.nullish().transform((v) => v ?? null), deliver_by: day, delivered_on: day, inspected_on: day, invoice_no: text(120), invoiced_on: day, pay_by: day, paid_on: day, paid_amount: money.nullish().transform((v) => v ?? null), contact: text(300), note: text(2000) }).partial();
orders.put("/api/tenders/:id/order", async (c) => {
  const id = c.req.param("id"), set = await read(c, OrderBody), db = await getDb(env);
  await found(id);
  const old = await db.prepare("SELECT * FROM orders WHERE tender_id = ?1").bind(id).first<Order>();
  const blank: Order = { tender_id: id, order_no: "", ordered_on: null, amount: null, deliver_by: null, delivered_on: null, inspected_on: null, invoice_no: "", invoiced_on: null, pay_by: null, paid_on: null, paid_amount: null, contact: "", note: "", by: "", updated_at: "" };
  const o = { ...blank, ...old, ...set }, today = istDate();
  for (const [k, what] of [["ordered_on", "order"], ["delivered_on", "delivery"], ["inspected_on", "acceptance"], ["invoiced_on", "invoice"], ["paid_on", "payment"]] as const) if (o[k] && o[k] > today) throw new Refused(`The ${what} date is in the future`);
  if (o.paid_amount !== null && !o.paid_on) throw new Refused("Say on which day the money came");
  if (o.amount !== null && o.paid_amount !== null && o.paid_amount > o.amount * 1.5) throw new Refused("More came in than the order is worth. Check the amounts");
  const now = nowIso();
  await db.prepare(`INSERT INTO orders (tender_id, order_no, ordered_on, amount, deliver_by, delivered_on, inspected_on, invoice_no, invoiced_on, pay_by, paid_on, paid_amount, contact, note, by, created_at, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17) ON CONFLICT (tender_id) DO UPDATE SET order_no = ?2, ordered_on = ?3, amount = ?4, deliver_by = ?5, delivered_on = ?6, inspected_on = ?7, invoice_no = ?8, invoiced_on = ?9, pay_by = ?10, paid_on = ?11, paid_amount = ?12, contact = ?13, note = ?14, by = ?15, updated_at = ?17`)
    .bind(id, o.order_no, o.ordered_on, o.amount, o.deliver_by, o.delivered_on, o.inspected_on, o.invoice_no, o.invoiced_on, o.pay_by, o.paid_on, o.paid_amount, o.contact, o.note, c.get("user"), now, now).run();
  c.set("audit", { area: "Orders", what: old ? "Changed the order" : "Added the order", tenderId: id, diff: differences(old ? Object.fromEntries(Object.keys(set).map((k) => [k, old[k as keyof Order]])) : {}, set, NAMES) });
  return c.json({ ok: true });
});
orders.delete("/api/tenders/:id/order", async (c) => {
  const r = await (await getDb(env)).prepare("DELETE FROM orders WHERE tender_id = ?1").bind(c.req.param("id")).run();
  if (!r.meta.changes) throw new Refused("There is no order here", 404);
  c.set("audit", { area: "Orders", what: "Deleted the order", tenderId: c.req.param("id") });
  return c.json({ ok: true });
});

const DepositBody = z.object({
  tender_id: z.string().max(120).nullish().transform((v) => v || null), kind: z.enum(["emd", "security"], "Choose EMD or performance security"), form: z.enum(["online", "dd", "fdr", "bg"], "Choose how it was given"),
  amount: money, reference: text(120), bank: text(120), paid_on: day, expires_on: day, back_by: day, returned_on: day, returned_amount: z.number().finite().min(0).max(1e10).nullish().transform((v) => v ?? null), note: text(1000),
});
type DepositIn = z.infer<typeof DepositBody>;
const COLS = ["tender_id", "kind", "form", "amount", "reference", "bank", "paid_on", "expires_on", "back_by", "returned_on", "returned_amount", "note"] as const;
const sound = async (d: DepositIn) => {
  if (d.tender_id) await found(d.tender_id);
  if (d.returned_on && d.returned_on > istDate()) throw new Refused("The day it came back is in the future");
  if (d.paid_on && d.expires_on && d.expires_on < d.paid_on) throw new Refused("It expires before it was given. Check the dates");
  if (d.returned_amount !== null && d.returned_amount > d.amount) throw new Refused("More came back than was given. Check the amounts");
  return d;
};
orders.post("/api/deposits", async (c) => {
  const d = await sound(await read(c, DepositBody)), id = crypto.randomUUID();
  await (await getDb(env)).prepare(`INSERT INTO deposits (id, ${COLS.join(", ")}, by, created_at) VALUES (?1, ${COLS.map((_, i) => `?${i + 2}`).join(", ")}, ?14, ?15)`).bind(id, ...COLS.map((k) => d[k]), c.get("user"), nowIso()).run();
  c.set("audit", { area: "Orders", what: `Added ${KIND[d.kind]} of ${inr(d.amount)}, ${FORM[d.form].toLowerCase()}`, tenderId: d.tender_id ?? undefined });
  return c.json({ id });
});
orders.patch("/api/deposits/:id", async (c) => {
  const db = await getDb(env), id = c.req.param("id"), old = await db.prepare("SELECT * FROM deposits WHERE id = ?1 AND deleted_at IS NULL").bind(id).first<DepositIn>();
  if (!old) throw new Refused("That deposit does not exist", 404);
  const set = await read(c, z.record(z.string(), z.unknown())), d = await sound(checked(DepositBody, { ...old, ...set }));
  await db.prepare(`UPDATE deposits SET ${COLS.map((k, i) => `${k} = ?${i + 2}`).join(", ")} WHERE id = ?1`).bind(id, ...COLS.map((k) => d[k])).run();
  c.set("audit", { area: "Orders", what: d.returned_on && !old.returned_on ? `${KIND[d.kind]} of ${inr(d.amount)} came back` : `Changed ${KIND[d.kind]} of ${inr(d.amount)}`, tenderId: d.tender_id ?? undefined, diff: differences(Object.fromEntries(COLS.map((k) => [k, old[k]])), d, NAMES) });
  return c.json({ ok: true });
});

/** The order, deposits and last check of one tender, for its page. */
export async function afterView(t: Tender, perms: string[]): Promise<AfterView> {
  const db = await getDb(env), see = perms.includes("orders.see");
  const [settings, watch, order, deposits] = await Promise.all([
    loadSettings(env), db.prepare("SELECT tender_id, checked_at, by, result, next_at FROM watches WHERE tender_id = ?1").bind(t.tenderId).first<Omit<Watch, "seen">>(),
    see ? db.prepare("SELECT * FROM orders WHERE tender_id = ?1").bind(t.tenderId).first<Order>() : null, see ? listDeposits(env) : [],
  ]);
  return { today: istDate(), automatic: canWatch(t, settings), watch, order, deposits: deposits.filter((d) => d.tender_id === t.tenderId), seen: see };
}

/** Ask the portal now. */
orders.post("/api/tenders/:id/check", async (c) => {
  const t = await found(c.req.param("id")), settings = await loadSettings(env);
  if (!canWatch(t, settings)) throw new Refused("The agent cannot check this one by itself. Open the tender there and look yourself");
  const r = await checkTender(env, settings, t, { mine: true, baseUrl: publicUrl });
  if (r.error) throw new Refused(`The portal did not answer: ${r.error}`);
  return c.json({ changes: r.changes });
});
/** A person looked on the portal themselves. */
orders.post("/api/tenders/:id/checked", async (c) => {
  const b = await read(c, z.object({ changed: z.boolean(), closes: z.string().max(40).nullish(), what: z.string().trim().max(500).nullish() })), t = await found(c.req.param("id"));
  const closes = b.closes ? parseIstDatetime(b.closes.replace("T", " ")) : null;
  if (b.closes && !closes) throw new Refused("That closing date is not valid");
  if (b.changed && !b.what && (!closes || closes === (t.fields.bidEndAt ?? t.listing.bidEndAt))) throw new Refused("Say what changed: a new closing date, or a few words");
  await lookedMyself(env, t, c.get("user"), b.changed ? { closes, what: b.what ?? "" } : null);
  c.set("audit", { area: "Tenders", what: b.changed ? "Wrote down a change by the buyer" : "Checked the portal: nothing changed", tenderId: t.tenderId, diff: b.changed ? [...(closes ? [{ k: "Closes", from: t.fields.bidEndAt ?? t.listing.bidEndAt ?? "empty", to: closes }] : []), ...(b.what ? [{ k: "What", from: "", to: b.what }] : [])] : undefined });
  return c.json({ ok: true });
});
