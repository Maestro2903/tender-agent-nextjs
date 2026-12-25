/** Every action of the dashboard: sign-in, runs, decisions, uploads, settings, the company record, files. */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { getDb } from "../src/agent/db";
import { parseIstDatetime } from "../src/agent/extract/parsers";
import { files } from "../src/agent/files";
import type { ClientProfile } from "../src/agent/kb";
import { addCompanyDoc, DEFAULT_COMPANY, deleteCompanyDoc, getCompanyDoc, loadCompany, saveCompany } from "../src/agent/kb/company";
import { Ledger } from "../src/agent/ledger";
import type { ChatTurn } from "../src/agent/models/router";
import { isPdf, readPdf, sha256Hex } from "../src/agent/read/pdf";
import { director, tick } from "../src/agent/scheduler";
import { DECISION_MODELS, loadSettings, MODEL_OPTIONS, saveSettings, type Settings } from "../src/agent/settings";
import { ask } from "../src/agent/space";
import { newTender, TenderStore } from "../src/agent/store";
import { hmToMinutes, nowIso } from "../src/agent/time";
import type { Listing } from "../src/agent/types";
import { checkLogin, COOKIE, loginName, makeSession, MAX_AGE_S } from "../src/lib/auth";
import { answerSources, docViewUrl, modelLabel, renderAnswer, usd } from "../src/lib/format";
import { clearFailures, clientAddress, lockedOut, recordFailure } from "../src/lib/login-limit";
import { env, publicUrl, type App } from "./context";

export const actions = new Hono<App>();

const COOKIE_FLAGS = `Path=/; HttpOnly; SameSite=Lax${publicUrl.startsWith("https:") ? "; Secure" : ""}`;

// ------------------------------------------------------------------ sign-in

