import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { getKb } from "../src/agent/kb";
import { DEFAULT_COMPANY } from "../src/agent/kb/company";
import { makePack, parts } from "../src/agent/paperwork";
import { hashPassword, oneTime, samePassword } from "../src/agent/people";
import { listingFromDetails } from "../src/agent/collect/gepnic-feed";
import { mergeSettings } from "../src/agent/settings";
import { emptyFields, type Tender } from "../src/agent/types";
import { makeSession, readSession } from "../src/lib/auth";
import { byProduct, byWinner, isOurs, plain } from "../src/lib/prices";
import type { Award } from "../src/lib/views";
import { leaves, middle, work, type CostSheet } from "../src/lib/cost";

const sheet: CostSheet = { lines: [{ item: "Desk", productId: null, quantity: 100, unitCost: 5000 }], freight: 20000, installation: 10000, other: 0, overheadPct: 10, profitPct: 10, gstPct: 18 };

describe("costs", () => {
  it("adds up, with the floor at no profit", () => {
    const r = work(sheet);
    expect(r).toMatchObject({ goods: 500000, overhead: 50000, cost: 580000, profit: 58000, beforeTax: 638000, gst: 114840, total: 752840, floor: 684400, missing: 0 });
    expect(leaves(r.floor, sheet).profit).toBe(0);
    expect(leaves(r.total, sheet).profit).toBe(58000);
    expect(leaves(600000, sheet).profit).toBeLessThan(0);
  });
  it("says when a cost is not known instead of counting it as free", () => expect(work({ ...sheet, lines: [...sheet.lines, { item: "Chair", productId: null, quantity: 5, unitCost: null }] }).missing).toBe(1));
  it("takes the middle price", () => expect([middle([3, 1, 2]), middle([4, 1, 2, 3]), middle([])]).toEqual([2, 2.5, null]));
});

describe("staff logins", () => {
  it("keeps only a hash", async () => {
    const h = await hashPassword("a long test phrase");
    expect(h).not.toContain("a long");
    expect(await samePassword("a long test phrase", h)).toBe(true);
    expect(await samePassword("a long test phrasE", h)).toBe(false);
    expect(await samePassword("x", "")).toBe(false);
    expect(new Set(Array.from({ length: 50 }, oneTime)).size).toBe(50);
  });
  it("carries the person and version in the session, and refuses a changed one", async () => {
    const env = { SESSION_SECRET: "test-secret-for-this-file-only" } as unknown as Env;
    const c = await makeSession(env, "Asha", "member", { id: "p1", version: 3 });
    expect(await readSession(env, c)).toMatchObject({ name: "Asha", person: { id: "p1", version: 3 } });
    expect(await readSession(env, c.replace(/^./, "x"))).toBeNull();
  });
});

describe("paperwork", () => {
  const tender = { tenderId: "t", listing: { portal: "gem", portalId: "1", refNo: "GEM/2026/B/1", title: "Desk – “dual” ₹ தமிழ்", buyerOrg: "School", buyerOffice: "", location: "Chennai" }, fields: emptyFields(), scorecard: null, brief: null } as unknown as Tender;
  const kb = getKb();
  it("lists what is missing", () => {
    const p = parts(DEFAULT_COMPANY, []);
    expect(p.find((x) => x.id === "bidder")!.missing.map((m) => m.label)).toContain("GSTIN"); // the demo number is a placeholder
    expect(p.find((x) => x.id === "products")!.missing).toHaveLength(1);
  });
  it("makes one PDF, joins a document and names one it cannot read", async () => {
    const extra = await PDFDocument.create();
    extra.addPage();
    extra.addPage();
    const want = new Set(["cover", "bidder", "compliance", "declarations", "products", "orders"]);
    const input = { tender, company: DEFAULT_COMPANY, products: kb.products.slice(0, 2), picture: async () => null };
    const plain = await makePack({ ...input, want, attach: [] });
    const joined = await makePack({ ...input, want, attach: [{ name: "iso.pdf", mime: "application/pdf", bytes: await extra.save() }, { name: "broken.pdf", mime: "application/pdf", bytes: new Uint8Array([1, 2, 3]) }] });
    expect((await PDFDocument.load(joined.pdf)).getPageCount()).toBe((await PDFDocument.load(plain.pdf)).getPageCount() + 2);
    expect(joined.skipped).toEqual(["broken.pdf"]);
    await expect(makePack({ ...input, want: new Set(), attach: [] })).rejects.toThrow("at least one");
  });
});

