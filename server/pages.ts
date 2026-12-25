/** What each page of the dashboard shows, one request a page. The sidebar's data comes along as `shell`. */
import { Hono, type Context } from "hono";
import { getDb } from "../src/agent/db";
import { companyUpdated, listCompanyDocs, loadCompany } from "../src/agent/kb/company";
import { Ledger } from "../src/agent/ledger";
import { unreadCount } from "../src/agent/notify";
import { keyStatus, loadSettings } from "../src/agent/settings";
import type { SpaceResult } from "../src/agent/space";
import { TenderStore } from "../src/agent/store";
import type { Tender } from "../src/agent/types";
import { boardItems, laneCounts, portalsInUse } from "../src/lib/board";
import { defaultLane, LANES, pageSize, type LaneId } from "../src/lib/lanes";
import type * as V from "../src/lib/views";
import { env, type App } from "./context";

const OPEN = "duplicate_of IS NULL AND (bid_end_at IS NULL OR bid_end_at > ?1)";
const WAITING = `${OPEN} AND human_decision IS NULL AND decision IN ('shortlist','review','expiring')`;
const ahead = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

async function shell(c: Context<App>): Promise<V.Shell> {
  const db = await getDb(env);
  const [running, last, waiting, unread, note] = await Promise.all([
    db.prepare("SELECT data FROM runs WHERE status = 'running' ORDER BY started_at DESC LIMIT 1").first<{ data: string }>(),
    db.prepare("SELECT data FROM runs WHERE status != 'running' ORDER BY started_at DESC LIMIT 1").first<{ data: string }>(),
    db.prepare(`SELECT COUNT(*) AS n FROM tenders WHERE ${WAITING}`).bind(ahead(0)).first<{ n: number }>(),
    unreadCount(env),
    db.prepare("SELECT MAX(id) AS id FROM notifications").first<{ id: number | null }>(),
  ]);
  return {
    user: c.get("user"),
    role: c.get("role"),
    run: running ? JSON.parse(running.data) : null,
    lastRun: last ? JSON.parse(last.data) : null,
    waiting: waiting?.n ?? 0,
    unread,
    lastNote: note?.id ?? 0,
  };
}

/** A tender without the parts a list never shows (every claim, the bill of quantities). */
const slim = (t: Tender): Tender => ({ ...t, claims: [], chunksRead: [], documents: [], skippedLinks: [], fields: { ...t.fields, boq: [], claimIds: {} } });

export const pages = new Hono<App>();

pages.get("/shell", async (c) => c.json({ shell: await shell(c) } satisfies V.ShellView));

