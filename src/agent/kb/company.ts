/**
 * The company's own knowledge, fed by people in the app (the RAG side about "us"):
 *  - the profile record (turnover, licences, past orders, capacity...), stored in D1 and edited on the
 *    Company page; client.json is only its starting point. loadCompany() puts the saved record into the
 *    knowledge base, so the eligibility gates, System 1 and the Ask agent all read the same facts.
 *  - company documents (brochures, certificates, work orders, financials): uploaded files whose text is
 *    split into page-tagged passages; companyDocContext() finds the passages that match a question.
 */
import { getDb } from "../db";
import { files } from "../files";
import { isPdf, readPdf } from "../read/pdf";
import { nowIso } from "../time";
import { BM25, tokenize } from "./bm25";
import clientJson from "./client.json";
import { getKb, type ClientProfile } from "./index";

export const DEFAULT_COMPANY = clientJson as ClientProfile;

export async function loadCompany(env: Env): Promise<ClientProfile> {
  const db = await getDb(env);
  const row = await db.prepare("SELECT json FROM company WHERE id = 1").first<{ json: string }>();
  const merged: ClientProfile = row ? { ...DEFAULT_COMPANY, ...(JSON.parse(row.json) as Partial<ClientProfile>) } : DEFAULT_COMPANY;
  getKb().client = merged;
  return merged;
}

export async function companyUpdated(env: Env): Promise<{ at: string; by: string } | null> {
  const db = await getDb(env);
  const row = await db.prepare("SELECT updated_at, updated_by FROM company WHERE id = 1").first<{ updated_at: string; updated_by: string }>();
  return row ? { at: row.updated_at, by: row.updated_by } : null;
}

export async function saveCompany(env: Env, profile: ClientProfile, by: string): Promise<void> {
  const db = await getDb(env);
  await db
    .prepare("INSERT INTO company (id, json, updated_at, updated_by) VALUES (1, ?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET json = ?1, updated_at = ?2, updated_by = ?3")
    .bind(JSON.stringify(profile), nowIso(), by)
    .run();
  getKb().client = profile;
}

// ------------------------------------------------------------------ documents

export const DOC_KINDS: Record<string, string> = {
  brochure: "Brochure or catalogue",
  certificate: "Certificate or licence",
  work_order: "Work order or completion",
  financial: "Financial statement",
  test_report: "Test report",
  other: "Other",
};

export interface Passage {
  page: number;
  text: string;
}

export interface CompanyDoc {
  id: string;
  name: string;
  kind: string;
  mime: string;
  bytes: number;
  pages: number;
  scanned: number;
  created_at: string;
  created_by: string;
  passageCount?: number;
}

const MAX_PASSAGE = 1400;
const MAX_TOTAL_CHARS = 600_000; // a D1 row stays well under its size limit

