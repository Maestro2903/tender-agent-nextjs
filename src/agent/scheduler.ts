/**
 * The schedule. It is checked every 10 minutes from 07:00 to 22:00 IST, and at night by an hourly Vercel
 * cron that wakes the server (see server/index.ts). The run time and reminder times are set on the dashboard
 * (IST), so the team can move them without a deploy. Each slot runs once per day.
 */
import { TenderAgent } from "./director";
import { getDb } from "./db";
import { loadCompany } from "./kb/company";
import { Ledger } from "./ledger";
import { digest, sendMail } from "./mail";
import { notify } from "./notify";
import { orderReminders } from "./orders";
import { watchTenders } from "./watch";
import { missedRun } from "./problems";
import { loadSettings } from "./settings";
import { hmToMinutes, istDate, istParts } from "./time";

export const RUN_CATCH_UP_MIN = 180; // a missed 8:00 still runs if the server wakes before 11:00
const REMINDER_WINDOW_MIN = 120; // the waking cron fires once an hour, at any minute of it

let agent: TenderAgent | null = null;
/** One director for the whole app: one run at a time. */
export const director = (env: Env): TenderAgent => (agent ??= new TenderAgent(env));

/** When the schedule starts the next run, or null when no day is chosen. */
export function nextRunAt(s: { runTime: string; runDays: number[] }, now = new Date()): string | null {
  const at = hmToMinutes(s.runTime);
  if (at === null || !s.runDays.length) return null;
  const p = istParts(now);
  for (let day = p.h * 60 + p.mi < at ? 0 : 1; day <= 7; day++) {
    if (s.runDays.includes((p.dow + day) % 7)) return `${istDate(new Date(now.getTime() + day * 86_400_000))}T${s.runTime}:00+05:30`;
  }
  return null;
}

