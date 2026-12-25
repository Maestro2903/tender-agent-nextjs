/** Where a bid stands. Worked out from what is stored, so a list, a page and the assistant always say the same. */
import type { Bid, BidStatus } from "../agent/bids/store";
import type { Tone } from "./orders";

export const BID_STATUS: Record<BidStatus, { text: string; pill: Tone }> = {
  price: { text: "Needs a price", pill: "warn" },
  approved: { text: "Approved", pill: "info" },
  working: { text: "Agent is bidding", pill: "info" },
  needs_person: { text: "Needs you", pill: "hot" },
  submitted: { text: "Submitted", pill: "info" },
  withdrawn: { text: "Withdrawn", pill: "" },
};
/** What the buyer is doing with a submitted bid, in order. */
export const STAGES = { opening: "Waiting to open", technical: "Technical check", auction: "Reverse auction", price: "Price comparison" } as const;
export type Stage = keyof typeof STAGES;
export const LOST = {
  price: "Not the lowest price", technical: "Failed the technical check", papers: "Papers missing or wrong", turnover: "Turnover or experience too low", delivery: "Could not meet the delivery time", cancelled: "Buyer cancelled the tender", other: "Another reason",
} as const;
export type Lost = keyof typeof LOST;

export const bidHref = (tenderId: string) => `/bids/${encodeURIComponent(tenderId)}`;
export type Group = "you" | "ongoing" | "won" | "lost" | "closed";
export const GROUPS: { id: Group; label: string }[] = [{ id: "you", label: "Needs you" }, { id: "ongoing", label: "Ongoing" }, { id: "won", label: "Won" }, { id: "lost", label: "Lost" }, { id: "closed", label: "Closed" }];
/** A bid as it stands now; null is a tender marked Bid that nobody has taken yet. */
export function bidState(b: Pick<Bid, "status" | "outcome" | "mode" | "stage" | "lost_reason" | "tender_version"> | null, version: number, ends: string | null, now = Date.now()): { text: string; tone: Tone; group: Group; next: string } {
  const over = !!ends && Date.parse(ends) <= now;
  if (b?.status === "withdrawn") return { text: "Withdrawn", tone: "", group: "closed", next: "You withdrew this bid before it was sent." };
  if (b?.outcome === "won") return { text: "Won", tone: "ok", group: "won", next: "You won. The order has its own page." };
  if (b?.outcome === "lost") return b.lost_reason === "cancelled" ? { text: "Cancelled", tone: "", group: "closed", next: "The buyer cancelled this tender." } : { text: "Lost", tone: "bad", group: "lost", next: b.lost_reason ? LOST[b.lost_reason] : "Add the reason, so the next bid is better." };
  if (b?.status === "submitted") return { text: b.stage ? STAGES[b.stage] : "Submitted", tone: "info", group: "ongoing", next: over ? "Look at the result on the portal, then write it down here." : "Sent. The buyer opens it after the closing time." };
  if (over && b?.status !== "working") return { text: "Missed", tone: "bad", group: "closed", next: "The tender closed before a bid was sent." };
  if (!b) return { text: "Choose who bids", tone: "warn", group: "you", next: "Choose who submits it." };
  if (b.status === "approved" && b.tender_version !== version) return { text: "Approve again", tone: "warn", group: "you", next: "The tender changed after the price was approved." };
  const s = BID_STATUS[b.status];
  if (b.status === "approved" && b.mode === "self") return { text: "Submit it", tone: "warn", group: "you", next: "The price is approved. Submit it on the portal, then mark it here." };
  return { text: s.text, tone: s.pill, group: b.status === "approved" || b.status === "working" ? "ongoing" : "you", next: b.status === "price" ? "Approve the exact amount." : b.status === "needs_person" ? "The agent stopped and needs you to finish it." : "The agent submits it on GeM." };
}
/** Bids the buyer decided on their merits: a cancelled tender says nothing about how well we bid. */
export const winRate = (list: Group[]) => { const won = list.filter((g) => g === "won").length, all = won + list.filter((g) => g === "lost").length; return { won, all, pct: all ? Math.round((won / all) * 100) : null }; };
