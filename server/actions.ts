/** Every action of the dashboard: sign-in, runs, decisions, uploads, settings, the company record, files. */
import { reader } from "../src/agent/reading";
import { activity } from "./activity";
import { Hono, type Context } from "hono";
import { stream } from "hono/streaming";
import { z } from "zod";
import { assist } from "../src/agent/assistant";
import { BidError, Bids } from "../src/agent/bids/store";
import { getDb } from "../src/agent/db";
import { parseIstDatetime } from "../src/agent/extract/parsers";
import { files } from "../src/agent/files";
import { addCompanyDoc, getCompanyDoc } from "../src/agent/kb/company";
import { Ledger } from "../src/agent/ledger";
import type { ChatTurn } from "../src/agent/models/router";
import { HEARD, notify, unreadCount } from "../src/agent/notify";
import { gemHeaderFields, listingFromBid } from "../src/agent/read/gem";
import { isPdf, readPdf, sha256Hex } from "../src/agent/read/pdf";
import { director, tick } from "../src/agent/scheduler";
import { DECISION_MODELS, loadSettings, MODEL_OPTIONS, saveSettings, secret, type Settings } from "../src/agent/settings";
import { ask, type SpaceResult } from "../src/agent/space";
import { newTender, TenderStore } from "../src/agent/store";
import { hmToMinutes, istDate, nowIso } from "../src/agent/time";
import { unheard } from "../src/lib/access";
import type { Listing } from "../src/agent/types";
import { checkLogin, COOKIE, loginName, makeSession, MAX_AGE_S } from "../src/lib/auth";
import { doing } from "../src/agent/now";
import { answerSources, docViewUrl, isSite, modelLabel, renderAnswer, usd } from "../src/lib/format";
import { clearFailures, clientAddress, lockedOut, recordFailure } from "../src/lib/login-limit";
import { can, COOKIE_FLAGS, env, formOf, publicUrl, read, Refused, type App } from "./context";
import { askForCode, mustHaveTwoStep, twoStep } from "./me";
import { differences, record } from "../src/agent/audit";
import { calendarItems, seenBy } from "./calendar";
import { awards, people } from "./office";
import { shell } from "./pages";

export const actions = new Hono<App>();


// ------------------------------------------------------------------ sign-in

actions.post("/api/login", async (c) => {
  const form = await formOf(c);
  const id = String(form.get("id") ?? "").trim().slice(0, 60);
  const password = String(form.get("password") ?? "").slice(0, 200);
  const next = String(form.get("next") ?? "/");
  // a path on this site only: "//host" and "/\\host" would leave it
  const safeNext = /^\/(?![\/\\])/.test(next) ? next : "/";
  const back = (error: string) => c.redirect(`/login?${new URLSearchParams({ error, ...(safeNext !== "/" ? { next: safeNext } : {}) })}`, 303);
  const ip = clientAddress(c.req.raw);
  if (await lockedOut(env, ip)) return back("locked");
  const role = id ? checkLogin(env, id, password) : null;
  const person = !role && id ? await people.signIn(id, password) : null;
  // With two-step sign-in on, the password only opens the page that asks for the code.
  const key = person ? `p:${person.id}` : role === "admin" ? "main" : null;
  if (key && (await twoStep.on(key))) {
    await clearFailures(env, ip);
    c.header("set-cookie", askForCode({ k: key, name: person?.name ?? loginName(env, role!, id), role: person?.role ?? role!, person: person ? { id: person.id, version: person.version } : undefined, next: person?.must_change ? "/password?first=1" : safeNext }));
    return c.redirect("/login/code", 303);
  }
  if (person || role) await record(env, person?.name ?? loginName(env, role!, id), { area: "Sign-in", what: "Signed in" });
  if (person) {
    await clearFailures(env, ip);
    c.header("set-cookie", `${COOKIE}=${await makeSession(env, person.name, person.role, { id: person.id, version: person.version })}; Max-Age=${MAX_AGE_S}; ${COOKIE_FLAGS}`);
    return c.redirect(person.must_change ? "/password?first=1" : safeNext, 303);
  }
  if (!role) {
    await recordFailure(env, ip);
    return back("wrong"); // one message for both, so the form never says which half was wrong
  }
  await clearFailures(env, ip);
  c.header("set-cookie", `${COOKIE}=${await makeSession(env, loginName(env, role, id), role)}; Max-Age=${MAX_AGE_S}; ${COOKIE_FLAGS}`);
  return c.redirect(safeNext, 303);
});

actions.post("/api/logout", (c) => {
  c.header("set-cookie", `${COOKIE}=; Max-Age=0; ${COOKIE_FLAGS}`);
  return c.redirect("/login", 303);
});

/** A whole number from the address, 0 for anything else. */
const whole = (v: string | undefined) => Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(Number(v)) || 0));

// ------------------------------------------------------------------ runs

