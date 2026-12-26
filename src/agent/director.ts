/**
 * The run director: one per process, it owns "the current run".
 *
 * - One run at a time. Starting a run while one is going returns the running one.
 * - It advances the LangGraph graph step by step; every step is checkpointed to Postgres. The run in
 *   progress is a row in agent_state, so after a deploy, crash or sleep resume() continues it at the last
 *   finished step.
 * - A person can pause it: the row stays, and it goes on from the same step when they resume it.
 * - A failed step is retried with a pause; after 5 failures in a row the run is marked failed.
 * - Render's free plan stops a service after 15 minutes without a request, even mid-run, so while a run is
 *   going the director requests its own /health every few minutes. When no run is going it lets it sleep.
 */
import { PgSaver } from "./checkpointer";
import { getDb } from "./db";
import { buildGraph, RunContext } from "./graph";
import { Ledger, newRun } from "./ledger";
import { notify } from "./notify";
import { loadCompany } from "./kb/company";
import { setDoing } from "./now";
import { loadSettings } from "./settings";
import { nowIso } from "./time";
import type { PortalResult, RunSummary, RunTrigger } from "./types";

const SLICE_MS = 45_000; // progress is saved and a stop is noticed at least this often
const KEEP_AWAKE_MS = 5 * 60_000;
const MAX_FAILURES = 5;

interface Current {
  runId: string;
  only?: string[];
  startedAt: number;
  failures: number;
  cancel?: boolean;
  pause?: boolean;
  baseUrl?: string;
}

export class TenderAgent {
  private timer: NodeJS.Timeout | null = null;
  private awake: NodeJS.Timeout | null = null;
  private working = false;
  private starting: Promise<unknown> = Promise.resolve();

  constructor(private env: Env) {}

  private async current(): Promise<Current | undefined> {
    const db = await getDb(this.env);
    const row = await db.prepare("SELECT json FROM agent_state WHERE id = 1").first<{ json: string }>();
    return row ? (JSON.parse(row.json) as Current) : undefined;
  }

  private async setCurrent(cur: Current): Promise<void> {
    const db = await getDb(this.env);
    await db.prepare("INSERT INTO agent_state (id, json) VALUES (1, ?1) ON CONFLICT(id) DO UPDATE SET json = ?1").bind(JSON.stringify(cur)).run();
  }

