/**
 * "Read the documents": the pages, items and terms of one tender, started by a person and shown where they
 * are. It is not a run. It has its own budget, does not wait for a run or hold one up, and keeps its state in
 * the readings table, so leaving the page, a second click or a restart of the server changes nothing.
 */
import { getDb } from "./db";
import { readBrief } from "./extract/brief";
import { loadCompany } from "./kb/company";
import { BudgetExceeded, ChatRouter, RunBudget } from "./models/router";
import { notify } from "./notify";
import { readDocument } from "./read/document";
import { MAX_LOOKS } from "./read/ocr";
import { loadSettings } from "./settings";
import { TenderStore } from "./store";
import { nowIso } from "./time";
import { docsKey, type Tender } from "./types";

export interface Reading {
  tenderId: string;
  status: "queued" | "running" | "done" | "failed" | "stopped";
  stage: "pages" | "items" | "details";
  file: string; // the document being read
  done: number;
  total: number; // pages to look at in that document
  read: number; // scanned pages read in this try
  unread: number;
  error: string | null;
  note: string | null; // something worth knowing that did not stop it
  costUsd: number;
  attempts: number;
  by: string;
  auto?: boolean; // the agent started it, so nobody is waiting for it
  startedAt: string;
  updatedAt: string;
}

/** Render's free plan has 512 MB, enough for two PDFs at a time. */
const atOnce = (env: Env) => (env.RENDER_EXTERNAL_URL ? 2 : 4);
const MAX_ATTEMPTS = 2; // tries over server restarts, so one bad file cannot keep bringing the server down
class Stopped extends Error {}

/** What went wrong, for the person who pressed the button. */
export function plainProblem(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (e instanceof BudgetExceeded || /budget/i.test(m)) return "The budget for reading one tender ran out before it was finished";
  if (/HTTP 402|balance|credit/i.test(m)) return "The model provider's account has no credit left";
  if (/_KEY is not set|401|authentication/i.test(m)) return "No key is set for the model that reads documents";
  if (/429|529|overloaded|rate.?limit/i.test(m)) return "The model is busy right now";
  if (/timeout|timed out|fetch failed|ECONN|aborted/i.test(m)) return "The model did not answer in time";
  return "The model's answer could not be used";
}

export class Reader {
  private going = new Map<string, { stop: boolean }>();
  private spent = new Map<string, number>(); // what a reading has paid so far, between two saves
  private awake: NodeJS.Timeout | null = null;
  private closing = false;

  constructor(private env: Env, private baseUrl: string) {}

  async status(tenderId: string): Promise<Reading | null> {
    const row = await (await getDb(this.env)).prepare("SELECT json FROM readings WHERE tender_id = ?1").bind(tenderId).first<{ json: string }>();
    const r = row ? (JSON.parse(row.json) as Reading) : null;
    return r?.status === "running" ? { ...r, costUsd: Math.max(r.costUsd, this.spent.get(tenderId) ?? 0) } : r;
  }

  private async put(r: Reading): Promise<void> {
    r.updatedAt = nowIso();
    await (await getDb(this.env)).prepare("INSERT INTO readings (tender_id, status, json) VALUES (?1, ?2, ?3) ON CONFLICT (tender_id) DO UPDATE SET status = ?2, json = ?3").bind(r.tenderId, r.status, JSON.stringify(r)).run();
  }

  /** Start, or return the one already going: two clicks, or two people, share one reading. */
  async start(tenderId: string, by: string, auto = false): Promise<Reading> {
    const now = await this.status(tenderId);
    if (now && (now.status === "queued" || now.status === "running")) {
      if (auto || !now.auto || now.status !== "queued") return now;
      now.auto = false; // someone is looking at it now: it goes ahead of the agent's own queue
      await this.put(now);
      return now;
    }
    const r: Reading = { tenderId, status: "queued", stage: "pages", file: "", done: 0, total: 0, read: 0, unread: 0, error: null, note: null, costUsd: 0, attempts: 1, by, auto, startedAt: nowIso(), updatedAt: "" };
    await this.put(r);
    void this.pump();
    return r;
  }

