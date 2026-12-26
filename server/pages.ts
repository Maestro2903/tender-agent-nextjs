/** What each page of the dashboard shows, one request a page; /shell is the sidebar's. */
import type { RunSummary } from "../src/agent/types";
import { activity } from "./activity";
import { Hono, type Context } from "hono";
import { priceOptions } from "../src/agent/bids/pricing";
import { lastCheck } from "../src/agent/daycheck";
import { withSpent } from "../src/agent/now";
import { nextRunAt } from "../src/agent/scheduler";
import { type Bid, Bids } from "../src/agent/bids/store";
import { getDb } from "../src/agent/db";
import { getKb, type Product } from "../src/agent/kb";
import { companyUpdated, listCompanyDocs, loadCompany } from "../src/agent/kb/company";
import { Ledger } from "../src/agent/ledger";
import { HEARD, unreadCount } from "../src/agent/notify";
import { keyStatus, loadSettings } from "../src/agent/settings";
import type { SpaceResult } from "../src/agent/space";
import { TenderStore } from "../src/agent/store";
import type { Tender } from "../src/agent/types";
import { boardItems, laneCounts, portalsInUse } from "../src/lib/board";
import { bidState, GROUPS } from "../src/lib/bids";
import { buyerLine, DOC_LABEL, shortCompany, tidyTitle, titleLine } from "../src/lib/format";
import { defaultLane, LANES, pageSize, type LaneId } from "../src/lib/lanes";
import type * as V from "../src/lib/views";
import { can, env, publicUrl, type App } from "./context";
import { dataView } from "./data";
import { inboxItems } from "./inbox";
import { stepMissing } from "./me";
import { officeView, roles } from "./office";
import { afterView } from "./orders";
import { TRASH, unheard } from "../src/lib/access";

const OPEN = "duplicate_of IS NULL AND deleted_at IS NULL AND (bid_end_at IS NULL OR bid_end_at > ?1)";
const WAITING = `${OPEN} AND human_decision IS NULL AND decision IN ('shortlist','review','expiring')`;
const ahead = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