pages.get("/board", async (c) => {
  const db = await getDb(env);
  const now = ahead(0);
  const closing = "FROM tenders WHERE duplicate_of IS NULL AND bid_end_at > ?1 AND bid_end_at <= ?2 AND COALESCE(decision,'') NOT IN ('reject','ineligible')";
  const [sh, counts, portals, runs, week, waiting, bids, urgent] = await Promise.all([
    shell(c),
    laneCounts(env),
    portalsInUse(env),
    new Ledger(env).recentRuns(12),
    db.prepare(`SELECT COUNT(*) AS n, MIN(bid_end_at) AS next ${closing}`).bind(now, ahead(168)).first<{ n: number; next: string | null }>(),
    db.prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN reviewed_at IS NULL THEN 1 ELSE 0 END) AS unopened FROM tenders WHERE ${WAITING}`).bind(now).first<{ n: number; unopened: number | null }>(),
    db.prepare("SELECT COUNT(*) AS n FROM tenders WHERE human_decision = 'bid' AND bid_end_at > ?1").bind(now).first<{ n: number }>(),
    db.prepare(`SELECT COUNT(*) AS n ${closing}`).bind(now, ahead(72)).first<{ n: number }>(),
  ]);
  const asked = c.req.query("lane") as LaneId | undefined;
  const lane = LANES.some((l) => l.id === asked) ? asked! : defaultLane(counts);
  const sort = c.req.query("sort");
  const page = Math.max(1, Math.min(1000, Math.floor(Number(c.req.query("page"))) || 1));
  const { items, total } = await boardItems(env, {
    lane,
    q: c.req.query("q") ?? "",
    portal: c.req.query("portal") ?? "",
    sort: sort === "deadline" || sort === "newest" ? sort : "score",
    page,
    size: pageSize(c.req.query("size")),
  });
  return c.json({
    shell: sh, lane, counts, portals, page,
    items: items.map((i) => ({ ...i, tender: slim(i.tender) })),
    matching: total,
    last: runs.find((r) => r.status !== "running") ?? null,
    // Portal health comes from the last run that searched them (a re-score of one tender visits none).
    lastSearch: runs.find((r) => r.status !== "running" && r.portals.length > 0) ?? null,
    closing: week ?? { n: 0, next: null },
    waiting: { n: waiting?.n ?? 0, unopened: waiting?.unopened ?? 0 },
    decidedBid: bids?.n ?? 0,
    urgent: urgent?.n ?? 0,
  } satisfies V.BoardView);
});

pages.get("/runs", async (c) => {
  const size = Math.min(100, Math.max(1, Math.floor(Number(c.req.query("size"))) || 20));
  const page = Math.max(1, Math.floor(Number(c.req.query("page"))) || 1);
  const ledger = new Ledger(env);
  const [sh, runs, totals] = await Promise.all([shell(c), ledger.recentRuns(size, (page - 1) * size), ledger.runCount()]);
  return c.json({ shell: sh, runs, totals } satisfies V.RunsView);
});

pages.get("/runs/:id", async (c) => {
  const ledger = new Ledger(env);
  const [sh, run, events] = await Promise.all([shell(c), ledger.getRun(c.req.param("id")), ledger.events(c.req.param("id"), 0, 2000)]);
  return run ? c.json({ shell: sh, run, events } satisfies V.RunView) : c.json({ error: "Run not found" }, 404);
});

pages.get("/tenders/:id", async (c) => {
  const id = c.req.param("id");
  const store = new TenderStore(env);
  const row = await store.row(id);
  if (!row) return c.json({ error: "Tender not found" }, 404);
  const db = await getDb(env);
  if (!row.reviewed_at && c.get("role") !== "viewer") await db.prepare("UPDATE tenders SET reviewed_at = ?2 WHERE tender_id = ?1 AND reviewed_at IS NULL").bind(id, ahead(0)).run();
  const [sh, changes, decisions, others] = await Promise.all([
    shell(c),
    store.changes(id),
    db.prepare("SELECT decision, reason, by, at FROM decisions WHERE tender_id = ?1 ORDER BY id DESC").bind(id).all<V.TenderView["decisions"][number]>(),
    db.prepare(`SELECT tender_id, title, score FROM tenders WHERE tender_id != ?2 AND ${OPEN} ORDER BY score IS NULL, score DESC LIMIT 60`).bind(ahead(0), id).all<V.TenderView["others"][number]>(),
  ]);
  const { data, ...rest } = row;
  return c.json({ shell: sh, row: rest, tender: JSON.parse(data), changes, decisions: decisions.results, others: others.results } satisfies V.TenderView);
});

pages.get("/tender/:id", async (c) => {
  const [sh, tender] = await Promise.all([shell(c), new TenderStore(env).get(c.req.param("id"))]);
  return tender ? c.json({ shell: sh, tender } satisfies V.DocView) : c.json({ error: "Tender not found" }, 404);
});

pages.get("/compare", async (c) => {
  const store = new TenderStore(env);
  const [sh, a, b] = await Promise.all([shell(c), store.get(c.req.query("a") ?? ""), store.get(c.req.query("b") ?? "")]);
  return c.json({ shell: sh, a: a && slim(a), b: b && slim(b) } satisfies V.CompareView);
});

pages.get("/ask", async (c) => {
  const ids = [...new Set(c.req.queries("t") ?? [])].filter(Boolean).slice(0, 3);
  const store = new TenderStore(env);
  const db = await getDb(env);
  type Row = { id: string; question: string; answer: string; by: string; created_at: string };
  const [sh, tenders, history, pick] = await Promise.all([
    shell(c),
    Promise.all(ids.map((id) => store.get(id))),
    ids.length
      ? db.prepare("SELECT id, question, answer, by, created_at FROM asks WHERE tender_ids = ?1 ORDER BY created_at ASC LIMIT 40").bind(ids.slice().sort().join(",")).all<Row>()
      : { results: [] as Row[] },
    db.prepare(`SELECT tender_id, title, score, bid_end_at, portal FROM tenders WHERE ${OPEN} ORDER BY score IS NULL, score DESC, bid_end_at LIMIT 80`).bind(ahead(0)).all<V.AskView["pick"][number]>(),
  ]);
  return c.json({
    shell: sh,
    tenders: tenders.filter((t) => t !== null).map(slim),
    history: history.results.map((h) => ({ ...h, answer: JSON.parse(h.answer) as SpaceResult })),
    pick: pick.results.filter((p) => !ids.includes(p.tender_id)),
  } satisfies V.AskView);
});

pages.get("/notifications", async (c) => {
  const db = await getDb(env);
  const [sh, notes] = await Promise.all([
    shell(c),
    db.prepare("SELECT id, kind, title, body, tender_id, created_at, read_at FROM notifications ORDER BY id DESC LIMIT 100").all<V.NotificationsView["notes"][number]>(),
  ]);
  return c.json({ shell: sh, notes: notes.results } satisfies V.NotificationsView);
});

pages.get("/settings", async (c) => {
  const [sh, settings] = await Promise.all([shell(c), loadSettings(env)]);
  // whoever holds the webhook address can post to the team's Slack
  if (c.get("role") === "viewer") settings.notifyWebhook = "";
  return c.json({ shell: sh, settings, keys: keyStatus(env) } satisfies V.SettingsView);
});

pages.get("/company", async (c) => {
  const [sh, company, updated, docs] = await Promise.all([shell(c), loadCompany(env), companyUpdated(env), listCompanyDocs(env)]);
  return c.json({ shell: sh, company, updated, docs } satisfies V.CompanyView);
});