  async stop(tenderId: string): Promise<void> {
    const job = this.going.get(tenderId);
    if (job) job.stop = true;
    const r = await this.status(tenderId);
    if (r && (r.status === "queued" || r.status === "running")) await this.put({ ...r, status: "stopped" });
  }

  /** After a restart: go on with what was being read. Pages already read are kept. */
  async resume(): Promise<void> {
    const rows = await (await getDb(this.env)).prepare("SELECT json FROM readings WHERE status IN ('queued', 'running')").all<{ json: string }>();
    for (const { json } of rows.results) {
      const r = JSON.parse(json) as Reading;
      if (r.status === "running" && r.attempts >= MAX_ATTEMPTS) await this.put({ ...r, status: "failed", error: "The server stopped twice while reading this tender. A very large PDF can do that" });
      else await this.put({ ...r, status: "queued", attempts: r.attempts + (r.status === "running" ? 1 : 0) });
    }
    void this.pump();
  }

  /** The agent's own waiting list; what a person asked for stays. */
  private async dropQueue(error: string): Promise<void> {
    const rows = await (await getDb(this.env)).prepare("SELECT json FROM readings WHERE status = 'queued'").all<{ json: string }>();
    for (const { json } of rows.results) {
      const r = JSON.parse(json) as Reading;
      if (r.auto) await this.put({ ...r, status: "failed", error });
    }
  }

  /** Every open tender someone may bid on whose documents were never read, or have changed since. */
  async catchUp(only?: string[]): Promise<number> {
    const store = new TenderStore(this.env);
    const rows = await (await getDb(this.env))
      .prepare("SELECT tender_id FROM tenders WHERE duplicate_of IS NULL AND deleted_at IS NULL AND bid_end_at > ?1 AND decision IN ('shortlist', 'review', 'expiring') ORDER BY score IS NULL, score DESC")
      .bind(new Date().toISOString())
      .all<{ tender_id: string }>();
    let n = 0;
    for (const id of new Set([...(only ?? []), ...rows.results.map((x) => x.tender_id)])) {
      const t = await store.get(id);
      if (!t?.documents.length || (t.brief?.total && t.briefKey === docsKey(t))) continue;
      await this.start(id, "The agent", true);
      n++;
    }
    return n;
  }

  close() {
    this.closing = true;
    if (this.awake) clearInterval(this.awake);
  }

  private async pump(): Promise<void> {
    if (this.closing || this.going.size >= atOnce(this.env)) return;
    const db = await getDb(this.env);
    const rows = await db.prepare("SELECT json FROM readings WHERE status = 'queued'").all<{ json: string }>();
    const next = rows.results.map((x) => JSON.parse(x.json) as Reading).filter((r) => !this.going.has(r.tenderId)).sort((a, b) => Number(!!a.auto) - Number(!!b.auto) || a.startedAt.localeCompare(b.startedAt))[0];
    if (!next || this.going.size >= atOnce(this.env)) return;
    const job = { stop: false };
    this.going.set(next.tenderId, job);
    // Render's free plan stops a server nobody calls for 15 minutes
    const self = this.env.RENDER_EXTERNAL_URL;
    if (self && !this.awake) this.awake = setInterval(() => void fetch(`${self}/health`, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined), 5 * 60_000);
    void this.work(next, job).catch((e) => console.error("Reading:", e)).finally(() => {
      this.going.delete(next.tenderId);
      if (!this.going.size && this.awake) {
        clearInterval(this.awake);
        this.awake = null;
      }
      void this.pump();
    });
    void this.pump();
  }

