/**
 * The morning run as a LangGraph StateGraph.
 *
 *   START > load_memory > collect (loops per portal / search slice) > triage (loops in batches) > plan
 *         > next > download > read > extract > classify > explain > publish > next ... > finalize > END
 *
 * - triage: System 1 scores every collected tender from its listing alone, so every tender on the board
 *   has a score. Ones that are not our product are set aside there; the rest are read in full, best first.
 *
 * - The checkpointer (Postgres) saves the state after every step; the director advances the graph one
 *   step at a time (interruptAfter "*"), so a restart resumes at the step it stopped on.
 * - State stays small (ids, counts, cursors). Tenders and files live in Postgres.
 * - Every per-tender step is idempotent: it records the tender version it last completed for and skips
 *   itself on a resume, so nothing is downloaded, read or paid for twice.
 * - One tender failing never stops the run: the error is recorded on that tender and the run goes on.
 */
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { collectGepnic } from "./collect/gepnic";
import { collectDirectory, DAY_ONLY } from "./collect/directory";
import { collectSite, siteClient, siteDownload } from "./collect/sites";
import { collectGepnicFeed } from "./collect/gepnic-feed";
import { gemCorrigendum, gemCursor, gemDownload, gemSearchSlice, GEM_BASE, type GemCursor } from "./collect/gem";
import { PacedClient, PortalAccessError } from "./collect/http";
import { getDb } from "./db";
import { explain } from "./explain/explainer";
import { extractFields } from "./extract/extractor";
import { parseIstDatetime } from "./extract/parsers";
import { getKb, type KnowledgeBase } from "./kb";
import { Ledger } from "./ledger";
import { memoryMap, runbook } from "./text";
import { BudgetExceeded, ChatRouter, RunBudget } from "./models/router";
import { JevScorer, LLMScorer, type Scorer } from "./models/scorers";
import { notify } from "./notify";
import { setDoing, setSpent } from "./now";
import { chunkPages } from "./read/chunker";
import { PROMPT_VERSION } from "./prompts";
import { gemHeaderFields, stripGemarptsPages } from "./read/gem";
import { readDocument } from "./read/document";
import { MAX_LOOKS } from "./read/ocr";
import { reader } from "./reading";
import { evaluateGates } from "./score/gates";
import { buildQuestions } from "./score/rubric";
import { scoreTender, seededRandom } from "./score/scorer";
import { listingVerdict, readPriority, TRIAGE_RULES } from "./score/triage";
import type { PortalConfig, Settings } from "./settings";
import { tenderIdOf, TenderStore } from "./store";
import { fmtIstGem, nowIso } from "./time";
import type { Answer, EventLevel, Gate, ModelCost, PortalResult, PortalStatus, ReadResult, RunSummary, RunTrigger, Tender } from "./types";
import { isSoftNote } from "./types";

const SLICE_MS = 50_000; // a collect slice stops starting new requests after this
const SLICE_REQUESTS = 15; // and after this many requests (keeps each invocation under subrequest limits)
const HEALTH_MIN_RATIO = 0.3;
const STOP: PortalStatus[] = ["challenged", "login_required", "down", "rate_limited"];
const TRIAGE_BATCH = 8; // listings scored per step
const TRIAGE_PARALLEL = 4; // at once (the free decision model shares a rate-limited pool)
export const QUEUED_REASON = "Write-up queued for the next run (this run's System 2 share is used up)";

interface TriageCounts {
  total: number;
  queued: number;
  setAside: number;
  failed: number;
}

interface Processed {
  tenderId: string;
  version: number;
  decision: string | null;
  escalated: boolean;
  errors: number;
}