export async function shell(c: Context<App>): Promise<V.Shell> {
  const db = await getDb(env);
  const [running, last, waiting, unread, note, bids, settings, inbox, company] = await Promise.all([
    db.prepare("SELECT data FROM runs WHERE status = 'running' ORDER BY started_at DESC LIMIT 1").first<{ data: string }>(),
    db.prepare("SELECT data FROM runs WHERE status != 'running' ORDER BY started_at DESC LIMIT 1").first<{ data: string }>(),
    db.prepare(`SELECT COUNT(*) AS n FROM tenders WHERE ${WAITING}`).bind(ahead(0)).first<{ n: number }>(),
    unreadCount(env, c.get("perms")),
    db.prepare("SELECT MAX(id) AS id FROM notifications").first<{ id: number | null }>(),
    db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM bids WHERE status IN ('price', 'needs_person'))
         + (SELECT COUNT(*) FROM tenders t WHERE human_decision = 'bid' AND deleted_at IS NULL AND bid_end_at > ?1 AND NOT EXISTS (SELECT 1 FROM bids b WHERE b.tender_id = t.tender_id AND b.status != 'withdrawn')) AS n`,
      )
      .bind(ahead(0))
      .first<{ n: number }>(),
    loadSettings(env),
    inboxItems(c.get("user"), c.get("perms")),
    loadCompany(env),
  ]);
  // what a run cost and what went wrong in it belong to Agent runs
  const seen = (r: { data: string } | null | undefined): RunSummary | null => {
    const run = r ? withSpent(JSON.parse(r.data) as RunSummary) : null;
    return run && !can(c, "activity.see") ? { ...run, costUsd: 0, costByModel: [], alerts: [] } : run;
  };
  return {
    company: shortCompany(company.profile?.legal_name || company.name),
    user: c.get("user"),
    role: c.get("role"),
    roleName: c.get("person") || c.get("role") !== "admin" ? (await roles.get(c.get("role")))?.name ?? "No role" : "Owner",
    can: c.get("perms"),
    own: !!c.get("person"),
    run: seen(running),
    lastRun: seen(last),
    nextRun: nextRunAt(settings),
    waiting: waiting?.n ?? 0,
    unread,
    inbox: inbox.filter((i) => !i.snoozed).length,
    bids: can(c, "bids.see") ? bids?.n ?? 0 : 0,
    lastNote: note?.id ?? 0,
  };
}

/** A tender without the parts a list never shows (every claim, the bill of quantities). */
const slim = (t: Tender): Tender => ({ ...t, claims: [], brief: null, chunksRead: [], documents: [], skippedLinks: [], fields: { ...t.fields, boq: [], claimIds: {} } });

export const pages = new Hono<App>();

pages.get("/shell", async (c) => c.json((await shell(c)) satisfies V.Shell));

pages.get("/board", async (c) => {
  const db = await getDb(env);
  const now = ahead(0);
  const closing = "FROM tenders WHERE duplicate_of IS NULL AND deleted_at IS NULL AND bid_end_at > ?1 AND bid_end_at <= ?2 AND COALESCE(decision,'') NOT IN ('reject','ineligible')";
  const [counts, portals, runs, week, waiting, bids, urgent] = await Promise.all([
    laneCounts(env),
    portalsInUse(env),
    new Ledger(env).recentRuns(12),
    db.prepare(`SELECT COUNT(*) AS n, MIN(bid_end_at) AS next ${closing}`).bind(now, ahead(168)).first<{ n: number; next: string | null }>(),
    db.prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN reviewed_at IS NULL THEN 1 ELSE 0 END) AS unopened FROM tenders WHERE ${WAITING}`).bind(now).first<{ n: number; unopened: number | null }>(),
    db.prepare("SELECT COUNT(*) AS n FROM tenders WHERE human_decision = 'bid' AND deleted_at IS NULL AND bid_end_at > ?1").bind(now).first<{ n: number }>(),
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
    viewer: !can(c, "tenders.edit"),
    lane, counts, portals, page,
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
  const [runs, totals, check] = await Promise.all([ledger.recentRuns(size, (page - 1) * size), ledger.runCount(), lastCheck(env)]);
  return c.json({ runs, totals, check } satisfies V.RunsView);
});

pages.get("/runs/:id", async (c) => {
  const ledger = new Ledger(env);
  const [run, events] = await Promise.all([ledger.getRun(c.req.param("id")), ledger.events(c.req.param("id"), 0, 2000)]);
  const ids = [...new Set(events.map((e) => e.tenderId).filter((x) => x !== null))];
  const named = ids.length ? (await (await getDb(env)).prepare("SELECT tender_id, ref_no, title FROM tenders WHERE tender_id = ANY(string_to_array(?1, chr(10)))").bind(ids.join("\n")).all<{ tender_id: string; ref_no: string; title: string }>()).results : [];
  const tenders = Object.fromEntries(named.map((t) => [t.tender_id, { ref: t.ref_no, title: tidyTitle(t.title) }]));
  return run ? c.json({ run, events, tenders } satisfies V.RunView) : c.json({ error: "Run not found" }, 404);
});

