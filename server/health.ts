/** Is everything working? For the outside check (.github/workflows/monitor.yml) and for Settings, Health. */
import { Hono } from "hono";
import { z } from "zod";
import { getDb } from "../src/agent/db";
import { missedRun, report, type Check, type Problem } from "../src/agent/problems";
import { RUN_CATCH_UP_MIN } from "../src/agent/scheduler";
import { loadSettings } from "../src/agent/settings";
import { nowIso } from "../src/agent/time";
import { fmtIst } from "../src/lib/format";
import { alertsCheck } from "../src/lib/alerts-check";
import type { HealthView } from "../src/lib/views";
import { can, env, publicUrl, Refused, type App } from "./context";
import { dataView } from "./data";

export const health = new Hono<App>();

let last: { at: number; ok: boolean; database: boolean; schedule: boolean } | null = null;
/** Open to anyone, so it says only working or not, and asks the database at most once a minute. */
health.get("/health/deep", async (c) => {
  if (!last || Date.now() - last.at > 60_000) {
    const asked = loadSettings(env).then((s) => missedRun(env, s, RUN_CATCH_UP_MIN)).then((m) => !m).catch(() => null);
    const schedule = await Promise.race([asked, new Promise<null>((r) => setTimeout(r, 15_000, null))]); // a database that hangs is down too
    last = { at: Date.now(), database: schedule !== null, schedule: schedule !== false, ok: schedule === true };
  }
  const { at: _, ...body } = last;
  return c.json(body, body.ok ? 200 : 503);
});

health.get("/data/health", async (c) => {
  const db = await getDb(env);
  const [s, data, run, problems, phones] = await Promise.all([
    loadSettings(env), dataView(),
    db.prepare("SELECT status, started_at FROM runs WHERE trigger = 'schedule' ORDER BY started_at DESC LIMIT 1").first<{ status: string; started_at: string }>(),
    db.prepare("SELECT * FROM problems ORDER BY fixed_at IS NOT NULL, last_at DESC LIMIT 100").all<Problem>(),
    db.prepare("SELECT COUNT(*) AS n FROM push_devices").first<{ n: number }>(),
  ]);
  const missed = await missedRun(env, s, RUN_CATCH_UP_MIN), days = (iso: string) => Math.round((Date.parse(iso) - Date.now()) / 86_400_000), devices = phones?.n ?? 0;
  const ways = [s.alertEmails.length && "email", s.notifyWebhook && "Slack", devices && `${devices} phone${devices === 1 ? "" : "s"} or computer${devices === 1 ? "" : "s"}`].filter((x) => typeof x === "string" && x !== "") as string[];
  const old = data.lastBackup ? -days(data.lastBackup.at) : null, left = data.expires ? days(data.expires) : null;
  const checks: Check[] = [
    { id: "schedule", label: "Scheduled run", word: missed || run ? undefined : s.runDays.length ? "Waiting" : "Off", ok: !missed && run?.status !== "failed", text: missed ? `Today's ${s.runTime} run did not start` : !s.runDays.length ? "Switched off: no days are chosen" : run ? `${run.status === "failed" ? "The last one failed" : "Last one started"}, ${fmtIst(run.started_at)}` : `None yet. It starts by itself at ${s.runTime}`, href: "/settings/schedule" },
    { id: "alerts", label: "Alerts", ...alertsCheck(ways) },
    { id: "backup", label: "Backup", ok: old !== null && old <= 7, text: old === null ? "None taken yet" : old <= 0 ? "Taken today" : `Taken ${old} day${old === 1 ? "" : "s"} ago`, href: "/settings/data" },
    ...(left !== null ? [{ id: "database", label: "Free database", ok: left > 14, text: left < 0 ? "Past its last day" : `Deleted in ${left} days, on ${fmtIst(data.expires!, { time: false })}`, href: "/settings/data" }] : []),
  ];
  return c.json({ checks, problems: problems.results, mayFix: can(c, "settings.edit"), ways } satisfies HealthView);
});

health.post("/api/problems/fixed", async (c) => {
  const { ids } = z.object({ ids: z.array(z.string().max(40)).min(1).max(100) }).catch(() => { throw new Refused("Choose a problem"); }).parse(await c.req.json().catch(() => ({})));
  await (await getDb(env)).prepare("UPDATE problems SET fixed_at = ?2, fixed_by = ?3 WHERE id = ANY(string_to_array(?1, ',')) AND fixed_at IS NULL").bind(ids.join(","), nowIso(), c.get("user")).run();
  return c.json({ ok: true });
});

/** A page that broke in someone's browser. A few a minute from each person is plenty to know. */
const sent = new Map<string, number[]>();
health.post("/api/problems", async (c) => {
  const b = z.object({ message: z.string().min(1).max(1000), stack: z.string().max(6000).default(""), page: z.string().max(300).default("") }).safeParse(await c.req.json().catch(() => ({})));
  if (!b.success) throw new Refused("Nothing to report");
  const who = c.get("user"), now = Date.now(), recent = (sent.get(who) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 5) return c.json({ ok: true });
  sent.set(who, [...recent, now]);
  const page = b.data.page.split(/[?#]/)[0].replace(/^\/(tenders|runs|products)\/[^/]+/, "/$1/…");
  await report(env, { source: "browser", place: `Page ${page || "unknown"}`, error: Object.assign(new Error(b.data.message), { stack: b.data.stack }) }, publicUrl);
  return c.json({ ok: true });
});
