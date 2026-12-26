/**
 * Between the morning runs: a quick look at the newest tenders of CPPP and the state portals. They show only
 * their 10 newest without a CAPTCHA, so looking more often finds more. A look that finds nothing new leaves no
 * run behind; one that does starts a run for just those tenders.
 */
import { collectGepnicFeed } from "./collect/gepnic-feed";
import { getDb } from "./db";
import type { Settings } from "./settings";
import { TenderStore } from "./store";
import { hmToMinutes, istDate, istParts, nowIso } from "./time";

export const LAST_CHECK_MIN = 21 * 60; // none after 21:00
const REQUESTS = 12; // for one portal, one look: the list, and the tenders in it that match

type When = Pick<Settings, "runTime" | "runDays" | "checkEveryHours">;
export interface DayCheck { at: string; seen: number; found: number; failed: string[] }

/** The look that is due now, or null. A look missed while the server slept is made up for until the next one. */
export function checkSlot(s: When, now: Date): string | null {
  const p = istParts(now), start = hmToMinutes(s.runTime), every = s.checkEveryHours * 60, minutes = p.h * 60 + p.mi;
  if (!every || start === null || !s.runDays.includes(p.dow) || minutes < start + every) return null;
  const at = Math.min(start + Math.floor((minutes - start) / every) * every, start + Math.floor((LAST_CHECK_MIN - start) / every) * every);
  if (at <= start || minutes - at >= every) return null;
  return `${istDate(now)}@check-${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
}

export async function lastCheck(env: Env): Promise<DayCheck | null> {
  const r = await (await getDb(env)).prepare("SELECT value FROM meta WHERE key = 'last_check'").first<{ value: string }>();
  return r ? (JSON.parse(r.value) as DayCheck) : null;
}

export async function checkPortals(env: Env, settings: Settings, start: (slot: string, ids: string[]) => Promise<unknown>, now = new Date()): Promise<string[]> {
  const slot = checkSlot(settings, now);
  if (!slot) return [];
  const db = await getDb(env);
  if (await db.prepare(`SELECT 1 AS x FROM runs WHERE status = 'running' AND data NOT LIKE '%"pause":"paused"%' LIMIT 1`).first()) return []; // it is using the portals; the next pass looks
  const claim = await db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES (?1, ?2)").bind(`check:${slot}`, nowIso()).run();
  if (!claim.meta.changes) return [];
  const store = new TenderStore(env), portals = settings.portals.filter((p) => p.enabled && p.kind === "browser");
  const looks = await Promise.all(portals.map(async (p) => {
    const r = await collectGepnicFeed(env, p, p.keywords.length ? p.keywords : settings.keywords, { remaining: Math.min(REQUESTS, p.maxRequests) });
    return { p, r, ids: Object.keys((await store.takeIn(r.listings))) };
  }));
  const ids = looks.flatMap((l) => l.ids), bad = looks.filter((l) => l.r.status !== "ok" && l.r.status !== "empty");
  if (ids.length) await start(slot, ids);
  const summary: DayCheck = { at: nowIso(), seen: looks.reduce((n, l) => n + l.r.seen, 0), found: ids.length, failed: bad.map((l) => l.p.label) };
  await db.batch([
    db.prepare("INSERT INTO meta (key, value) VALUES ('last_check', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1").bind(JSON.stringify(summary)),
    db.prepare("DELETE FROM meta WHERE key LIKE 'check:%' AND key < ?1").bind(`check:${istDate(now)}`),
  ]);
  // a portal that is down is reported by the morning run; saying it every two hours would only be noise
  return [`daytime check: ${summary.seen} newest tenders read, ${ids.length} new or changed${bad.length ? `, no answer from ${summary.failed.join(", ")}` : ""}`];
}
