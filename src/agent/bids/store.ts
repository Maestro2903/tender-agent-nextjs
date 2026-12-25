/**
 * Bids. A person marks a tender Bid, chooses who submits it, and approves one exact amount. The approval
 * holds for that amount and that version of the tender: if the tender changes, it has to be given again.
 */
import { LOST, type Lost, type Stage, STAGES } from "../../lib/bids";
import { getDb } from "../db";
import type { Tender } from "../types";
import { nowIso, toIstIso } from "../time";

export type BidStatus = "price" | "approved" | "working" | "needs_person" | "submitted" | "withdrawn";
export interface Bid {
  id: string;
  tender_id: string;
  tender_version: number;
  mode: "agent" | "self";
  status: BidStatus;
  amount: number | null;
  approved_by: string | null;
  approved_at: string | null;
  outcome: "won" | "lost" | null;
  stage: Stage | null;
  rank: number | null; // ours by price: 1 is L1, the lowest
  lost_reason: Lost | null;
  result_note: string;
  winner: string;
  winning_amount: number | null;
  note: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}
export interface Result { reason?: Lost | null; note?: string; rank?: number | null; winner?: string; winning_amount?: number | null }
export interface BidEvent {
  at: string;
  by: string;
  message: string;
}

export const MAX_AMOUNT = 10_000_000_000; // ₹1,000 crore: anything above is a typing mistake

export class BidError extends Error {}

export class Bids {
  constructor(private env: Env) {}

  private db() {
    return getDb(this.env);
  }

  async get(id: string): Promise<Bid | null> {
    return (await this.db()).prepare("SELECT * FROM bids WHERE id = ?1").bind(id).first<Bid>();
  }

  /** The bid in progress (or submitted) for a tender. */
  async forTender(tenderId: string): Promise<Bid | null> {
    return (await this.db()).prepare("SELECT * FROM bids WHERE tender_id = ?1 AND status != 'withdrawn'").bind(tenderId).first<Bid>();
  }

  async events(id: string): Promise<BidEvent[]> {
    return (await (await this.db()).prepare("SELECT at, by, message FROM bid_events WHERE bid_id = ?1 ORDER BY id").bind(id).all<BidEvent>()).results;
  }

  async log(id: string, by: string, message: string): Promise<void> {
    await (await this.db()).prepare("INSERT INTO bid_events (bid_id, at, by, message) VALUES (?1, ?2, ?3, ?4)").bind(id, nowIso(), by, message.slice(0, 500)).run();
  }

  async start(t: Tender, mode: Bid["mode"], by: string): Promise<Bid> {
    if (mode === "agent" && !t.listing.refNo.startsWith("GEM/")) throw new BidError("The agent can only bid on GeM");
    const db = await this.db();
    const row = await db.prepare("SELECT human_decision, bid_end_at FROM tenders WHERE tender_id = ?1").bind(t.tenderId).first<{ human_decision: string | null; bid_end_at: string | null }>();
    if (row?.human_decision !== "bid") throw new BidError("Mark the tender Bid first");
    if (row.bid_end_at && new Date(row.bid_end_at) <= new Date()) throw new BidError("This tender has closed");
    const id = `bid-${crypto.randomUUID().slice(0, 8)}`;
    const r = await db
      .prepare(
        `INSERT INTO bids (id, tender_id, tender_version, mode, status, note, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 'price', '', ?5, ?6, ?6)
         ON CONFLICT DO NOTHING`,
      )
      .bind(id, t.tenderId, t.version, mode, by, nowIso())
      .run();
    if (!r.meta.changes) throw new BidError("There is already a bid for this tender");
    await this.log(id, by, mode === "agent" ? "Chose: the agent submits this bid" : "Chose: we submit this bid ourselves");
    return (await this.get(id))!;
  }

