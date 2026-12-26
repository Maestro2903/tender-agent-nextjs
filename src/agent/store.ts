/**
 * Tender storage: one Postgres row per tender (the full record as JSON plus a few columns the board filters
 * on) and one file "folder" per tender (see files.ts) for the PDFs and read results:
 *
 *   tenders/<tender_id>/v<version>/<file_id>.pdf    source document
 *   tenders/<tender_id>/read/<file_id>.json         page text, chunks, header fields, links
 *
 * The agent never writes the human decision columns (human_*): only the dashboard's decide action does.
 */
import { TRIAGE_RULES } from "./score/triage";
import { getDb } from "./db";
import { applyEdits, type Edits } from "./edits";
import { files, type StoredFile } from "./files";
import type { DocumentFile, Listing, ReadResult, Tender } from "./types";
import { emptyFields } from "./types";
import { nowIso } from "./time";
import { PORTAL_NAME } from "../lib/format";

export const tenderIdOf = (l: Pick<Listing, "portal" | "portalId">) => `${l.portal}-${l.portalId}`;

export function newTender(listing: Listing): Tender {
  return {
    tenderId: tenderIdOf(listing),
    listing,
    seenOn: [listing.detailUrl || listing.refNo],
    duplicateOf: null,
    documents: [],
    skippedLinks: [],
    fields: emptyFields(),
    claims: [],
    scorecard: null,
    explanation: null,
    status: "new",
    version: 1,
    corrigenda: [],
    chunksRead: [],
    errors: [],
    steps: {},
  };
}

export interface TenderRow {
  tender_id: string;
  portal: string;
  ref_no: string;
  title: string;
  buyer_org: string;
  location: string;
  bid_end_at: string | null;
  version: number;
  status: string;
  decision: string | null;
  score: number | null;
  score_min: number | null;
  score_max: number | null;
  verified_ratio: number | null;
  escalate: number;
  duplicate_of: string | null;
  human_decision: string | null;
  human_reason: string | null;
  human_by: string | null;
  human_at: string | null;
  reviewed_at: string | null;
  assigned_to?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  edits: string | null;
  data: string;
}