export const RunState = Annotation.Root({
  runId: Annotation<string>(),
  trigger: Annotation<RunTrigger>(),
  only: Annotation<string[] | null>(), // a targeted run: just these tenders (added by hand), no portal search
  since: Annotation<string | null>(),
  portalIdx: Annotation<number>(),
  gem: Annotation<GemCursor | null>(),
  budgets: Annotation<Record<string, number>>(),
  stopped: Annotation<Record<string, string>>(),
  portals: Annotation<PortalResult[]>(),
  changes: Annotation<Record<string, "new" | "updated">>(),
  toScore: Annotation<string[] | null>(), // listings still to score; null until the list is built
  triaged: Annotation<TriageCounts | null>(),
  jevDown: Annotation<boolean>(), // the decision model failed this run; later steps go straight to the fallback
  queue: Annotation<string[]>(),
  total: Annotation<number>(),
  current: Annotation<string | null>(),
  escalated: Annotation<number>(),
  processed: Annotation<Processed[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
  alerts: Annotation<string[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
});

export type State = typeof RunState.State;
type Update = typeof RunState.Update;

/** Per-invocation context (rebuilt on every resume; never stored in the checkpoint). */
export class RunContext {
  readonly store: TenderStore;
  readonly ledger: Ledger;
  readonly kb: KnowledgeBase;
  readonly budget: RunBudget;
  readonly router: ChatRouter;
  private jev: JevScorer;
  private llm: LLMScorer;

  constructor(public env: Env, public settings: Settings, public runId: string, spentUsd: number, public baseUrl = "", costByModel: ModelCost[] = []) {
    this.store = new TenderStore(env);
    this.ledger = new Ledger(env);
    this.kb = getKb();
    this.budget = new RunBudget(settings.budgetUsdPerRun, spentUsd, costByModel);
    this.budget.onSpend = () => setSpent(runId, this.budget.spentUsd, this.budget.breakdown());
    this.router = new ChatRouter(env, settings, this.budget);
    this.jev = new JevScorer(env, settings, this.budget);
    this.llm = new LLMScorer(this.router);
  }

  scorers(skipJev = false): Scorer[] {
    return this.settings.models.scorerBackend === "jev" && !skipJev ? [this.jev, this.llm] : [this.llm];
  }

  event(stage: string, message: string, opts: { level?: EventLevel; portal?: string; tenderId?: string } = {}) {
    return this.ledger.event(this.runId, stage, message, opts);
  }

  async progress(stage: string, done?: number, total?: number) {
    await this.ledger.update(this.runId, (r) => {
      r.stage = stage;
      if (done !== undefined && total !== undefined) r.progress = { done, total };
      r.costUsd = Math.round(this.budget.spentUsd * 10_000) / 10_000;
      r.costByModel = this.budget.breakdown();
    });
  }
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 400);

function emptyResult(portal: string, status: PortalStatus = "empty"): PortalResult {
  return { portal, status, seen: 0, candidates: 0, downloaded: 0, queries: [], message: "", needsHuman: false, startedAt: nowIso(), finishedAt: null };
}

function upsertPortal(list: PortalResult[], r: PortalResult): PortalResult[] {
  const out = list.filter((p) => p.portal !== r.portal);
  out.push(r);
  return out;
}

async function healthAlerts(ctx: RunContext, r: PortalResult, label: string): Promise<string[]> {
  if (r.needsHuman || r.status === "challenged" || r.status === "login_required" || r.status === "drifted") {
    return [`${label}: ${r.status.replace("_", " ")}, needs a person (${r.message || "see the run log"})`];
  }
  if (r.status === "down" || r.status === "failed" || r.status === "rate_limited") {
    return [`${label}: ${r.status.replace("_", " ")} (${r.message || "no detail"}). This is not the same as 0 tenders.`];
  }
  if (r.status === "ok" || r.status === "empty") {
    const hist = await ctx.ledger.portalHistory(r.portal);
    if (hist.length >= 3) {
      const sorted = [...hist].sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      if (med > 0 && r.seen < HEALTH_MIN_RATIO * med) return [`${label}: saw ${r.seen} listings against a usual ${med}; check the portal`];
    }
  }
  return [];
}

// ------------------------------------------------------------------ run-level nodes

async function loadMemory(ctx: RunContext, state: State): Promise<Update> {
  const memory = `${memoryMap}\n\n${runbook}`;
  const last = await ctx.ledger.lastGoodRunStart();
  const since = last ? new Date(last.getTime() - 6 * 3_600_000) : new Date(Date.now() - 3 * 86_400_000);
  await ctx.event("memory", `Read MAP.md and RUNBOOK.md (${memory.length.toLocaleString("en-IN")} characters), prompts ${PROMPT_VERSION}. Collecting tenders published since ${fmtIstGem(since)}.`);
  await ctx.progress("collecting");
  return {
    since: since.toISOString(),
    portalIdx: 0,
    gem: null,
    budgets: Object.fromEntries(ctx.settings.portals.map((p) => [p.portal, p.maxRequests])),
    stopped: {},
    portals: [],
    changes: {},
    queue: [],
    total: 0,
    current: null,
    escalated: 0,
    trigger: state.trigger,
    only: state.only ?? null,
  };
}

async function recordListings(ctx: RunContext, cfg: PortalConfig, listings: Tender["listing"][]): Promise<{ changes: Record<string, "new" | "updated">; candidates: number }> {
  const changes = await ctx.store.takeIn(listings), candidates = Object.keys(changes).length;
  if (candidates) await ctx.event("collect", `${cfg.label}: stored ${candidates} new or changed tenders`, { portal: cfg.portal });
  return { changes, candidates };
}

/** GeM corrigendum checks, only for tenders people care about (shortlisted, under review, or marked Bid/Hold). */
async function corrigendumChecks(ctx: RunContext, client: PacedClient, base: string): Promise<Record<string, "updated">> {
  const db = await getDb(ctx.env);
  const rows = await db
    .prepare(
      `SELECT tender_id FROM tenders WHERE portal = 'gem' AND duplicate_of IS NULL AND deleted_at IS NULL AND bid_end_at > ?1
       AND (decision IN ('shortlist', 'review', 'expiring') OR human_decision IN ('bid', 'hold')) ORDER BY bid_end_at LIMIT 8`,
    )
    .bind(new Date().toISOString())
    .all<{ tender_id: string }>();
  const out: Record<string, "updated"> = {};
  for (const r of rows.results) {
    const t = await ctx.store.get(r.tender_id);
    if (!t) continue;
    const flagged = await gemCorrigendum(client, base, t.listing.portalId);
    if (flagged && !t.corrigenda.length) {
      const res = await ctx.store.upsertListing(t.listing, true);
      if (res.change === "updated") {
        out[t.tenderId] = "updated";
        await ctx.event("collect", "Corrigendum on GeM: the tender will be read and scored again", { portal: "gem", tenderId: t.tenderId });
      }
    }
  }
  return out;
}

async function collect(ctx: RunContext, state: State): Promise<Update> {
  if (state.trigger === "check" && state.only?.length) {
    const changes: Record<string, "new" | "updated"> = {};
    for (const id of state.only) changes[id] = (await ctx.store.get(id))?.version === 1 ? "new" : "updated";
    await ctx.event("collect", `The daytime check found ${state.only.length} new or changed tender${state.only.length === 1 ? "" : "s"} on the portals; this run scores just ${state.only.length === 1 ? "that one" : "those"}`);
    return { portalIdx: ctx.settings.portals.length, changes };
  }
  if (state.only?.length) {
    await ctx.event("collect", `Portal search skipped: this run processes ${state.only.length} tender${state.only.length === 1 ? "" : "s"} added by hand`);
    return { portalIdx: ctx.settings.portals.length };
  }
  const cfg = ctx.settings.portals[state.portalIdx];
  if (!cfg) return {};
  const label = cfg.label || cfg.portal;
  const prior = state.portals.find((p) => p.portal === cfg.portal);
  const result: PortalResult = prior ? { ...prior } : emptyResult(cfg.portal);
  const next = (r: PortalResult, extra: Update = {}): Update => ({ portals: upsertPortal(state.portals, r), portalIdx: state.portalIdx + 1, gem: null, ...extra });

  if (!cfg.enabled) return next({ ...emptyResult(cfg.portal, "skipped"), finishedAt: nowIso(), message: "Switched off in Settings" });
  const keywords = cfg.keywords.length ? cfg.keywords : ctx.settings.keywords;
  setDoing(ctx.runId, { stage: "collect", portal: cfg.portal, text: "Opening it" });

  if (cfg.kind === "browser") {
    // GePNIC portals: the public JSON feed first (no browser, no model); the browser only if the feed is gone.
    const budget = { remaining: state.budgets[cfg.portal] ?? cfg.maxRequests };
    await ctx.event("collect", `${label}: reading the portal's public latest-tenders feed`, { portal: cfg.portal });
    let res: { status: PortalStatus; message: string; needsHuman: boolean; seen: number; listings: Tender["listing"][]; steps: string[] } = await collectGepnicFeed(ctx.env, cfg, keywords, budget);
    if (res.status === "drifted" || res.status === "failed") {
      if (ctx.settings.browserBackend === "off") {
        res = { ...res, message: `${res.message}; the browser fallback is off in Settings` };
      } else {
        await ctx.event("collect", `${label}: feed unavailable (${res.message}); opening the portal in a browser instead`, { portal: cfg.portal, level: "warning" });
        res = await collectGepnic(ctx.env, cfg, keywords, ctx.settings.browserBackend, ctx.router);
      }
    }
    const { changes, candidates } = await recordListings(ctx, cfg, res.listings);
    const r: PortalResult = { ...result, status: res.status, seen: res.seen, candidates, message: res.message, needsHuman: res.needsHuman, queries: res.steps.slice(0, 20), finishedAt: nowIso() };
    const alerts = await healthAlerts(ctx, r, label);
    await ctx.event("collect", `${label}: ${r.status}, saw ${r.seen}, ${r.candidates} new or changed${r.message ? ` (${r.message})` : ""}`, { portal: cfg.portal, level: alerts.length ? "warning" : "info" });
    return next(r, { changes: { ...state.changes, ...changes }, alerts, budgets: { ...state.budgets, [cfg.portal]: budget.remaining } });
  }

  if (cfg.kind === "directory") {
    const budget = { remaining: state.budgets[cfg.portal] ?? cfg.maxRequests };
    await ctx.event("collect", `${label}: asking for tenders from banks, government companies and other sites`, { portal: cfg.portal });
    const own = ctx.settings.portals.filter((p) => p.kind !== "directory" && (p.enabled || p.kind !== "site")).map((p) => new URL(p.baseUrl).hostname);
    const res = await collectDirectory(cfg, keywords, own, budget, async (portalId) => (await ctx.store.get(tenderIdOf({ portal: cfg.portal, portalId })))?.listing.bidEndAt);
    const { changes, candidates } = await recordListings(ctx, cfg, res.listings);
    // an extra source somebody else keeps: when it is away the log says so, and the run is still a good one
    const away = res.status !== "ok" && res.status !== "empty";
    const r: PortalResult = { ...result, status: res.status, seen: res.seen, candidates, message: res.message, needsHuman: false, queries: res.steps.slice(0, 20), finishedAt: nowIso() };
    await ctx.event("collect", `${label}: ${away ? "no answer today" : `saw ${r.seen}, ${candidates} new or changed`} (${res.message})`, { portal: cfg.portal, level: away ? "warning" : "info" });
    return next(r, { changes: { ...state.changes, ...changes }, budgets: { ...state.budgets, [cfg.portal]: budget.remaining } });
  }

  if (cfg.kind === "site") {
    const budget = { remaining: state.budgets[cfg.portal] ?? cfg.maxRequests };
    await ctx.event("collect", `${label}: reading the tenders on its own site`, { portal: cfg.portal });
    const res = await collectSite(cfg, keywords, budget, async (portalId) => (await ctx.store.get(tenderIdOf({ portal: cfg.portal, portalId })))?.listing.bidEndAt);
    const { changes, candidates } = await recordListings(ctx, cfg, res.listings);
    const away = res.status !== "ok" && res.status !== "empty";
    const r: PortalResult = { ...result, status: res.status, seen: res.seen, candidates, message: res.message, needsHuman: false, finishedAt: nowIso() };
    // one site away for a day is only noted; a person hears of it once, when a site that used to work fails for the third run
    const alerts = away && (await ctx.ledger.justLost(cfg.portal)) ? [`${label}: no answer in three runs (${res.message}). Its tenders are missing until it works again.`] : [];
    await ctx.event("collect", `${label}: ${away ? "could not be read today" : `saw ${r.seen}, ${candidates} new or changed`} (${res.message})`, { portal: cfg.portal, level: away ? "warning" : "info" });
    return next(r, { changes: { ...state.changes, ...changes }, alerts, budgets: { ...state.budgets, [cfg.portal]: budget.remaining } });
  }

  // GeM: time-sliced keyword search
  const base = cfg.baseUrl.replace(/\/$/, "") || GEM_BASE;
  const budget = { remaining: state.budgets[cfg.portal] ?? cfg.maxRequests };
  const client = new PacedClient(cfg.portal, cfg.minDelayS * 1000, budget);
  let cursor = state.gem ?? gemCursor(keywords);
  if (!state.gem) await ctx.event("collect", `${label}: searching ${cursor.queries.length} keywords`, { portal: cfg.portal });
  let merged = state.changes; // everything stored so far survives an error later in this step
  try {
    const slice = await gemSearchSlice({
      base,
      cursor,
      since: state.since ? new Date(state.since) : null,
      maxPages: cfg.maxPagesPerQuery,
      client,
      maxRequests: SLICE_REQUESTS,
      deadline: Date.now() + SLICE_MS,
    });
    cursor = slice.cursor;
    const { changes, candidates } = await recordListings(ctx, cfg, slice.listings);
    result.seen = cursor.seen;
    result.candidates += candidates;
    result.queries = cursor.queries;
    merged = { ...state.changes, ...changes };
    const budgets = { ...state.budgets, [cfg.portal]: budget.remaining };
    if (!cursor.done) {
      await ctx.event("collect", `${label}: ${cursor.query}/${cursor.queries.length} keywords searched, ${cursor.seen} listings seen`, { portal: cfg.portal });
      return { portals: upsertPortal(state.portals, result), gem: cursor, changes: merged, budgets };
    }
    let corr: Record<string, "updated"> = {};
    try {
      corr = await corrigendumChecks(ctx, client, base);
    } catch (e) {
      // only a block or a login wall stops the portal here; a flaky corrigendum check is just skipped
      if (e instanceof PortalAccessError && (e.status === "challenged" || e.status === "login_required")) throw e;
      await ctx.event("collect", `Corrigendum check skipped: ${errText(e)}`, { portal: cfg.portal, level: "warning" });
    }
    const r: PortalResult = { ...result, candidates: result.candidates + Object.keys(corr).length, status: result.candidates || Object.keys(corr).length ? "ok" : "empty", finishedAt: nowIso() };
    const alerts = await healthAlerts(ctx, r, label);
    await ctx.event("collect", `${label}: ${r.status}, saw ${r.seen}, ${r.candidates} new or changed`, { portal: cfg.portal, level: alerts.length ? "warning" : "info" });
    return next(r, { changes: { ...merged, ...corr }, budgets: { ...state.budgets, [cfg.portal]: budget.remaining }, alerts });
  } catch (e) {
    const status: PortalStatus = e instanceof PortalAccessError ? e.status : "failed";
    const r: PortalResult = { ...result, status, message: errText(e), needsHuman: e instanceof PortalAccessError ? e.needsHuman : false, finishedAt: nowIso() };
    const alerts = await healthAlerts(ctx, r, label);
    await ctx.event("collect", `${label} stopped: ${r.message}`, { portal: cfg.portal, level: "warning" });
    return next(r, {
      changes: merged,
      budgets: { ...state.budgets, [cfg.portal]: budget.remaining },
      alerts,
      stopped: STOP.includes(status) ? { ...state.stopped, [cfg.portal]: r.message } : state.stopped,
    });
  }
}

/** Needs a listing score: no score yet, or a listing score from an older rubric or tender version. */
function needsTriage(ctx: RunContext, t: Tender): boolean {
  if (t.duplicateOf) return false;
  const s = t.scorecard;
  if (s && s.stage !== "listing") return false; // already scored from its documents
  if (!s || !done(t, "triage")) return true;
  return s.triageRules !== TRIAGE_RULES || s.rubricVersion !== ctx.settings.rubricVersion || s.thresholdVersion !== ctx.settings.thresholds.version;
}

async function triageOne(ctx: RunContext, id: string, skipJev: boolean): Promise<{ result: "queued" | "setAside" | "failed"; jevFailed: boolean }> {
  const t = await ctx.store.get(id);
  if (!t) return { result: "failed", jevFailed: false };
  const products = ctx.kb.search(t.listing.title, 10).map((m) => m.product);
  const { state: st, questions } = buildQuestions(t, products, ctx.kb);
  st.source = "Portal listing only (title, buyer, place, quantity). The tender documents are not read yet; judge from what the listing shows.";
  let answers: Record<string, Answer> = {};
  let scorer = "none";
  let jevFailed = false;
  const prev = t.scorecard;
  if (prev?.stage === "listing" && done(t, "triage") && prev.rubricVersion === ctx.settings.rubricVersion && prev.answers.length) {
    // only the set-aside rule changed: judge again from the stored answers, no model call
    answers = Object.fromEntries(prev.answers.map((a) => [a.questionId, a]));
    scorer = prev.scorer;
  } else {
    for (const sc of ctx.scorers(skipJev)) {
      try {
        answers = await sc.score(st, questions);
        scorer = sc.name;
        break;
      } catch {
        if (sc.name === "jev") jevFailed = true;
      }
    }
  }
  if (!Object.keys(answers).length) return { result: "failed", jevFailed };
  const th = ctx.settings.thresholds;
  const card = scoreTender({
    tenderId: t.tenderId,
    answers,
    gates: [],
    fields: t.fields,
    th,
    rubricVersion: ctx.settings.rubricVersion,
    rng: seededRandom(`${t.tenderId}:${t.version}`),
    scorer,
  });
  card.matchedProducts = products.map((p) => p.id);
  const v = listingVerdict(card, answers, th, seededRandom(`${t.tenderId}:${t.version}:listing`));
  t.scorecard = v.card;
  mark(t, "triage");
  if (v.final) {
    mark(t, "publish");
    t.status = t.status === "updated" ? "updated" : "scored";
  } else if (t.steps.publish === t.version) {
    // set aside under an older rule, now back in the queue to be read
    delete t.steps.publish;
    t.status = t.status === "updated" ? "updated" : "new";
  }
  await ctx.store.save(t);
  return { result: v.final ? "setAside" : "queued", jevFailed };
}

async function triage(ctx: RunContext, state: State): Promise<Update> {
  const picked = state.trigger === "check"; // scored from the listing first, like any tender a portal gave us
  if (state.only?.length && !picked) return { toScore: [] };
  const counts: TriageCounts = { ...(state.triaged ?? { total: 0, queued: 0, setAside: 0, failed: 0 }) };
  if (!state.toScore) {
    const fresh = Object.keys(state.changes ?? {});
    const carried = picked ? [] : await ctx.store.carryOver(ctx.settings.rubricVersion, ctx.settings.thresholds.version, new Set(fresh));
    const need: string[] = [];
    for (const id of [...fresh, ...carried]) {
      const t = await ctx.store.get(id);
      if (t && needsTriage(ctx, t)) need.push(id);
    }
    counts.total = need.length;
    if (need.length) {
      await ctx.event("triage", `${need.length} tender${need.length === 1 ? "" : "s"} to score from the listing with System 1`);
      await ctx.progress("scoring", 0, need.length);
    }
    return { toScore: need, triaged: counts };
  }
  setDoing(ctx.runId, { stage: "triage", text: `${counts.total - state.toScore.length} of ${counts.total} listings scored` });
  const batch = state.toScore.slice(0, TRIAGE_BATCH);
  const rest = state.toScore.slice(TRIAGE_BATCH);
  let jevDown = !!state.jevDown;
  const results: Awaited<ReturnType<typeof triageOne>>[] = [];
  for (let i = 0; i < batch.length; i += TRIAGE_PARALLEL) {
    const part = await Promise.all(batch.slice(i, i + TRIAGE_PARALLEL).map((id) => triageOne(ctx, id, jevDown)));
    results.push(...part);
    if (!jevDown && part.some((r) => r.jevFailed)) {
      jevDown = true;
      await ctx.event("triage", `System 1 ${ctx.settings.models.jevModel} is unavailable; scoring the rest of the listings with ${ctx.settings.models.scorerLlm}`, { level: "warning" });
    }
  }
  for (const r of results) counts[r.result]++;
  await ctx.progress("scoring", counts.total - rest.length, counts.total);
  if (!rest.length) {
    await ctx.event(
      "triage",
      `Scored ${counts.queued + counts.setAside} listings: ${counts.queued} to read, ${counts.setAside} set aside as not our product${counts.failed ? `, ${counts.failed} could not be scored (they are read by keyword match)` : ""}`,
      { level: counts.failed ? "warning" : "info" },
    );
  }
  return { toScore: rest, triaged: counts, jevDown };
}

async function plan(ctx: RunContext, state: State): Promise<Update> {
  const picked = state.trigger === "check";
  if (state.only?.length && !picked) {
    await ctx.event("plan", `${state.only.length} tender${state.only.length === 1 ? "" : "s"} to process`);
    await ctx.progress("processing", 0, state.only.length);
    return { queue: state.only, total: state.only.length, current: null };
  }
  const fresh = Object.keys(state.changes ?? {});
  const carried = picked ? [] : await ctx.store.carryOver(ctx.settings.rubricVersion, ctx.settings.thresholds.version, new Set(fresh));
  const ids = [...fresh, ...carried];
  // Listings System 1 set aside are done. The rest are read in full: fits first (by listing score band),
  // then the soonest deadline. Nothing is dropped; what does not fit in this run waits for the next one.
  const th = ctx.settings.thresholds;
  let elsewhere = 0;
  const ranked = (
    await Promise.all(
      ids.map(async (id) => {
        const t = await ctx.store.get(id);
        if (!t) return null;
        const s = t.scorecard;
        if (s?.stage === "listing" && s.decision !== "queued" && done(t, "triage")) return null;
        // a portal switched off here is collected and read elsewhere ; downloading its documents from here would fail
        const cfg = ctx.settings.portals.find((p) => p.portal === t.listing.portal);
        if (cfg && !cfg.enabled && !t.documents.length) {
          elsewhere++;
          return null;
        }
        const match = !s && ctx.kb.search(t.listing.title, 3).length > 0;
        const end = t.listing.bidEndAt ? new Date(t.listing.bidEndAt).getTime() : Number.MAX_SAFE_INTEGER;
        return { id, rank: readPriority(s, match, th), score: s?.score ?? 0, end };
      }),
    )
  ).filter((r): r is { id: string; rank: number; score: number; end: number } => !!r);
  ranked.sort((a, b) => b.rank - a.rank || a.end - b.end || b.score - a.score);
  const queue = ranked.slice(0, ctx.settings.maxTendersPerRun).map((s) => s.id);
  const left = ranked.length - queue.length;
  const set = state.triaged?.setAside ?? 0;
  await ctx.event(
    "plan",
    `${queue.length} tenders to read in full${set ? ` (${set} set aside from their listings)` : ""}${left ? `; ${left} wait for the next run (limit ${ctx.settings.maxTendersPerRun} per run)` : ""}${elsewhere ? `; ${elsewhere} from portals switched off here are left until the portal is switched on` : ""}`,
  );
  await ctx.progress("processing", 0, queue.length);
  return { queue, total: queue.length, current: null };
}

export async function next(ctx: RunContext, state: State): Promise<Update> {
  if (state.queue.length && ctx.budget.used) {
    const left = state.queue.length;
    await ctx.event("plan", `The model budget for this run ($${ctx.budget.capUsd.toFixed(2)}) is used up; ${left} tender${left === 1 ? " waits" : "s wait"} for the next run`, { level: "warning" });
    return { current: null, queue: [], total: state.total - left };
  }
  const [current, ...rest] = state.queue;
  return { current: current ?? null, queue: rest };
}

// ------------------------------------------------------------------ per-tender nodes

const DOING: Record<string, string> = { download: "Downloading its documents", read: "Reading its pages", extract: "Finding the dates, money and terms", classify: "Checking eligibility and scoring", explain: "Writing the reasons" };

async function withTender(ctx: RunContext, state: State, stage: string, fn: (t: Tender) => Promise<Update | void>): Promise<Update> {
  const id = state.current;
  if (!id) return {};
  const t = await ctx.store.get(id);
  if (!t) {
    await ctx.event(stage, "Tender vanished from the store", { level: "error", tenderId: id });
    return {};
  }
  setDoing(ctx.runId, { stage, tenderId: id, ref: t.listing.refNo, title: t.listing.title, text: DOING[stage] ?? "Working on it" });
  try {
    return (await fn(t)) ?? {};
  } catch (e) {
    if (e instanceof BudgetExceeded) {
      // not marked as done and not published, so the next run takes it up again at this step
      await ctx.event(stage, "The model budget for this run is used up, so this tender waits for the next run", { level: "warning", tenderId: id });
      return { current: null, total: state.total - 1 };
    }
    t.errors.push(`${stage}: ${errText(e)}`);
    await ctx.store.save(t);
    await ctx.event(stage, `Failed: ${errText(e)}`, { level: "error", tenderId: id });
    return {};
  }
}

const done = (t: Tender, step: string) => t.steps[step] === t.version;
const mark = (t: Tender, step: string) => {
  t.steps[step] = t.version;
};

async function download(ctx: RunContext, state: State): Promise<Update> {
  return withTender(ctx, state, "download", async (t) => {
    if (t.errors.length) {
      t.errors = []; // processed afresh this run, so an old problem does not mark this one too
      await ctx.store.save(t);
    }
    if (done(t, "download") && t.documents.length) return;
    const portal = t.listing.portal;
    if (portal === "upload") {
      mark(t, "download");
      await ctx.store.save(t);
      return;
    }
    const from = ctx.settings.portals.find((p) => p.portal === portal)?.kind;
    if (portal !== "gem" && from !== "site") {
      const directory = from === "directory";
      t.skippedLinks = [{ url: t.listing.detailUrl, reason: directory ? DAY_ONLY : "Tender documents on this portal sit behind a CAPTCHA; open the portal to download them" }];
      mark(t, "download");
      await ctx.store.save(t);
      return;
    }
    const off = ctx.settings.portals.find((p) => p.portal === portal)?.enabled === false;
    if (off) {
      // switched off means it is not contacted, for documents either; the ones we have are read again
      if (!t.documents.length) t.skippedLinks = [{ url: t.listing.detailUrl, reason: "This portal is switched off in Settings; open it to download the documents" }];
      mark(t, "download");
      await ctx.store.save(t);
      return;
    }
    if (state.stopped[portal]) {
      await ctx.event("download", `Deferred: ${portal} stopped earlier in this run; the next run picks it up`, { tenderId: t.tenderId });
      return { current: null };
    }
    const cfg = ctx.settings.portals.find((p) => p.portal === portal);
    const budget = { remaining: state.budgets[portal] ?? cfg?.maxRequests ?? 80 };
    const limit = ctx.store.maxFileBytes;
    try {
      const { docs: fetched, skipped } = from === "site" && cfg
        ? await siteDownload(siteClient(cfg, budget), t.listing, limit)
        : await gemDownload(new PacedClient(portal, (cfg?.minDelayS ?? 3) * 1000, budget), t.listing);
      const docs = fetched.filter((d) => d.bytes.length <= limit);
      for (const d of fetched.filter((x) => x.bytes.length > limit)) {
        skipped.push({ url: d.sourceUrl, reason: `${d.fileId} is ${Math.round(d.bytes.length / 2 ** 20)} MB, over the ${Math.round(limit / 2 ** 20)} MB storage limit; open it on the portal` });
      }
      if (docs.length) t.documents = []; // a site that shows no file today does not take away the ones we have
      for (const d of docs) {
        t.documents.push(await ctx.store.putDocument(t, { fileId: d.fileId, kind: d.kind, sourceUrl: d.sourceUrl, sha256: d.sha256, mime: d.mime, bytes: d.bytes.length, pages: d.pages, fetchedAt: nowIso() }, d.bytes));
      }
      t.skippedLinks = skipped;
      mark(t, "download");
      await ctx.store.save(t);
      await ctx.event("download", `${docs.length ? `Saved ${docs.length} documents (${docs.map((d) => `${d.fileId}: ${d.pages ?? "?"} pages`).join(", ")})` : "No PDF to save"}${skipped.length ? `; ${skipped.length} links left for a person` : ""}`, { tenderId: t.tenderId });
      const portals = state.portals.map((p) => (p.portal === portal ? { ...p, downloaded: p.downloaded + 1 } : p));
      return { budgets: { ...state.budgets, [portal]: budget.remaining }, portals };
    } catch (e) {
      const budgets = { ...state.budgets, [portal]: budget.remaining };
      if (e instanceof PortalAccessError && STOP.includes(e.status)) {
        await ctx.event("download", `${portal} stopped: ${e.message}. Remaining downloads wait for the next run.`, { tenderId: t.tenderId, level: "warning" });
        const alert = e.status === "rate_limited" || from === "site" ? [] : [`${portal}: ${e.status.replace("_", " ")} while downloading documents (${e.message})`];
        // current: null skips the rest of this tender's steps; it stays unscored and the next run retries it
        return { budgets, stopped: { ...state.stopped, [portal]: e.message }, alerts: alert, current: null };
      }
      throw e;
    }
  });
}

async function readDocs(ctx: RunContext, state: State): Promise<Update> {
  return withTender(ctx, state, "read", async (t) => {
    if (done(t, "read") || !t.documents.length) return;
    let pages = 0;
    let looks = MAX_LOOKS;
    const half = () => !ctx.budget.capUsd || ctx.budget.spentUsd < ctx.budget.capUsd / 2; // the rest is for scoring
    for (const d of t.documents) {
      const x = await readDocument(ctx, t, d, { looks, affordable: half, onHeader: (h) => enrichFromHeader(t, h) });
      if (x.state === "missing") t.errors.push(`read ${d.fileId}: file missing from storage`);
      if (x.state === "skipped") {
        t.skippedLinks = [...t.skippedLinks.filter((l) => l.url !== d.sourceUrl || !l.reason.startsWith(d.fileId)), { url: d.sourceUrl, reason: `${d.fileId}: too heavy for this server to open. Read it yourself` }];
        await ctx.event("read", `${d.fileId}: too heavy for this server to open, so it is left for a person`, { tenderId: t.tenderId, level: "warning" });
      }
      if (x.state !== "read") continue;
      looks -= x.looked;
      pages += x.pages;
      if (x.read || x.figures) await ctx.event("read", `${d.fileId}: read ${x.read} scanned page${x.read === 1 ? "" : "s"}, found ${x.figures} drawing${x.figures === 1 ? "" : "s"} or photo${x.figures === 1 ? "" : "s"}`, { tenderId: t.tenderId });
      const notes = [...x.warnings, ...(x.stopped ? ["Reading scans stopped at half of the run's budget, so that scoring could go on"] : [])];
      if (notes.length) await ctx.event("read", `${d.fileId}: ${notes.join("; ")}`, { tenderId: t.tenderId, level: x.unread ? "warning" : "info" });
    }
    mark(t, "read");
    await ctx.store.save(t);
    await ctx.event(
      "read",
      pages ? `Read ${t.documents.length} documents, ${pages} pages, into capped markdown chunks` : "Documents unchanged since they were last read",
      { tenderId: t.tenderId },
    );
  });
}

/** A tender added by link starts with only a bid id: fill the listing from the bid PDF's header. */
function enrichFromHeader(t: Tender, h: Record<string, string>) {
  const l = t.listing;
  if (h.bid_number && (!l.refNo || l.refNo === l.portalId || l.refNo.startsWith("upload-"))) l.refNo = h.bid_number;
  if (h.item_category && !l.title) l.title = cleanList(h.item_category).slice(0, 500);
  if (!l.buyerOrg) l.buyerOrg = [h.office, h.organisation].filter(Boolean).join(", ") || h.ministry || "";
  if (!l.buyerDept && h.department) l.buyerDept = h.department;
  if (!l.bidEndAt && h.bid_end_at) l.bidEndAt = parseIstDatetime(h.bid_end_at);
  if (!l.bidOpenAt && h.bid_open_at) l.bidOpenAt = parseIstDatetime(h.bid_open_at);
  if (l.quantity === null && h.total_quantity) l.quantity = Number(h.total_quantity.replace(/,/g, "")) || null;
}

/** GeM prints item lists as "Fowler Bed , Patient Bed Mattress ,"; tidy the spacing for people. */
export const cleanList = (s: string) => s.replace(/\s+,/g, ",").replace(/,(?=\S)/g, ", ").replace(/\s{2,}/g, " ").trim();

async function extract(ctx: RunContext, state: State): Promise<Update> {
  return withTender(ctx, state, "extract", async (t) => {
    if (done(t, "extract")) return;
    const reads = await ctx.store.loadReads(t);
    if (!reads.length) {
      mark(t, "extract");
      await ctx.store.save(t);
      return;
    }
    const res = await extractFields(t, reads, ctx.router);
    t.fields = res.fields;
    t.claims = [...t.claims.filter((c) => c.source !== "header_regex" && c.source !== "extractor"), ...res.claims];
    t.chunksRead = res.chunksRead;
    t.errors.push(...res.warnings);
    mark(t, "extract");
    await ctx.store.save(t);
    const ok = res.claims.filter((c) => c.status === "verified" || c.status === "moved").length;
    await ctx.event("extract", `${res.claims.length} field claims, ${ok} verified against the PDF text${res.warnings.length ? ` (${res.warnings[0]})` : ""}`, { tenderId: t.tenderId, level: res.warnings.length ? "warning" : "info" });
  });
}

/** A GeM reverse auction runs on a parent bid that already closed; say that instead of "deadline passed". */
function reverseAuctionDeadline(g: Gate, t: Tender): Gate {
  if (g.gateId !== "bid_end_in_future" || !t.listing.isReverseAuction) return g;
  const raEnd = t.listing.bidEndAt ? fmtIstGem(new Date(t.listing.bidEndAt)) : "unknown";
  const parent = t.listing.parentPortalId ? `bid ${t.listing.parentPortalId}` : "the parent bid";
  const required = g.status === "fail"
    ? `parent ${parent} closed ${g.required}; this reverse auction (till ${raEnd}) is open only to sellers who qualified in that bid`
    : `${g.required} (parent ${parent}; reverse auction till ${raEnd})`;
  return { ...g, label: "Bid deadline (reverse auction)", required };
}

async function classify(ctx: RunContext, state: State): Promise<Update> {
  return withTender(ctx, state, "classify", async (t) => {
    const s = t.scorecard;
    const stale = !!s && (s.rubricVersion !== ctx.settings.rubricVersion || s.thresholdVersion !== ctx.settings.thresholds.version);
    if (done(t, "classify") && !stale) return;
    const query = [t.listing.title, t.fields.itemsSummary, ...t.fields.boq.slice(0, 40).map((b) => b.item)].join(", ");
    const products = ctx.kb.search(query, 10).map((m) => m.product);
    const { state: st, questions } = buildQuestions(t, products, ctx.kb);
    let answers: Record<string, Answer> = {};
    let scorer = "none";
    for (const sc of ctx.scorers(!!state.jevDown)) {
      try {
        answers = await sc.score(st, questions);
        scorer = sc.name;
        break;
      } catch (e) {
        if (e instanceof BudgetExceeded) throw e;
        await ctx.event("classify", `System 1 ${sc.name} unavailable (${errText(e)})${sc.name === "jev" ? "; using the fallback scorer" : ""}`, { tenderId: t.tenderId, level: "warning" });
      }
    }
    const now = new Date();
    const gates = evaluateGates(t.fields, t.claims, ctx.kb.client, now).map((g) => reverseAuctionDeadline(g, t));
    const card = scoreTender({
      tenderId: t.tenderId,
      answers,
      gates,
      fields: t.fields,
      th: ctx.settings.thresholds,
      rubricVersion: ctx.settings.rubricVersion,
      rng: seededRandom(`${t.tenderId}:${t.version}`),
      now,
      scorer,
    });
    card.matchedProducts = products.map((p) => p.id);
    card.stage = "documents";
    if (!t.documents.length && t.listing.portal !== "gem") card.reasons.push("Scored from the portal listing only: the documents need a person to download them");
    t.scorecard = card;
    t.explanation = stale || !done(t, "explain") ? null : t.explanation;
    mark(t, "classify");
    await ctx.store.save(t);
    await ctx.event("classify", `Score ${card.score} (${card.scoreMin}–${card.scoreMax}) → ${card.decision}${card.escalate ? ", sent to System 2" : ""} [${scorer}]`, { tenderId: t.tenderId });
  });
}

/**
 * Items, drawings and terms are not part of the run: it hands every open tender that still needs them to the
 * reader (reading.ts), which has its own budget per tender, so neither can use up the other's.
 */
async function briefNode(ctx: RunContext, state: State): Promise<Update> {
  if (!ctx.settings.autoRead) return {}; // off: a person starts each one
  const n = await reader(ctx.env, ctx.baseUrl).catchUp(state.only ?? undefined);
  if (n) await ctx.event("brief", `${n} tender${n === 1 ? "" : "s"} handed over to be read in full: items, drawings and terms appear on each as they are done`);
  return {};
}

async function explainNode(ctx: RunContext, state: State): Promise<Update> {
  return withTender(ctx, state, "explain", async (t) => {
    const card = t.scorecard;
    if (!card?.escalate || (done(t, "explain") && t.explanation)) return;
    const reads = await ctx.store.loadReads(t);
    if (!reads.length) {
      mark(t, "explain");
      await ctx.store.save(t);
      return;
    }
    const cap = Math.max(1, Math.ceil(ctx.settings.thresholds.maxEscalationShare * Math.max(state.total, 1)));
    if (state.escalated >= cap || ctx.budget.used) {
      if (!card.reasons.includes(QUEUED_REASON)) card.reasons.push(QUEUED_REASON);
      await ctx.store.save(t);
      await ctx.event("explain", `Write-up queued for the next run (${ctx.budget.used ? "the model budget" : "the share for write-ups"} of this run is used up)`, { tenderId: t.tenderId });
      return;
    }
    card.reasons = card.reasons.filter((r) => r !== QUEUED_REASON);
    const res = await explain(t, reads, ctx.kb, ctx.router, ctx.settings.thresholds);
    t.explanation = res.explanation;
    t.claims = [...t.claims.filter((c) => c.source !== "system2"), ...res.claims];
    mark(t, "explain");
    await ctx.store.save(t);
    await ctx.event("explain", `Write-up: ${res.claims.length} sentences, ${Math.round(res.explanation.verifiedRatio * 100)}% verified${res.explanation.hidden ? " (hidden: under the threshold)" : ""}`, { tenderId: t.tenderId });
    return { escalated: state.escalated + 1 };
  });
}

async function publish(ctx: RunContext, state: State): Promise<Update> {
  const id = state.current;
  if (!id) return {};
  const t = await ctx.store.get(id);
  if (!t) return { processed: [{ tenderId: id, version: 0, decision: null, escalated: false, errors: 1 }] };
  const hard = t.errors.filter((e) => !isSoftNote(e));
  t.status = hard.length && !t.scorecard ? "error" : t.status === "updated" ? "updated" : "scored";
  mark(t, "publish");
  await ctx.store.save(t);
  const s = t.scorecard;
  if (s?.decision === "shortlist" && state.changes[id]) {
    await notify(ctx.env, ctx.settings, {
      key: `shortlist:${id}:v${t.version}`,
      kind: "run",
      title: `Shortlisted: ${t.listing.title.slice(0, 90)}`,
      body: `Score ${s.score}. ${s.reasons[0] ?? ""}`,
      tenderId: id,
    }, ctx.baseUrl);
  }
  const doneCount = state.total - state.queue.length;
  await ctx.progress("processing", doneCount, state.total);
  return { processed: [{ tenderId: id, version: t.version, decision: s?.decision ?? null, escalated: !!s?.escalate, errors: hard.length }], current: null };
}

/** The run's totals. Written after each portal and each tender too, so its page counts along. */
function tally(r: RunSummary, s: Pick<State, "portals" | "changes" | "processed" | "escalated">): void {
  const changed = Object.values(s.changes ?? {}), done = s.processed ?? [];
  r.portals = s.portals ?? [];
  r.tendersNew = changed.filter((c) => c === "new").length;
  r.tendersUpdated = changed.filter((c) => c === "updated").length;
  r.processed = done.length;
  r.shortlisted = done.filter((p) => p.decision === "shortlist").length;
  r.review = done.filter((p) => p.decision === "review" || p.decision === "expiring").length;
  r.escalated = s.escalated ?? 0;
}
const counted = (fn: (ctx: RunContext, s: State) => Promise<Update>) => async (ctx: RunContext, state: State): Promise<Update> => {
  const u = await fn(ctx, state);
  await ctx.ledger.update(ctx.runId, (r) => tally(r, {
    portals: (u.portals as PortalResult[]) ?? state.portals, changes: (u.changes as State["changes"]) ?? state.changes,
    processed: (state.processed ?? []).concat((u.processed as Processed[]) ?? []), escalated: state.escalated,
  }));
  return u;
};

async function finalize(ctx: RunContext, state: State): Promise<Update> {
  setDoing(ctx.runId, null);
  const processed = state.processed;
  const alerts = [...new Set(state.alerts)];
  const run = await ctx.ledger.update(ctx.runId, (r) => {
    tally(r, state);
    r.costUsd = Math.round(ctx.budget.spentUsd * 10_000) / 10_000;
    r.costByModel = ctx.budget.breakdown();
    r.alerts = alerts;
    const extra = new Set(ctx.settings.portals.filter((p) => p.kind === "directory" || p.kind === "site").map((p) => p.portal));
    const badPortal = state.portals.some((p) => !["ok", "empty", "skipped"].includes(p.status) && !extra.has(p.portal));
    r.status = badPortal || processed.some((p) => p.errors) ? "partial" : "done";
    r.finishedAt = nowIso();
    r.stage = "finished";
    r.progress = { done: processed.length, total: state.total };
  });
  for (const a of alerts) {
    await notify(ctx.env, ctx.settings, { key: `alert:${ctx.runId}:${a.slice(0, 80)}`, kind: "alert", title: a }, ctx.baseUrl);
  }
  if (run) {
    await notify(ctx.env, ctx.settings, {
      key: `run:${ctx.runId}`,
      kind: "run",
      quiet: run.status === "done" && !run.shortlisted,
      title: `${run.trigger === "check" ? "Daytime check" : "Run"} ${run.status === "done" ? "finished" : "finished with problems"}: ${run.shortlisted} shortlisted, ${run.review} to review`,
      body: `${run.tendersNew} new and ${run.tendersUpdated} updated tenders; ${run.processed} processed; model cost $${run.costUsd.toFixed(2)}`,
    }, ctx.baseUrl);
    await ctx.event("finalize", `Run ${run.status}: ${run.processed} tenders processed, ${run.shortlisted} shortlisted, ${run.review} to review, ${alerts.length} alerts, $${run.costUsd.toFixed(2)} spent on models`);
  }
  return {};
}

// ------------------------------------------------------------------ build

export function buildGraph(ctx: RunContext) {
  const node = (fn: (ctx: RunContext, s: State) => Promise<Update>) => (s: State) => fn(ctx, s);
  return new StateGraph(RunState)
    .addNode("load_memory", node(loadMemory))
    .addNode("collect", node(counted(collect)))
    .addNode("triage", node(triage))
    .addNode("plan", node(plan))
    .addNode("next", node(next))
    .addNode("download", node(download))
    .addNode("read", node(readDocs))
    .addNode("extract", node(extract))
    .addNode("classify", node(classify))
    .addNode("brief", node(briefNode))
    .addNode("explain", node(explainNode))
    .addNode("publish", node(counted(publish)))
    .addNode("finalize", node(finalize))
    .addEdge(START, "load_memory")
    .addEdge("load_memory", "collect")
    .addConditionalEdges("collect", (s: State) => (s.portalIdx < ctx.settings.portals.length ? "collect" : "triage"), ["collect", "triage"])
    .addConditionalEdges("triage", (s: State) => (s.toScore?.length ? "triage" : "plan"), ["triage", "plan"])
    .addEdge("plan", "next")
    .addConditionalEdges("next", (s: State) => (s.current ? "download" : "brief"), ["download", "brief"])
    .addEdge("brief", "finalize")
    .addEdge("download", "read")
    .addEdge("read", "extract")
    .addEdge("extract", "classify")
    .addEdge("classify", "explain")
    .addEdge("explain", "publish")
    .addEdge("publish", "next")
    .addEdge("finalize", END);
}
