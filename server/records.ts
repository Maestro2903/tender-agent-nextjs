/**
 * Adding, changing and deleting the things people own: tenders, notes, checklists, products, the company
 * record and its documents, chats and notifications. Deleting only hides a row, so every delete can be undone;
 * "Delete forever" in Deleted items is the one place that removes it.
 */
import { TRASH } from "../src/lib/access";
import { awards, keepOwnPrice } from "./office";
import { LOST, type Lost, type Stage, STAGES } from "../src/lib/bids";
import { orderForBid } from "../src/agent/orders";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { Bids } from "../src/agent/bids/store";
import { getDb } from "../src/agent/db";
import { recheck, type EditValue } from "../src/agent/edits";
import { parseIstDatetime } from "../src/agent/extract/parsers";
import { files } from "../src/agent/files";
import { getKb, type ClientProfile, type Product } from "../src/agent/kb";
import { DEFAULT_COMPANY, deleteCompanyDoc, loadCompany, saveCompany, type Passage } from "../src/agent/kb/company";
import { readCompanyFacts } from "../src/agent/kb/extract";
import { deleteProduct, savePhoto, saveProduct } from "../src/agent/kb/products";
import { DOC_KINDS } from "../src/agent/labels";
import { isPdf, readPdf, sha256Hex } from "../src/agent/read/pdf";
import { director } from "../src/agent/scheduler";
import { loadSettings } from "../src/agent/settings";
import { TenderStore } from "../src/agent/store";
import { nowIso } from "../src/agent/time";
import { boardItems } from "../src/lib/board";
import { COMPANY, SEGMENTS, setPath, TENDER } from "../src/lib/company-schema";
import { DECISION_LABEL, fmtIst, HUMAN_LABEL, PORTAL_NAME } from "../src/lib/format";
import { LANES, type LaneId } from "../src/lib/lanes";
import { snooze } from "./inbox";
import { can, env, formOf, publicUrl, Refused, type App } from "./context";

export const records = new Hono<App>();

const no = (message: string, status: 400 | 404 = 400): never => {
  throw new Refused(message, status);
};
records.onError((e, c) => {
  if (e instanceof z.ZodError) return c.json({ error: `${e.issues[0].path.join(".") || "That"}: ${e.issues[0].message}` }, 400);
  throw e;
});
const body = async <T>(c: Context<App>, schema: z.ZodType<T>): Promise<T> => schema.parse(await c.req.json().catch(() => ({})));
const Id = z.string().min(1).max(200);
const Ids = z.array(Id).min(1).max(200);
const line = z.string().trim().max(500);

// ------------------------------------------------------------------ tenders

const getTender = async (id: string) => (await new TenderStore(env).get(id)) ?? no("That tender does not exist", 404);
/** All of them, before anything changes, so one wrong id leaves the rest as they were. */
const mustExist = async (ids: string[]) => {
  const store = new TenderStore(env);
  for (const id of ids) if ((await store.knownVersion(id)) === null) no("That tender does not exist", 404);
};

/** Corrects what is known about a tender. null gives a field back to the document. */
records.patch("/api/tenders/:id", async (c) => {
  const { set } = await body(c, z.object({ set: z.record(z.string(), z.union([z.string().trim().max(1000), z.number().finite().nonnegative().max(1e13), z.null()])) }));
  if (!Object.keys(set).length) no("There is nothing to change");
  const store = new TenderStore(env);
  const t = await getTender(c.req.param("id"));
  const edits = (await store.edits(t.tenderId)) ?? {};
  const fields = t.fields as unknown as Record<string, unknown>;
  const now: Record<string, unknown> = { title: t.listing.title, buyer: t.listing.buyerOffice || t.listing.buyerOrg, refNo: t.listing.refNo };
  for (const [k, raw] of Object.entries(set)) {
    const def = TENDER.find((f) => f.k === k) ?? no(`${k} cannot be changed`);
    const was = edits[k] ? edits[k].was : { value: (k in now ? now[k] : fields[k]) as EditValue, claim: t.fields.claimIds[k] };
    if (raw === null || raw === "") {
      if (def.required) no(`${def.label} is needed`);
      if (edits[k]) {
        delete edits[k];
        if (k in now) Object.assign(t.listing, k === "buyer" ? { buyerOrg: String(was.value ?? "") } : { [k]: String(was.value ?? "") });
        else fields[k] = was.value;
        if (was.claim) t.fields.claimIds[k] = was.claim;
      }
      continue;
    }
    let value: EditValue = raw;
    if (def.type === "datetime") value = parseIstDatetime(String(raw).replace("T", " ")) ?? no(`${def.label}: that date is not valid`);
    else if ((def.type === "number" || def.type === "rupees") && typeof raw !== "number") no(`${def.label}: write a number`);
    edits[k] = { value, by: c.get("user"), at: nowIso(), was };
  }
  await store.saveEdits(t.tenderId, edits);
  await store.save(t); // puts the edits on the tender
  recheck(t, await loadCompany(env), await loadSettings(env));
  await store.save(t);
  const names = Object.keys(set).map((k) => TENDER.find((f) => f.k === k)!.label.replace(" (IST)", "").toLowerCase());
  await store.addChange(t.tenderId, t.version, `${c.get("user")} changed ${names.join(", ")}`);
  return c.json({ ok: true, score: t.scorecard?.score ?? null });
});