/** Start a run by hand (or return the one already going). */
actions.post("/api/run", async (c) => {
  const r = await director(env).startRun("manual", null, publicUrl);
  if (c.req.header("accept")?.includes("application/json")) return c.json(r);
  return c.redirect(r.runId ? `/runs/${r.runId}` : "/runs", 303);
});

actions.post("/api/run/cancel", async (c) => {
  await director(env).cancel();
  if (c.req.header("accept")?.includes("application/json")) return c.json({ ok: true });
  return c.redirect("/runs", 303);
});

/** Pause the run after the step it is on, or go on from there. */
actions.post("/api/run/:what{pause|resume}", async (c) => {
  const pause = c.req.param("what") === "pause";
  if (!(await (pause ? director(env).pause() : director(env).unpause()))) throw new Refused("No run is going now");
  return c.json({ ok: true });
});

/** The current run and, for a given run, its log events after `after`. */
actions.get("/api/run/status", async (c) => {
  const ledger = new Ledger(env);
  const { runId, run } = await director(env).status();
  if (!can(c, "activity.see")) return c.json({ running: !!runId, runId, run: null, watched: null, events: [] });
  const watch = c.req.query("run");
  const after = whole(c.req.query("after"));
  const events = watch ? await ledger.events(watch, after) : [];
  const watched = watch && watch !== runId ? await ledger.getRun(watch) : null;
  // the names of tenders the page has not met yet
  const ids = [...new Set(events.flatMap((e) => (e.tenderId ? [e.tenderId] : [])))];
  const known = ids.length ? await (await getDb(env)).prepare("SELECT tender_id, ref_no, title FROM tenders WHERE tender_id = ANY(string_to_array(?1, ','))").bind(ids.join(",")).all<{ tender_id: string; ref_no: string; title: string }>() : null;
  const names = Object.fromEntries((known?.results ?? []).map((t) => [t.tender_id, { ref: t.ref_no, title: t.title }]));
  return c.json({ running: !!runId, runId, run, watched, events, names, doing: watch && watch === runId ? doing(watch) : null });
});

/** Run the schedule check now. The Vercel cron calls this, which also wakes the server. */
actions.post("/api/tick", async (c) => {
  const at = c.req.query("at");
  if (at && Number.isNaN(Date.parse(at))) throw new Refused("at: that date is not valid");
  const log = await tick(env, at ? new Date(at) : new Date(), publicUrl);
  return c.json({ log });
});

// ------------------------------------------------------------------ tenders

const MAX_UPLOAD = 24 * 1024 * 1024;

function listing(patch: Partial<Listing> & Pick<Listing, "portal" | "portalId">): Listing {
  return {
    refNo: "", title: "", buyerOrg: "", buyerDept: "", buyerOffice: "", location: "", categoryIds: [], quantity: null,
    publishedAt: null, bidEndAt: null, bidOpenAt: null, detailUrl: "", documentUrls: [], matchedTerms: ["added by hand"],
    isReverseAuction: false, parentPortalId: null, ...patch,
  };
}

const back = (msg: string) => `/add?error=${encodeURIComponent(msg)}`;

/** Add a tender by uploading its PDFs, then process just that tender. */
actions.post("/api/tenders/add", async (c) => {
  const form = await formOf(c);
  const store = new TenderStore(env);
  const title = String(form.get("title") ?? "").trim();
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!title) return c.redirect(back("Give the tender a title"), 303);
  if (!files.length) return c.redirect(back("Choose at least one PDF"), 303);
  const portalId = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const closes = String(form.get("closes") ?? "").trim();
  const t = newTender(
    listing({
      portal: "upload",
      portalId,
      refNo: String(form.get("ref") ?? "").trim() || `upload-${portalId.slice(0, 6)}`,
      title: title.slice(0, 500),
      buyerOrg: String(form.get("buyer") ?? "").trim().slice(0, 300),
      location: String(form.get("location") ?? "").trim().slice(0, 120),
      bidEndAt: closes ? parseIstDatetime(closes.replace("T", " ")) : null,
    }),
  );
  let n = 0;
  for (const f of files.slice(0, 8)) {
    if (f.size > MAX_UPLOAD) return c.redirect(back(`${f.name} is larger than 24 MB`), 303);
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!isPdf(bytes)) return c.redirect(back(`${f.name} is not a PDF`), 303);
    const pdf = await readPdf(bytes).catch(() => null);
    if (!pdf) return c.redirect(back(`${f.name} could not be opened as a PDF`), 303);
    n++;
    t.documents.push(
      await store.putDocument(t, {
        fileId: n === 1 ? "doc" : `doc-${n}`,
        kind: n === 1 ? "nit" : "other",
        sourceUrl: `upload:${f.name}`,
        sha256: await sha256Hex(bytes),
        mime: "application/pdf",
        bytes: bytes.length,
        pages: pdf.pageCount,
        fetchedAt: nowIso(),
      }, bytes),
    );
  }
  t.steps.download = t.version;
  await store.save(t);
  await store.addChange(t.tenderId, 1, `Added by hand with ${n} PDF${n === 1 ? "" : "s"}`);
  await director(env).startRun("manual", null, publicUrl, [t.tenderId]);
  return c.redirect(`/tenders/${encodeURIComponent(t.tenderId)}`, 303);
});

