/** The board's lanes and page sizes, shared by the backend and the web app. */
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

export const PAGE_SIZES = [20, 40, 60, 100] as const;
export const PAGE_SIZE = 40;
export const pageSize = (raw: string | null | undefined) => (PAGE_SIZES as readonly number[]).includes(Number(raw)) ? Number(raw) : PAGE_SIZE;

/** The lane to open on: whatever needs a person soonest. */
export const defaultLane = (counts: Record<string, number>): LaneId =>
  (["expiring", "shortlist", "review"] as const).find((l) => (counts[l] ?? 0) > 0) ?? "all";
