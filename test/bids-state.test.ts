import { describe, expect, it } from "vitest";
import { buyerLine, titleLine } from "../src/lib/format";
import { pageNumbers } from "../src/components/ListPager";
import { bidState, winRate } from "../src/lib/bids";

const now = Date.parse("2026-12-26T12:00:00+05:30"), open = "2026-12-30T15:00:00+05:30", shut = "2026-12-20T15:00:00+05:30";
type B = NonNullable<Parameters<typeof bidState>[0]>;
const bid = (x: Partial<B>): B => ({ status: "price", outcome: null, mode: "self", stage: null, lost_reason: null, tender_version: 1, ...x });
const at = (b: B | null, ends = open, version = 1) => { const s = bidState(b, version, ends, now); return `${s.group}: ${s.text}`; };

it("ends a title the portal cut at its last whole word", () => {
  expect(titleLine("Bed Mattress Conforming to IS 13489 (V3),Modular Table / Meeting Table / Centre Table (V2),Steel Alm")).toBe("Bed Mattress Conforming to IS 13489 (V3), Modular Table / Meeting Table / Centre Table (V2), Steel…");
  expect(titleLine("Revolving Chair (V5)")).toBe("Revolving Chair (V5)");
  expect(buyerLine("Nemmara Gramapanchayat, N/a")).toBe("Nemmara Gramapanchayat");
});

describe("where a bid stands", () => {
  it("asks a person for what only a person can do", () => {
    expect([at(null), at(bid({})), at(bid({ status: "approved" })), at(bid({ status: "needs_person", mode: "agent" }))]).toEqual(["you: Choose who bids", "you: Needs a price", "you: Submit it", "you: Needs you"]);
    expect(at(bid({ status: "approved", mode: "agent" }))).toBe("ongoing: Approved");
  });
  it("wants a new approval when the tender changed, but not once it was sent", () => {
    expect([at(bid({ status: "approved", mode: "agent" }), open, 2), at(bid({ status: "submitted" }), open, 2)]).toEqual(["you: Approve again", "ongoing: Submitted"]);
  });
  it("calls a bid missed only when nothing was sent in time", () => {
    expect([at(bid({ status: "approved" }), shut), at(null, shut), at(bid({ status: "submitted", stage: "technical" }), shut), at(bid({ status: "withdrawn" }), shut)]).toEqual(["closed: Missed", "closed: Missed", "ongoing: Technical check", "closed: Withdrawn"]);
  });
  it("leaves a cancelled tender out of the win rate", () => {
    expect([at(bid({ status: "submitted", outcome: "lost", lost_reason: "price" }), shut), at(bid({ status: "submitted", outcome: "lost", lost_reason: "cancelled" }), shut)]).toEqual(["lost: Lost", "closed: Cancelled"]);
    expect(winRate(["won", "lost", "lost", "closed", "you"])).toEqual({ won: 1, all: 3, pct: 33 });
    expect(winRate([]).pct).toBeNull();
  });
});

it("numbers the pages with a gap where it skips", () => {
  expect([pageNumbers(1, 1), pageNumbers(2, 4), pageNumbers(6, 12)]).toEqual([[1], [1, 2, 3, 4], [1, "gap", 5, 6, 7, "gap", 12]]);
});
