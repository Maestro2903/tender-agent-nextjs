/**
 * The run director: a Durable Object that owns "the current run".
 *
 * - One run at a time. Starting a run while one is going returns the running one.
 * - It advances the LangGraph graph in short slices on alarms: every step is checkpointed to D1
 *   (interruptAfter "*"), each alarm runs steps for at most ~45 s, then schedules the next alarm. No
 *   invocation runs long, and an eviction, deploy or crash simply resumes at the last finished step.
 * - Alarms retry automatically; after 5 failed alarms in a row the run is marked failed.
 */
import { DurableObject } from "cloudflare:workers";
import { D1Saver } from "./checkpointer";
import { getDb } from "./db";
import { buildGraph, RunContext } from "./graph";
import { Ledger, newRun } from "./ledger";
import { notify } from "./notify";
import { loadCompany } from "./kb/company";
import { loadSettings } from "./settings";
import { nowIso } from "./time";
import type { PortalResult, RunSummary, RunTrigger } from "./types";

const SLICE_MS = 45_000;
const MAX_FAILURES = 5;

interface Current {
  runId: string;
  only?: string[];
  startedAt: number;
  failures: number;
  cancel?: boolean;
  baseUrl?: string;
}

export class TenderAgent extends DurableObject<Env> {
  private async current(): Promise<Current | undefined> {
    return this.ctx.storage.get<Current>("current");
  }

  /** Start a run (idempotent per slot), or return the one already running. */
  async startRun(trigger: RunTrigger, slot: string | null = null, baseUrl = "", only?: string[]): Promise<{ runId: string; started: boolean }> {
    const cur = await this.current();
    if (cur) return { runId: cur.runId, started: false };
    const ledger = new Ledger(this.env);
    if (slot && (await ledger.slotTaken(slot))) {
      return { runId: "", started: false };
    }
    const runId = `run-${new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "")}-${crypto.randomUUID().slice(0, 6)}`;
    const created = await ledger.createRun(newRun(runId, trigger, slot));
    if (!created) return { runId: "", started: false };
    await ledger.event(runId, "run", `Run started (${trigger === "schedule" ? "scheduled" : only?.length ? "for tenders added by hand" : "started by hand"})`);
    await this.ctx.storage.put("current", { runId, startedAt: Date.now(), failures: 0, baseUrl, only } satisfies Current);
    await this.ctx.storage.setAlarm(Date.now() + 100);
    return { runId, started: true };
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
    await this.ctx.storage.put("current", { ...cur, cancel: true });
    await this.ctx.storage.setAlarm(Date.now() + 100);
    return true;
  }

  async alarm(): Promise<void> {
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
      });
      await ledger.event(cur.runId, "run", "Run stopped by a person", { level: "warning" });
      await this.finish(cur.runId);
      return;
    }
    try {
      const finished = await this.advance(cur);
      if (finished) {
        await this.finish(cur.runId);
        return;
      }
      const latest = (await this.current()) ?? cur; // a cancel may have arrived while steps ran
      await this.ctx.storage.put("current", { ...latest, failures: 0 });
      await this.ctx.storage.setAlarm(Date.now() + 250);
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
        await this.finish(cur.runId);
        return;
      }
      const latest = (await this.current()) ?? cur;
      await this.ctx.storage.put("current", { ...latest, failures });
      await this.ctx.storage.setAlarm(Date.now() + 5_000 * failures);
    }
  }

  /** Run graph steps until the slice is used up. Returns true when the graph has finished. */
  private async advance(cur: Current): Promise<boolean> {
    const [settings] = await Promise.all([loadSettings(this.env), loadCompany(this.env)]);
    const ledger = new Ledger(this.env);
    const run = await ledger.getRun(cur.runId);
    const ctx = new RunContext(this.env, settings, cur.runId, run?.costUsd ?? 0, cur.baseUrl ?? "", run?.costByModel ?? []);
    const saver = new D1Saver(await getDb(this.env));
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
        if (fresh?.cancel) return false; // the next alarm records the cancel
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
      const graph = buildGraph(ctx).compile({ checkpointer: new D1Saver(await getDb(this.env)) });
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

  private async finish(runId: string): Promise<void> {
    await this.ctx.storage.delete("current");
    try {
      await new D1Saver(await getDb(this.env)).compact(runId);
    } catch {
      // keeping extra checkpoints is harmless
    }
  }
}
