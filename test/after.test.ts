import { describe, expect, it } from "vitest";
import { describe as say, differences } from "../src/agent/audit";
import { seenIn, type GepnicDetails, type Seen } from "../src/agent/collect/gepnic-feed";
import { pushAddress } from "../src/agent/push";
import { seal, unseal } from "../src/agent/seal";
import { base32, codeAt, fromBase32, matchStep } from "../src/agent/two-step";
import { whatChanged } from "../src/agent/watch";
import { itemLine } from "../src/lib/format";
import { alertHref, byUrgency, depositState, nextStep, orderState, owed, type Deposit, type Order } from "../src/lib/orders";

const env = { SESSION_SECRET: "test-secret-for-this-file-only" } as unknown as Env;

describe("two-step sign-in", () => {
  const secret = base32(Buffer.from("12345678901234567890")); // RFC 6238, appendix B
  it("gives the codes in the standard", () => {
    expect([59, 1111111109, 1111111111, 1234567890, 2000000000].map((t) => codeAt(secret, Math.floor(t / 30)))).toEqual(["287082", "081804", "050471", "005924", "279037"]);
  });
  it("reads back its own secret", () => expect(fromBase32(secret).toString()).toBe("12345678901234567890"));
  it("takes a code once, and allows a clock that is a little off", () => {
    const now = 1_700_000_000_000, at = Math.floor(now / 30_000);
    expect(matchStep(secret, codeAt(secret, at), 0, now)).toBe(at);
    expect(matchStep(secret, codeAt(secret, at), at, now)).toBeNull();
    expect(matchStep(secret, codeAt(secret, at - 1), 0, now)).toBe(at - 1);
    expect(matchStep(secret, codeAt(secret, at - 3), 0, now)).toBeNull();
  });
  it("seals a secret for one use and one server", () => {
    const s = seal(env, "a", "hello");
    expect(s).not.toContain("hello");
    expect([unseal(env, "a", s), unseal(env, "b", s), unseal({ SESSION_SECRET: "other" } as unknown as Env, "a", s), unseal(env, "a", `${s.slice(0, -2)}AA`), unseal(env, "a", "x")]).toEqual(["hello", null, null, null, null]);
  });
});

describe("orders and deposits", () => {
  const o: Order = { tender_id: "t", order_no: "", ordered_on: "2026-12-01", amount: 1000, deliver_by: "2027-01-10", delivered_on: null, inspected_on: null, invoice_no: "", invoiced_on: null, pay_by: null, paid_on: null, paid_amount: null, contact: "", note: "", by: "", updated_at: "" };
  it("says where an order stands", () => {
    const at = (x: Partial<Order>, d = "2027-01-01") => orderState({ ...o, ...x }, d).text;
    expect([at({}), at({}, "2027-01-12"), at({ delivered_on: "2027-01-01" }), at({ delivered_on: "2027-01-01", inspected_on: "2027-01-01" })]).toEqual(["Deliver in 9 days", "Delivery 2 days late", "Waiting for inspection", "Send the invoice"]);
    const sent = { delivered_on: "2027-01-01", invoiced_on: "2027-01-02", pay_by: "2027-01-12" };
    expect([at(sent), at(sent, "2027-01-13"), at({ ...sent, paid_on: "2027-01-10" }), at({ ...sent, paid_on: "2027-01-10", paid_amount: 400 })]).toEqual(["Payment due in 11 days", "Payment 1 day late", "Paid", "Part paid"]);
  });
  it("counts what is owed only once it is invoiced", () => {
    expect([owed(o), owed({ ...o, invoiced_on: "2027-01-02" }), owed({ ...o, invoiced_on: "2027-01-02", paid_on: "2027-01-03", paid_amount: 400 }), owed({ ...o, invoiced_on: "2027-01-02", paid_on: "2027-01-03" })]).toEqual([0, 1000, 600, 0]);
    expect(nextStep(o)).toBe("delivered_on");
  });
  it("puts late orders first and finished ones last, also when a part is paid", () => {
    const at = (tender_id: string, x: Partial<Order>): Order => ({ ...o, tender_id, ...x }), sent = { delivered_on: "2026-11-01", invoiced_on: "2026-11-02" };
    const list = [at("paid", { ...sent, paid_on: "2026-11-20" }), at("later", { deliver_by: "2027-03-01" }), at("part", { ...sent, pay_by: "2026-11-15", paid_on: "2026-11-20", paid_amount: 400 }), at("soon", { deliver_by: "2026-12-29" })];
    expect(list.sort(byUrgency("2026-12-26")).map((x) => x.tender_id)).toEqual(["part", "soon", "later", "paid"]);
  });
  it("opens the order from an alert about it, and the tender from any other", () => {
    expect(["deliver:t 1:2027-01-01:3", "back:x:0", "expires:x:2027-01-01:7"].map((k) => alertHref(k, "t 1"))).toEqual(Array(3).fill("/orders/t%201"));
    expect([alertHref("closes:t:24", "t"), alertHref("", "t")]).toEqual(["/tenders/t", "/tenders/t"]);
  });
  it("says when to ask for a deposit back", () => {
    const d: Deposit = { id: "d", tender_id: null, kind: "emd", form: "bg", amount: 100, reference: "", bank: "", paid_on: null, expires_on: "2027-01-20", back_by: null, returned_on: null, returned_amount: null, note: "", by: "", created_at: "" };
    const at = (x: Partial<Deposit>, over = false, day = "2026-12-01") => depositState({ ...d, ...x }, over, day).text;
    expect([at({}), at({}, true), at({}, false, "2027-01-10"), at({}, false, "2027-02-01"), at({ returned_on: "2027-01-01", returned_amount: 100 }), at({ returned_on: "2027-01-01", returned_amount: 60 }), at({ kind: "security" }, true)])
      .toEqual(["With the buyer", "Ask for it back", "Expires in 10 days", "Expired", "Returned", "Part returned", "With the buyer"]);
  });
});