  /** Work on the run after a pause (again at once if it is asked for while a step is running). */
  private wake(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.work(), ms);
    const self = this.env.RENDER_EXTERNAL_URL;
    if (self && !this.awake) this.awake = setInterval(() => void fetch(`${self}/health`, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined), KEEP_AWAKE_MS);
  }

  private async work(): Promise<void> {
    if (this.working) return; // the pass that is going schedules the next one
    this.working = true;
    try {
      await this.step();
    } catch (e) {
      console.error("Director:", e instanceof Error ? e.message : e); // the database is away, most likely
      this.wake(15_000);
    } finally {
      this.working = false;
    }
  }

  /** Continue a run that a restart interrupted. */
  async resume(): Promise<void> {
    const cur = await this.current();
    if (!cur) return this.startWaiting();
    if (cur.pause && !cur.cancel) return; // it stays paused until someone resumes it
    if (this.working) return;
    await new Ledger(this.env).event(cur.runId, "run", "The server restarted; the run continues from its last finished step", { level: "warning" });
    this.wake(100);
  }

  /** Pause for a shutdown; the row in agent_state stays, so the next start resumes the run. */
  stop() {
    if (this.timer) clearTimeout(this.timer);
    if (this.awake) clearInterval(this.awake);
  }

  /** Start a run (idempotent per slot), or return the one already running. */
  startRun(trigger: RunTrigger, slot: string | null = null, baseUrl = "", only?: string[]): Promise<{ runId: string; started: boolean }> {
    // one at a time, so two clicks cannot both find "no run going"
    const next = this.starting.then(() => this.begin(trigger, slot, baseUrl, only));
    this.starting = next.catch(() => undefined);
    return next;
  }

  private async begin(trigger: RunTrigger, slot: string | null, baseUrl: string, only?: string[]): Promise<{ runId: string; started: boolean }> {
    const cur = await this.current();
    if (cur) {
      if (only?.length && !only.every((id) => cur.only?.includes(id))) await this.setWaiting([...(await this.waiting()), ...only]);
      return { runId: cur.runId, started: false };
    }
    const ledger = new Ledger(this.env);
    if (slot && (await ledger.slotTaken(slot))) {
      return { runId: "", started: false };
    }
    const runId = `run-${new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "")}-${crypto.randomUUID().slice(0, 6)}`;
    const created = await ledger.createRun(newRun(runId, trigger, slot));
    if (!created) return { runId: "", started: false };
    await ledger.event(runId, "run", `Run started (${trigger === "schedule" ? "scheduled" : trigger === "check" ? "the daytime check found new tenders" : only?.length ? "for tenders added by hand" : "started by hand"})`);
    await this.setCurrent({ runId, startedAt: Date.now(), failures: 0, baseUrl, only });
    this.wake(100);
    return { runId, started: true };
  }

  /** Pause the run after the step it is on. It is kept where it is, through restarts too, until `unpause`. */
  async pause(): Promise<boolean> {
    const cur = await this.current();
    if (!cur || cur.cancel) return false;
    if (cur.pause) return true;
    await this.setCurrent({ ...cur, pause: true });
    await new Ledger(this.env).update(cur.runId, (r) => { r.pause = "asked"; });
    this.wake(100);
    return true;
  }

  async unpause(): Promise<boolean> {
    const cur = await this.current();
    if (!cur?.pause) return !!cur;
    await this.setCurrent({ ...cur, pause: false });
    const ledger = new Ledger(this.env), was = (await ledger.getRun(cur.runId))?.pause;
    await ledger.update(cur.runId, (r) => { delete r.pause; });
    if (was === "paused") await ledger.event(cur.runId, "run", "Run resumed by a person");
    this.wake(100);
    return true;
  }

  /** Tenders someone asked to score while a run was going; they get their own run right after it. */
  async waiting(): Promise<string[]> {
    const row = await (await getDb(this.env)).prepare("SELECT value FROM meta WHERE key = 'waiting_tenders'").first<{ value: string }>();
    return row ? (JSON.parse(row.value) as string[]) : [];
  }
  private async setWaiting(ids: string[]): Promise<void> {
    await (await getDb(this.env)).prepare("INSERT INTO meta (key, value) VALUES ('waiting_tenders', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1").bind(JSON.stringify([...new Set(ids)])).run();
  }
  private async startWaiting(baseUrl = ""): Promise<void> {
    const ids = await this.waiting();
    if (!ids.length) return;
    await this.setWaiting([]);
    await this.startRun("manual", null, baseUrl, ids);
  }

  /** Is this tender being scored by a run that was started for it, or waiting for one? */
  async scoring(tenderId: string): Promise<{ state: "running" | "queued"; runId: string } | null> {
    const cur = await this.current();
    if (cur?.only?.includes(tenderId)) return { state: "running", runId: cur.runId };
    return cur && (await this.waiting()).includes(tenderId) ? { state: "queued", runId: cur.runId } : null;
  }

  async status(): Promise<{ runId: string | null; run: RunSummary | null }> {
    const cur = await this.current();
    if (!cur) return { runId: null, run: null };
    return { runId: cur.runId, run: await new Ledger(this.env).getRun(cur.runId) };
  }

  /** Ask the current run to stop after the step it is on. */
  async cancel(): Promise<boolean> {
    const cur = await this.current();
    if (!cur) return false;
    await this.setCurrent({ ...cur, cancel: true });
    this.wake(100);
    return true;
  }

  private async step(): Promise<void> {
    const cur = await this.current();
    if (!cur) return;
    const ledger = new Ledger(this.env);
    if (cur.cancel) {
      const done = await this.partialSummary(cur.runId);
      await ledger.update(cur.runId, (r) => {
        if (done) Object.assign(r, done); // what finished before the stop still counts
        r.status = "cancelled";
        r.finishedAt = nowIso();
        r.stage = "cancelled";
        delete r.pause;
      });
      await ledger.event(cur.runId, "run", "Run stopped by a person", { level: "warning" });
      await this.finish(cur.runId, cur.baseUrl);
      return;
    }
    if (cur.pause) {
      if (this.awake) clearInterval(this.awake); // nothing to stay awake for
      this.awake = null;
      setDoing(cur.runId, null);
      if ((await ledger.getRun(cur.runId))?.pause === "paused") return;
      await ledger.update(cur.runId, (r) => { r.pause = "paused"; });
      await ledger.event(cur.runId, "run", "Run paused by a person");
      return;
    }
    try {
      const finished = await this.advance(cur);
      if (finished) {
        await this.finish(cur.runId, cur.baseUrl);
        return;
      }
      const latest = (await this.current()) ?? cur; // a cancel may have arrived while steps ran
      await this.setCurrent({ ...latest, failures: 0 });
      this.wake(50);
    } catch (e) {
      const failures = cur.failures + 1;
      const msg = e instanceof Error ? e.message : String(e);
      await ledger.event(cur.runId, "run", `Step failed (attempt ${failures} of ${MAX_FAILURES}): ${msg.slice(0, 400)}`, { level: "error" });
      if (failures >= MAX_FAILURES) {
        const settings = await loadSettings(this.env);
        await ledger.update(cur.runId, (r) => {
          r.status = "failed";
          r.finishedAt = nowIso();
          r.stage = "failed";
          r.alerts.push(`Run failed: ${msg.slice(0, 200)}`);
        });
        await notify(this.env, settings, { key: `failed:${cur.runId}`, kind: "alert", title: "The tender run failed", body: msg.slice(0, 300) }, cur.baseUrl);
        await this.finish(cur.runId, cur.baseUrl);
        return;
      }
      const latest = (await this.current()) ?? cur;
      await this.setCurrent({ ...latest, failures });
      this.wake(5_000 * failures);
    }
  }

  /** Run graph steps until the slice is used up. Returns true when the graph has finished. */
  private async advance(cur: Current): Promise<boolean> {
    const [settings] = await Promise.all([loadSettings(this.env), loadCompany(this.env)]);
    const ledger = new Ledger(this.env);
    const run = await ledger.getRun(cur.runId);
    const ctx = new RunContext(this.env, settings, cur.runId, run?.costUsd ?? 0, cur.baseUrl ?? "", run?.costByModel ?? []);
    const saver = new PgSaver(await getDb(this.env));
    const graph = buildGraph(ctx).compile({ checkpointer: saver, interruptAfter: "*" });
    const config = { configurable: { thread_id: cur.runId }, recursionLimit: 10_000 };
    const started = Date.now();
    let snap = await graph.getState(config);
    if (!snap.config.configurable?.checkpoint_id) {
      await graph.invoke({ runId: cur.runId, trigger: run?.trigger ?? "manual", only: cur.only?.length ? cur.only : null }, config);
      snap = await graph.getState(config);
    }
    try {
      while (snap.next.length > 0 && Date.now() - started < SLICE_MS) {
        await graph.invoke(null, config);
        snap = await graph.getState(config);
        const fresh = await this.current();
        if (fresh?.cancel || fresh?.pause) return snap.next.length === 0; // the next pass records it
      }
    } finally {
      // Spend made after the last progress update in this slice is carried to the next slice, not lost.
      if (ctx.budget.spentUsd > (run?.costUsd ?? 0)) {
        await ledger.update(cur.runId, (r) => {
          r.costUsd = Math.round(ctx.budget.spentUsd * 10_000) / 10_000;
          r.costByModel = ctx.budget.breakdown();
        });
      }
    }
    return snap.next.length === 0;
  }

  /** Totals from the last checkpoint, so a stopped run still shows what it collected and processed. */
  private async partialSummary(runId: string): Promise<Partial<RunSummary> | null> {
    try {
      const settings = await loadSettings(this.env);
      const ctx = new RunContext(this.env, settings, runId, 0, "");
      const graph = buildGraph(ctx).compile({ checkpointer: new PgSaver(await getDb(this.env)) });
      const snap = await graph.getState({ configurable: { thread_id: runId } });
      const v = snap.values as {
        portals?: PortalResult[];
        changes?: Record<string, "new" | "updated">;
        processed?: { decision: string }[];
        escalated?: number;
      };
      const processed = v.processed ?? [];
      const changes = Object.values(v.changes ?? {});
      return {
        portals: v.portals ?? [],
        tendersNew: changes.filter((c) => c === "new").length,
        tendersUpdated: changes.filter((c) => c === "updated").length,
        processed: processed.length,
        shortlisted: processed.filter((p) => p.decision === "shortlist").length,
        review: processed.filter((p) => p.decision === "review" || p.decision === "expiring").length,
        escalated: v.escalated ?? 0,
      };
    } catch {
      return null;
    }
  }

  private async finish(runId: string, baseUrl?: string): Promise<void> {
    await (await getDb(this.env)).prepare("DELETE FROM agent_state WHERE id = 1").run();
    if (this.awake) clearInterval(this.awake);
    this.awake = null;
    try {
      await new PgSaver(await getDb(this.env)).compact(runId);
    } catch {
      // keeping extra checkpoints is harmless
    }
    await this.startWaiting(baseUrl);
  }
}