/** Split page text into passages of about MAX_PASSAGE characters, on paragraph or sentence breaks. */
export function toPassages(pages: { number: number; text: string }[]): Passage[] {
  const out: Passage[] = [];
  let total = 0;
  for (const p of pages) {
    const paras = p.text.split(/\n{2,}/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
    let buf = "";
    const flush = () => {
      if (buf.trim()) out.push({ page: p.number, text: buf.trim() });
      total += buf.length;
      buf = "";
    };
    for (const para of paras) {
      if (para.length > MAX_PASSAGE) {
        flush();
        for (const piece of para.match(new RegExp(`.{1,${MAX_PASSAGE}}(?:\\s|$)`, "g")) ?? [para]) {
          buf = piece;
          flush();
        }
        continue;
      }
      if (buf.length + para.length + 1 > MAX_PASSAGE) flush();
      buf += (buf ? "\n" : "") + para;
    }
    flush();
    if (total > MAX_TOTAL_CHARS) break;
  }
  return out;
}

const TEXT_TYPES = /^(text\/|application\/(json|csv|xml))/;

export async function addCompanyDoc(env: Env, file: { name: string; type: string; bytes: Uint8Array }, kind: string, by: string): Promise<CompanyDoc> {
  let pages: { number: number; text: string; noTextLayer?: boolean }[];
  let mime = file.type || "application/octet-stream";
  if (isPdf(file.bytes)) {
    mime = "application/pdf";
    pages = (await readPdf(file.bytes)).pages;
  } else if (TEXT_TYPES.test(mime) || /\.(txt|md|csv)$/i.test(file.name)) {
    const text = new TextDecoder().decode(file.bytes);
    // plain text has no pages; every ~4,000 characters counts as one so passages still carry a place
    pages = (text.match(/[\s\S]{1,4000}(?:\n|$)/g) ?? [text]).map((t, i) => ({ number: i + 1, text: t }));
  } else {
    throw new Error("Upload a PDF or a text file (.txt, .md, .csv)");
  }
  const passages = toPassages(pages);
  const doc: CompanyDoc = {
    id: `cd-${crypto.randomUUID().slice(0, 12)}`,
    name: file.name.slice(0, 200),
    kind: DOC_KINDS[kind] ? kind : "other",
    mime,
    bytes: file.bytes.length,
    pages: pages.length,
    scanned: pages.filter((p) => p.noTextLayer).length,
    created_at: nowIso(),
    created_by: by,
  };
  await files(env).put(`company/${doc.id}`, file.bytes, mime);
  const db = await getDb(env);
  await db
    .prepare("INSERT INTO company_docs (id, name, kind, mime, bytes, pages, scanned, passages, created_at, created_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)")
    .bind(doc.id, doc.name, doc.kind, doc.mime, doc.bytes, doc.pages, doc.scanned, JSON.stringify(passages), doc.created_at, doc.created_by)
    .run();
  return { ...doc, passageCount: passages.length };
}

export async function listCompanyDocs(env: Env): Promise<CompanyDoc[]> {
  const db = await getDb(env);
  const r = await db
    .prepare("SELECT id, name, kind, mime, bytes, pages, scanned, created_at, created_by, json_array_length(passages) AS passageCount FROM company_docs ORDER BY created_at DESC")
    .all<CompanyDoc>();
  return r.results;
}

export async function getCompanyDoc(env: Env, id: string): Promise<CompanyDoc | null> {
  const db = await getDb(env);
  return db.prepare("SELECT id, name, kind, mime, bytes, pages, scanned, created_at, created_by FROM company_docs WHERE id = ?1").bind(id).first<CompanyDoc>();
}

export async function deleteCompanyDoc(env: Env, id: string): Promise<void> {
  const db = await getDb(env);
  await db.prepare("DELETE FROM company_docs WHERE id = ?1").bind(id).run();
  await files(env).delete(`company/${id}`);
}

/** The company-document passages that best match a question, as a block for the Ask agent. */
export async function companyDocContext(env: Env, question: string, maxChars = 9000): Promise<string> {
  const db = await getDb(env);
  const rows = (await db.prepare("SELECT name, kind, passages FROM company_docs").all<{ name: string; kind: string; passages: string }>()).results;
  const all = rows.flatMap((r) => (JSON.parse(r.passages) as Passage[]).map((p) => ({ ...p, name: r.name, kind: r.kind })));
  if (!all.length) return "";
  const bm = new BM25(all.map((p) => tokenize(p.text)));
  const scores = bm.scores(tokenize(question));
  const picked: string[] = [];
  let used = 0;
  for (const { p, s } of all.map((p, i) => ({ p, s: scores[i] })).sort((a, b) => b.s - a.s)) {
    if (s <= 0 || picked.length >= 6) break;
    const block = `## ${p.name} (${DOC_KINDS[p.kind] ?? p.kind}), page ${p.page}\n${p.text}`;
    if (used + block.length > maxChars) continue;
    picked.push(block);
    used += block.length;
  }
  return picked.join("\n\n");
}