pages.get("/tenders/:id", async (c) => {
  const id = c.req.param("id");
  const store = new TenderStore(env);
  const row = await store.row(id);
  if (!row) return c.json({ error: "Tender not found" }, 404);
  const db = await getDb(env);
  if (!row.reviewed_at && can(c, "tenders.edit")) await db.prepare("UPDATE tenders SET reviewed_at = ?2 WHERE tender_id = ?1 AND reviewed_at IS NULL").bind(id, ahead(0)).run();
  const bids = new Bids(env);
  const [changes, decisions, others, bid, notes, tasks] = await Promise.all([
    store.changes(id),
    db.prepare("SELECT decision, reason, by, at FROM decisions WHERE tender_id = ?1 ORDER BY id DESC").bind(id).all<V.TenderView["decisions"][number]>(),
    db.prepare(`SELECT tender_id, title, ref_no, buyer_org, score, bid_end_at FROM tenders WHERE tender_id != ?2 AND ${OPEN} ORDER BY score IS NULL, score DESC LIMIT 300`).bind(ahead(0), id).all<V.TenderView["others"][number]>(),
    bids.forTender(id),
    db.prepare("SELECT id, body, by, at, edited_at FROM notes WHERE tender_id = ?1 ORDER BY at DESC").bind(id).all<V.TenderView["notes"][number]>(),
    db.prepare("SELECT id, title, by, at, done_at, done_by FROM tasks WHERE tender_id = ?1 ORDER BY at").bind(id).all<V.TenderView["tasks"][number]>(),
    loadCompany(env),
  ]);
  const { data, edits, ...rest } = row;
  const tender = JSON.parse(data) as Tender;
  if (tender.brief && !tender.brief.total) tender.brief = null; // read before quantities were checked: read it again
  const kb = getKb();
  const more = await officeView(tender, c.get("perms")), after = await afterView(tender, c.get("perms"));
  const matched = (tender.scorecard?.matchedProducts ?? []).slice(0, 6).map((p) => kb.product(p)).filter((p) => !!p);
  return c.json({
    row: { ...rest, edits: null }, tender, changes, decisions: decisions.results, others: others.results,
    me: c.get("user"),
    edits: edits ? JSON.parse(edits) : {},
    notes: notes.results,
    tasks: tasks.results,
    matched: matched.length > 0,
    activity: await activity(id),
    fits: (tender.brief?.items ?? []).map((i) => !can(c, "products.see") ? null : kb.search(i.name, 1)[0]?.product ?? null),
    products: !can(c, "products.see") ? [] : matched.length ? matched : kb.search([tender.listing.title, tender.fields.itemsSummary, ...tender.fields.boq.slice(0, 40).map((b) => b.item)].join(", "), 4).map((m) => m.product),
    bid: !can(c, "bids.see") ? null : bid && { bid, events: await bids.events(bid.id) },
    viewer: !can(c, "tenders.edit"),
    can: c.get("perms"),
    office: more,
    pricing: row.human_decision === "bid" && can(c, "bids.see") ? priceOptions(tender, getKb()) : null,
    after,
    needsTwoStep: can(c, "approve") && (await stepMissing(c)),
  } satisfies V.TenderView);
});

pages.get("/tender/:id", async (c) => {
  const tender = await new TenderStore(env).get(c.req.param("id"));
  return tender ? c.json({ tender } satisfies V.DocView) : c.json({ error: "Tender not found" }, 404);
});

pages.get("/compare", async (c) => {
  const store = new TenderStore(env);
  const [a, b] = await Promise.all([store.get(c.req.query("a") ?? ""), store.get(c.req.query("b") ?? "")]);
  return c.json({ a: a && slim(a), b: b && slim(b) } satisfies V.CompareView);
});

