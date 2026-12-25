/** What happens on which day: tenders closing and opening, meetings, licences running out, and people's own reminders. */
import { Hono } from "hono";
import { z } from "zod";
import { getDb } from "../src/agent/db";
import { loadCompany } from "../src/agent/kb/company";
import { istDate, nowIso } from "../src/agent/time";
import { listDeposits, listOrders } from "../src/agent/orders";
import { inr, tidyTitle } from "../src/lib/format";
import { KIND, orderHref, orderState } from "../src/lib/orders";
import type { CalendarItem, CalendarView } from "../src/lib/views";
import { can, env, Refused, type App } from "./context";

/** Rejected tenders and the ones someone said no to would only bury the rest. */
const RELEVANT = "duplicate_of IS NULL AND deleted_at IS NULL AND COALESCE(human_decision, '') != 'no_bid' AND (human_decision IS NOT NULL OR decision IN ('shortlist', 'review', 'expiring', 'spot_check'))";
type Row = { tender_id: string; title: string; ref_no: string; buyer_org: string; score: number | null; human_decision: string | null; bid_end_at: string | null; opens: string | null; prebid: string | null };

/** `from` and `to` are days in India, both included. */
export async function calendarItems(from: string, to: string): Promise<CalendarItem[]> {
  const db = await getDb(env);
  const [tenders, mine, company] = await Promise.all([
    db.prepare(`SELECT tender_id, title, ref_no, buyer_org, score, human_decision, bid_end_at, data::json->'fields'->>'bidOpenAt' AS opens, data::json->'fields'->>'prebidAt' AS prebid FROM tenders WHERE ${RELEVANT}`).all<Row>(),
    db.prepare("SELECT r.id, r.title, r.at, r.by, r.tender_id, t.ref_no FROM reminders r LEFT JOIN tenders t ON t.tender_id = r.tender_id").all<{ id: string; title: string; at: string; by: string; tender_id: string | null; ref_no: string | null }>(),
    loadCompany(env),
  ]);
  const out: CalendarItem[] = [];
  const add = (i: Omit<CalendarItem, "day">) => {
    const at = Date.parse(i.at);
    if (!Number.isFinite(at)) return;
    const day = i.at.length === 10 ? i.at : istDate(new Date(at));
    if (day >= from && day <= to) out.push({ ...i, day });
  };
  for (const t of tenders.results) {
    const about = { title: tidyTitle(t.title) || t.ref_no, ref: t.ref_no, buyer: t.buyer_org, score: t.score, bid: t.human_decision === "bid", href: `/tenders/${encodeURIComponent(t.tender_id)}` };
    if (t.bid_end_at) add({ ...about, id: `closes:${t.tender_id}`, kind: "closes", at: t.bid_end_at });
    if (t.opens) add({ ...about, id: `opens:${t.tender_id}`, kind: "opens", at: t.opens });
    if (t.prebid) add({ ...about, id: `prebid:${t.tender_id}`, kind: "prebid", at: t.prebid });
  }
  for (const [list, anchor] of [[(company.bis ?? []).map((b) => ({ name: `${b.standard}, ${b.product}`, till: b.valid_till })), "licences"], [(company.certifications ?? []).map((x) => ({ name: x.name, till: x.valid_till })), "certs"]] as const) {
    for (const x of list) if (/^\d{4}-\d{2}-\d{2}$/.test(x.till ?? "")) add({ id: `renew:${x.name}`, kind: "renew", at: x.till, title: `${x.name} expires`, href: `/company#${anchor}` });
  }
  for (const o of await listOrders(env)) {
    const s = orderState(o, istDate());
    if (s.due) add({ id: `order:${o.tender_id}`, kind: o.delivered_on ? "pay" : "deliver", at: s.due, title: tidyTitle(o.title), ref: o.ref_no, buyer: o.buyer, href: orderHref(o.tender_id) });
  }
  for (const d of await listDeposits(env)) if (d.expires_on && !d.returned_on) add({ id: `deposit:${d.id}`, kind: "deposit", at: d.expires_on, title: `${KIND[d.kind]} of ${inr(d.amount)} expires`, buyer: d.buyer ?? undefined, ref: d.ref_no ?? undefined, href: d.tender_id ? orderHref(d.tender_id) : "/orders?tab=deposits" });
  for (const r of mine.results) add({ id: `reminder:${r.id}`, kind: "reminder", at: r.at, title: r.title, by: r.by, ref: r.ref_no ?? undefined, href: r.tender_id ? `/tenders/${encodeURIComponent(r.tender_id)}` : undefined });
  if (/^\d{4}-\d{2}-\d{2}$/.test(env.DATABASE_EXPIRES ?? "")) add({ id: "database", kind: "renew", at: env.DATABASE_EXPIRES!, title: "The free database is deleted", href: "/settings/data" });
  return out.sort((a, b) => a.day.localeCompare(b.day) || Date.parse(a.at) - Date.parse(b.at) || (b.score ?? -1) - (a.score ?? -1));
}

/** What of it a person with these permissions may see. */
export const seenBy = (perms: string[], list: CalendarItem[]) => list.filter((i) => (!i.id.startsWith("renew:") || perms.includes("company.see")) && (!["deliver", "pay", "deposit"].includes(i.kind) || perms.includes("orders.see")));

export const calendarRoutes = new Hono<App>();
const DAY = /^\d{4}-\d{2}-\d{2}$/;

calendarRoutes.get("/data/calendar", async (c) => {
  const from = c.req.query("from") ?? "", to = c.req.query("to") ?? "";
  if (!DAY.test(from) || !DAY.test(to) || from > to || Date.parse(to) - Date.parse(from) > 400 * 86_400_000) throw new Refused("Give the first and last day");
  const today = istDate();
  const mine = (list: CalendarItem[]) => seenBy(c.get("perms"), list);
  const [items, ahead] = (await Promise.all([calendarItems(from, to), calendarItems(today, istDate(new Date(Date.now() + 120 * 86_400_000)))])).map(mine);
  return c.json({ viewer: !can(c, "tenders.edit"), today, items, next: ahead.filter((i) => Date.parse(i.at) > Date.now() || i.at.length === 10).slice(0, 6) } satisfies CalendarView);
});

const Reminder = z.object({ title: z.string({ error: "Say what to remind you of" }).trim().min(1, "Say what to remind you of").max(200), at: z.iso.datetime({ offset: true, error: "Choose a day and a time" }), tenderId: z.string().max(120).nullish() });

calendarRoutes.post("/api/reminders", async (c) => {
  const r = Reminder.safeParse(await c.req.json().catch(() => null));
  if (!r.success) throw new Refused(r.error.issues[0]?.message ?? "Fill in the reminder");
  if (Date.parse(r.data.at) < Date.now()) throw new Refused("That time has already passed");
  const db = await getDb(env);
  if (r.data.tenderId && !(await db.prepare("SELECT 1 FROM tenders WHERE tender_id = ?1").bind(r.data.tenderId).first())) throw new Refused("That tender does not exist", 404);
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO reminders (id, title, at, tender_id, by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(id, r.data.title, new Date(r.data.at).toISOString(), r.data.tenderId ?? null, c.get("user"), nowIso()).run();
  return c.json({ id });
});
calendarRoutes.delete("/api/reminders/:id", async (c) => {
  const r = await (await getDb(env)).prepare("DELETE FROM reminders WHERE id = ?1").bind(c.req.param("id")).run();
  return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "That reminder is already gone" }, 404);
});