export async function tick(env: Env, now = new Date(), baseUrl = ""): Promise<string[]> {
  const log: string[] = [];
  const settings = await loadSettings(env);
  const p = istParts(now);
  const minutes = p.h * 60 + p.mi;
  const today = istDate(now);

  const runAt = hmToMinutes(settings.runTime);
  if (runAt !== null && settings.runDays.includes(p.dow) && minutes >= runAt && minutes - runAt < RUN_CATCH_UP_MIN) {
    const slot = `${today}@${settings.runTime}`;
    if (!(await new Ledger(env).slotTaken(slot))) {
      const r = await director(env).startRun("schedule", slot, baseUrl);
      log.push(r.started ? `started scheduled run ${r.runId}` : r.runId ? `a run is already going (${r.runId}); will retry` : `slot ${slot} already ran`);
    }
  }

  if (await missedRun(env, settings, RUN_CATCH_UP_MIN, now)) {
    const told = await notify(env, settings, { key: `missed:${today}`, kind: "alert", title: `The ${settings.runTime} run did not start today`, body: "The server may have been asleep or down at that time. Press Run now to search the portals." }, baseUrl);
    if (told) log.push("the scheduled run was missed");
  }

  const db = await getDb(env);
  for (const hm of settings.reminders) {
    const at = hmToMinutes(hm);
    if (at === null || minutes < at || minutes - at >= REMINDER_WINDOW_MIN) continue;
    const r = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM tenders WHERE duplicate_of IS NULL AND deleted_at IS NULL AND human_decision IS NULL AND reviewed_at IS NULL
         AND decision IN ('shortlist', 'review', 'expiring') AND (bid_end_at IS NULL OR bid_end_at > ?1)`,
      )
      .bind(now.toISOString())
      .first<{ n: number }>();
    const n = r?.n ?? 0;
    if (n > 0) {
      const sent = await notify(env, settings, {
        key: `reminder:${today}@${hm}`,
        kind: "reminder",
        title: `${n} tender${n === 1 ? "" : "s"} waiting for a decision`,
        body: "Shortlisted or under review, and nobody has opened them yet.",
      }, baseUrl);
      if (sent) log.push(`reminder ${hm}: ${n} unreviewed`);
    }
  }

  const digestAt = hmToMinutes(settings.digestTime);
  if (digestAt !== null && minutes >= digestAt && minutes - digestAt < REMINDER_WINDOW_MIN && settings.alertEmails.length) {
    // claimed before it is sent, so two servers never send it twice; given back if it could not go
    const slot = `digest:${today}`;
    const claim = await db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES (?1, ?2)").bind(slot, now.toISOString()).run();
    if (claim.meta.changes) {
      try {
        const m = await digest(env, settings, baseUrl, now);
        if (m) await sendMail(env, settings.alertEmails, m);
        log.push(m ? "morning summary sent" : "morning summary: nothing to say");
        await db.prepare("DELETE FROM meta WHERE key LIKE 'digest:%' AND key < ?1").bind(slot).run();
      } catch (e) {
        await db.prepare("DELETE FROM meta WHERE key = ?1").bind(slot).run();
        log.push(`morning summary failed: ${(e as Error).message}`);
      }
    }
  }

  // Reminders people set themselves. Marked as sent only once the notification exists, so none is lost.
  const mine = await db.prepare("SELECT id, title, tender_id, by FROM reminders WHERE sent_at IS NULL AND at <= ?1 ORDER BY at LIMIT 50").bind(now.toISOString()).all<{ id: string; title: string; tender_id: string | null; by: string }>();
  for (const r of mine.results) {
    await notify(env, settings, { key: `mine:${r.id}`, kind: "reminder", title: r.title, body: `A reminder set by ${r.by}.`, tenderId: r.tender_id ?? undefined, now: true }, baseUrl);
    await db.prepare("UPDATE reminders SET sent_at = ?2 WHERE id = ?1").bind(r.id, now.toISOString()).run();
    log.push(`reminder: ${r.title}`);
  }

  // A free database is deleted by its host on a fixed day: say so 30, 14, 7, 3 and 1 days before.
  const left = env.DATABASE_EXPIRES ? Math.round((Date.parse(env.DATABASE_EXPIRES) - Date.parse(today)) / 86_400_000) : NaN;
  const near = [1, 3, 7, 14, 30].find((d) => left <= d);
  if (near !== undefined && left >= 0) {
    await notify(env, settings, {
      key: `database:${env.DATABASE_EXPIRES}:${near}`, kind: "alert", title: `The database is deleted ${left === 0 ? "today" : `in ${left} day${left === 1 ? "" : "s"}`}`,
      body: "It is on a free plan that ends on a fixed day. Download a backup in Settings, Data, and move to another database before then.",
    }, baseUrl);
  }

  // Licences and certificates: 60, 30 and 7 days before they run out, and once when they have. Once each.
  const company = await loadCompany(env);
  const held = [...(company.bis ?? []).map((b) => ({ name: `${b.standard} licence for ${b.product}`, till: b.valid_till })), ...(company.certifications ?? []).map((c) => ({ name: c.name, till: c.valid_till }))];
  for (const h of held) {
    const days = Math.round((Date.parse(h.till) - Date.parse(istDate(now))) / 86_400_000); // whole days on the calendar
    if (!Number.isFinite(days)) continue;
    const mark = [0, 7, 30, 60].find((d) => (d ? days <= d : days < 0));
    if (mark === undefined) continue;
    const sent = await notify(env, settings, {
      key: `expiry:${h.name}:${h.till}:${mark}`,
      kind: "reminder",
      title: days < 0 ? `${h.name} has expired` : days === 0 ? `${h.name} expires today` : `${h.name} expires in ${days} day${days === 1 ? "" : "s"}`,
      body: "Renew it, then change its date in the company profile. Tenders that need it are held back once it runs out.",
    }, baseUrl);
    if (sent) log.push(`expiry reminder: ${h.name}`);
  }

  log.push(...(await orderReminders(env, settings, baseUrl, now)));

  // Bid deadlines: tenders a person marked Bid, closing within N days. One reminder per tender per day.
  const horizon = new Date(now.getTime() + settings.deadlineReminderDays * 86_400_000).toISOString();
  const due = await db
    .prepare("SELECT tender_id, title, bid_end_at FROM tenders WHERE human_decision = 'bid' AND deleted_at IS NULL AND bid_end_at > ?1 AND bid_end_at <= ?2")
    .bind(now.toISOString(), horizon)
    .all<{ tender_id: string; title: string; bid_end_at: string }>();
  for (const t of due.results) {
    const days = Math.max(0, Math.round((new Date(t.bid_end_at).getTime() - now.getTime()) / 86_400_000));
    const sent = await notify(env, settings, {
      key: `deadline:${t.tender_id}:${today}`,
      kind: "deadline",
      title: `Bid closes ${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}: ${t.title.slice(0, 80)}`,
      tenderId: t.tender_id,
    }, baseUrl);
    if (sent) log.push(`deadline reminder ${t.tender_id}`);
  }
  log.push(...(await watchTenders(env, settings, baseUrl, now)));
  return log;
}