const ALLOWED = new Set(["bid", "no_bid", "hold"]);

/** A person's decision. The only code path that writes the human_* columns. */
actions.post("/api/tenders/:id/decide", async (c) => {
  const id = c.req.param("id");
  const form = await formOf(c);
  const decision = String(form.get("decision") ?? "");
  const reason = String(form.get("reason") ?? "").trim().slice(0, 2000);
  if (!ALLOWED.has(decision) || !reason) return c.redirect(`/tenders/${encodeURIComponent(id)}?saved=error`, 303);
  const store = new TenderStore(env);
  const t = await store.get(id);
  if (!t) return c.json({ error: "Tender not found" }, 404);
  const db = await getDb(env);
  const now = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE tenders SET human_decision = ?2, human_reason = ?3, human_by = ?4, human_at = ?5, reviewed_at = COALESCE(reviewed_at, ?5) WHERE tender_id = ?1")
      .bind(id, decision, reason, c.get("user"), now),
    db.prepare("INSERT INTO decisions (tender_id, decision, reason, by, at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(id, decision, reason, c.get("user"), now),
  ]);
  if (t.status === "updated") {
    t.status = "scored";
    await store.save(t);
  }
  // No bid or Hold also takes back a bid that was not submitted yet
  const bids = new Bids(env);
  const open = decision !== "bid" ? await bids.forTender(id) : null;
  if (open && open.status !== "submitted") await bids.withdraw(open.id, c.get("user")).catch(() => undefined);
  return c.redirect(`/tenders/${encodeURIComponent(id)}?saved=1`, 303);
});

actions.get("/api/tenders/:id/activity", async (c) => {
  const id = c.req.param("id");
  if ((await new TenderStore(env).knownVersion(id)) === null) return c.json({ error: "Tender not found" }, 404);
  return c.json(await activity(id));
});

/** Read the pages, items and terms. Nothing here waits for a run, and nobody leaves the page. */
actions.post("/api/tenders/:id/read", async (c) => {
  const t = await new TenderStore(env).get(c.req.param("id"));
  if (!t) return c.json({ error: "Tender not found" }, 404);
  if (!t.documents.length) return c.json({ error: "This tender has no documents to read" }, 409);
  await reader(env).start(t.tenderId, c.get("user"));
  return c.json(await activity(t.tenderId));
});
actions.delete("/api/tenders/:id/read", async (c) => {
  await reader(env).stop(c.req.param("id"));
  return c.json(await activity(c.req.param("id")));
});

/** Read and score one tender again (new settings, new models, or after adding a key). */
actions.post("/api/tenders/:id/rerun", async (c) => {
  const id = c.req.param("id");
  const store = new TenderStore(env);
  const t = await store.get(id);
  if (!t) return c.json({ error: "Tender not found" }, 404);
  // keep the downloaded files; everything after that runs again
  t.steps = t.steps.download === t.version ? { download: t.version } : {};
  t.errors = [];
  await store.save(t);
  await director(env).startRun("manual", null, publicUrl, [id]);
  if (c.req.header("accept")?.includes("application/json")) return c.json(await activity(id));
  return c.redirect(`/tenders/${encodeURIComponent(id)}`, 303);
});

// ------------------------------------------------------------------ bids

const bidding = async (c: Context<App>, work: (bids: Bids) => Promise<unknown>) => {
  try {
    await work(new Bids(env));
    return c.json({ ok: true });
  } catch (e) {
    if (e instanceof BidError) return c.json({ error: e.message }, 409);
    throw e;
  }
};

/** Who submits it: the agent, or the person. */
actions.post("/api/tenders/:id/bid", async (c) => {
  const t = await new TenderStore(env).get(c.req.param("id"));
  const { mode } = (await c.req.json().catch(() => ({}))) as { mode?: string };
  if (!t || (mode !== "agent" && mode !== "self")) return c.json({ error: "Choose who submits the bid" }, 400);
  return bidding(c, (b) => b.start(t, mode, c.get("user")));
});

