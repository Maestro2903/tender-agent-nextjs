/** Runs and their event log: what the agent did, step by step, so the team can see it. */
import { withSpent } from "./now";
import { getDb } from "./db";
import { istDate, nowIso } from "./time";
import type { EventLevel, PortalResult, RunEvent, RunSummary, RunTrigger } from "./types";

export function newRun(runId: string, trigger: RunTrigger, slot: string | null): RunSummary {
  return {
    runId,
    runDate: istDate(),
    slot,
    trigger,
    status: "running",
    portals: [],
    tendersNew: 0,
    tendersUpdated: 0,
    processed: 0,
    shortlisted: 0,
    review: 0,
    escalated: 0,
    costUsd: 0,
    alerts: [],
    startedAt: nowIso(),
    finishedAt: null,
    stage: "starting",
    progress: { done: 0, total: 0 },
  };
}

export class Ledger {
  constructor(private env: Env) {}

  private db() {
    return getDb(this.env);
  }

  async createRun(run: RunSummary): Promise<boolean> {
    const db = await this.db();
    const r = await db
      .prepare("INSERT OR IGNORE INTO runs (run_id, run_date, slot, trigger, status, data, started_at, cost_usd) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0)")
      .bind(run.runId, run.runDate, run.slot, run.trigger, run.status, JSON.stringify(run), new Date().toISOString())
      .run();
    return (r.meta.changes ?? 0) > 0;
  }

  async getRun(runId: string): Promise<RunSummary | null> {
    const db = await this.db();
    const row = await db.prepare("SELECT data FROM runs WHERE run_id = ?1").bind(runId).first<{ data: string }>();
    return row ? withSpent(JSON.parse(row.data) as RunSummary) : null;
  }

  async saveRun(run: RunSummary): Promise<void> {
    const db = await this.db();
    await db
      .prepare("UPDATE runs SET status = ?2, data = ?3, finished_at = ?4, cost_usd = ?5 WHERE run_id = ?1")
      .bind(run.runId, run.status, JSON.stringify(run), run.finishedAt ? new Date(run.finishedAt).toISOString() : null, run.costUsd)
      .run();
  }

  async update(runId: string, patch: (r: RunSummary) => void): Promise<RunSummary | null> {
    const run = await this.getRun(runId);
    if (!run) return null;
    patch(run);
    await this.saveRun(run);
    return run;
  }

  async event(runId: string, stage: string, message: string, opts: { level?: EventLevel; portal?: string; tenderId?: string } = {}): Promise<void> {
    const db = await this.db();
    await db
      .prepare("INSERT INTO run_events (run_id, ts, level, stage, portal, tender_id, message) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
      .bind(runId, nowIso(), opts.level ?? "info", stage, opts.portal ?? null, opts.tenderId ?? null, message.slice(0, 2000))
      .run();
  }

  async events(runId: string, after = 0, limit = 500): Promise<RunEvent[]> {
    const db = await this.db();
    const r = await db
      .prepare("SELECT n, run_id, ts, level, stage, portal, tender_id, message FROM run_events WHERE run_id = ?1 AND n > ?2 ORDER BY n LIMIT ?3")
      .bind(runId, after, limit)
      .all<{ n: number; run_id: string; ts: string; level: EventLevel; stage: string; portal: string | null; tender_id: string | null; message: string }>();
    return r.results.map((e) => ({ n: e.n, runId: e.run_id, ts: e.ts, level: e.level, stage: e.stage, portal: e.portal, tenderId: e.tender_id, message: e.message }));
  }

  async countEvents(runId: string, stage: string, like: string): Promise<number> {
    const db = await this.db();
    const r = await db
      .prepare("SELECT COUNT(*) AS n FROM run_events WHERE run_id = ?1 AND stage = ?2 AND message LIKE ?3")
      .bind(runId, stage, like)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }

  async lastGoodRunStart(): Promise<Date | null> {
    const db = await this.db();
    const r = await db
      .prepare("SELECT started_at FROM runs WHERE status IN ('done', 'partial') AND trigger != 'check' ORDER BY started_at DESC LIMIT 1")
      .first<{ started_at: string }>();
    return r ? new Date(r.started_at) : null;
  }

  /** "seen" counts for one portal over its last finished runs (for the run-health check). */
  async portalHistory(portal: string, n = 7): Promise<number[]> {
    const db = await this.db();
    const r = await db
      .prepare("SELECT data FROM runs WHERE status IN ('done', 'partial') AND trigger != 'check' ORDER BY started_at DESC LIMIT ?1")
      .bind(n)
      .all<{ data: string }>();
    return r.results
      .map((row) => (JSON.parse(row.data) as RunSummary).portals.find((p: PortalResult) => p.portal === portal))
      .filter((p): p is PortalResult => !!p && (p.status === "ok" || p.status === "empty"))
      .map((p) => p.seen);
  }

  /** True on the third run in a row that a source fails, after it had worked: so it is told once. */
  async justLost(portal: string): Promise<boolean> {
    const db = await this.db();
    const r = await db.prepare("SELECT data FROM runs WHERE status IN ('done', 'partial') AND trigger != 'check' ORDER BY started_at DESC LIMIT 15").all<{ data: string }>();
    const was = r.results.map((x) => (JSON.parse(x.data) as RunSummary).portals.find((p: PortalResult) => p.portal === portal)).filter((p): p is PortalResult => !!p && p.status !== "skipped").map((p) => p.status === "ok" || p.status === "empty");
    return was.length >= 3 && !was[0] && !was[1] && was[2];
  }

  async recentRuns(limit = 30, offset = 0): Promise<RunSummary[]> {
    const db = await this.db();
    const r = await db.prepare("SELECT data FROM runs ORDER BY started_at DESC LIMIT ?1 OFFSET ?2").bind(limit, offset).all<{ data: string }>();
    return r.results.map((row) => withSpent(JSON.parse(row.data) as RunSummary));
  }

  async runCount(): Promise<{ n: number; usd: number }> {
    const db = await this.db();
    const r = await db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(cost_usd), 0) AS usd FROM runs").first<{ n: number; usd: number }>();
    return { n: r?.n ?? 0, usd: r?.usd ?? 0 };
  }

  async slotTaken(slot: string): Promise<boolean> {
    const db = await this.db();
    const r = await db.prepare("SELECT 1 AS x FROM runs WHERE slot = ?1").bind(slot).first();
    return !!r;
  }
}
