/**
 * What went wrong, kept where the team can see it (Settings, Health). The same fault is one row with a count,
 * so a loop cannot fill the table, and people are told once: when it is new, or back after being marked fixed.
 */
import { createHash } from "node:crypto";
import { getDb } from "./db";
import { notify } from "./notify";
import { loadSettings } from "./settings";
import { istDate, istParts, hmToMinutes, nowIso } from "./time";

export interface Problem { id: string; source: "server" | "browser" | "schedule"; place: string; message: string; detail: string; times: number; first_at: string; last_at: string; fixed_at: string | null; fixed_by: string | null }
export interface Check { id: string; label: string; ok: boolean; word?: string; text: string; href?: string }

const HIDE: [RegExp, string][] = [
  [/\b(postgres(?:ql)?|https?):\/\/[^\s:/@]+:[^\s@]+@/gi, "$1://…@"], // an address with a password in it
  [/\b(sk-|sk_|bb_|xox[a-z]-|AIza|Bearer\s+)[\w.-]{8,}/gi, "$1…"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "…@…"],
  [/\?[^\s"')]*/g, "?…"],
];
/** An error's words can hold a key, an address or a person's email; none of that is kept. */
export const clean = (s: string, max: number) => HIDE.reduce((t, [re, to]) => t.replace(re, to), s).slice(0, max);
/** The same fault, whatever tender or number it happened on. */
export const fingerprint = (source: string, place: string, message: string) =>
  createHash("sha256").update([source, place, message].join("|").replace(/[0-9a-f]{8}-[0-9a-f-]{27}|\d+/gi, "#")).digest("hex").slice(0, 24);

export async function report(env: Env, p: { source: Problem["source"]; place: string; error: unknown }, baseUrl?: string): Promise<void> {
  try {
    const e = p.error instanceof Error ? p.error : new Error(String(p.error));
    const place = clean(p.place, 160), message = clean(e.message || e.name, 400), detail = clean(e.stack ?? "", 3000), id = fingerprint(p.source, place, message), now = nowIso();
    const db = await getDb(env);
    const old = await db.prepare("SELECT fixed_at FROM problems WHERE id = ?1").bind(id).first<{ fixed_at: string | null }>();
    await db.prepare("INSERT INTO problems (id, source, place, message, detail, times, first_at, last_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?6) ON CONFLICT (id) DO UPDATE SET times = problems.times + 1, last_at = ?6, detail = ?5, fixed_at = NULL, fixed_by = NULL").bind(id, p.source, place, message, detail, now).run();
    await db.prepare("DELETE FROM problems WHERE id IN (SELECT id FROM problems ORDER BY last_at DESC OFFSET 500)").run();
    if (old && !old.fixed_at) return;
    const settings = await loadSettings(env);
    await notify(env, settings, { key: `problem:${id}:${istDate(new Date())}`, kind: "alert", title: old ? "A problem is back" : "Something went wrong in the app", body: `${place}: ${message}`.slice(0, 300) }, baseUrl);
  } catch (err) {
    console.error("could not keep a problem", err); // the database itself may be what failed
  }
}

/** Whether today's scheduled run has gone missing: its time and the hours it may still catch up in are past. */
export async function missedRun(env: Env, s: { runTime: string; runDays: number[] }, catchUpMin: number, now = new Date()): Promise<boolean> {
  const at = hmToMinutes(s.runTime), p = istParts(now);
  if (at === null || !s.runDays.includes(p.dow) || p.h * 60 + p.mi < at + catchUpMin) return false;
  const today = istDate(now), since = new Date(`${today}T00:00:00+05:30`).toISOString();
  return !(await (await getDb(env)).prepare("SELECT 1 AS x FROM runs WHERE trigger != 'check' AND (slot LIKE ?1 OR started_at >= ?2) LIMIT 1").bind(`${today}@%`, since).first());
}