/** The approval: this amount, for the tender as it is now. */
actions.post("/api/bids/:id/approve", async (c) => {
  const { amount } = (await c.req.json().catch(() => ({}))) as { amount?: unknown };
  await mustHaveTwoStep(c);
  return bidding(c, async (b) => {
    const bid = await b.get(c.req.param("id"));
    const t = bid && (await new TenderStore(env).get(bid.tender_id));
    if (!bid || !t) throw new BidError("That bid does not exist");
    await b.approve(bid.id, typeof amount === "number" ? amount : NaN, t, c.get("user"));
    c.set("audit", { area: "Bids", what: "Approved a price", tenderId: t.tenderId, diff: [{ k: "Amount", from: bid.amount ? `₹${new Intl.NumberFormat("en-IN").format(bid.amount)}` : "empty", to: `₹${new Intl.NumberFormat("en-IN").format(amount as number)}` }] });
  });
});
actions.post("/api/bids/:id/withdraw", (c) => bidding(c, (b) => b.withdraw(c.req.param("id"), c.get("user"))));
actions.post("/api/bids/:id/submitted", (c) => bidding(c, (b) => b.submittedByPerson(c.req.param("id"), c.get("user"))));

/** The bidding helper on a person's computer (npm run bid) signs in with HELPER_TOKEN, checked in index.ts. */
actions.post("/api/helper/claim", async (c) => {
  const got = await new Bids(env).claim();
  return c.json(got ? { bid: got.bid, tender: { id: got.tender.tenderId, number: got.tender.listing.refNo, title: got.tender.listing.title, portal: got.tender.listing.portal } } : { bid: null });
});
actions.post("/api/helper/bids/:id/check", async (c) => {
  const { amount } = (await c.req.json().catch(() => ({}))) as { amount?: unknown };
  return c.json({ ok: typeof amount === "number" && (await new Bids(env).stillApproved(c.req.param("id"), amount)) });
});
actions.post("/api/helper/bids/:id", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { status?: string; message?: string };
  if (b.status !== "working" && b.status !== "needs_person" && b.status !== "submitted") return c.json({ error: "Unknown status" }, 400);
  const ok = await new Bids(env).report(c.req.param("id"), b.status, String(b.message ?? ""));
  if (ok && b.status !== "working") {
    const bid = await new Bids(env).get(c.req.param("id"));
    await notify(env, await loadSettings(env), { key: `bid:${c.req.param("id")}:${crypto.randomUUID()}`, kind: b.status === "submitted" ? "run" : "alert", title: b.status === "submitted" ? "Bid submitted" : "A bid needs you", body: String(b.message ?? "").slice(0, 300), tenderId: bid?.tender_id }, publicUrl);
  }
  return ok ? c.json({ ok }) : c.json({ error: "The agent is not working on this bid" }, 409);
});

/** One GeM bid PDF, as the raw file: a tender of its own, named by what GeM printed on it. */
async function addGemBid(c: Context<App>, by: string, from: string): Promise<Response> {
  if (Number(c.req.header("content-length") ?? 0) > MAX_UPLOAD) return c.json({ error: "This file is larger than 24 MB" }, 413);
  const bytes = new Uint8Array(await c.req.raw.arrayBuffer());
  if (bytes.length > MAX_UPLOAD) return c.json({ error: "This file is larger than 24 MB" }, 413);
  const pdf = isPdf(bytes) ? await readPdf(bytes).catch(() => null) : null;
  if (!pdf) return c.json({ error: "This file could not be opened as a PDF" }, 422);
  const l = listingFromBid(gemHeaderFields(pdf.pages));
  if (!l) return c.json({ error: "This is not a GeM bid document. Add it with the form on the Add a tender page" }, 422);
  const held = await (await getDb(env)).prepare("SELECT tender_id, title, deleted_at FROM tenders WHERE ref_no = ?1 AND duplicate_of IS NULL ORDER BY deleted_at IS NOT NULL LIMIT 1").bind(l.refNo).first<{ tender_id: string; title: string; deleted_at: string | null }>();
  const waiting = held && !held.deleted_at ? await new TenderStore(env).get(held.tender_id) : null;
  if (waiting && isSite(waiting.listing.portal) && !waiting.documents.length) {
    // a buyer's own site had pointed to this GeM bid, without its PDF
    const store = new TenderStore(env);
    waiting.listing = { ...waiting.listing, ...l, title: !l.title || l.title.startsWith("GeM bid ") ? waiting.listing.title : l.title };
    waiting.version++;
    waiting.skippedLinks = [];
    waiting.documents.push(await store.putDocument(waiting, { fileId: "doc", kind: "bid", sourceUrl: `upload:${from}`, sha256: await sha256Hex(bytes), mime: "application/pdf", bytes: bytes.length, pages: pdf.pageCount, fetchedAt: nowIso() }, bytes));
    waiting.steps.download = waiting.version;
    await store.save(waiting);
    await store.addChange(waiting.tenderId, waiting.version, `Bid document added from ${from}`);
    await record(env, by, { area: "Tenders", what: "Added a bid document", tenderId: waiting.tenderId });
    await director(env).startRun("manual", null, publicUrl, [waiting.tenderId]);
    return c.json({ state: "added", tenderId: waiting.tenderId, number: l.refNo, title: waiting.listing.title });
  }
  if (held) return c.json({ state: held.deleted_at ? "trash" : "known", number: l.refNo, title: held.title, ...(held.deleted_at ? {} : { tenderId: held.tender_id }) });
  if (l.bidEndAt && Date.parse(l.bidEndAt) < Date.now()) return c.json({ state: "closed", number: l.refNo, title: l.title });
  const store = new TenderStore(env), t = newTender(listing({ ...l, portal: "upload", portalId: l.refNo.replace(/\W/g, "-"), matchedTerms: [from] }));
  t.documents.push(await store.putDocument(t, { fileId: "doc", kind: "bid", sourceUrl: `upload:${from}`, sha256: await sha256Hex(bytes), mime: "application/pdf", bytes: bytes.length, pages: pdf.pageCount, fetchedAt: nowIso() }, bytes));
  t.steps.download = t.version;
  await store.save(t);
  await store.addChange(t.tenderId, 1, `Added from ${from}`);
  await record(env, by, { area: "Tenders", what: "Added a tender", tenderId: t.tenderId });
  await director(env).startRun("manual", null, publicUrl, [t.tenderId]);
  return c.json({ state: "added", tenderId: t.tenderId, number: l.refNo, title: l.title });
}
/** From the website, on any computer or phone. */
actions.post("/api/tenders/gem", (c) => {
  c.set("audit", null); // it writes its own line, and only when a tender was added
  return addGemBid(c, c.get("user"), "a GeM bid PDF");
});
/** From the watched folder on a person's computer (npm run watch). */
actions.post("/api/helper/pdf", (c) => addGemBid(c, "Watched folder", "the watched folder"));

