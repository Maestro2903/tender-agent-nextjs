/** The team's own data, going out: a backup of everything, and deadlines for a calendar app. */
import { Readable } from "node:stream";
import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { backup } from "../src/agent/backup";
import { getDb } from "../src/agent/db";
import { sendMail } from "../src/agent/mail";
import { loadSettings, saveSettings } from "../src/agent/settings";
import { istDate, nowIso } from "../src/agent/time";
import { sameSecret } from "../src/lib/auth";
import { fmtIst, tidyTitle } from "../src/lib/format";
import { calendar, type CalEvent } from "../src/lib/ics";
import type { DataView } from "../src/lib/views";
import { calendarItems } from "./calendar";
import { env, publicUrl, Refused, type App } from "./context";

export const data = new Hono<App>();

// ------------------------------------------------------------------ backup

export async function dataView(): Promise<DataView> {
  const db = await getDb(env);
  const [size, last] = await Promise.all([
    db.prepare("SELECT pg_database_size(current_database()) AS bytes, (SELECT COUNT(*) FROM tenders WHERE deleted_at IS NULL) AS tenders, (SELECT COUNT(*) FROM files) AS files").first<{ bytes: number; tenders: number; files: number }>(),
    db.prepare("SELECT value FROM meta WHERE key = 'last_backup'").first<{ value: string }>(),
  ]);
  const expires = /^\d{4}-\d{2}-\d{2}$/.test(env.DATABASE_EXPIRES ?? "") ? env.DATABASE_EXPIRES! : null;
  return { bytes: size?.bytes ?? 0, tenders: size?.tenders ?? 0, files: size?.files ?? 0, lastBackup: last ? (JSON.parse(last.value) as DataView["lastBackup"]) : null, expires };
}

data.get("/api/backup", async (c) => {
  const db = await getDb(env);
  const by = c.get("user");
  const file = backup(db);
  let bytes = 0;
  file.on("data", (b: Buffer) => (bytes += b.length));
  file.on("end", () => void db.prepare("INSERT INTO meta (key, value) VALUES ('last_backup', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(JSON.stringify({ at: nowIso(), by, bytes })).run().catch(() => undefined));
  file.on("error", (e) => console.error("backup failed", e));
  return c.body(Readable.toWeb(file) as ReadableStream, 200, { "content-type": "application/gzip", "content-disposition": `attachment; filename="tender-desk-${istDate(new Date())}.backup.gz"`, "x-accel-buffering": "no" });
});

// ------------------------------------------------------------------ email

data.post("/api/mail/test", async (c) => {
  const settings = await loadSettings(env);
  await sendMail(env, settings.alertEmails, {
    subject: "Tender desk can reach you here", intro: "This is a test. Bid deadlines and anything that needs a person will come to this address.",
    sections: [], button: { label: "Open Tender desk", href: publicUrl }, settingsUrl: `${publicUrl}/settings/alerts`,
  }).catch((e: Error) => { throw new Refused(e.message); });
  return c.json({ ok: true, to: settings.alertEmails });
});

// ------------------------------------------------------------------ calendar

/** A new private address, or none. Making a new one stops the old one working. */
data.post("/api/calendar", async (c) => {
  const { on } = z.object({ on: z.boolean() }).catch({ on: true }).parse(await c.req.json().catch(() => ({})));
  const settings = await loadSettings(env);
  const calendarKey = on ? randomBytes(24).toString("base64url") : "";
  await saveSettings(env, { ...settings, calendarKey });
  return c.json({ url: on ? `${publicUrl}/api/calendar/${calendarKey}.ics` : null });
});

type Row = { tender_id: string; ref_no: string; title: string; buyer_org: string; location: string; bid_end_at: string; human_decision: string | null };
const halfHourTo = (iso: string) => new Date(Date.parse(iso) - 30 * 60_000).toISOString(); // the half hour that ends at the deadline
const event = (t: Row): CalEvent => ({
  uid: `closes-${t.tender_id}`, start: halfHourTo(t.bid_end_at),
  title: `${t.human_decision === "bid" ? "Bid closes" : "Tender closes"}: ${tidyTitle(t.title).slice(0, 90)}`,
  text: `${t.ref_no}\n${t.buyer_org}\nCloses ${fmtIst(t.bid_end_at)}\n${publicUrl}/tenders/${encodeURIComponent(t.tender_id)}`,
  url: `${publicUrl}/tenders/${encodeURIComponent(t.tender_id)}`, place: t.location, alarms: [24, 3],
});
const COLUMNS = "tender_id, ref_no, title, buyer_org, location, bid_end_at, human_decision";
const ICS = { "content-type": "text/calendar; charset=utf-8" };

/** The feed: your bids' closing, opening and meetings, reminders, and licences that run out. Its address is the key. */
data.get("/api/calendar/:file", async (c) => {
  const key = c.req.param("file").replace(/\.ics$/, "");
  const settings = await loadSettings(env);
  if (!settings.calendarKey || !sameSecret(key, settings.calendarKey)) return c.json({ error: "Not found" }, 404);
  const day = (n: number) => istDate(new Date(Date.now() + n * 86_400_000));
  const items = (await calendarItems(day(-30), day(730))).filter((i) => i.bid || i.kind === "reminder" || ["renew", "deliver", "pay", "deposit"].includes(i.kind));
  const SAY = { closes: "Bid closes: ", opens: "Bids open: ", prebid: "Pre-bid meeting: ", renew: "", reminder: "", deliver: "Deliver: ", pay: "Payment due: ", deposit: "" };
  return c.body(calendar("Tender desk", items.map((i): CalEvent => ({
    uid: i.id.replace(/[^\w-]+/g, "-"), start: i.kind === "closes" ? halfHourTo(i.at) : i.at, title: `${SAY[i.kind]}${i.title.slice(0, 90)}`,
    text: [i.ref, i.buyer, i.href && `${publicUrl}${i.href}`].filter(Boolean).join("\n") || undefined, url: i.href && `${publicUrl}${i.href}`,
    alarms: i.kind === "closes" ? [24, 3] : i.kind === "renew" || i.kind === "deposit" ? [24 * 30, 24 * 7] : [1],
  }))), 200, ICS);
});

/** One tender's deadline, to add by hand. */
data.get("/api/tenders/:id/calendar.ics", async (c) => {
  const t = await (await getDb(env)).prepare(`SELECT ${COLUMNS} FROM tenders WHERE tender_id = ?1`).bind(c.req.param("id")).first<Row>();
  if (!t?.bid_end_at) return c.json({ error: "This tender has no closing date" }, 404);
  return c.body(calendar("Tender desk", [event(t)]), 200, { ...ICS, "content-disposition": `attachment; filename="${t.ref_no.replace(/[^\w-]+/g, "-") || "tender"}.ics"` });
});
