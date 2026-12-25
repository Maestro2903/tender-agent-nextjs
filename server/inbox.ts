/** What waits for a person right now. Nothing is stored: an item goes away when the work behind it is done. */
import { bidHref } from "../src/lib/bids";
import { getDb } from "../src/agent/db";
import { getKb } from "../src/agent/kb";
import { loadCompany } from "../src/agent/kb/company";
import type { InboxItem } from "../src/lib/views";
import { env } from "./context";

const DECIDE_DAYS = 7;
const RENEW_DAYS = 60;

export async function inboxItems(user: string, perms: string[]): Promise<InboxItem[]> {
  const db = await getDb(env);
  const now = new Date();
  const from = now.toISOString();
  const till = new Date(now.getTime() + DECIDE_DAYS * 86_400_000).toISOString();
  type Row = { tender_id: string; title: string; ref_no: string; bid_end_at: string | null; status: string | null; score: number | null; buyer_org: string; assigned_to: string | null };
  const [bids, decide, last, asleep] = await Promise.all([
    db
      .prepare(
        `SELECT t.tender_id, t.title, t.ref_no, t.bid_end_at, t.score, t.buyer_org, t.assigned_to, b.status FROM tenders t LEFT JOIN bids b ON b.tender_id = t.tender_id AND b.status != 'withdrawn'
         WHERE t.deleted_at IS NULL AND t.bid_end_at > ?1 AND (b.status IN ('price', 'needs_person') OR (b.status = 'approved' AND b.mode = 'self') OR (t.human_decision = 'bid' AND NOT EXISTS (SELECT 1 FROM bids x WHERE x.tender_id = t.tender_id))) `,
      )
      .bind(from)
      .all<Row>(),
    db
      .prepare(
        `SELECT tender_id, title, ref_no, bid_end_at, score, buyer_org, assigned_to, NULL AS status FROM tenders WHERE duplicate_of IS NULL AND deleted_at IS NULL AND human_decision IS NULL
         AND decision IN ('shortlist', 'review', 'expiring') AND bid_end_at > ?1 AND bid_end_at <= ?2 `,
      )
      .bind(from, till)
      .all<Row>(),
    db.prepare("SELECT run_id, data FROM runs WHERE status != 'running' ORDER BY started_at DESC LIMIT 1").first<{ run_id: string; data: string }>(),
    db.prepare("SELECT item, until FROM snoozes WHERE by = ?1 AND until > ?2").bind(user, from).all<{ item: string; until: string }>(),
    loadCompany(env),
  ]);
  const items: InboxItem[] = [];
  if (last && (JSON.parse(last.data) as { status: string }).status === "failed") items.push({ kind: "fix", id: `fix:${last.run_id}`, title: "The last run failed", note: "No tenders were collected or scored after it stopped", due: null, href: `/runs/${last.run_id}` });
  for (const b of bids.results) {
    items.push({ kind: "bid", id: `bid:${b.tender_id}`, title: b.title, note: b.status === "needs_person" ? "The agent needs you to finish this bid" : b.status === "price" ? "Approve the price" : b.status === "approved" ? "Submit it on the portal" : "Choose who bids", due: b.bid_end_at, href: bidHref(b.tender_id), ref: b.ref_no, buyer: b.buyer_org, score: b.score, owner: b.assigned_to ?? undefined });
  }
  for (const t of decide.results) items.push({ kind: "decide", id: `decide:${t.tender_id}`, ref_id: t.tender_id, title: t.title, note: "Decide whether to bid", due: t.bid_end_at, href: `/tenders/${encodeURIComponent(t.tender_id)}`, ref: t.ref_no, buyer: t.buyer_org, score: t.score, owner: t.assigned_to ?? undefined });
  const company = getKb().client as unknown as Record<string, { standard?: string; name?: string; product?: string; valid_till?: string }[] | undefined>;
  const soon = new Date(now.getTime() + RENEW_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const [list, anchor] of [["bis", "licences"], ["certifications", "certs"]] as const) {
    for (const x of company[list] ?? []) {
      if (!x.valid_till || x.valid_till > soon) continue;
      items.push({ kind: "renew", id: `renew:${x.standard ?? x.name}`, title: `${x.standard ?? x.name}${x.product ? `, ${x.product}` : ""}`, note: list === "bis" ? "Renew the BIS licence" : "Renew the certificate", due: `${x.valid_till}T23:59:00+05:30`, href: `/company#${anchor}` });
    }
  }
  // Away until the time someone chose, but never past the last day before closing.
  const until = new Map(asleep.results.map((r) => [r.item, r.until]));
  for (const i of items) {
    const u = until.get(i.id);
    const back = i.due && i.kind !== "renew" ? new Date(new Date(i.due).getTime() - 86_400_000).toISOString() : null;
    if (u && (!back || back > from)) i.snoozed = back && back < u ? back : u;
  }
  const see = { fix: "activity.see", bid: "bids.see", decide: "tenders.see", renew: "company.see" };
  return items.filter((i) => perms.includes(see[i.kind]));
}

/** Put items away until a time, or bring them back. Each person has their own. */
export async function snooze(user: string, ids: string[], until: string | null): Promise<void> {
  const db = await getDb(env);
  await db.batch([
    db.prepare("DELETE FROM snoozes WHERE by = ?1 AND (item = ANY(string_to_array(?2, chr(10))) OR until < ?3)").bind(user, ids.join("\n"), new Date().toISOString()),
    ...(until ? ids.map((id) => db.prepare("INSERT INTO snoozes (item, by, until) VALUES (?1, ?2, ?3) ON CONFLICT (item, by) DO UPDATE SET until = ?3").bind(id, user, until)) : []),
  ]);
}