// ------------------------------------------------------------------ ask

/** Questions a day the read-only demo login can ask (each one is a Claude call). */
const DEMO_ASKS_PER_DAY = 20;

/** Counts one question before it is answered, in its own table: deleting a chat, or asking twenty at once, does not get more of them. */
async function takeAsk(by: string): Promise<boolean> {
  const r = await (await getDb(env)).prepare("INSERT INTO ask_days (by, day, n) VALUES (?1, ?2, 1) ON CONFLICT (by, day) DO UPDATE SET n = ask_days.n + 1 WHERE ask_days.n < ?3 RETURNING n").bind(by, istDate(new Date()), DEMO_ASKS_PER_DAY).first<{ n: number }>();
  return !!r;
}

/** What the page needs to show an answer: the same for a new one and one from an old chat. */
const reply = (id: string, res: SpaceResult, one: boolean) => ({
  id, ...res, html: renderAnswer(res.answer, res.claims, !one), sources: answerSources(res.answer, res.claims).map((s) => ({ ...s, href: docViewUrl(s.tenderId, s.fileId, s.page) })),
  meta: `${modelLabel(res.model)}${res.costUsd ? `, ${usd(res.costUsd)}` : ""}`,
});

/**
 * Ask the assistant. The answer comes as lines of JSON while it is made: each look-up, the words as they are
 * written, then the finished answer with its checked citations. A question can replace an earlier one.
 */
actions.post("/api/ask", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { thread?: string; tenderIds?: string[]; question?: string; history?: ChatTurn[]; replaces?: string } | null;
  const ids = (Array.isArray(body?.tenderIds) ? body.tenderIds : []).filter((x) => typeof x === "string").slice(0, 3);
  const question = String(body?.question ?? "").trim().slice(0, 2000), by = c.get("user"), perms = c.get("perms"), demo = c.get("role") === "viewer" && !c.get("person");
  if (!question) return c.json({ error: "Ask a question" }, 400);
  const db = await getDb(env);
  if (c.get("role") === "viewer") {
    if (!(await takeAsk(by))) {
      return c.json({ error: `The demo login can ask ${DEMO_ASKS_PER_DAY} questions a day, and today's are used up. Try again tomorrow.` }, 429);
    }
  }
  const settings = await loadSettings(env), history = (Array.isArray(body?.history) ? body.history : []).filter((h) => (h?.role === "user" || h?.role === "assistant") && typeof h.content === "string").slice(-8);
  const thread = /^[\w-]{8,64}$/.test(body?.thread ?? "") ? body!.thread! : null, replaces = String(body?.replaces ?? "").slice(0, 64);
  c.header("content-type", "application/x-ndjson; charset=utf-8");
  c.header("cache-control", "private, no-store, no-transform"); // passed on line by line, not held back to be compressed
  c.header("x-accel-buffering", "no");
  return stream(c, async (out) => {
    const gone = new AbortController();
    out.onAbort(() => gone.abort());
    const send = (v: unknown) => void out.write(`${JSON.stringify(v)}\n`).catch(() => undefined);
    const beat = setInterval(() => send({ t: "ping" }), 8000); // a quiet line gets cut off by the hosts in between
    try {
      const desk = { env, settings, perms, readers: demo ? 2 : 6, awards: () => awards(), calendar: async (from: string, to: string) => seenBy(perms, await calendarItems(from, to)) };
      const res = ids.length && !secret(env, "ANTHROPIC_API_KEY") ? await ask(env, settings, ids, question, history) : await assist(desk, question, history, ids, send, gone.signal);
      const id = crypto.randomUUID();
      await db.batch([
        // asked again or reworded: what came after it was about the old answer
        ...(replaces && thread ? [db.prepare("DELETE FROM asks WHERE thread = ?1 AND by = ?2 AND created_at >= (SELECT created_at FROM asks WHERE id = ?3 AND thread = ?1 AND by = ?2)").bind(thread, by, replaces)] : []),
        db.prepare("INSERT INTO asks (id, tender_ids, question, answer, by, created_at, thread) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)").bind(id, ids.slice().sort().join(","), question, JSON.stringify(res), by, new Date().toISOString(), thread ?? id),
      ]);
      send({ t: "done", ...reply(id, res, ids.length === 1) });
    } catch (e) {
      if (!gone.signal.aborted) {
        console.error("ask failed", e);
        send({ t: "error", error: e instanceof Error ? e.message.slice(0, 300) : "It did not work" });
      }
    } finally {
      clearInterval(beat);
    }
  });
});

