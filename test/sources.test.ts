import { describe, expect, it } from "vitest";
import { collectDirectory, directoryListing, splitId } from "../src/agent/collect/directory";
import { checkSlot } from "../src/agent/daycheck";
import { gemHeaderFields, listingFromBid } from "../src/agent/read/gem";
import { DEFAULT_SETTINGS, mergeSettings } from "../src/agent/settings";
import { portalLink } from "../src/lib/format";

const cfg = { ...DEFAULT_SETTINGS.portals.find((p) => p.portal === "indiatenders")!, minDelayS: 3 };
const chairs = { id: "eproc2.bihar.gov.in:145551", title: "Supply of Tables and Chairs for Auditorium", buyer: "BIPARD", state: "Bihar", location: "Gaya", closes: "2099-01-02", published: "2026-12-24" };

describe("India Tenders", () => {
  it("takes only ids that name an official site", () => {
    expect(splitId("eproc2.bihar.gov.in:1:2")).toEqual({ host: "eproc2.bihar.gov.in", number: "1:2" });
    for (const id of ["javascript:alert(1)", "no-colon", "a b.in:1", "site.in/x:1", "site.in:"]) expect(splitId(id)).toBeNull();
  });
  it("keeps the tender open until its closing day ends, and links to the official site", () => {
    const l = directoryListing("indiatenders", chairs, { reference: "BIPARD/7", department: "GAD" }, ["chair"])!;
    expect(l.bidEndAt).toBe("2099-01-02T23:59:00+05:30");
    expect(l).toMatchObject({ refNo: "BIPARD/7", buyerOrg: "BIPARD", location: "Gaya, Bihar", documentUrls: [] });
    expect(portalLink(l)).toMatchObject({ href: "https://eproc2.bihar.gov.in/", copy: "145551", name: "eproc2.bihar.gov.in" });
  });
  const answer = (content: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { structuredContent: content } }));
  it("leaves out what does not match, has closed, is ours already, or has not changed", async () => {
    const asked: string[] = [];
    const tenders = [chairs, { ...chairs, id: "a.in:1", title: "Road works" }, { ...chairs, id: "b.in:1", closes: "2020-01-01" }, { ...chairs, id: "tntenders.gov.in:1" }, { ...chairs, id: "c.in:1" }];
    const send = async (_u: string, init: RequestInit) => {
      const p = JSON.parse(String(init.body)).params;
      asked.push(p.name === "get_tender" ? p.arguments.id : p.name);
      return answer(p.name === "get_tender" ? { reference: "R" } : { tenders, more_available: false });
    };
    const r = await collectDirectory({ ...cfg, portal: "t1" }, ["chair"], ["tntenders.gov.in"], { remaining: 9 }, async (id) => (id === "c.in_1" ? "2099-01-02T23:59:00+05:30" : undefined), send);
    expect(asked).toEqual(["search_tenders", chairs.id]);
    expect(r).toMatchObject({ status: "ok", seen: 5 });
    expect(r.listings.map((l) => l.portalId)).toEqual(["eproc2.bihar.gov.in_145551"]);
  }, 20_000);
  it("says so when the answer changed shape, and does not throw", async () => {
    const r = await collectDirectory({ ...cfg, portal: "t2" }, ["chair"], [], { remaining: 9 }, async () => undefined, async () => answer({ rows: [] }));
    expect(r).toMatchObject({ status: "drifted", listings: [] });
  });
});

describe("daytime checks", () => {
  const s = { runTime: "08:00", runDays: [6], checkEveryHours: 2 }, at = (hm: string, day = 26) => checkSlot(s, new Date(`2026-12-${day}T${hm}:00+05:30`)); // the 26th is a Saturday
  it("looks every two hours after the morning run, until 21:00", () => {
    expect(at("09:59")).toBeNull();
    expect(at("10:00")).toBe("2026-12-26@check-10:00");
    expect(at("11:55")).toBe("2026-12-26@check-10:00");
    expect(at("20:10")).toBe("2026-12-26@check-20:00");
    expect(at("22:10")).toBeNull();
    expect(at("10:00", 27)).toBeNull();
    expect(checkSlot({ ...s, checkEveryHours: 0 }, new Date("2026-12-26T12:00:00+05:30"))).toBeNull();
  });
  it("is on for settings saved before it existed, and the new source joins them", () => {
    const m = mergeSettings({ runTime: "07:00", portals: DEFAULT_SETTINGS.portals.slice(0, 2) });
    expect(m.checkEveryHours).toBe(2);
    expect(m.portals.map((p) => p.portal)).toContain("indiatenders");
  });
});

describe("a PDF from the watched folder", () => {
  const page = (text: string) => gemHeaderFields([{ number: 1, text } as never]);
  it("is known by what GeM printed on it", () => {
    const l = listingFromBid(page("Bid Number: GEM/2026/B/6543210\nBid End Date/Time 12-01-2027 15:00:00\nMinistry/State Name Ministry Of Education\nDepartment Name Higher Education\nOrganisation Name Kendriya Vidyalaya\nOffice Name Kv Adyar\nTotal Quantity 1,250\n"));
    expect(l).toMatchObject({ refNo: "GEM/2026/B/6543210", buyerOrg: "Kendriya Vidyalaya", buyerOffice: "Kv Adyar", bidEndAt: "2027-01-12T15:00:00+05:30", quantity: 1250, isReverseAuction: false, title: "GeM bid GEM/2026/B/6543210" });
  });
  it("is refused when it is not a GeM bid", () => expect(listingFromBid(page("Invoice 42"))).toBeNull());
});