pages.get("/ask", async (c) => {
  const store = new TenderStore(env);
  const db = await getDb(env);
  const user = c.get("user");
  const thread = c.req.query("c") ?? crypto.randomUUID();
  type Row = { id: string; tender_ids: string; question: string; answer: string; by: string; created_at: string };
  // a chat is its owner's: someone else's address opens an empty one
  const rows = c.req.query("c")
    ? (await db.prepare("SELECT id, tender_ids, question, answer, by, created_at FROM asks WHERE thread = ?1 AND by = ?2 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 40").bind(thread, user).all<Row>()).results.reverse()
    : [];
  const ids = [...new Set(rows.length ? rows[0].tender_ids.split(",") : c.req.queries("t") ?? [])].filter(Boolean).slice(0, 3);
  const history = rows.map(({ tender_ids: _, ...h }) => ({ ...h, answer: JSON.parse(h.answer) as SpaceResult }));
  // newest answer first, so the tenders being discussed now are on top
  const numbers = [...new Set(history.toReversed().flatMap((h) => h.answer.answer.match(/GEM\/\d{4}\/[A-Z]\/\d+/g) ?? []))].slice(0, 12);
  const [tenders, chats, pick, about] = await Promise.all([
    Promise.all(ids.map((id) => store.get(id))),
    db
      .prepare("SELECT thread, MAX(created_at) AS at, COALESCE((SELECT n.title FROM chat_names n WHERE n.thread = asks.thread AND n.by = ?1), (ARRAY_AGG(question ORDER BY created_at))[1]) AS title FROM asks WHERE by = ?1 AND deleted_at IS NULL GROUP BY thread ORDER BY at DESC LIMIT 60")
      .bind(user)
      .all<V.AskView["chats"][number]>(),
    db.prepare(`SELECT tender_id, title, ref_no, buyer_org, score, bid_end_at FROM tenders WHERE ${OPEN} ORDER BY score IS NULL, score DESC, bid_end_at LIMIT 300`).bind(ahead(0)).all<V.AskView["pick"][number]>(),
    numbers.length || ids.length
      ? db
          .prepare("SELECT tender_id, title, ref_no, score, bid_end_at, human_decision FROM tenders WHERE duplicate_of IS NULL AND deleted_at IS NULL AND (ref_no = ANY(string_to_array(?1, ',')) OR tender_id = ANY(string_to_array(?2, ',')))")
          .bind(numbers.join(","), ids.join(","))
          .all<V.AskView["about"][number]>()
      : { results: [] as V.AskView["about"] },
  ]);
  const place = (t: V.AskView["about"][number]) => (ids.includes(t.tender_id) ? -1 : numbers.indexOf(t.ref_no));
  return c.json({
    thread,
    fresh: crypto.randomUUID(),
    tenders: tenders.filter((t) => t !== null).map(slim),
    chats: chats.results,
    about: about.results.sort((a, b) => place(a) - place(b)),
    history,
    pick: pick.results.filter((p) => !ids.includes(p.tender_id)),
  } satisfies V.AskView);
});

pages.get("/notifications", async (c) => {
  const db = await getDb(env);
  const [notes] = await Promise.all([
    db.prepare(`SELECT id, key, kind, title, body, tender_id, created_at, read_at FROM notifications WHERE ${HEARD(1)} ORDER BY id DESC LIMIT 100`).bind(unheard(c.get("perms"))).all<V.NotificationsView["notes"][number]>(),
  ]);
  return c.json({ viewer: !can(c, "tenders.edit"), notes: notes.results } satisfies V.NotificationsView);
});

pages.get("/settings", async (c) => {
  const settings = await loadSettings(env);
  // whoever holds the webhook address can post to the team's Slack
  // and the calendar's address, or people's email addresses, are not for the shared demo login either
  const admin = can(c, "settings.edit");
  if (!admin) Object.assign(settings, { notifyWebhook: "", alertEmails: [], calendarKey: "" });
  return c.json({ admin, settings, keys: keyStatus(env), data: await dataView(), calendar: settings.calendarKey ? `${publicUrl}/api/calendar/${settings.calendarKey}.ics` : null } satisfies V.SettingsView);
});

pages.get("/company", async (c) => {
  const [company, updated, docs] = await Promise.all([loadCompany(env), companyUpdated(env), listCompanyDocs(env)]);
  return c.json({ company, updated, docs, viewer: !can(c, "company.edit") } satisfies V.CompanyView);
});

pages.get("/inbox", async (c) => c.json({ items: await inboxItems(c.get("user"), c.get("perms")), viewer: !can(c, "tenders.edit"), me: c.get("user") } satisfies V.InboxView));