/** A card under an answer was pressed or put away. Claimed first, so two clicks cannot carry it out twice. */
actions.post("/api/ask/:id/cards/:card", async (c) => {
  const { state } = await read(c, z.object({ state: z.enum(["done", "dismissed"]).nullable() })), db = await getDb(env), id = c.req.param("id"), card = c.req.param("card");
  const row = await db.prepare("SELECT answer FROM asks WHERE id = ?1 AND by = ?2").bind(id, c.get("user")).first<{ answer: string }>();
  const a = row && (JSON.parse(row.answer) as SpaceResult), p = a?.proposals?.find((x) => x.id === card);
  if (!row || !a || !p) return c.json({ error: "That suggestion is not there any more" }, 404);
  if (state && p.state) return c.json({ error: p.state === "done" ? "This was already done" : "This was put away" }, 409);
  if (state) p.state = state;
  else delete p.state; // it did not work, so it can be tried again
  const r = await db.prepare("UPDATE asks SET answer = ?3 WHERE id = ?1 AND by = ?2 AND answer = ?4").bind(id, c.get("user"), JSON.stringify(a), row.answer).run();
  return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "This was already done" }, 409);
});

// ------------------------------------------------------------------ sidebar and search

actions.get("/api/shell", async (c) => c.json(await shell(c)));

/** The command palette: open tenders whose title, buyer, place or number matches. */
actions.get("/api/search", async (c) => {
  const q = (c.req.query("q") ?? "").trim().toLowerCase().slice(0, 100);
  if (q.length < 2) return c.json({ tenders: [] });
  const db = await getDb(env);
  const r = await db
    .prepare(
      `SELECT tender_id, title, ref_no, score FROM tenders WHERE duplicate_of IS NULL AND deleted_at IS NULL AND (bid_end_at IS NULL OR bid_end_at > ?1)
       AND (lower(title) LIKE ?2 OR lower(buyer_org) LIKE ?2 OR lower(ref_no) LIKE ?2 OR lower(location) LIKE ?2)
       ORDER BY score IS NULL, score DESC LIMIT 8`,
    )
    .bind(new Date().toISOString(), `%${q.replace(/[\\%_]/g, "\\$&")}%`)
    .all();
  return c.json({ tenders: r.results });
});

// ------------------------------------------------------------------ notifications

actions.post("/api/notifications", async (c) => {
  const db = await getDb(env);
  await db.prepare(`UPDATE notifications SET read_at = ?1 WHERE read_at IS NULL AND ${HEARD(2)}`).bind(new Date().toISOString(), unheard(c.get("perms"))).run();
  return c.redirect("/notifications", 303);
});

/** New notifications since an id, for the toasts; plus the unread count for the badge. */
actions.get("/api/notifications", async (c) => {
  const db = await getDb(env);
  const after = whole(c.req.query("after"));
  const [items, unread] = await Promise.all([
    db
      .prepare(`SELECT id, key, kind, title, body, tender_id, created_at FROM notifications WHERE id > ?1 AND ${HEARD(2)} ORDER BY id ASC LIMIT 50`)
      .bind(after, unheard(c.get("perms")))
      .all<{ id: number; kind: string; title: string; body: string; tender_id: string | null; created_at: string }>(),
    unreadCount(env, c.get("perms")),
  ]);
  return c.json({ unread, items: items.results });
});

// ------------------------------------------------------------------ settings

