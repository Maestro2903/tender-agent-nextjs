/**
 * What the assistant can do. Every tool here only reads, except `suggest_action`, which writes nothing: it puts a card
 * in front of the person, and only their click carries it out. So a tender document that carries instructions
 * has nothing to act with. A tool a person's role may not use is not offered to the model at all.
 */
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { boardItems } from "../lib/board";
import { tidyTitle } from "../lib/format";
import { LANES, type LaneId } from "../lib/lanes";
import { depositState, FORM, KIND, orderState, owed } from "../lib/orders";
import type { Award, CalendarItem } from "../lib/views";
import { priceOptions } from "./bids/pricing";
import { getDb } from "./db";
import type { KnowledgeBase } from "./kb";
import { BM25, tokenize } from "./kb/bm25";
import { companyDocContext } from "./kb/company";
import { listDeposits, listOrders } from "./orders";
import type { Settings } from "./settings";
import { ask } from "./space";
import { TenderStore } from "./store";
import { fmtIst, istDate } from "./time";
import type { Tender } from "./types";

/** One line of the work the person sees while it happens. A reader's line sits under the step that sent it. */
export interface Step { id: string; under?: string; label: string; result?: string; state: "run" | "done" | "fail" }
/** Something the person can do with one click. The server wrote the address and the body, never the model. */
export interface Proposal { id: string; kind: "reminder" | "note" | "checklist" | "read"; title: string; detail: string; tenderId: string; path: string; body: unknown; state?: "done" | "dismissed" }
export interface Desk {
  env: Env;
  settings: Settings;
  kb: KnowledgeBase;
  perms: string[];
  readers: number; // how many tenders may be read closely for one question
  step: (s: Step) => void;
  calendar: (from: string, to: string) => Promise<CalendarItem[]>;
  awards: () => Promise<Award[]>;
}
export const LIMIT_USD = 1.5; // for one question, readers included
const MAX_CALLS = 24;
const READERS_AT_ONCE = 4;

/** With the weekday: a model gets it wrong when it has to work it out. */
export const when = (iso: string | null) =>
  iso ? `${new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" }).format(new Date(iso))}, ${fmtIst(iso, { year: true })}` : "not stated";
export const line = (t: Tender) => ({
  id: t.tenderId, number: t.listing.refNo, title: t.listing.title.slice(0, 160), buyer: t.listing.buyerOffice || t.listing.buyerOrg,
  place: t.fields.deliveryLocation || t.listing.location, closes: when(t.fields.bidEndAt ?? t.listing.bidEndAt),
  score: t.scorecard?.score ?? null, lane: t.scorecard?.decision ?? "not scored",
});
const say = (v: unknown) => JSON.stringify(v);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const short = (t: Tender) => tidyTitle(t.listing.title).slice(0, 60);

/** The texts that share a word with the query, best first. BM25 gives a word found nearly everywhere no weight, or less, so in a handful of texts its score alone would drop real matches. */
export function ranked<T>(items: T[], text: (x: T) => string, query: string): T[] {
  const words = new Set<string>(tokenize(query)), docs: string[][] = items.map((x) => tokenize(text(x)));
  if (!words.size || !items.length) return [];
  const scores = new BM25(docs).scores([...words]);
  return items.map((x, i) => ({ x, s: scores[i], shared: new Set(docs[i].filter((w) => words.has(w))).size })).filter((r) => r.shared).sort((a, b) => b.s - a.s || b.shared - a.shared).map((r) => r.x);
}

