import type { BidStatus } from "../agent/bids/store";

export const BID_STATUS: Record<BidStatus, { text: string; pill: string }> = {
  price: { text: "Needs a price", pill: "warn" },
  approved: { text: "Approved", pill: "info" },
  working: { text: "Agent is bidding", pill: "info" },
  needs_person: { text: "Needs you", pill: "hot" },
  submitted: { text: "Submitted", pill: "ok" },
  withdrawn: { text: "Withdrawn", pill: "" },
};