/** Adds PDFs to a tender that is already here, and reads it again. */
records.post("/api/tenders/:id/documents", async (c) => {
  const store = new TenderStore(env);
  const t = await getTender(c.req.param("id"));
  const uploads = (await formOf(c)).getAll("files").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 8);
  if (!uploads.length) no("Choose at least one PDF");
  const read = await Promise.all(uploads.map(async (f) => {
    if (f.size > 24 * 1024 * 1024) no(`${f.name} is larger than 24 MB`);
    const bytes = new Uint8Array(await f.arrayBuffer());
    const pdf = isPdf(bytes) ? await readPdf(bytes).catch(() => null) : null;
    return pdf ? { name: f.name, bytes, pages: pdf.pageCount, sha: await sha256Hex(bytes) } : no(`${f.name} is not a PDF that can be opened`);
  }));
  let added = 0;
  for (const f of read) {
    if (t.documents.some((d) => d.sha256 === f.sha)) continue; // the same file twice
    const n = Math.max(0, ...t.documents.map((d) => Number(/^added-(\d+)$/.exec(d.fileId)?.[1] ?? 0))) + 1;
    t.documents.push(await store.putDocument(t, { fileId: `added-${n}`, kind: "other", sourceUrl: `upload:${f.name}`, sha256: f.sha, mime: "application/pdf", bytes: f.bytes.length, pages: f.pages, fetchedAt: nowIso() }, f.bytes));
    added++;
  }
  if (!added) no("These files are already on this tender");
  t.steps = { download: t.version };
  t.errors = [];
  await store.save(t);
  await store.addChange(t.tenderId, t.version, `${c.get("user")} added ${added} PDF${added === 1 ? "" : "s"}`);
  const r = await director(env).startRun("manual", null, publicUrl, [t.tenderId]);
  return c.json({ ok: true, added, runId: r.started ? r.runId : null });
});

/** Only a file a person added can go; the portal's own documents stay as evidence. */
records.delete("/api/tenders/:id/documents/:file", async (c) => {
  const store = new TenderStore(env);
  const t = await getTender(c.req.param("id"));
  const doc = t.documents.find((d) => d.fileId === c.req.param("file"));
  if (!doc?.sourceUrl.startsWith("upload:")) no("Only a file someone added can be removed");
  if (t.documents.length === 1) no("This is the tender's only document. Delete the tender instead");
  t.documents = t.documents.filter((d) => d !== doc);
  t.claims = t.claims.filter((x) => x.fileId !== doc!.fileId);
  t.steps = { download: t.version };
  await store.save(t);
  await files(env).delete(doc!.key);
  await store.addChange(t.tenderId, t.version, `${c.get("user")} removed ${doc!.sourceUrl.slice(7)}`);
  const r = await director(env).startRun("manual", null, publicUrl, [t.tenderId]);
  return c.json({ ok: true, runId: r.started ? r.runId : null });
});