  async approve(id: string, amount: number, t: Tender, by: string): Promise<void> {
    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) throw new BidError("Enter the bid amount in rupees");
    if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) throw new BidError("An amount has at most two decimals");
    const end = t.fields.bidEndAt ?? t.listing.bidEndAt;
    if (end && new Date(end) <= new Date()) throw new BidError("This tender has closed");
    const r = await (await this.db())
      .prepare(
        `UPDATE bids SET status = 'approved', amount = ?2, tender_version = ?3, approved_by = ?4, approved_at = ?5, note = '', updated_at = ?5
         WHERE id = ?1 AND status IN ('price', 'approved', 'needs_person')`,
      )
      .bind(id, amount, t.version, by, nowIso())
      .run();
    if (!r.meta.changes) throw new BidError("This bid can no longer be changed");
    await this.log(id, by, `Approved ₹${new Intl.NumberFormat("en-IN").format(amount)}`);
  }

  async withdraw(id: string, by: string): Promise<void> {
    const r = await (await this.db())
      .prepare("UPDATE bids SET status = 'withdrawn', updated_at = ?2 WHERE id = ?1 AND (status IN ('price', 'approved', 'needs_person') OR (status = 'working' AND updated_at < ?3))")
      .bind(id, nowIso(), toIstIso(new Date(Date.now() - 30 * 60_000))) // a helper that vanished half an hour ago
      .run();
    if (!r.meta.changes) throw new BidError("The agent is working on this bid, or it is already submitted");
    await this.log(id, by, "Withdrew the bid");
  }

  /** A person says they submitted it on the portal themselves. */
  async submittedByPerson(id: string, by: string): Promise<void> {
    const r = await (await this.db())
      .prepare("UPDATE bids SET status = 'submitted', note = '', updated_at = ?2 WHERE id = ?1 AND amount IS NOT NULL AND status IN ('approved', 'needs_person')")
      .bind(id, nowIso())
      .run();
    if (!r.meta.changes) throw new BidError("Approve an amount first");
    await this.log(id, by, "Marked as submitted on the portal");
  }

  /** What the portal says about a submitted bid that is not decided yet. */
  async setProgress(id: string, stage: Stage, rank: number | null, note: string, by: string): Promise<void> {
    const r = await (await this.db()).prepare("UPDATE bids SET stage = ?2, rank = ?3, result_note = ?4, updated_at = ?5 WHERE id = ?1 AND status = 'submitted' AND outcome IS NULL").bind(id, stage, rank, note, nowIso()).run();
    if (!r.meta.changes) throw new BidError("Only a submitted bid without a result has a stage");
    await this.log(id, by, `${STAGES[stage]}${rank ? `, we are L${rank}` : ""}${note ? `. ${note}` : ""}`);
  }

  async setOutcome(id: string, outcome: Bid["outcome"], by: string, why: Result = {}): Promise<void> {
    const r = await (await this.db()).prepare("UPDATE bids SET outcome = ?2, updated_at = ?3, lost_reason = ?4, result_note = ?5, rank = COALESCE(?6, CASE WHEN ?2 = 'won' THEN 1 ELSE rank END), winner = ?7, winning_amount = ?8 WHERE id = ?1 AND status = 'submitted'")
      .bind(id, outcome, nowIso(), outcome === "lost" ? why.reason ?? null : null, why.note ?? "", why.rank ?? null, outcome === "lost" ? why.winner ?? "" : "", outcome === "lost" ? why.winning_amount ?? null : null).run();
    if (!r.meta.changes) throw new BidError("Only a submitted bid can be won or lost");
    await this.log(id, by, outcome ? `Marked as ${outcome}${outcome === "lost" && why.reason ? `: ${LOST[why.reason].toLowerCase()}` : ""}` : "Cleared the result");
  }

  // ------------------------------------------------------------------ the bidding helper on a person's computer

  /** Hands one approved bid to the helper, once: two helpers can never work on the same bid. */
  async claim(): Promise<{ bid: Bid; tender: Tender } | null> {
    const db = await this.db();
    const bid = await db
      .prepare(
        `UPDATE bids SET status = 'working', updated_at = ?1 WHERE id = (
           SELECT b.id FROM bids b JOIN tenders t ON t.tender_id = b.tender_id
           WHERE b.status = 'approved' AND b.mode = 'agent' AND t.ref_no LIKE 'GEM/%' AND t.human_decision = 'bid' AND t.deleted_at IS NULL
           AND t.tender_id NOT LIKE 'gem-sample-%' AND t.version = b.tender_version AND (t.bid_end_at IS NULL OR t.bid_end_at > ?2)
           ORDER BY t.bid_end_at LIMIT 1 FOR UPDATE OF b SKIP LOCKED) RETURNING *`,
      )
      .bind(nowIso(), new Date().toISOString())
      .first<Bid>();
    if (!bid) return null;
    const row = await db.prepare("SELECT data FROM tenders WHERE tender_id = ?1").bind(bid.tender_id).first<{ data: string }>();
    await this.log(bid.id, "Agent", "Picked up the bid on the helper computer");
    return { bid, tender: JSON.parse(row!.data) as Tender };
  }

  /** Asked just before the last click: is this exact amount still approved for this version of the tender? */
  async stillApproved(id: string, amount: number): Promise<boolean> {
    const row = await (await this.db())
      .prepare(
        `SELECT b.amount FROM bids b JOIN tenders t ON t.tender_id = b.tender_id
         WHERE b.id = ?1 AND b.status IN ('working', 'needs_person') AND t.human_decision = 'bid' AND t.deleted_at IS NULL AND t.version = b.tender_version AND (t.bid_end_at IS NULL OR t.bid_end_at > ?2)`,
      )
      .bind(id, new Date().toISOString())
      .first<{ amount: number }>();
    return row !== null && Number(row.amount) === amount;
  }

  /** What the helper did. It can only move a bid it is working on, and never touches the amount. */
  async report(id: string, status: "working" | "needs_person" | "submitted", message: string): Promise<boolean> {
    const r = await (await this.db())
      .prepare("UPDATE bids SET status = ?2, note = ?3, updated_at = ?4 WHERE id = ?1 AND status IN ('working', 'needs_person')")
      .bind(id, status, status === "needs_person" ? message.slice(0, 500) : "", nowIso())
      .run();
    if (r.meta.changes) await this.log(id, "Agent", message);
    return r.meta.changes > 0;
  }
}