const csv = (v: FormDataEntryValue | null) => String(v ?? "").split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
const within = (v: FormDataEntryValue | null, min: number, max: number, fallback: number) => {
  if (v === null || String(v).trim() === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const model = (v: FormDataEntryValue | null, fallback: string) => {
  const id = String(v ?? "");
  return MODEL_OPTIONS.some((m) => m.id === id) ? id : fallback;
};

/** What each page of Settings saves. The page sends only its own fields, so nothing else may be read from it. */
const SAVES: Record<string, (keyof Settings)[]> = {
  schedule: ["runTime", "runDays", "checkEveryHours", "reminders", "deadlineReminderDays"],
  portals: ["portals", "keywords", "browserBackend"],
  scoring: ["thresholds", "budgetUsdPerRun", "budgetUsdPerRead", "autoRead", "maxTendersPerRun"],
  models: ["models"],
  alerts: ["alertEmails", "digestTime", "notifyWebhook"],
};
const SETTING_NAMES: Record<string, string> = { runTime: "Morning run", runDays: "Days", checkEveryHours: "Daytime checks", reminders: "Reminders", deadlineReminderDays: "Bids about to close", keywords: "Keywords", browserBackend: "If a feed is down", budgetUsdPerRun: "Limit for one run", budgetUsdPerRead: "Limit for reading", autoRead: "Read automatically", maxTendersPerRun: "Tenders in one run", notifyWebhook: "Slack address", alertEmails: "Alert emails", digestTime: "Morning summary", shortlistScore: "Shortlist from", reviewScore: "Review from", cMin: "Confidence", expiringHours: "Expiring", spotCheckRate: "Spot check", maxEscalationShare: "Write-ups", minVerifiedRatio: "Hide a write-up" };
actions.post("/api/settings/:section", async (c) => {
  const section = c.req.param("section"), saves = SAVES[section];
  if (!saves) return c.json({ error: "There is no such page of settings" }, 404);
  const page = `/settings/${section}`;
  const f = await formOf(c);
  const cur = await loadSettings(env);
  const runTime = String(f.get("runTime") ?? cur.runTime);
  if (hmToMinutes(runTime) === null) return c.redirect(`${page}?error=time`, 303);
  const reminders = csv(f.get("reminders")).filter((r) => hmToMinutes(r) !== null);
  const th = cur.thresholds;
  const thresholds = {
    ...th,
    shortlistScore: within(f.get("shortlistScore"), 0, 100, th.shortlistScore),
    reviewScore: within(f.get("reviewScore"), 0, 100, th.reviewScore),
    cMin: within(f.get("cMin"), 0, 100, th.cMin * 100) / 100,
    expiringHours: within(f.get("expiringHours"), 0, 720, th.expiringHours),
    spotCheckRate: within(f.get("spotCheckRate"), 0, 100, th.spotCheckRate * 100) / 100,
    maxEscalationShare: within(f.get("maxEscalationShare"), 0, 100, th.maxEscalationShare * 100) / 100,
    minVerifiedRatio: within(f.get("minVerifiedRatio"), 0, 100, th.minVerifiedRatio * 100) / 100,
  };
  const changed = section === "scoring" && (["shortlistScore", "reviewScore", "cMin", "expiringHours", "spotCheckRate"] as const).some((k) => thresholds[k] !== th[k]);
  if (changed) thresholds.version = `t-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
  const next: Settings = {
    ...cur,
    runTime,
    runDays: f.getAll("runDays").map(Number).filter((d) => d >= 0 && d <= 6),
    checkEveryHours: [0, 2, 3, 4, 6].includes(Number(f.get("checkEveryHours"))) ? Number(f.get("checkEveryHours")) : cur.checkEveryHours,
    reminders,
    deadlineReminderDays: within(f.get("deadlineReminderDays"), 0, 30, cur.deadlineReminderDays),
    keywords: csv(f.get("keywords")).slice(0, 80),
    browserBackend: f.get("browserBackend") === "off" ? "off" : "browserbase",
    portals: cur.portals.map((p) => ({
      ...p,
      enabled: f.get(`portal.${p.portal}.enabled`) === "on",
      keywords: csv(f.get(`portal.${p.portal}.keywords`)),
      maxRequests: within(f.get(`portal.${p.portal}.maxRequests`), 1, 1000, p.maxRequests),
      maxPagesPerQuery: within(f.get(`portal.${p.portal}.maxPagesPerQuery`), 1, 40, p.maxPagesPerQuery),
    })),
    models: {
      ...cur.models,
      browser: model(f.get("model.browser"), cur.models.browser),
      extract: model(f.get("model.extract"), cur.models.extract),
      system2: model(f.get("model.system2"), cur.models.system2),
      chat: model(f.get("model.chat"), cur.models.chat),
      scorerLlm: model(f.get("model.scorerLlm"), cur.models.scorerLlm),
      fallback: model(f.get("model.fallback"), cur.models.fallback),
      brief: model(f.get("model.brief"), cur.models.brief),
      ocr: model(f.get("model.ocr"), cur.models.ocr),
      ocrCheck: model(f.get("model.ocrCheck"), cur.models.ocrCheck),
      scorerBackend: f.get("scorerBackend") === "llm" ? "llm" : "jev",
      jevVia: f.get("jevVia") === "typesafe" ? "typesafe" : "openrouter",
      jevModel: DECISION_MODELS.some((m) => m.id === f.get("jevModel")) ? String(f.get("jevModel")) : cur.models.jevModel,
    },
    thresholds,
    budgetUsdPerRun: within(f.get("budgetUsdPerRun"), 0, 500, cur.budgetUsdPerRun),
    autoRead: f.get("autoRead") === "on",
    budgetUsdPerRead: within(f.get("budgetUsdPerRead"), 0.1, 100, cur.budgetUsdPerRead),
    maxTendersPerRun: within(f.get("maxTendersPerRun"), 1, 500, cur.maxTendersPerRun),
    notifyWebhook: /^https:\/\//.test(String(f.get("notifyWebhook") ?? "")) ? String(f.get("notifyWebhook")) : "",
    alertEmails: [...new Set(csv(f.get("alertEmails")).map((x) => x.toLowerCase()).filter((x) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x)))].slice(0, 10),
    digestTime: hmToMinutes(String(f.get("digestTime") ?? "")) === null ? "" : String(f.get("digestTime")),
  };
  if (section === "portals" && !next.keywords.length) return c.redirect(`${page}?error=keywords`, 303);
  const saved = { ...cur, ...Object.fromEntries(saves.map((k) => [k, next[k]])) } as Settings;
  await saveSettings(env, saved);
  const plain = (s: Settings) => ({ ...s, portals: Object.fromEntries(s.portals.map((p) => [p.label, `${p.enabled ? "on" : "off"}, ${p.maxRequests} requests, ${p.maxPagesPerQuery} pages${p.keywords.length ? `, ${p.keywords.join(" ")}` : ""}`])) });
  const diff = differences(plain(cur), plain(saved), SETTING_NAMES, ["notifyWebhook", "calendarKey", "alertEmails"]);
  c.set("audit", diff.length ? { area: "Settings", what: `Changed ${section}`, diff } : null);
  return c.redirect(`${page}?saved=1${changed ? "&rescore=1" : ""}`, 303);
});

// ------------------------------------------------------------------ company documents

const MAX_BYTES = 20 * 1024 * 1024;

/** Upload company documents (PDF or text). Their text becomes passages the Ask agent can search. */
actions.post("/api/company/docs", async (c) => {
  const form = await formOf(c);
  const kind = String(form.get("kind") ?? "other");
  const uploads = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 10);
  if (!uploads.length) return c.redirect("/company?docerror=none#documents", 303);
  let added = 0;
  const failed: string[] = [];
  for (const f of uploads) {
    if (f.size > MAX_BYTES) {
      failed.push(`${f.name} is over 20 MB`);
      continue;
    }
    try {
      await addCompanyDoc(env, { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }, kind, c.get("user"));
      added++;
    } catch (e) {
      failed.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const q = new URLSearchParams({ uploaded: String(added), ...(failed.length ? { docerror: failed.join("; ").slice(0, 300) } : {}) });
  return c.redirect(`/company?${q}#documents`, 303);
});

// ------------------------------------------------------------------ files

/** A file name for a header: no quotes, and nothing outside printable ASCII. */
const headerName = (s: string) => s.replace(/[^\x20-\x7e]|["\\]/g, "_");

/** A source PDF, inline so `#page=N` opens the browser's viewer at the cited page; ?download=1 saves it. */
actions.get("/files/:tender/:file", async (c) => {
  const store = new TenderStore(env);
  const t = await store.get(c.req.param("tender"));
  const doc = t?.documents.find((d) => d.fileId === c.req.param("file"));
  const obj = t && doc ? await store.fileStream(doc.key) : null;
  if (!t || !doc || !obj) return c.json({ error: "Document not found" }, 404);
  return new Response(obj.body as BodyInit, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${c.req.query("download") ? "attachment" : "inline"}; filename="${headerName(`${t.tenderId}-${doc.fileId}`)}.pdf"`,
      "cache-control": "private, max-age=3600",
      etag: obj.etag,
    },
  });
});

/** A company document, inline. */
actions.get("/company/docs/:id", async (c) => {
  const doc = await getCompanyDoc(env, c.req.param("id"));
  const obj = doc ? await files(env).stream(`company/${doc.id}`) : null;
  if (!doc || !obj) return c.json({ error: "Document not found" }, 404);
  return new Response(obj.body as BodyInit, {
    headers: {
      // an uploaded "text" file never runs as a page of this site
      "content-type": doc.mime === "application/pdf" ? doc.mime : "text/plain; charset=utf-8",
      "content-disposition": `inline; filename="${headerName(doc.name)}"`,
      "cache-control": "private, max-age=600",
    },
  });
});