async function record(id: string, decision: string | null, reason: string, by: string): Promise<void> {
  const db = await getDb(env);
  const now = nowIso();
  await db.batch([
    db
      .prepare("UPDATE tenders SET human_decision = ?2, human_reason = ?3, human_by = ?4, human_at = ?5, reviewed_at = COALESCE(reviewed_at, ?5) WHERE tender_id = ?1")
      .bind(id, decision, decision && reason, decision && by, decision && now),
    db.prepare("INSERT INTO decisions (tender_id, decision, reason, by, at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(id, decision ?? "cleared", reason, by, now),
  ]);
}
/** Takes back a bid nobody submitted; refuses while the agent works on it or once it is in. */
async function releaseBid(id: string, by: string, doing: string): Promise<void> {
  const bids = new Bids(env);
  const bid = await bids.forTender(id);
  if (!bid) return;
  if (bid.status === "submitted") no(`A bid was submitted for this tender, so it cannot be ${doing}`);
  await bids.withdraw(bid.id, by).catch((e: Error) => no(e.message));
}

/** No bid or Hold for several at once. A Bid is decided one tender at a time. */
records.post("/api/tenders/decide", async (c) => {
  const { ids, decision, reason } = await body(c, z.object({ ids: Ids, decision: z.enum(["no_bid", "hold"]), reason: line.min(1, "Give a reason") }));
  await mustExist(ids);
  for (const id of ids) {
    await releaseBid(id, c.get("user"), "set aside");
    await record(id, decision, reason, c.get("user"));
  }
  return c.json({ ok: true });
});
records.post("/api/tenders/undecide", async (c) => {
  const { ids } = await body(c, z.object({ ids: Ids }));
  await mustExist(ids);
  for (const id of ids) {
    await releaseBid(id, c.get("user"), "opened again");
    await record(id, null, "Back to undecided", c.get("user"));
  }
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ notes and checklist

records.post("/api/tenders/:id/notes", async (c) => {
  const { text } = await body(c, z.object({ text: z.string().trim().min(1, "Write something first").max(4000) }));
  const t = await getTender(c.req.param("id"));
  await (await getDb(env)).prepare("INSERT INTO notes (id, tender_id, body, by, at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(crypto.randomUUID(), t.tenderId, text, c.get("user"), nowIso()).run();
  return c.json({ ok: true });
});
/** A note belongs to whoever wrote it. */
records.patch("/api/notes/:id", async (c) => {
  const { text } = await body(c, z.object({ text: z.string().trim().min(1, "Write something first").max(4000) }));
  const r = await (await getDb(env)).prepare("UPDATE notes SET body = ?3, edited_at = ?4 WHERE id = ?1 AND by = ?2").bind(c.req.param("id"), c.get("user"), text, nowIso()).run();
  return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "Only the person who wrote a note can change it" }, 403);
});
records.delete("/api/notes/:id", async (c) => {
  const r = await (await getDb(env)).prepare("DELETE FROM notes WHERE id = ?1 AND by = ?2 RETURNING tender_id, body").bind(c.req.param("id"), c.get("user")).first<{ tender_id: string; body: string }>();
  return r ? c.json({ ok: true, ...r }) : c.json({ error: "Only the person who wrote a note can delete it" }, 403);
});

records.post("/api/tenders/:id/tasks", async (c) => {
  const { titles, suggest } = await body(c, z.object({ titles: z.array(line.min(1)).max(50).optional(), suggest: z.boolean().optional() }));
  const t = await getTender(c.req.param("id"));
  const db = await getDb(env);
  const list = suggest ? suggestTasks(t) : titles ?? [];
  const have = new Set((await db.prepare("SELECT title FROM tasks WHERE tender_id = ?1").bind(t.tenderId).all<{ title: string }>()).results.map((x) => x.title.toLowerCase()));
  const fresh = [...new Set(list)].filter((x) => !have.has(x.toLowerCase()));
  const at = Date.now();
  if (fresh.length) await db.batch(fresh.map((title, i) => db.prepare("INSERT INTO tasks (id, tender_id, title, by, at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(crypto.randomUUID(), t.tenderId, title, c.get("user"), new Date(at + i).toISOString())));
  return c.json({ ok: true, added: fresh.length });
});
records.patch("/api/tasks/:id", async (c) => {
  const { title, done } = await body(c, z.object({ title: line.min(1).optional(), done: z.boolean().optional() }));
  const db = await getDb(env);
  if (!(await db.prepare("SELECT 1 AS x FROM tasks WHERE id = ?1").bind(c.req.param("id")).first())) no("That item does not exist", 404);
  if (title) await db.prepare("UPDATE tasks SET title = ?2 WHERE id = ?1").bind(c.req.param("id"), title).run();
  if (done !== undefined) await db.prepare("UPDATE tasks SET done_at = ?2, done_by = ?3 WHERE id = ?1").bind(c.req.param("id"), done ? nowIso() : null, done ? c.get("user") : null).run();
  return c.json({ ok: true });
});
records.delete("/api/tasks/:id", async (c) => {
  const r = await (await getDb(env)).prepare("DELETE FROM tasks WHERE id = ?1 RETURNING tender_id, title").bind(c.req.param("id")).first();
  return r ? c.json({ ok: true, ...r }) : c.json({ error: "That item does not exist" }, 404);
});

/** What this tender needs before a bid, from its own fields and checks. No model. */
export function suggestTasks(t: Awaited<ReturnType<typeof getTender>>): string[] {
  const f = t.fields;
  const out: string[] = [];
  for (const g of t.scorecard?.gates ?? []) if (g.status === "unknown") out.push(`Check in the documents: ${g.label}`);
  if (f.emdAmountInr) out.push(f.emdExemptMse ? "Attach the Udyam certificate for the EMD exemption" : "Arrange the EMD");
  if (f.minTurnoverInr || f.oemTurnoverInr) out.push("Attach the CA-certified turnover certificate");
  if (f.pastExperienceYears) out.push("Attach past work orders and completion certificates");
  if (f.oemAuthorisationRequired) out.push("Attach the OEM declaration or authorisation");
  if (f.bisIsiRequired) out.push("Attach the BIS licence for each item");
  if (f.prebidAt) out.push(`Attend the pre-bid meeting on ${fmtIst(f.prebidAt)}`);
  for (const x of t.brief?.terms ?? []) if (x.ok && (x.topic === "documents" || x.topic === "sample")) out.push(x.summary.replace(/\.$/, "").slice(0, 300));
  if (t.skippedLinks.length) out.push(`Open the ${t.skippedLinks.length} link${t.skippedLinks.length === 1 ? "" : "s"} the agent could not download`);
  out.push("Read the buyer's special terms (ATC)", "Work out freight, installation and GST", "Approve the price");
  return out;
}

// ------------------------------------------------------------------ bids

const rank = z.number().int().min(1, "A position starts at 1").max(999).nullish();
records.post("/api/bids/:id/progress", async (c) => {
  const b = await body(c, z.object({ stage: z.enum(Object.keys(STAGES) as [Stage, ...Stage[]], "Choose where it stands"), rank, note: z.string().trim().max(1000).nullish() })), bids = new Bids(env);
  await bids.setProgress(c.req.param("id"), b.stage, b.rank ?? null, b.note ?? "", c.get("user")).catch((e: Error) => no(e.message));
  c.set("audit", { area: "Bids", what: `Bid is now at: ${STAGES[b.stage].toLowerCase()}`, tenderId: (await bids.get(c.req.param("id")))?.tender_id });
  return c.json({ ok: true });
});
records.post("/api/bids/:id/outcome", async (c) => {
  const { outcome, ...why } = await body(c, z.object({
    outcome: z.enum(["won", "lost"]).nullable(), reason: z.enum(Object.keys(LOST) as [Lost, ...Lost[]], "Choose why it was lost").nullish(), note: z.string().trim().max(1000).nullish().transform((v) => v ?? ""),
    rank, winner: z.string().trim().max(200).nullish().transform((v) => v ?? ""), winning_amount: z.number().finite().positive("An amount is more than zero").max(1e10).nullish(),
  }));
  if (outcome === "lost" && why.reason === "other" && !why.note) no("Say in a few words why it was lost");
  await new Bids(env).setOutcome(c.req.param("id"), outcome, c.get("user"), why).catch((e: Error) => no(e.message));
  await orderForBid(env, c.req.param("id"), outcome, c.get("user"));
  const of = await new Bids(env).get(c.req.param("id"));
  c.set("audit", { area: "Bids", what: outcome ? `Marked a bid as ${outcome}${outcome === "lost" && why.reason ? `: ${LOST[why.reason].toLowerCase()}` : ""}` : "Cleared a bid's result", tenderId: of?.tender_id });
  return c.json({ ok: true, kept: await keepOwnPrice(c.req.param("id"), outcome, c.get("user")) });
});

// ------------------------------------------------------------------ products

const amount = z.number().finite().positive("Must be more than 0").max(1e10);
const words = z.array(z.string().trim().min(1).max(120)).max(60);
const ProductBody = z.object({
  name: line.min(1), category: line.min(1), segment: z.enum(SEGMENTS.map((s) => s.value) as [Product["segment"], ...Product["segment"][]]),
  monthly_capacity: amount, price_low: amount, price_high: amount, width: amount, depth: amount, height: amount,
  standards: words, materials: words, specs: words, keywords: words,
}).refine((p) => p.price_low <= p.price_high, { path: ["Lowest unit price"], message: "It is above the highest price" });

records.post("/api/products", async (c) => {
  const { id, copyOf, ...raw } = (await c.req.json().catch(() => ({}))) as { id?: string; copyOf?: string };
  const p = ProductBody.parse(raw);
  await loadCompany(env);
  const kb = getKb();
  const old = id ? kb.product(id) ?? no("That product does not exist") : copyOf ? kb.product(copyOf) : undefined;
  const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);
  const next: Product = {
    id: id ?? `${p.segment}_${slug}_${crypto.randomUUID().slice(0, 6)}`,
    name: p.name, category: p.category, segment: p.segment, gem_category_ids: old?.gem_category_ids ?? [], keywords: p.keywords, materials: p.materials,
    dimensions_mm: { width: p.width, depth: p.depth, height: p.height }, specs: p.specs, standards: p.standards,
    monthly_capacity: p.monthly_capacity, unit_price_inr: [p.price_low, p.price_high], glb: old?.glb ?? "", image: old?.image ?? "",
  };
  await saveProduct(env, next, c.get("user"));
  await loadCompany(env);
  return c.json({ ok: true, id: next.id });
});
records.post("/api/products/:id/photo", async (c) => {
  await loadCompany(env);
  const p = getKb().product(c.req.param("id")) ?? no("That product does not exist");
  const f = (await formOf(c)).get("photo");
  if (!(f instanceof File) || !f.size) no("Choose a photo");
  if ((f as File).size > 5 * 1024 * 1024) no("The photo is larger than 5 MB");
  const image = await savePhoto(env, p.id, new Uint8Array(await (f as File).arrayBuffer())).catch((e: Error) => no(e.message));
  await saveProduct(env, { ...p, image, glb: "" }, c.get("user")); // the 3D model showed the old product
  return c.json({ ok: true });
});
records.get("/files/products/:id", async (c) => {
  const o = await files(env).stream(`products/${c.req.param("id")}`);
  if (!o) return c.json({ error: "No photo" }, 404);
  return new Response(o.body as BodyInit, { headers: { "content-type": o.contentType, "cache-control": "private, max-age=31536000, immutable" } });
});

// ------------------------------------------------------------------ company

const n = z.number().finite().nonnegative().max(1e13);
/** One section of the record. Only the fields the page knows can be set. */
records.patch("/api/company", async (c) => {
  const { set } = await body(c, z.object({ set: z.record(z.string(), z.unknown()) }));
  let next: ClientProfile = { ...DEFAULT_COMPANY, ...(await loadCompany(env)) };
  for (const [k, value] of Object.entries(set)) {
    const f = COMPANY.flatMap((s) => s.fields ?? []).find((x) => x.k === k);
    const r = COMPANY.find((s) => s.records?.key === k)?.records;
    if (f) {
      const v = f.type === "switch" ? z.boolean().parse(value) : f.type === "number" || f.type === "rupees" ? n.parse(value ?? 0) : f.type === "tags" || f.type === "choices" ? words.parse(value) : z.string().trim().max(2000).parse(value ?? "");
      if (f.required && (v === "" || (Array.isArray(v) && !v.length))) no(`${f.label} is needed`);
      const wrong = f.check?.(String(v || ""));
      if (wrong) no(`${f.label}: ${wrong}`);
      next = setPath(next, k, v);
    } else if (r) {
      const rows = z.array(z.record(z.string(), z.unknown())).max(500).parse(value).map((row) =>
        Object.fromEntries(r.fields.map((x) => {
          const v = x.type === "number" || x.type === "rupees" ? n.parse(row[x.k] ?? 0) : z.string().trim().max(500).parse(row[x.k] ?? "");
          if (x.required && (v === "" || v === 0)) no(`${x.label} is needed for every ${r.one}`);
          if (x.type === "date" && v && !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) no(`${x.label}: that date is not valid`);
          const wrong = x.check?.(String(v || ""));
          if (wrong) no(`${x.label}: ${wrong}`);
          return [x.k, v];
        })));
      if (k === "financials") rows.sort((a, b) => String(a.fy).localeCompare(String(b.fy)));
      next = setPath(next, k, rows);
    } else no(`${k} cannot be changed`);
  }
  if (next.min_order_inr > next.max_order_inr) no("The smallest order is larger than the largest");
  // simpler fields the checks read, kept in step with the detailed records
  if ("bis" in set) next.bis_licences = (next.bis ?? []).map((b) => `${b.standard} — ${b.product}`);
  if ("certifications" in set) next.iso = (next.certifications ?? []).map((x) => x.name);
  if ("financials" in set) {
    const last = (next.financials ?? []).slice(-3);
    next.avg_turnover_inr = last.length ? Math.round(last.reduce((s, f) => s + f.turnover_inr, 0) / last.length) : 0;
  }
  await saveCompany(env, next, c.get("user"));
  return c.json({ ok: true });
});

/** Reads a file into proposals. The file is not kept, and nothing is saved until a person ticks it. */
records.post("/api/company/read", async (c) => {
  const f = (await formOf(c)).get("file");
  if (!(f instanceof File) || !f.size) no("Choose a file");
  const file = f as File;
  if (file.size > 20 * 1024 * 1024) no("The file is larger than 20 MB");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pages: Passage[] | { number: number; text: string }[] = isPdf(bytes)
    ? (await readPdf(bytes).catch(() => no("This PDF could not be opened"))).pages
    : /\.(txt|md|csv)$/i.test(file.name) ? [{ number: 1, text: new TextDecoder().decode(bytes) }] : no("Use a PDF or a text file");
  const [settings, company] = await Promise.all([loadSettings(env), loadCompany(env)]);
  return c.json(await readCompanyFacts(env, settings, pages as { number: number; text: string }[], company).catch((e: Error) => no(e.message)));
});

records.patch("/api/company/docs/:id", async (c) => {
  const { name, kind } = await body(c, z.object({ name: z.string().trim().min(1, "Give it a name").max(200), kind: z.string().refine((k) => Object.hasOwn(DOC_KINDS, k), "Choose a kind") }));
  const r = await (await getDb(env)).prepare("UPDATE company_docs SET name = ?2, kind = ?3 WHERE id = ?1 AND deleted_at IS NULL").bind(c.req.param("id"), name, kind).run();
  return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "That document does not exist" }, 404);
});

// ------------------------------------------------------------------ chats and notifications

records.patch("/api/chats/:id", async (c) => {
  const { title } = await body(c, z.object({ title: line.min(1, "Give it a name").max(120) }));
  const mine = await (await getDb(env)).prepare("SELECT 1 AS x FROM asks WHERE thread = ?1 AND by = ?2 LIMIT 1").bind(c.req.param("id"), c.get("user")).first();
  if (!mine) no("That chat does not exist", 404);
  await (await getDb(env)).prepare("INSERT INTO chat_names (thread, by, title) VALUES (?1, ?2, ?3) ON CONFLICT (thread, by) DO UPDATE SET title = ?3").bind(c.req.param("id"), c.get("user"), title).run();
  return c.json({ ok: true });
});
records.post("/api/inbox/snooze", async (c) => {
  const { ids, until } = await body(c, z.object({ ids: z.array(z.string().max(300)).min(1).max(200), until: z.iso.datetime({ offset: true }).nullable() }));
  const at = until ? new Date(until) : null;
  if (at && (at.getTime() < Date.now() || at.getTime() > Date.now() + 61 * 86_400_000)) no("Choose a time in the next two months");
  await snooze(c.get("user"), ids, at?.toISOString() ?? null);
  return c.json({ ok: true });
});
records.patch("/api/notifications/:id", async (c) => {
  const { read } = await body(c, z.object({ read: z.boolean() }));
  const r = await (await getDb(env)).prepare("UPDATE notifications SET read_at = ?2 WHERE id = ?1").bind(Number(c.req.param("id")) || 0, read ? nowIso() : null).run();
  return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "That notification does not exist" }, 404);
});
records.delete("/api/notifications", async (c) => {
  const { ids } = await body(c, z.object({ ids: z.array(z.number().int()).max(500).optional() }));
  const db = await getDb(env);
  const r = ids ? await db.prepare("DELETE FROM notifications WHERE id = ANY(string_to_array(?1, ',')::bigint[])").bind(ids.join(",")).run() : await db.prepare("DELETE FROM notifications WHERE read_at IS NOT NULL").run();
  return c.json({ ok: true, removed: r.meta.changes });
});