/** Every bid, what needs someone first, then the newest result. Tenders marked Bid that nobody took are apart. */
async function bidList(): Promise<Pick<V.BidsView, "bids" | "undecided" | "now">> {
  const db = await getDb(env);
  const [bids, undecided] = await Promise.all([
    db.prepare("SELECT b.*, t.title, t.ref_no, t.portal, t.bid_end_at, t.version, t.buyer_org AS buyer FROM bids b JOIN tenders t ON t.tender_id = b.tender_id WHERE t.deleted_at IS NULL ORDER BY b.updated_at DESC LIMIT 500").all<V.BidsView["bids"][number]>(),
    db
      .prepare("SELECT tender_id, title, ref_no, bid_end_at, buyer_org AS buyer FROM tenders t WHERE human_decision = 'bid' AND deleted_at IS NULL AND bid_end_at > ?1 AND NOT EXISTS (SELECT 1 FROM bids b WHERE b.tender_id = t.tender_id) ORDER BY bid_end_at")
      .bind(ahead(0))
      .all<V.BidsView["undecided"][number]>(),
  ]);
  const now = Date.now(), seen = new Set<string>();
  // the latest bid of each tender: an earlier one that was withdrawn is part of its history
  const live = bids.results.sort((a, b) => +(a.status === "withdrawn") - +(b.status === "withdrawn")).filter((b) => !seen.has(b.tender_id) && seen.add(b.tender_id));
  const order = GROUPS.map((g) => g.id), at = (b: (typeof live)[number]) => order.indexOf(bidState(b, b.version, b.bid_end_at, now).group), soon = (b: (typeof live)[number]) => (at(b) === 0 ? b.bid_end_at ?? "9999" : "");
  live.sort((a, b) => at(a) - at(b) || soon(a).localeCompare(soon(b)) || b.updated_at.localeCompare(a.updated_at));
  return { bids: live, undecided: undecided.results, now };
}
pages.get("/bids", async (c) => c.json({ viewer: !can(c, "bids.edit"), ...(await bidList()) } satisfies V.BidsView));
pages.get("/bids/:id", async (c) => {
  const id = c.req.param("id"), db = await getDb(env), store = new Bids(env);
  const row = await db.prepare("SELECT data, human_decision, version, bid_end_at, score FROM tenders WHERE tender_id = ?1 AND deleted_at IS NULL").bind(id).first<{ data: string; human_decision: string | null; version: number; bid_end_at: string | null; score: number | null }>();
  const bid = row && ((await store.forTender(id)) ?? (await db.prepare("SELECT * FROM bids WHERE tender_id = ?1 ORDER BY updated_at DESC LIMIT 1").bind(id).first<Bid>()));
  if (!row || (!bid && row.human_decision !== "bid")) return c.json({ error: "There is no bid here" }, 404);
  await loadCompany(env);
  const t = JSON.parse(row.data) as Tender, l = t.listing, list = await bidList();
  return c.json({
    viewer: !can(c, "bids.edit"), admin: can(c, "approve"), needsTwoStep: can(c, "approve") && (await stepMissing(c)), now: list.now, ids: [...list.undecided, ...list.bids].map((x) => x.tender_id),
    bid, events: bid ? await store.events(bid.id) : [], pricing: row.human_decision === "bid" ? priceOptions(t, getKb()) : null, order: bid?.outcome === "won" && can(c, "orders.see"),
    tender: {
      id, title: titleLine(l.title) || l.refNo, ref: l.refNo, gem: /^GEM\//.test(l.refNo), version: row.version, ends: row.bid_end_at, buyer: buyerLine(l.buyerOrg), dept: [l.buyerDept, l.buyerOffice].filter((x) => x && x !== l.buyerOrg).join(", "),
      place: t.fields.deliveryLocation || l.location, estimate: t.fields.estimatedValueInr, emd: t.fields.emdAmountInr, quantity: t.fields.totalQuantity ?? l.quantity, score: row.score, docs: t.documents.slice(0, 6).map((d) => ({ id: d.fileId, label: DOC_LABEL[d.kind] ?? "Document" })),
    },
  } satisfies V.BidView);
});