describe("state portals", () => {
  const details = (location: string) => ({ tenderDetails: { tenderId: "2026_X_1_1" }, tenderOtherInfo: { tenderWorkItemDetails: { tenderTitle: "Desks", location } } }) as never;
  it("adds the state to a place that does not say it", () => {
    expect(listingFromDetails(details("Kochi"), "kerala", "https://x/app", []).location).toBe("Kochi, Kerala");
    expect(listingFromDetails(details("Pune, Maharashtra"), "maharashtra", "https://x/app", []).location).toBe("Pune, Maharashtra");
    expect(listingFromDetails(details("Salem TAMILNADU"), "tntenders", "https://x/app", []).location).toBe("Salem TAMILNADU");
    expect(listingFromDetails(details("Delhi"), "cppp", "https://x/app", []).location).toBe("Delhi");
  });
  it("adds new portals to settings saved before they existed, and keeps the saved choice", () => {
    const s = mergeSettings({ portals: [{ portal: "cppp", enabled: false }] } as never);
    expect(s.portals.map((p) => p.portal)).toEqual(expect.arrayContaining(["cppp", "kerala", "maharashtra", "puducherry"]));
    expect(s.portals.filter((p) => p.portal === "cppp")).toHaveLength(1);
    expect(s.portals.find((p) => p.portal === "cppp")!.enabled).toBe(false);
  });
});

describe("past prices", () => {
  const p = [{ id: "d", name: "Desk", price: [5000, 7000] as [number, number] }, { id: "c", name: "Chair", price: [1000, 1500] as [number, number] }];
  const a = (o: Partial<Award>): Award => ({ id: "x", item: "Desk", product_id: "d", product: "Desk", quantity: 10, amount: 50000, winner: null, buyer: null, ref_no: null, awarded_on: null, by: "", created_at: "", ...o });
  const list = [a({ winner: "ABC Pvt Ltd", amount: 40000 }), a({ winner: "M/s ABC", amount: 60000, awarded_on: "2026-05-01" }), a({ winner: "Us", ours: true, amount: 50000 }), a({ product_id: null, product: null })];
  it("compares our price with GST against the usual winner", () => {
    const [d, ...rest] = byProduct(list, p);
    expect(rest).toHaveLength(0);
    expect(d).toMatchObject({ count: 3, usual: 5000, low: 4000, high: 6000 });
    expect(d.ours[0]).toBeCloseTo(5900);
    expect(d.gap).toBeCloseTo(18);
  });
  it("counts one firm once, however its name is written", () => {
    const w = byWinner(list, p);
    expect(w.map((x) => [x.name, x.count, x.ours])).toEqual([["ABC Pvt Ltd", 2, false], ["Us", 1, true]]);
    expect(w[0].last).toBe("2026-05-01");
  });
});

describe("whose price a past price is", () => {
  const us = [plain("Demo Furniture Works Pvt. Ltd.")];
  it("is ours when the bid was won, or when our name is on it", () => {
    expect(isOurs(true, null, us)).toBe(true);
    expect(isOurs(false, "DEMO FURNITURE WORKS PVT LTD", us)).toBe(true);
  });
  it("is not ours for a bid we lost, whether the winner is known or not", () => {
    expect(isOurs(false, "Northline Steelcraft", us)).toBe(false);
    expect(isOurs(false, null, us)).toBe(false);
  });
});
