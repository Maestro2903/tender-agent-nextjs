/** Queries behind the board: lanes, counts, filters. */
import { getDb } from "../agent/db";
import type { Tender } from "../agent/types";

export const LANES = [
  { id: "expiring", label: "Expiring", note: "Closes inside the prep buffer; still ranked" },
  { id: "shortlist", label: "Shortlist", note: "Fits, and every gate passes" },
  { id: "review", label: "Review", note: "Close calls, unknown gates or unverified fields" },
  { id: "queued", label: "To read", note: "Scored from the portal listing; the documents are read in the next runs, best fit first" },
  { id: "spot_check", label: "Spot check", note: "A random 5% of confident rejects, so the drop path stays honest" },
  { id: "ineligible", label: "Ineligible", note: "A gate fails" },
  { id: "reject", label: "Rejected", note: "Does not fit what we make" },
  { id: "decided", label: "Decided", note: "Someone has decided Bid, No bid or Hold" },
  { id: "all", label: "All open", note: "Every open tender, scored or not" },
] as const;

export type LaneId = (typeof LANES)[number]["id"];

export interface BoardItem {
  tender: Tender;
  humanDecision: string | null;
  humanBy: string | null;
  reviewedAt: string | null;
}

export interface BoardQuery {
  lane: LaneId;
  q: string;
  portal: string;
  sort: "score" | "deadline" | "newest";
  page?: number; // 1-based
  size?: number; // rows per page, one of PAGE_SIZES
}

export const PAGE_SIZES = [20, 40, 60, 100] as const;
export const PAGE_SIZE = 40;
export const pageSize = (raw: string | null | undefined) => (PAGE_SIZES as readonly number[]).includes(Number(raw)) ? Number(raw) : PAGE_SIZE;

const OPEN = "duplicate_of IS NULL AND (bid_end_at IS NULL OR bid_end_at > ?1)";

export async function laneCounts(env: Env): Promise<Record<string, number>> {
  const db = await getDb(env);
  const now = new Date().toISOString();
  const r = await db
    .prepare(
      `SELECT CASE WHEN human_decision IS NOT NULL THEN 'decided' ELSE COALESCE(decision, 'unscored') END AS lane, COUNT(*) AS n
       FROM tenders WHERE ${OPEN} GROUP BY lane`,
    )
    .bind(now)
    .all<{ lane: string; n: number }>();
  const counts: Record<string, number> = { all: 0 };
  for (const row of r.results) {
    counts[row.lane] = row.n;
    counts.all += row.n;
  }
  return counts;
}

/** One page of the board, and how many tenders match in all (for the page numbers). */
export async function boardItems(env: Env, q: BoardQuery): Promise<{ items: BoardItem[]; total: number }> {
  const db = await getDb(env);
  const args: unknown[] = [new Date().toISOString()];
  const where = [OPEN];
  if (q.lane === "decided") where.push("human_decision IS NOT NULL");
  else if (q.lane !== "all") {
    args.push(q.lane);
    where.push(`human_decision IS NULL AND decision = ?${args.length}`);
  }
  if (q.portal) {
    args.push(q.portal);
    where.push(`portal = ?${args.length}`);
  }
  if (q.q.trim()) {
    args.push(`%${q.q.trim().toLowerCase()}%`);
    const i = args.length;
    where.push(`(lower(title) LIKE ?${i} OR lower(buyer_org) LIKE ?${i} OR lower(ref_no) LIKE ?${i} OR lower(location) LIKE ?${i})`);
  }
  const order =
    q.sort === "deadline" ? "bid_end_at IS NULL, bid_end_at ASC" : q.sort === "newest" ? "created_at DESC" : "score IS NULL, score DESC, bid_end_at ASC";
  const size = q.size ?? PAGE_SIZE;
  const offset = (Math.max(1, q.page ?? 1) - 1) * size;
  const filter = where.join(" AND ");
  // the page and the total go out together: one round trip
  const [r, count] = await db.batch([
    db.prepare(`SELECT data, human_decision, human_by, reviewed_at FROM tenders WHERE ${filter} ORDER BY ${order} LIMIT ${size} OFFSET ${offset}`).bind(...args),
    db.prepare(`SELECT COUNT(*) AS n FROM tenders WHERE ${filter}`).bind(...args),
  ]);
  const rows = r.results as { data: string; human_decision: string | null; human_by: string | null; reviewed_at: string | null }[];
  return {
    items: rows.map((row) => ({ tender: JSON.parse(row.data) as Tender, humanDecision: row.human_decision, humanBy: row.human_by, reviewedAt: row.reviewed_at })),
    total: Number((count.results[0] as { n: number } | undefined)?.n ?? 0),
  };
}

export async function portalsInUse(env: Env): Promise<string[]> {
  const db = await getDb(env);
  const r = await db.prepare("SELECT DISTINCT portal FROM tenders ORDER BY portal").all<{ portal: string }>();
  return r.results.map((x) => x.portal);
}
