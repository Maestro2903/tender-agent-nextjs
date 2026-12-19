/**
 * The schedule. A Worker cron fires every 5 minutes; this checks the run time and reminder times set on
 * the dashboard (IST), so the team can move them without a deploy. Each slot runs once per day.
 */
import { exports } from "cloudflare:workers";
import type { TenderAgent } from "./director";
import { getDb } from "./db";
import { Ledger } from "./ledger";
import { notify } from "./notify";
import { loadSettings } from "./settings";
import { hmToMinutes, istDate, istParts } from "./time";

const RUN_CATCH_UP_MIN = 180; // a missed 8:00 still runs if the Worker comes back before 11:00
const REMINDER_WINDOW_MIN = 60;

export function agentStub() {
  // One director for the whole app: one run at a time.
  return (exports as unknown as { TenderAgent: DurableObjectNamespace<TenderAgent> }).TenderAgent.getByName("agent");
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
      const r = await agentStub().startRun("schedule", slot, baseUrl);
      log.push(r.started ? `started scheduled run ${r.runId}` : r.runId ? `a run is already going (${r.runId}); will retry` : `slot ${slot} already ran`);
    }
  }

  const db = await getDb(env);
  for (const hm of settings.reminders) {
    const at = hmToMinutes(hm);
    if (at === null || minutes < at || minutes - at >= REMINDER_WINDOW_MIN) continue;
    const r = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM tenders WHERE duplicate_of IS NULL AND human_decision IS NULL AND reviewed_at IS NULL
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

  // Bid deadlines: tenders a person marked Bid, closing within N days. One reminder per tender per day.
  const horizon = new Date(now.getTime() + settings.deadlineReminderDays * 86_400_000).toISOString();
  const due = await db
    .prepare("SELECT tender_id, title, bid_end_at FROM tenders WHERE human_decision = 'bid' AND bid_end_at > ?1 AND bid_end_at <= ?2")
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
  return log;
}