  private async work(r: Reading, job: { stop: boolean }): Promise<void> {
    const store = new TenderStore(this.env);
    const [settings] = await Promise.all([loadSettings(this.env), loadCompany(this.env)]);
    const budget = new RunBudget(settings.budgetUsdPerRead);
    budget.onSpend = () => this.spent.set(r.tenderId, budget.spentUsd);
    this.spent.delete(r.tenderId);
    const router = new ChatRouter(this.env, settings, budget);
    const go = async (change: Partial<Reading>) => {
      if (job.stop) throw new Stopped();
      Object.assign(r, change, { costUsd: budget.spentUsd });
      await this.put(r);
    };
    let title = "";
    try {
      await go({ status: "running", stage: "pages" });
      const t = await store.get(r.tenderId);
      if (!t?.documents.length) throw new Error("no documents");
      title = t.listing.title;
      let looks = MAX_LOOKS;
      let problem: string | null = null;
      for (const d of t.documents) {
        await go({ file: d.fileId, done: 0, total: 0 });
        const x = await readDocument({ store, router, settings }, t, d, { looks, affordable: () => !job.stop && budget.spentUsd < budget.capUsd * 0.6, onHeader: () => undefined, onPages: (done, total) => go({ done, total }) });
        looks -= x.looked;
        r.read += x.read;
        r.unread += x.unread;
        problem ??= x.state === "skipped" ? "one document is too heavy for this server to open" : x.problem;
      }
      if (router.refused) r.note = `OpenRouter did not read the pages (${plainProblem(new Error(router.refused)).toLowerCase()}), so Claude did`;
      if (r.unread && problem) r.note = `${r.unread} page${r.unread === 1 ? " was" : "s were"} not read: ${plainProblem(new Error(problem)).toLowerCase()}`;
      await go({ stage: "items", file: "", done: 0, total: 0 });
      const reads = await store.loadReads(t);
      if (!reads.some((x) => x.pages.some((p) => p.text.trim()))) throw new Error(problem ?? "empty");
      const brief = await readBrief(t, reads, router, () => void go({ stage: "details" }).catch(() => undefined));
      if (job.stop) throw new Stopped();
      const fresh = await store.get(r.tenderId); // someone may have changed the tender in the meantime
      if (!fresh) return;
      Object.assign(fresh, { brief, briefAt: nowIso(), briefKey: docsKey(t), briefProblem: null } satisfies Partial<Tender>);
      await store.save(fresh);
      await this.put({ ...r, status: "done", costUsd: budget.spentUsd });
      const n = brief.items.length;
      await notify(this.env, settings, { key: `read:${r.tenderId}:${r.startedAt}`, kind: "run", quiet: r.auto, title: `Documents read: ${title.slice(0, 80)}`, body: `${n} item${n === 1 ? "" : "s"} and ${brief.terms.length} terms`, tenderId: r.tenderId }, this.baseUrl);
    } catch (e) {
      if (this.closing) return; // the next start goes on with it
      if (e instanceof Stopped || job.stop) return void (await this.put({ ...r, status: "stopped", costUsd: budget.spentUsd }));
      const m = e instanceof Error ? e.message : "";
      console.error(`Reading ${r.tenderId}:`, m);
      const error = m === "no documents" ? "This tender has no documents to read" : m === "empty" ? "No text could be found in these documents" : plainProblem(e);
      await this.put({ ...r, status: "failed", error, costUsd: budget.spentUsd });
      if (r.auto) {
        // no credit or no key: the rest of the queue would fail the same way, so say it once and stop
        if (/credit|key/i.test(error)) {
          await this.dropQueue(error);
          await notify(this.env, settings, { key: `read-stopped:${nowIso().slice(0, 10)}`, kind: "alert", title: "The agent stopped reading documents", body: `${error}. It tries again in the next run.` }, this.baseUrl);
        }
        return;
      }
      if (title) await notify(this.env, settings, { key: `read:${r.tenderId}:${r.startedAt}`, kind: "alert", title: `Not read: ${title.slice(0, 80)}`, body: `${error}. The pages read so far are kept.`, tenderId: r.tenderId }, this.baseUrl);
    }
  }
}

const made = new WeakMap<object, Reader>();
export function reader(env: Env, baseUrl = ""): Reader {
  let r = made.get(env);
  if (!r) made.set(env, (r = new Reader(env, baseUrl)));
  return r;
}