describe("what a buyer changed", () => {
  const a: Seen = { closes: "2027-01-12T15:00:00+05:30", opens: null, status: "Published", emd: "₹3,800", docs: [{ name: "NIT.pdf", size: "322" }, { name: "BOQ.xls", size: "10" }] };
  it("is nothing when nothing moved", () => expect(whatChanged(a, structuredClone(a))).toEqual([]));
  it("is said in words", () => {
    const out = whatChanged(a, { ...a, closes: "2027-01-19T15:00:00+05:30", emd: "₹4,000", docs: [{ name: "NIT.pdf", size: "400" }, { name: "Corrigendum1.pdf", size: "5" }] });
    expect(out).toHaveLength(5);
    expect(out[0]).toMatch(/^Closing date moved from 12 Jan.* to 19 Jan/);
    expect(out.slice(1)).toEqual(["EMD is now ₹4,000, not ₹3,800", "Document replaced: NIT.pdf", "New document: Corrigendum1.pdf", "Document removed: BOQ.xls"]);
  });
  it("does not take a missing date for a change", () => expect(whatChanged(a, { ...a, closes: null })).toEqual([]));
  it("reads the portal's record", () => {
    const d = { tenderDetails: { tenderId: "x", tenderStatus: "Published" }, tenderOtherInfo: { tenderCriticalDates: { bidSubEndDate: "12-Jan-2027 03:00 PM", bidOpeningDate: "NA" }, emdfeeDetails: { emdAmount: "0.00" }, workItemDocuments: [{ documentName: "NIT.pdf", docSize: 322.31 }] } } as unknown as GepnicDetails;
    expect(seenIn(d)).toEqual({ closes: "2027-01-12T15:00:00+05:30", opens: null, status: "Published", emd: "", docs: [{ name: "NIT.pdf", size: "322.31" }] });
  });
});

describe("history", () => {
  it("lists only what differs, and hides secrets", () => {
    expect(differences({ a: 1, b: { c: 1, d: 2 }, hook: "https://x/secret" }, { a: 1, b: { c: 3, d: 2 }, hook: "https://y/secret" }, { hook: "Slack" }, ["hook"])).toEqual([{ k: "b.c", from: "1", to: "3" }, { k: "Slack", from: "set", to: "changed" }]);
  });
  it("has words for a change, and leaves passing things out", () => {
    expect(say("PATCH", "/api/tenders/gem-1/thing")).toMatchObject({ area: "Tenders", what: "Changed a tender", tenderId: "gem-1" });
    expect([say("POST", "/api/ask"), say("POST", "/api/inbox/snooze"), say("POST", "/api/me/devices")]).toEqual([null, null, null]);
    expect(say("POST", "/api/brand-new")?.what).toBe("Changed brand-new");
  });
});

it("calls only the browsers' own alert services", () => {
  expect(["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x"].every(pushAddress)).toBe(true);
  expect(["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.com/x", "https://localhost/x", "https://169.254.169.254/x", "https://fcm.googleapis.com:8443/x", "nope"].some(pushAddress)).toBe(false);
});

it("names items without the rows an older reading ran into", () => {
  expect(itemLine("Steel Almirah (V4) (Q2) एमएसएमई /MSE Relaxation for Years No", "x")).toBe("Steel Almirah (V4) (Q2)");
  expect([itemLine("", "Desk,Desk"), itemLine("Desk , Bench", "x")]).toEqual(["Desk", "Desk, Bench"]);
});