// ------------------------------------------------------------------ delete, restore, delete forever

const Kind = z.enum(["tender", "product", "document", "chat", "award", "deposit"]);
const Targets = z.object({ kind: Kind, ids: Ids });

/** The gate cannot see what kind of thing a request is about, so it is checked here. */
const allowed = (c: Context<App>, kind: string) => {
  if (!can(c, TRASH[kind])) throw new Refused("Your role does not allow this", 403);
};

/** For the history. Chats are private, so they are left out of it. */
const noted = (c: Context<App>, did: string, kind: string, ids: string[]) =>
  c.set("audit", kind === "chat" ? null : { area: { tender: "Tenders", product: "Products", document: "Company", award: "Past prices", deposit: "Orders" }[kind] ?? "Other", what: `${did} ${ids.length === 1 ? { tender: "a tender", product: "a product", document: "a company document", award: "a past price", deposit: "a deposit" }[kind] : `${ids.length} ${kind === "award" ? "past price" : kind}s`}`, tenderId: kind === "tender" && ids.length === 1 ? ids[0] : undefined });

records.post("/api/delete", async (c) => {
  const { kind, ids } = await body(c, Targets);
  allowed(c, kind);
  noted(c, "Deleted", kind, ids);
  const db = await getDb(env);
  const by = c.get("user");
  const found = (r: { meta: { changes: number } }) => r.meta.changes || no(`That ${kind} does not exist`, 404);
  if (kind === "product") await loadCompany(env);
  // look at all of them first, so a refusal changes nothing
  if (kind === "tender") {
    await mustExist(ids);
    for (const id of ids) {
      const bid = await new Bids(env).forTender(id);
      if (bid && !["price", "approved"].includes(bid.status)) no(bid.status === "submitted" ? "A bid was submitted for this tender, so it stays on record" : "The agent is bidding on this tender. Withdraw the bid first");
    }
  }
  for (const id of ids) {
    if (kind === "tender") {
      await releaseBid(id, by, "deleted");
      await db.prepare("UPDATE tenders SET deleted_at = ?2 WHERE tender_id = ?1").bind(id, nowIso()).run();
      await new TenderStore(env).addChange(id, (await new TenderStore(env).knownVersion(id)) ?? 1, `${by} deleted this tender`);
    } else if (kind === "product") await deleteProduct(env, getKb().product(id) ?? no("That product does not exist", 404), by);
    else if (kind === "document") found(await db.prepare("UPDATE company_docs SET deleted_at = ?2 WHERE id = ?1").bind(id, nowIso()).run());
    else if (kind === "award") found(await db.prepare("UPDATE awards SET deleted_at = ?2 WHERE id = ?1").bind(id, nowIso()).run());
    else if (kind === "deposit") found(await db.prepare("UPDATE deposits SET deleted_at = ?2 WHERE id = ?1").bind(id, nowIso()).run());
    else found(await db.prepare("UPDATE asks SET deleted_at = ?3 WHERE thread = ?1 AND by = ?2").bind(id, by, nowIso()).run());
  }
  if (kind === "product") await loadCompany(env);
  return c.json({ ok: true });
});