actions.post("/api/login", async (c) => {
  const form = await c.req.raw.formData();
  const id = String(form.get("id") ?? "").trim().slice(0, 60);
  const password = String(form.get("password") ?? "").slice(0, 200);
  const next = String(form.get("next") ?? "/");
  // a path on this site only: "//host" and "/\\host" would leave it
  const safeNext = /^\/(?![\/\\])/.test(next) ? next : "/";
  const back = (error: string) => c.redirect(`/login?${new URLSearchParams({ error, ...(safeNext !== "/" ? { next: safeNext } : {}) })}`, 303);
  const ip = clientAddress(c.req.raw);
  if (await lockedOut(env, ip)) return back("locked");
  const role = id ? checkLogin(env, id, password) : null;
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

// ------------------------------------------------------------------ runs

/** Start a run by hand (or return the one already going). */
actions.post("/api/run", async (c) => {
  const r = await director(env).startRun("manual", null, publicUrl);
  if (c.req.header("accept")?.includes("application/json")) return c.json(r);
  return c.redirect(r.runId ? `/runs/${r.runId}` : "/runs", 303);
});

actions.post("/api/run/cancel", async (c) => {
  await director(env).cancel();
  return c.redirect("/runs", 303);
});

/** The current run and, for a given run, its log events after `after`. */
actions.get("/api/run/status", async (c) => {
  const ledger = new Ledger(env);
  const { runId, run } = await director(env).status();
  const watch = c.req.query("run");
  const after = Number(c.req.query("after") ?? 0);
  const events = watch ? await ledger.events(watch, after) : [];
  const watched = watch && watch !== runId ? await ledger.getRun(watch) : null;
  return c.json({ running: !!runId, runId, run, watched, events });
});

/** Run the schedule check now. The Vercel cron calls this, which also wakes the server. */
actions.post("/api/tick", async (c) => {
  const at = c.req.query("at");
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
  const form = await c.req.raw.formData();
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
  const r = await director(env).startRun("manual", null, publicUrl, [t.tenderId]);
  if (r.started) return c.redirect(`/runs/${r.runId}?tender=${encodeURIComponent(t.tenderId)}`, 303);
  return c.redirect(`/tenders/${encodeURIComponent(t.tenderId)}?queued=1`, 303);
});

const ALLOWED = new Set(["bid", "no_bid", "hold"]);

/** A person's decision. The only code path that writes the human_* columns. */
actions.post("/api/tenders/:id/decide", async (c) => {
  const id = c.req.param("id");
  const form = await c.req.raw.formData();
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
  return c.redirect(`/tenders/${encodeURIComponent(id)}?saved=1`, 303);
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
  const r = await director(env).startRun("manual", null, publicUrl, [id]);
  if (r.started) return c.redirect(`/runs/${r.runId}?tender=${encodeURIComponent(id)}`, 303);
  return c.redirect(`/tenders/${encodeURIComponent(id)}?queued=1`, 303);
});

// ------------------------------------------------------------------ ask

/** Questions a day the read-only demo login can ask (each one is a Claude call). */
const DEMO_ASKS_PER_DAY = 20;

/** Agent space: answer a question about one to three tenders, with verified citations. */
actions.post("/api/ask", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { tenderIds?: string[]; question?: string; history?: ChatTurn[] } | null;
  const ids = (body?.tenderIds ?? []).filter((x) => typeof x === "string").slice(0, 3);
  const question = String(body?.question ?? "").trim().slice(0, 2000);
  if (!ids.length || !question) return c.json({ error: "Pick a tender and ask a question" }, 400);
  if (c.get("role") === "viewer") {
    const db = await getDb(env);
    const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
    const used = await db.prepare("SELECT COUNT(*) AS n FROM asks WHERE by = ?1 AND created_at > ?2").bind(c.get("user"), since).first<{ n: number }>();
    if ((used?.n ?? 0) >= DEMO_ASKS_PER_DAY) {
      return c.json({ error: `The demo login can ask ${DEMO_ASKS_PER_DAY} questions a day, and today's are used up. Try again tomorrow.` }, 429);
    }
  }
  try {
    const settings = await loadSettings(env);
    const res = await ask(env, settings, ids, question, (body?.history ?? []).slice(-8));
    const db = await getDb(env);
    const id = crypto.randomUUID();
    await db.prepare("INSERT INTO asks (id, tender_ids, question, answer, by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
      .bind(id, ids.slice().sort().join(","), question, JSON.stringify(res), c.get("user"), new Date().toISOString())
      .run();
    const sources = answerSources(res.answer, res.claims).map((s) => ({ ...s, href: docViewUrl(s.tenderId, s.fileId, s.page) }));
    return c.json({
      id,
      ...res,
      html: renderAnswer(res.answer, res.claims, ids.length > 1),
      sources,
      meta: `${modelLabel(res.model)} · read ${res.chunksRead.length} part${res.chunksRead.length === 1 ? "" : "s"}${res.costUsd ? ` · ${usd(res.costUsd)}` : ""}`,
    });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 502);
  }
});

// ------------------------------------------------------------------ notifications

actions.post("/api/notifications", async (c) => {
  const db = await getDb(env);
  await db.prepare("UPDATE notifications SET read_at = ?1 WHERE read_at IS NULL").bind(new Date().toISOString()).run();
  return c.redirect("/notifications", 303);
});

/** New notifications since an id, for the toasts; plus the unread count for the badge. */
actions.get("/api/notifications", async (c) => {
  const db = await getDb(env);
  const after = Math.max(0, Number(c.req.query("after")) || 0);
  const [items, unread] = await Promise.all([
    db
      .prepare("SELECT id, kind, title, body, tender_id, created_at FROM notifications WHERE id > ?1 ORDER BY id ASC LIMIT 5")
      .bind(after)
      .all<{ id: number; kind: string; title: string; body: string; tender_id: string | null; created_at: string }>(),
    db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NULL").first<{ n: number }>(),
  ]);
  return c.json({ unread: unread?.n ?? 0, items: items.results });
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

actions.post("/api/settings", async (c) => {
  const f = await c.req.raw.formData();
  const cur = await loadSettings(env);
  const runTime = String(f.get("runTime") ?? cur.runTime);
  if (hmToMinutes(runTime) === null) return c.redirect("/settings?error=time", 303);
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
  const changed = (["shortlistScore", "reviewScore", "cMin", "expiringHours", "spotCheckRate"] as const).some((k) => thresholds[k] !== th[k]);
  if (changed) thresholds.version = `t-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
  const next: Settings = {
    ...cur,
    runTime,
    runDays: f.getAll("runDays").map(Number).filter((d) => d >= 0 && d <= 6),
    reminders,
    deadlineReminderDays: within(f.get("deadlineReminderDays"), 0, 30, cur.deadlineReminderDays),
    keywords: csv(f.get("keywords")).slice(0, 80),
    browserBackend: f.get("browserBackend") === "off" ? "off" : "browserbase",
    portals: cur.portals.map((p) => ({
      ...p,
      enabled: f.get(`portal.${p.portal}.enabled`) === "on",
      keywords: csv(f.get(`portal.${p.portal}.keywords`)),
      maxRequests: within(f.get(`portal.${p.portal}.maxRequests`), 1, 1000, p.maxRequests),
      maxPagesPerQuery: within(f.get(`portal.${p.portal}.maxPagesPerQuery`), 1, 20, p.maxPagesPerQuery),
    })),
    models: {
      ...cur.models,
      browser: model(f.get("model.browser"), cur.models.browser),
      extract: model(f.get("model.extract"), cur.models.extract),
      system2: model(f.get("model.system2"), cur.models.system2),
      chat: model(f.get("model.chat"), cur.models.chat),
      scorerLlm: model(f.get("model.scorerLlm"), cur.models.scorerLlm),
      fallback: model(f.get("model.fallback"), cur.models.fallback),
      scorerBackend: f.get("scorerBackend") === "llm" ? "llm" : "jev",
      jevVia: f.get("jevVia") === "typesafe" ? "typesafe" : "openrouter",
      jevModel: DECISION_MODELS.some((m) => m.id === f.get("jevModel")) ? String(f.get("jevModel")) : cur.models.jevModel,
    },
    thresholds,
    budgetUsdPerRun: within(f.get("budgetUsdPerRun"), 0, 500, cur.budgetUsdPerRun),
    maxTendersPerRun: within(f.get("maxTendersPerRun"), 1, 500, cur.maxTendersPerRun),
    notifyWebhook: /^https:\/\//.test(String(f.get("notifyWebhook") ?? "")) ? String(f.get("notifyWebhook")) : "",
  };
  if (!next.keywords.length) return c.redirect("/settings?error=keywords", 303);
  await saveSettings(env, next);
  return c.redirect(`/settings?saved=1${changed ? "&rescore=1" : ""}`, 303);
});

// ------------------------------------------------------------------ company

const num = z.coerce.number().finite().nonnegative();
const str = z.string().trim().max(2000);
const list = z.array(z.string().trim().min(1).max(200)).max(200);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dates look like 2027-03-31");

/** What a person can save for the company. Unknown fields are kept, so nothing is lost by an older form. */
const Company = z
  .object({
    name: str.min(1),
    years_in_business: num,
    is_manufacturer: z.boolean(),
    mse_udyam: z.boolean(),
    udyam_no: str,
    startup_dpiit: z.boolean(),
    blacklisted: z.boolean(),
    iso: list,
    states_served: list.min(1, "Add at least one state served"),
    min_order_inr: num,
    max_order_inr: num,
    typical_delivery_days: num,
    segments: list,
    does_not_make: list,
    avg_turnover_inr: num,
    profile: z.object({ legal_name: str, constitution: str, incorporated: num, headquarters: str, ids: z.record(z.string(), str) }).partial().passthrough(),
    financials: z.array(z.object({ fy: str.min(1), turnover_inr: num, net_profit_inr: num })).max(10),
    net_worth_inr: num,
    bank_solvency_inr: num,
    mse_category: str,
    make_in_india: z.object({ class: str, local_content_pct: num.max(100) }),
    gem: z.object({ seller_rating: num.max(5), vendor_assessment: str, orders_completed: num }),
    certifications: z.array(z.object({ name: str.min(1), scope: str, valid_till: date })).max(50),
    bis: z.array(z.object({ standard: str.min(1), product: str, licence: str, valid_till: date })).max(80),
    past_orders: z.array(z.object({ fy: str.min(1), buyer: str.min(1), items: str, segment: str, quantity: num, value_inr: num, portal: str, status: str })).max(200),
    plant: z.object({ location: str, area_sqft: num, workforce: num, shifts: num, monthly_capacity_units: num, max_concurrent_orders: num, equipment: list }).partial(),
    delivery: z.object({ typical_days: num, fastest_days: num, installation_cities: list, warranty_years: num }).partial(),
    commercial: z.object({ quote_validity_days: num, payment_terms: str, price_basis: str }).partial(),
  })
  .partial()
  .passthrough();

actions.post("/api/company", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = Company.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return c.json({ error: `${first.path.join(".") || "Profile"}: ${first.message}` }, 400);
  }
  const current = await loadCompany(env);
  const next = { ...DEFAULT_COMPANY, ...current, ...parsed.data } as ClientProfile;
  // the gates read these two simple fields; keep them in step with the detailed records
  if (next.bis?.length) next.bis_licences = next.bis.map((b) => `${b.standard} — ${b.product}`);
  if (next.financials?.length) next.avg_turnover_inr = Math.round(next.financials.slice(-3).reduce((s, f) => s + f.turnover_inr, 0) / Math.min(3, next.financials.length));
  if (next.min_order_inr > next.max_order_inr) return c.json({ error: "The smallest order is larger than the largest" }, 400);
  await saveCompany(env, next, c.get("user"));
  return c.json({ ok: true, avg_turnover_inr: next.avg_turnover_inr, bis: next.bis_licences.length });
});

const MAX_BYTES = 20 * 1024 * 1024;

/** Upload company documents (PDF or text). Their text becomes passages the Ask agent can search. */
actions.post("/api/company/docs", async (c) => {
  const form = await c.req.raw.formData();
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

actions.post("/api/company/docs/delete", async (c) => {
  const form = await c.req.raw.formData();
  const id = String(form.get("id") ?? "");
  if (/^cd-[a-z0-9-]+$/.test(id)) await deleteCompanyDoc(env, id);
  return c.redirect("/company?deleted=1#documents", 303);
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