/** Open tenders each product was matched to, best score first. */
async function demand(): Promise<Map<string, V.ProductTender[]>> {
  const db = await getDb(env);
  const rows = await db
    .prepare(`SELECT tender_id, title, ref_no, score, decision, bid_end_at, data::json->'scorecard'->>'matchedProducts' AS matched FROM tenders WHERE ${OPEN} AND decision IN ('shortlist','review','expiring') ORDER BY score IS NULL, score DESC`)
    .bind(ahead(0))
    .all<V.ProductTender & { matched: string | null }>();
  const out = new Map<string, V.ProductTender[]>();
  for (const { matched, ...t } of rows.results) for (const id of new Set(JSON.parse(matched ?? "[]") as string[])) out.set(id, [...(out.get(id) ?? []), t]);
  return out;
}
/** Our licence for each standard a product names. */
function cover(p: Product): V.ProductView["standards"] {
  const bis = getKb().client.bis ?? [];
  const key = (s: string) => s.replace(/\D*(\d+).*/, "$1");
  return p.standards.map((name) => {
    const own = bis.filter((b) => /\d/.test(name) && key(b.standard) === key(name)).sort((a, b) => (b.valid_till ?? "").localeCompare(a.valid_till ?? ""))[0];
    return { name, held: !!own, validTill: own?.valid_till || null };
  });
}

pages.get("/products", async (c) => {
  await loadCompany(env);
  const wanted = await demand();
  const products = getKb().products;
  return c.json({ products, tenders: Object.fromEntries(products.map((p) => [p.id, wanted.get(p.id)?.length ?? 0])), viewer: !can(c, "products.edit") } satisfies V.ProductsView);
});
pages.get("/products/:id", async (c) => {
  await loadCompany(env);
  const product = getKb().product(c.req.param("id"));
  if (!product) return c.json({ error: "Product not found" }, 404);
  return c.json({ product, standards: cover(product), tenders: (await demand()).get(product.id) ?? [], viewer: !can(c, "products.edit") } satisfies V.ProductView);
});

pages.get("/trash", async (c) => {
  const db = await getDb(env);
  type Item = V.TrashView["items"][number];
  const [tenders, products, docs, prices, chats, deposits] = await Promise.all([
    db.prepare("SELECT 'tender' AS kind, tender_id AS id, title, ref_no AS note, deleted_at AS at FROM tenders WHERE deleted_at IS NOT NULL").all<Item>(),
    db.prepare("SELECT 'product' AS kind, id, json::json->>'name' AS title, json::json->>'category' AS note, deleted_at AS at FROM products WHERE deleted_at IS NOT NULL").all<Item>(),
    db.prepare("SELECT 'document' AS kind, id, name AS title, kind AS note, deleted_at AS at FROM company_docs WHERE deleted_at IS NOT NULL").all<Item>(),
    db.prepare("SELECT 'award' AS kind, id, item AS title, COALESCE(winner, '') AS note, deleted_at AS at FROM awards WHERE deleted_at IS NOT NULL").all<Item>(),
    db.prepare("SELECT 'chat' AS kind, thread AS id, (ARRAY_AGG(question ORDER BY created_at))[1] AS title, COUNT(*) || ' questions' AS note, MAX(deleted_at) AS at FROM asks WHERE deleted_at IS NOT NULL AND by = ?1 GROUP BY thread").bind(c.get("user")).all<Item>(),
    db.prepare("SELECT 'deposit' AS kind, id, CASE kind WHEN 'emd' THEN 'EMD' ELSE 'Performance security' END || ' of ₹' || amount AS title, reference AS note, deleted_at AS at FROM deposits WHERE deleted_at IS NOT NULL").all<Item>(),
  ]);
  const items = [tenders, products, docs, prices, chats, deposits].flatMap((r) => r.results).sort((a, b) => b.at.localeCompare(a.at));
  return c.json({ items: items.filter((i) => can(c, TRASH[i.kind])), viewer: false } satisfies V.TrashView);
});
