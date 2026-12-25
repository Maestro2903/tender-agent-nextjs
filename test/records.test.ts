import { describe, expect, it } from "vitest";
import { applyEdits, type Edits } from "../src/agent/edits";
import { proposals, typed } from "../src/agent/kb/extract";
import { DEFAULT_COMPANY } from "../src/agent/kb/company";
import { evaluateGates } from "../src/agent/score/gates";
import { newTender } from "../src/agent/store";
import type { Listing } from "../src/agent/types";
import { COMPANY, getPath, missing, setPath } from "../src/lib/company-schema";
import { parseRows, toIsoDate, toRupees } from "../src/lib/paste-rows";

const section = (id: string) => COMPANY.find((s) => s.id === id)!;
const orders = section("orders").records!.fields;
const bis = section("licences").records!.fields;

describe("pasting rows from a spreadsheet", () => {
  it("matches a heading row by name, in any order", () => {
    const r = parseRows("Buyer\tOrder value\tFinancial year\tItems\nKVS Bhopal\t4.5 L\t2025-26\tDesks", orders);
    expect(r).toMatchObject({ bad: [], rows: [{ buyer: "KVS Bhopal", value_inr: 450_000, fy: "2025-26", items: "Desks", quantity: 0 }] });
  });
  it("uses the column order when there is no heading, and quoted commas", () => {
    expect(parseRows('IS 17634:2022,"Almirahs, steel",CM/L-1,31/12/2027', bis).rows).toEqual([{ standard: "IS 17634:2022", product: "Almirahs, steel", licence: "CM/L-1", valid_till: "2027-12-31" }]);
  });
  it("names the line that is wrong instead of guessing", () => {
    const r = parseRows("IS 1\tDesk\t\t31/02/2027\nIS 2\t\t\t2027-01-01\nIS 3\tBed\t\t1-1-2028", bis);
    expect(r.rows).toHaveLength(1);
    expect(r.bad.map((b) => b.line)).toEqual([1, 2]);
  });
  it("reads Indian amounts and dates", () => {
    expect([toRupees("₹4,88,00,000"), toRupees("1.2 Cr"), toRupees("48.8 lakh"), toRupees("abc")]).toEqual([48_800_000, 12_000_000, 4_880_000, null]);
    expect([toIsoDate("5.3.2027"), toIsoDate("2027-13-01"), toIsoDate("next year")]).toEqual(["2027-03-05", null, null]);
  });
});

describe("the company record", () => {
  it("does not count placeholder IDs as filled in", () => {
    expect(missing(section("registrations"), { profile: { ids: { gstin: "33XXXXX0000X1ZX", pan: "ABCDE1234F", gem_seller_id: "G1" } } })).toEqual(["GSTIN"]);
  });
  it("sets a nested value without touching the original", () => {
    const a = { profile: { ids: { pan: "x" } } };
    expect(getPath(setPath(a, "profile.ids.gstin", "g"), "profile.ids")).toEqual({ pan: "x", gstin: "g" });
    expect(a).toEqual({ profile: { ids: { pan: "x" } } });
  });
});

describe("reading a document into the record", () => {
  const pages = [{ number: 1, text: "GSTIN: 33ABCDE1234F1Z5\nLegal Name ACME FURNITURE PRIVATE LIMITED" }];
  const run = (fields: object[], records: object[] = []) => proposals({ fields, records } as never, pages, DEFAULT_COMPANY);
  it("keeps only values whose quote is on the page", () => {
    const found = run([
      { key: "profile.ids.gstin", value: "33ABCDE1234F1Z5", quote: "33ABCDE1234F1Z5", page: 1 },
      { key: "profile.legal_name", value: "Someone Else Ltd", quote: "Someone Else Ltd", page: 1 },
      { key: "net_worth_inr", value: "5", quote: "ACME", page: 2 },
      { key: "is_admin", value: "true", quote: "GSTIN", page: 1 },
    ]);
    expect(found.map((f) => f.key)).toEqual(["profile.ids.gstin"]);
  });
  it("drops a value that breaks the field's own rule", () => {
    const gstin = section("registrations").fields!.find((f) => f.k === "profile.ids.gstin")!;
    expect(typed(gstin, "33ABC")).toBeUndefined();
    expect(run([], [{ table: "bis", values: [{ key: "standard", value: "IS 1" }], quote: "GSTIN", page: 1 }])).toEqual([]);
  });
});

describe("a person's correction on a tender", () => {
  const listing = { portal: "gem", portalId: "1", refNo: "GEM/1", title: "Desks", buyerOrg: "B", buyerOffice: "", buyerDept: "", location: "", categoryIds: [], quantity: null, publishedAt: null, bidEndAt: null, bidOpenAt: null, detailUrl: "", documentUrls: [], matchedTerms: [], isReverseAuction: false, parentPortalId: null } satisfies Listing;
  const edits: Edits = { minTurnoverInr: { value: 1e12, by: "Asha", at: "", was: { value: null } }, title: { value: "New title", by: "Asha", at: "", was: { value: "Desks" } } };
  it("counts in the eligibility check, and survives the agent reading again", () => {
    const t = applyEdits(newTender(listing), edits);
    const gate = () => evaluateGates(t.fields, t.claims, DEFAULT_COMPANY, new Date()).find((g) => /turnover/i.test(g.label))!;
    expect(gate().status).toBe("fail");
    t.fields.minTurnoverInr = 100; // a later run reads something else
    t.listing.title = "Desks";
    applyEdits(t, edits);
    expect([t.fields.minTurnoverInr, t.listing.title, gate().status]).toEqual([1e12, "New title", "fail"]);
    expect(t.claims.filter((c) => c.source === "person")).toHaveLength(1);
  });
});