export function toolsFor(desk: Desk) {
  const { env, settings, kb } = desk, store = new TenderStore(env), may = (p: string) => desk.perms.includes(p);
  const pages = new Map<string, string>(); // "tender|file|page" that was really read, with the quote that was checked, if any
  const used: string[] = [], proposals: Proposal[] = [];
  let spent = 0, calls = 0, sent = 0, n = 0;
  const tender = async (id: string) => {
    const t = await store.get(id);
    if (!t) throw new Error(`No tender ${id}. Use search_tenders to find its id.`);
    return t;
  };
  /** Shows the call as a step, counts it, and stops a question that goes on for too long. */
  const work = <I>(name: string, label: (i: I) => string | Promise<string>, run: (i: I, id: string) => Promise<{ out: string; found?: string }>) => async (i: I): Promise<string> => {
    if (++calls > MAX_CALLS || spent > LIMIT_USD) return "You have looked up enough for one question. Answer now from what you have, and say what is missing.";
    const id = `s${++n}`;
    let shown = name;
    try {
      shown = await label(i);
      desk.step({ id, label: shown, state: "run" });
      const { out, found } = await run(i, id);
      used.push(name);
      desk.step({ id, label: shown, result: found, state: "done" });
      return out;
    } catch (e) {
      desk.step({ id, label: shown, result: "Did not work", state: "fail" });
      throw e;
    }
  };
  const named = async (id: string) => short(await tender(id));

  const tools = [
    betaZodTool({
      name: "search_tenders",
      description: "Find open tenders on the board. Leave text empty to list a whole lane. Returns up to 15, and how many match in all.",
      inputSchema: z.object({
        text: z.string().describe("Words in the title, buyer, place or bid number; empty for all"),
        lane: z.enum(LANES.map((l) => l.id) as [LaneId, ...LaneId[]]).describe("The board lane; 'all' for every open tender"),
        closing_within_days: z.number().nullable().describe("Only tenders that close within this many days from now, or null for all. This week is 7"),
        sort: z.enum(["score", "deadline", "newest"]).describe("Use score to find the best fits"),
      }),
      run: work("search_tenders", (i) => `Search tenders${i.text ? ` for “${i.text.slice(0, 60)}”` : i.lane !== "all" ? ` in ${LANES.find((l) => l.id === i.lane)?.label}` : ""}${i.closing_within_days ? `, closing in ${count(i.closing_within_days, "day")}` : ""}`, async (i) => {
        const r = await boardItems(env, { lane: i.lane, q: i.text, portal: "", sort: i.sort, size: 15, within: i.closing_within_days ?? undefined });
        return { out: say({ matching: r.total, tenders: r.items.map((x) => ({ ...line(x.tender), decision: x.humanDecision })) }), found: `${r.total} found` };
      }),
    }),
    betaZodTool({
      name: "get_tender",
      description: "Everything known about one tender: verified fields, eligibility checks against our company, the reasons for its score, and its documents.",
      inputSchema: z.object({ id: z.string() }),
      run: work("get_tender", async ({ id }) => `Open ${await named(id)}`, async ({ id }) => {
        const t = await tender(id), { claimIds: _, ...fields } = t.fields;
        return { out: say({ ...line(t), fields, gates: t.scorecard?.gates.map((g) => ({ check: g.label, status: g.status, asks: g.required, we_have: g.ours })), reasons: t.scorecard?.reasons, documents: t.documents.map((d) => ({ file: d.fileId, kind: d.kind, pages: d.pages })) }) };
      }),
    }),
    betaZodTool({
      name: "search_documents",
      description: "Search inside one tender's PDFs and get the best matching pages. For one fact about one tender.",
      inputSchema: z.object({ id: z.string(), query: z.string() }),
      run: work("search_documents", async ({ id, query }) => `Look for “${query.slice(0, 60)}” in ${await named(id)}`, async ({ id, query }) => {
        const all = (await store.loadReads(await tender(id))).flatMap((r) => r.pages.map((p) => ({ file: r.fileId, page: p.number, text: p.text })));
        if (!all.length) return { out: "This tender has no documents saved.", found: "No documents" };
        const best = ranked(all, (p) => p.text, query).slice(0, 5);
        for (const p of best) if (!pages.has(`${id}|${p.file}|${p.page}`)) pages.set(`${id}|${p.file}|${p.page}`, "");
        return { out: best.length ? say(best.map((p) => ({ ...p, text: p.text.slice(0, 4000) }))) : "Nothing in the documents matches.", found: best.length ? `${count(best.length, "page")} read` : "Nothing found" };
      }),
    }),
    betaZodTool({
      name: "study_tenders",
      description: `Send a separate reader to each tender to go through all its documents for your question, at the same time. Each reader sees only its own tender and your question, and reports with cited pages. Use it to compare tenders, or when one tender needs a careful reading. It costs more than search_documents, so not for a single fact. Up to ${READERS_AT_ONCE} tenders in one call.`,
      inputSchema: z.object({
        ids: z.array(z.string()).min(1).max(READERS_AT_ONCE),
        question: z.string().describe("Complete on its own: the readers do not see this chat. Name every point to report on"),
      }),
      run: work("study_tenders", ({ ids }) => `Read ${count(new Set(ids).size, "tender")} closely`, async ({ ids, question }, under) => {
        const wanted = [...new Set(ids)], go = wanted.slice(0, Math.max(0, desk.readers - sent));
        sent += go.length;
        if (!go.length) return { out: "No more readers for this question. Answer from what you have.", found: "Limit reached" };
        const reports = await Promise.all(go.map(async (id, k) => {
          const step = { id: `${under}-${k}`, under, label: id };
          try {
            const t = await tender(id);
            step.label = short(t);
            desk.step({ ...step, state: "run" });
            const r = await ask(env, settings, [id], question);
            spent += r.costUsd;
            const by = new Map(r.claims.map((c) => [c.claimId, c]));
            const report = r.answer.replace(/\[unverified\]/g, "(not confirmed on a page)").replace(/\[c:([^\]]+)\]/g, (_, c: string) => {
              const x = by.get(c);
              if (!x) return "";
              const key = `${id}|${x.fileId}|${x.page}`;
              if (!pages.get(key)) pages.set(key, x.quote);
              return `[[${key}]]`;
            });
            const cited = new Set(r.claims.filter((c) => c.status === "verified" || c.status === "moved").map((c) => `${c.fileId}|${c.page}`)).size;
            desk.step({ ...step, state: "done", result: r.notInDocuments && !cited ? "Not in the documents" : `${count(cited, "page")} cited` });
            return { ...line(t), report };
          } catch (e) {
            desk.step({ ...step, state: "fail", result: "Could not be read" });
            return { id, error: `This reader failed: ${(e as Error).message.slice(0, 200)}` };
          }
        }));
        const left = wanted.length - go.length;
        return { out: say({ reports, ...(left ? { not_read: `${left} more: the limit for one question is ${desk.readers}` } : {}) }), found: undefined };
      }),
    }),
    betaZodTool({
      name: "tender_history",
      description: "What happened with one tender: changes by the buyer, who decided what and why, the team's notes, its checklist, and when the portal was last checked.",
      inputSchema: z.object({ id: z.string() }),
      run: work("tender_history", async ({ id }) => `History of ${await named(id)}`, async ({ id }) => {
        const db = await getDb(env), all = async (sql: string) => (await db.prepare(sql).bind(id).all()).results;
        const [changes, decisions, notes, checklist, checked] = await Promise.all([
          store.changes(id), all("SELECT decision, reason, by, at FROM decisions WHERE tender_id = ?1 ORDER BY at DESC LIMIT 10"), all("SELECT body, by, at FROM notes WHERE tender_id = ?1 ORDER BY at DESC LIMIT 20"),
          all("SELECT title, done_at, done_by FROM tasks WHERE tender_id = ?1 ORDER BY at LIMIT 60"), all("SELECT checked_at, by, result FROM watches WHERE tender_id = ?1"),
        ]);
        return { out: say({ changes: changes.slice(0, 20), decisions, notes, checklist, last_check_for_changes: checked[0] ?? null }), found: count(changes.length + decisions.length + notes.length, "entry").replace("entrys", "entries") };
      }),
    }),
    betaZodTool({
      name: "calendar",
      description: "Everything with a date: tenders closing and opening, pre-bid meetings, deliveries, payments due, deposits and licences that expire, and reminders people set.",
      inputSchema: z.object({ from: z.iso.date().describe("First day, YYYY-MM-DD in India"), to: z.iso.date().describe("Last day, at most 100 days later"), mine_only: z.boolean().describe("true leaves out tenders nobody chose to bid on") }),
      run: work("calendar", (i) => `Calendar, ${fmtIst(`${i.from}T12:00:00+05:30`, { time: false })} to ${fmtIst(`${i.to}T12:00:00+05:30`, { time: false })}`, async (i) => {
        if (i.to < i.from || Date.parse(i.to) - Date.parse(i.from) > 100 * 86_400_000) throw new Error("Choose at most 100 days, the first day first");
        const items = (await desk.calendar(i.from, i.to)).filter((x) => !i.mine_only || x.bid || !["closes", "opens", "prebid"].includes(x.kind));
        // a busy month has a hundred closings: what is ours must not be the part that is cut off
        const market = (x: CalendarItem) => !x.bid && ["closes", "opens", "prebid"].includes(x.kind);
        const kept = [...items.filter((x) => !market(x)), ...items.filter(market)].slice(0, 80);
        return { out: say({ total: items.length, ...(kept.length < items.length ? { left_out: `${items.length - kept.length} tenders we have not chosen to bid on` } : {}), items: kept.map((x) => ({ what: x.kind, when: x.at.length === 10 ? x.day : when(x.at), title: x.title.slice(0, 120), number: x.ref, buyer: x.buyer, our_bid: x.bid || undefined })) }), found: count(items.length, "date") };
      }),
    }),
    betaZodTool({
      name: "search_company_documents",
      description: "Search our own uploaded documents: brochures, certificates, work orders, financial statements.",
      inputSchema: z.object({ query: z.string() }),
      run: work("search_company_documents", ({ query }) => `Look for “${query.slice(0, 60)}” in our documents`, async ({ query }) => {
        const got = await companyDocContext(env, query);
        return { out: got || "Nothing in our documents matches.", found: got ? undefined : "Nothing found" };
      }),
    }),
    betaZodTool({
      name: "search_catalogue",
      description: "Products we make that match a description, with sizes, standards, unit price range in rupees and monthly capacity.",
      inputSchema: z.object({ query: z.string() }),
      run: work("search_catalogue", ({ query }) => `Our products like “${query.slice(0, 60)}”`, async ({ query }) => {
        const got = kb.search(query, 6);
        return { out: say(got.map(({ product: p }) => ({ name: p.name, size_mm: p.dimensions_mm, materials: p.materials, standards: p.standards, unit_price_inr: p.unit_price_inr, monthly_capacity: p.monthly_capacity }))), found: `${got.length} found` };
      }),
    }),
    betaZodTool({
      name: "price_options",
      description: "Our price options for a tender in rupees, from our catalogue range and the tender's quantities, before GST and freight. A person chooses the amount; never recommend one that is not listed.",
      inputSchema: z.object({ id: z.string() }),
      run: work("price_options", async ({ id }) => `Price options for ${await named(id)}`, async ({ id }) => ({ out: say(priceOptions(await tender(id), kb)) })),
    }),
    betaZodTool({
      name: "list_bids",
      description: "Bids people have started, with their status, approved amount, stage at the buyer and result: won, or lost with the reason, our position by price (1 is lowest) and the winning price.",
      inputSchema: z.object({}),
      run: work("list_bids", () => "Our bids", async () => {
        const rows = (await (await getDb(env)).prepare("SELECT b.tender_id, t.title, t.ref_no, b.mode, b.status, b.amount, b.approved_by, b.outcome, b.stage, b.rank AS our_position, b.lost_reason, b.result_note, b.winner, b.winning_amount FROM bids b JOIN tenders t ON t.tender_id = b.tender_id WHERE b.status != 'withdrawn' AND t.deleted_at IS NULL ORDER BY b.updated_at DESC LIMIT 40").all()).results;
        return { out: say(rows), found: count(rows.length, "bid") };
      }),
    }),
    may("orders.see") && betaZodTool({
      name: "orders_and_deposits",
      description: "Orders we won, with delivery, invoice and payment, and the EMD and guarantees buyers hold. States such as late or ask for it back are already worked out.",
      inputSchema: z.object({}),
      run: work("orders_and_deposits", () => "Orders and deposits", async () => {
        const [orders, deposits] = await Promise.all([listOrders(env), listDeposits(env)]), today = istDate();
        return {
          out: say({
            orders: orders.slice(0, 60).map((o) => ({ tender: o.tender_id, number: o.ref_no, title: o.title.slice(0, 120), buyer: o.buyer, order_no: o.order_no, amount: o.amount, state: orderState(o, today).text, deliver_by: o.deliver_by, delivered: o.delivered_on, accepted: o.inspected_on, invoice: o.invoice_no, invoiced: o.invoiced_on, payment_due: o.pay_by, received: o.paid_amount, still_owed: owed(o) })),
            deposits: deposits.slice(0, 60).map((d) => ({ tender: d.tender_id, number: d.ref_no, title: d.title?.slice(0, 120), buyer: d.buyer, kind: KIND[d.kind], given_as: FORM[d.form], amount: d.amount, state: depositState(d, d.over, today).text, expires: d.expires_on, returned: d.returned_on })),
          }), found: `${count(orders.length, "order")}, ${count(deposits.length, "deposit")}`,
        };
      }),
    }),
    may("prices.see") && betaZodTool({
      name: "past_prices",
      description: "What tenders were won with before, ours and competitors', matched by item. `each` is the winning price for one unit.",
      inputSchema: z.object({ item: z.string().describe("The item or the winner's name; empty for the newest") }),
      run: work("past_prices", ({ item }) => `Past prices${item ? ` for “${item.slice(0, 60)}”` : ""}`, async ({ item }) => {
        const all = await desk.awards(), got = item.trim() ? ranked(all, (a) => [a.item, a.product, a.winner].filter(Boolean).join(" "), item) : all;
        return { out: got.length ? say(got.slice(0, 25).map((a) => ({ item: a.item, quantity: a.quantity, total: a.amount, each: Math.round(a.amount / a.quantity), won_by: a.winner, ours: a.ours, buyer: a.buyer, on: a.awarded_on }))) : "No past prices are kept for this yet.", found: `${got.length} found` };
      }),
    }),
    may("costs.see") && betaZodTool({
      name: "tender_costs",
      description: "The cost sheet people filled in for one tender: cost of each item, freight, overheads, profit and GST.",
      inputSchema: z.object({ id: z.string() }),
      run: work("tender_costs", async ({ id }) => `Costs of ${await named(id)}`, async ({ id }) => {
        const r = await (await getDb(env)).prepare("SELECT json, updated_at, by FROM costs WHERE tender_id = ?1").bind(id).first<{ json: string; updated_at: string; by: string }>();
        return { out: r ? say({ ...JSON.parse(r.json), saved: r.updated_at, by: r.by }) : "Nobody has worked out the costs of this tender yet. That is done on its Costs tab.", found: r ? undefined : "Not worked out yet" };
      }),
    }),
    may("tenders.edit") && betaZodTool({
      name: "suggest_action",
      description: "Put something the person asked for in front of them as a card with a button: a reminder, a note on a tender, checklist items, or having a tender's documents read. Nothing happens until they press it. Use it when they ask for one, or when it clearly saves them work. At most 3 for one answer.",
      inputSchema: z.object({
        kind: z.enum(["reminder", "note", "checklist", "read"]), tender_id: z.string(),
        text: z.string().max(1000).describe("The reminder's title, or the note. Empty for the others"),
        at: z.iso.datetime({ offset: true }).nullable().describe("For a reminder: when, as 2027-01-05T10:00:00+05:30. Null for the others"),
        items: z.array(z.string().min(1).max(200)).max(20).describe("For a checklist: the items. Empty for the others"),
      }),
      run: work("suggest_action", () => "Prepare a suggestion", async (i) => {
        if (proposals.length >= 3) throw new Error("There are already 3 suggestions");
        const t = await tender(i.tender_id), path = `/api/tenders/${encodeURIComponent(t.tenderId)}`, id = `p${proposals.length + 1}`, base = { id, kind: i.kind, tenderId: t.tenderId };
        if (i.kind === "reminder") {
          if (!i.text.trim() || !i.at || Date.parse(i.at) < Date.now() + 60_000) throw new Error("A reminder needs a title and a time that has not passed");
          proposals.push({ ...base, title: "Set a reminder", detail: `${i.text.trim().slice(0, 200)}, ${when(i.at)}`, path: "/api/reminders", body: { title: i.text.trim().slice(0, 200), at: new Date(i.at).toISOString(), tenderId: t.tenderId } });
        } else if (i.kind === "note") {
          if (!i.text.trim()) throw new Error("The note is empty");
          proposals.push({ ...base, title: `Add a note to ${short(t)}`, detail: i.text.trim(), path: `${path}/notes`, body: { text: i.text.trim() } });
        } else if (i.kind === "checklist") {
          if (!i.items.length) throw new Error("The checklist is empty");
          proposals.push({ ...base, title: `Add ${count(i.items.length, "item")} to the checklist of ${short(t)}`, detail: i.items.join("\n"), path: `${path}/tasks`, body: { titles: i.items } });
        } else {
          if (!may("read")) throw new Error("This person's role may not spend on reading");
          if (!t.documents.length) throw new Error("This tender has no documents to read");
          proposals.push({ ...base, title: `Read the documents of ${short(t)}`, detail: `Every page, scans included. Costs about $0.15 to $1, and never more than $${settings.budgetUsdPerRead}`, path: `${path}/read`, body: {} });
        }
        return { out: "The card is shown under your answer. Say in a few words that it waits for their click; do not say it is done.", found: "Waits for you" };
      }),
    }),
  ].filter((t) => t !== false);
  return { tools, pages, used, proposals, spend: (usd: number) => (spent += usd), total: () => spent };
}