records.post("/api/restore", async (c) => {
  const { kind, ids } = await body(c, Targets);
  allowed(c, kind);
  noted(c, "Restored", kind, ids);
  const db = await getDb(env);
  const found = (r: { meta: { changes: number } }) => r.meta.changes || no(`That ${kind} does not exist`, 404);
  if (kind === "tender") await mustExist(ids);
  for (const id of ids) {
    if (kind === "tender") {
      await db.prepare("UPDATE tenders SET deleted_at = NULL WHERE tender_id = ?1").bind(id).run();
      await new TenderStore(env).addChange(id, (await new TenderStore(env).knownVersion(id)) ?? 1, `${c.get("user")} restored this tender`);
    } else if (kind === "product") found(await db.prepare("UPDATE products SET deleted_at = NULL WHERE id = ?1").bind(id).run());
    else if (kind === "document") found(await db.prepare("UPDATE company_docs SET deleted_at = NULL WHERE id = ?1").bind(id).run());
    else if (kind === "award") found(await db.prepare("UPDATE awards SET deleted_at = NULL WHERE id = ?1").bind(id).run());
    else if (kind === "deposit") found(await db.prepare("UPDATE deposits SET deleted_at = NULL WHERE id = ?1").bind(id).run());
    else found(await db.prepare("UPDATE asks SET deleted_at = NULL WHERE thread = ?1 AND by = ?2").bind(id, c.get("user")).run());
  }
  if (kind === "product") await loadCompany(env);
  return c.json({ ok: true });
});