function titleWords(s: string): Set<string> {
  return new Set((s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !["and", "for", "the", "with", "supply"].includes(w)));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Whether a run still has something to do for this tender. A write-up needs documents, so without them there is none to wait for. */
export function unfinished(t: Tender, rubricVersion: string, thresholdVersion: string): boolean {
  const s = t.scorecard;
  if (!s || t.steps.publish !== t.version) return true;
  if (s.escalate && !t.explanation && t.documents.length) return true;
  return s.rubricVersion !== rubricVersion || s.thresholdVersion !== thresholdVersion || (s.stage === "listing" && s.triageRules !== TRIAGE_RULES);
}

export class TenderStore {
  constructor(private env: Env) {}

  private db() {
    return getDb(this.env);
  }

  async get(tenderId: string): Promise<Tender | null> {
    const db = await this.db();
    const row = await db.prepare("SELECT data FROM tenders WHERE tender_id = ?1").bind(tenderId).first<{ data: string }>();
    return row ? (JSON.parse(row.data) as Tender) : null;
  }

  async row(tenderId: string): Promise<TenderRow | null> {
    const db = await this.db();
    return db.prepare("SELECT * FROM tenders WHERE tender_id = ?1").bind(tenderId).first<TenderRow>();
  }

  async edits(tenderId: string): Promise<Edits | null> {
    const row = await (await this.db()).prepare("SELECT edits FROM tenders WHERE tender_id = ?1").bind(tenderId).first<{ edits: string | null }>();
    return row?.edits ? (JSON.parse(row.edits) as Edits) : null;
  }

  async saveEdits(tenderId: string, edits: Edits): Promise<void> {
    await (await this.db()).prepare("UPDATE tenders SET edits = ?2 WHERE tender_id = ?1").bind(tenderId, Object.keys(edits).length ? JSON.stringify(edits) : null).run();
  }

  async save(t: Tender): Promise<void> {
    const db = await this.db();
    applyEdits(t, await this.edits(t.tenderId)); // what a person corrected wins over what was just read
    // A run may hold a copy from before the documents were read: the newer reading stays.
    const kept = await db.prepare("SELECT data::json->>'briefAt' AS at FROM tenders WHERE tender_id = ?1").bind(t.tenderId).first<{ at: string | null }>();
    if (kept?.at && kept.at > (t.briefAt ?? "")) {
      const newer = await this.get(t.tenderId);
      if (newer) Object.assign(t, { brief: newer.brief, briefAt: newer.briefAt, briefKey: newer.briefKey, briefProblem: null });
    }
    const now = nowIso();
    const s = t.scorecard;
    const bidEnd = t.fields.bidEndAt ?? t.listing.bidEndAt;
    await db
      .prepare(
        `INSERT INTO tenders (tender_id, portal, portal_id, ref_no, title, buyer_org, location, bid_end_at, published_at, version,
           status, decision, score, score_min, score_max, verified_ratio, escalate, duplicate_of, data, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?20)
         ON CONFLICT(tender_id) DO UPDATE SET ref_no = ?4, title = ?5, buyer_org = ?6, location = ?7, bid_end_at = ?8,
           published_at = ?9, version = ?10, status = ?11, decision = ?12, score = ?13, score_min = ?14, score_max = ?15,
           verified_ratio = ?16, escalate = ?17, duplicate_of = ?18, data = ?19, updated_at = ?20`,
      )
      .bind(
        t.tenderId, t.listing.portal, t.listing.portalId, t.listing.refNo, t.listing.title, t.listing.buyerOrg,
        t.fields.deliveryLocation || t.listing.location, bidEnd, t.listing.publishedAt, t.version, t.status,
        s?.decision ?? null, s?.score ?? null, s?.scoreMin ?? null, s?.scoreMax ?? null,
        t.explanation?.verifiedRatio ?? null, s?.escalate ? 1 : 0, t.duplicateOf, JSON.stringify(t), now,
      )
      .run();
  }

  async knownVersion(tenderId: string): Promise<number | null> {
    const db = await this.db();
    const row = await db.prepare("SELECT version FROM tenders WHERE tender_id = ?1").bind(tenderId).first<{ version: number }>();
    return row?.version ?? null;
  }

  /** Same tender seen on another portal: same ref no, or same buyer + closing date (±1 day) + similar title. */
  async findDuplicate(l: Listing): Promise<string | null> {
    const db = await this.db();
    const id = tenderIdOf(l);
    if (l.refNo) {
      const r = await db
        .prepare("SELECT tender_id FROM tenders WHERE ref_no = ?1 AND tender_id != ?2 AND portal != ?3 AND duplicate_of IS NULL LIMIT 1")
        .bind(l.refNo, id, l.portal)
        .first<{ tender_id: string }>();
      if (r) return r.tender_id;
    }
    if (!l.bidEndAt || !l.buyerOrg) return null;
    const end = new Date(l.bidEndAt).getTime();
    const rows = await db
      .prepare("SELECT tender_id, title, bid_end_at FROM tenders WHERE buyer_org = ?1 AND portal != ?2 AND duplicate_of IS NULL AND deleted_at IS NULL")
      .bind(l.buyerOrg, l.portal)
      .all<{ tender_id: string; title: string; bid_end_at: string | null }>();
    const words = titleWords(l.title);
    for (const r of rows.results) {
      if (!r.bid_end_at) continue;
      if (Math.abs(new Date(r.bid_end_at).getTime() - end) <= 86_400_000 && jaccard(words, titleWords(r.title)) >= 0.5) return r.tender_id;
    }
    return null;
  }

  /**
   * Upsert a collected listing. A known tender whose closing date moved, or that GeM flags with a
   * corrigendum, becomes a new version: its steps run again and the board shows "updated, review again".
   */
  async upsertListing(l: Listing, corrigendum = false): Promise<{ tender: Tender; change: "new" | "updated" | "unchanged" }> {
    const id = tenderIdOf(l);
    const known = await this.get(id);
    if (!known) {
      const t = newTender(l);
      await this.save(t);
      await this.addChange(id, 1, `First seen on ${PORTAL_NAME[l.portal] ?? l.portal}`);
      return { tender: t, change: "new" };
    }
    const moved = (known.listing.bidEndAt ?? "") !== (l.bidEndAt ?? "") && !!l.bidEndAt;
    if (!moved && !corrigendum) {
      if (l.feedId && l.feedId !== known.listing.feedId) await this.save({ ...known, listing: { ...known.listing, feedId: l.feedId } });
      return { tender: known, change: "unchanged" };
    }
    if (moved) await this.pinClosing(known, l.bidEndAt!, "Portal");
    const t: Tender = {
      ...known,
      listing: { ...known.listing, ...l, matchedTerms: [...new Set([...known.listing.matchedTerms, ...l.matchedTerms])] },
      version: known.version + 1,
      status: "updated",
      corrigenda: corrigendum ? [...known.corrigenda, nowIso()] : known.corrigenda,
      errors: [],
    };
    await this.save(t);
    const parts: string[] = [];
    if (moved) parts.push(`Closing date moved from ${known.listing.bidEndAt ?? "unknown"} to ${l.bidEndAt}`);
    if (corrigendum) parts.push("Corrigendum published on the portal");
    await this.addChange(id, t.version, parts.join("; "));
    return { tender: t, change: "updated" };
  }

  /** Stores what a portal listed. Closed tenders are left out, and one seen on another portal is noted on that one. */
  async takeIn(listings: Listing[]): Promise<Record<string, "new" | "updated">> {
    const changes: Record<string, "new" | "updated"> = {}, now = Date.now();
    for (const l of listings) {
      if (l.bidEndAt && Date.parse(l.bidEndAt) < now) continue;
      const dup = await this.findDuplicate(l);
      if (dup) {
        const canon = await this.get(dup);
        if (canon && !canon.seenOn.includes(l.detailUrl)) await this.save({ ...canon, seenOn: [...canon.seenOn, l.detailUrl || l.refNo] });
        continue;
      }
      const { tender, change } = await this.upsertListing(l);
      if (change !== "unchanged") changes[tender.tenderId] = change;
    }
    return changes;
  }

  /** A date a document once gave must not outlive the portal's new one, also when that document is read again. */
  private async pinClosing(t: Tender, at: string, by: string): Promise<void> {
    if (!t.fields.bidEndAt || t.fields.bidEndAt === at) return;
    const edits = (await this.edits(t.tenderId)) ?? {};
    edits.bidEndAt = { value: at, by, at: nowIso(), was: edits.bidEndAt?.was ?? { value: t.fields.bidEndAt, claim: t.fields.claimIds.bidEndAt } };
    await this.saveEdits(t.tenderId, edits);
  }

  /** The buyer changed the tender after we stored it: a new version, so it is scored again and a price needs approving again. */
  async portalChange(id: string, to: { bidEndAt?: string | null; bidOpenAt?: string | null }, summary: string, by: string): Promise<void> {
    const t = await this.get(id);
    if (!t) return;
    if (to.bidEndAt) await this.pinClosing(t, to.bidEndAt, by);
    if (to.bidOpenAt && t.fields.bidOpenAt) t.fields.bidOpenAt = to.bidOpenAt;
    Object.assign(t, { version: t.version + 1, status: "updated", corrigenda: [...t.corrigenda, nowIso()], errors: [], listing: { ...t.listing, ...(to.bidEndAt ? { bidEndAt: to.bidEndAt } : {}), ...(to.bidOpenAt ? { bidOpenAt: to.bidOpenAt } : {}) } });
    await this.save(t);
    await this.addChange(id, t.version, by === "Portal" ? summary : `${summary} (found by ${by})`);
  }

  async addChange(tenderId: string, version: number, summary: string): Promise<void> {
    const db = await this.db();
    await db.prepare("INSERT INTO tender_changes (tender_id, version, at, summary) VALUES (?1, ?2, ?3, ?4)").bind(tenderId, version, nowIso(), summary).run();
  }

  async changes(tenderId: string): Promise<{ version: number; at: string; summary: string }[]> {
    const db = await this.db();
    const r = await db.prepare("SELECT version, at, summary FROM tender_changes WHERE tender_id = ?1 ORDER BY id DESC").bind(tenderId).all<{ version: number; at: string; summary: string }>();
    return r.results;
  }

  // ------------------------------------------------------------ files

  get maxFileBytes(): number {
    return files(this.env).maxBytes;
  }

  async putDocument(t: Tender, doc: Omit<DocumentFile, "key" | "version" | "tenderId">, bytes: Uint8Array): Promise<DocumentFile> {
    const key = `tenders/${t.tenderId}/v${t.version}/${doc.fileId}.pdf`;
    await files(this.env).put(key, bytes, doc.mime || "application/pdf");
    return { ...doc, tenderId: t.tenderId, key, version: t.version };
  }

  async fileBytes(key: string): Promise<Uint8Array | null> {
    return files(this.env).bytes(key);
  }

  async fileStream(key: string): Promise<StoredFile | null> {
    return files(this.env).stream(key);
  }

  /**
   * Notes which document is being opened, until `opened`. A note still there means the server stopped in the middle
   * of it (some PDFs need more memory than it has). Returns which try this is.
   */
  async opening(key: string): Promise<number> {
    const db = await this.db();
    const was = await db.prepare("SELECT value FROM meta WHERE key = 'opening'").first<{ value: string }>();
    const old = was ? (JSON.parse(was.value) as { key: string; n: number }) : null, n = old?.key === key ? old.n + 1 : 1;
    await db.prepare("INSERT INTO meta (key, value) VALUES ('opening', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1").bind(JSON.stringify({ key, n })).run();
    return n;
  }
  async opened(): Promise<void> {
    await (await this.db()).prepare("DELETE FROM meta WHERE key = 'opening'").run();
  }

  async saveRead(r: ReadResult): Promise<void> {
    const base = `tenders/${r.tenderId}/read/${r.fileId}`;
    const fs = files(this.env);
    await fs.put(`${base}.json`, JSON.stringify(r), "application/json");
  }

  async loadRead(tenderId: string, fileId: string): Promise<ReadResult | null> {
    return files(this.env).json<ReadResult>(`tenders/${tenderId}/read/${fileId}.json`);
  }

  async loadReads(t: Tender): Promise<ReadResult[]> {
    const reads = await Promise.all(t.documents.map((d) => this.loadRead(t.tenderId, d.fileId)));
    return reads.filter((r): r is ReadResult => r !== null && t.documents.some((d) => d.fileId === r.fileId && d.sha256 === r.sha256));
  }

  /** Open tenders with unfinished work from earlier runs (budget overflow, queued write-ups, crashes, new rubric). */
  async carryOver(rubricVersion: string, thresholdVersion: string, exclude: Set<string>): Promise<string[]> {
    const db = await this.db();
    const now = new Date().toISOString();
    const rows = await db
      .prepare(
        `SELECT tender_id, data FROM tenders WHERE duplicate_of IS NULL AND deleted_at IS NULL AND (bid_end_at IS NULL OR bid_end_at > ?1)
         AND (decision IS NULL OR escalate = 1 OR status IN ('new', 'updated') OR data LIKE '%"stage":"listing"%')
         ORDER BY (escalate = 1 AND data LIKE '%"documents":[]%'), bid_end_at LIMIT 400`, // the ones with nothing left to read come last
      )
      .bind(now)
      .all<{ tender_id: string; data: string }>();
    const out: string[] = [];
    for (const r of rows.results) {
      if (exclude.has(r.tender_id)) continue;
      const t = JSON.parse(r.data) as Tender;
      if (t.status === "error" && t.steps.publish === t.version) continue;
      if (unfinished(t, rubricVersion, thresholdVersion)) out.push(r.tender_id);
    }
    return out;
  }
}