/** Cannot be undone. Only what is already in Deleted items. */
records.post("/api/purge", async (c) => {
  const { kind, ids } = await body(c, z.object({ kind: z.enum(["document", "chat"]), ids: Ids }));
  allowed(c, kind);
  noted(c, "Deleted for good", kind, ids);
  const db = await getDb(env);
  for (const id of ids) {
    if (kind === "document") {
      if (await db.prepare("SELECT 1 AS x FROM company_docs WHERE id = ?1 AND deleted_at IS NOT NULL").bind(id).first()) await deleteCompanyDoc(env, id);
    } else await db.prepare("DELETE FROM asks WHERE thread = ?1 AND by = ?2 AND deleted_at IS NOT NULL").bind(id, c.get("user")).run();
  }
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ export

/** A cell that a spreadsheet will not run as a formula. */
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = typeof v === "string" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const csv = (c: Context<App>, name: string, head: string[], rows: unknown[][]) =>
  c.body(`\ufeff${[head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`, 200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}-${nowIso().slice(0, 10)}.csv"` });

records.get("/api/export/tenders", async (c) => {
  const lane = LANES.find((l) => l.id === c.req.query("lane"))?.id ?? ("all" as LaneId);
  const sort = c.req.query("sort");
  const { items } = await boardItems(env, { lane, q: c.req.query("q") ?? "", portal: c.req.query("portal") ?? "", sort: sort === "deadline" || sort === "newest" ? sort : "score", size: 5000 });
  return csv(c, `tenders-${lane}`, ["Bid number", "Title", "Buyer", "Portal", "Location", "Closes (IST)", "Quantity", "Estimated value (INR)", "EMD (INR)", "Minimum turnover (INR)", "Score", "Lane", "Decision", "Decided by", "Reason", "Link"],
    items.map(({ tender: t, humanDecision, humanBy }) => [t.listing.refNo, t.listing.title, t.listing.buyerOffice || t.listing.buyerOrg, PORTAL_NAME[t.listing.portal] ?? t.listing.portal, t.fields.deliveryLocation || t.listing.location, fmtIst(t.fields.bidEndAt ?? t.listing.bidEndAt, { year: true }), t.fields.totalQuantity ?? t.listing.quantity, t.fields.estimatedValueInr, t.fields.emdAmountInr, t.fields.minTurnoverInr, t.scorecard?.score, t.scorecard ? DECISION_LABEL[t.scorecard.decision] : "", humanDecision ? HUMAN_LABEL[humanDecision] : "", humanBy, t.scorecard?.reasons[0], `${publicUrl}/tenders/${encodeURIComponent(t.tenderId)}`]));
});
records.get("/api/export/bids", async (c) => {
  const r = await (await getDb(env)).prepare("SELECT t.ref_no, t.title, t.bid_end_at, b.mode, b.status, b.amount, b.approved_by, b.approved_at, b.outcome, b.lost_reason, b.result_note, b.rank, b.winner, b.winning_amount FROM bids b JOIN tenders t ON t.tender_id = b.tender_id ORDER BY b.created_at DESC").all<Record<string, string | number | null>>();
  return csv(c, "bids", ["Bid number", "Title", "Closes (IST)", "Submitted by", "Status", "Amount (INR)", "Approved by", "Approved (IST)", "Result", "Why lost", "Note", "Our position", "Won by", "Winning amount (INR)"], r.results.map((b) => [b.ref_no, b.title, fmtIst(b.bid_end_at as string, { year: true }), b.mode === "agent" ? "Agent" : "Us", b.status, b.amount, b.approved_by, fmtIst(b.approved_at as string, { year: true }), b.outcome, b.lost_reason ? LOST[b.lost_reason as Lost] : "", b.result_note, b.rank ? `L${b.rank}` : "", b.winner, b.winning_amount]));
});
records.get("/api/export/prices", async (c) => csv(c, "past-prices", ["Item", "Quantity", "Winning amount (INR)", "Price of one (INR)", "Won by", "Decided on", "Buyer", "Bid number", "Our product", "Added by"],
  (await awards()).map((a) => [a.item, a.quantity, a.amount, Math.round((a.amount / a.quantity) * 100) / 100, a.winner, a.awarded_on, a.buyer, a.ref_no, a.product, a.by])));
records.get("/api/export/products", async (c) => {
  await loadCompany(env);
  return csv(c, "catalogue", ["Product", "What it is", "Segment", "Width (mm)", "Depth (mm)", "Height (mm)", "Lowest price (INR)", "Highest price (INR)", "Capacity a month", "Standards", "Materials", "Specifications", "Other names"],
    getKb().products.map((p) => [p.name, p.category, p.segment, p.dimensions_mm.width, p.dimensions_mm.depth, p.dimensions_mm.height, ...p.unit_price_inr, p.monthly_capacity, p.standards.join("; "), p.materials.join("; "), p.specs.join("; "), p.keywords.join("; ")]));
});
