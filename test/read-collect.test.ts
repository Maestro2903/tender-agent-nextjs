import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCommand } from "../src/agent/browser";
import { csrfToken, extractDocs, gemCursor, gemDate, gemListing, linkKind } from "../src/agent/collect/gem";
import { parseTenderRows } from "../src/agent/collect/gepnic";
import { detectBlock, PortalAccessError } from "../src/agent/collect/http";
import { headerClaims } from "../src/agent/extract/extractor";
import { chunkPages } from "../src/agent/read/chunker";
import { gemHeaderFields, stripGemarptsPages } from "../src/agent/read/gem";
import { readPdf } from "../src/agent/read/pdf";
import { DEFAULT_SETTINGS } from "../src/agent/settings";
import type { ReadResult } from "../src/agent/types";
import { verifyClaims } from "../src/agent/verify/verifier";

const fixture = (p: string) => readFileSync(`fixtures/${p}`, "utf8");
const samples = existsSync("fixtures/gem") ? readdirSync("fixtures/gem") : [];
const hasPdfs = samples.some((d) => readdirSync(`fixtures/gem/${d}`).some((f) => f.endsWith(".pdf")));

describe.skipIf(!hasPdfs)("reading real GeM bid PDFs", () => {
  for (const dir of samples) {
    it(`extracts verified header fields from ${dir}`, async () => {
      const meta = JSON.parse(readFileSync(`fixtures/gem/${dir}/meta.json`, "utf8")) as { bid_number: string; bid_end_datetime_ist: string };
      const file = readdirSync(`fixtures/gem/${dir}`).find((f) => f.startsWith("GeM-Bidding"))!;
      const pdf = await readPdf(new Uint8Array(readFileSync(`fixtures/gem/${dir}/${file}`)));
      expect(pdf.pageCount).toBeGreaterThan(5);
      const header = gemHeaderFields(pdf.pages);
      expect(header.bid_number).toBe(meta.bid_number);
      const stripped = stripGemarptsPages(pdf.pages);
      const read: ReadResult = {
        tenderId: "gem-x", fileId: "bid", sha256: "x", pages: stripped.pages, headerFields: header, links: pdf.links, warnings: [],
        chunks: chunkPages("gem-x", "bid", stripped.pages, DEFAULT_SETTINGS.read),
      };
      const { claims, typed } = headerClaims("gem-x", [read]);
      const checked = verifyClaims(claims, { bid: pdf.pages });
      // every regex claim must verify against the original page text, by construction
      expect(checked.filter((c) => c.status !== "verified").map((c) => `${c.field}: ${c.status} "${c.quote}"`)).toEqual([]);
      expect(typed.get("bidEndAt")?.typed).toBe(meta.bid_end_datetime_ist);
      for (const c of read.chunks) expect(c.chars).toBeLessThanOrEqual(DEFAULT_SETTINGS.read.chunkChars);
      expect(pdf.links.some((l) => linkKind(l).kind === "spec" || linkKind(l).kind === "atc" || linkKind(l).reason)).toBe(true);
    });
  }
});

describe("GeM adapter", () => {
  it("reads the CSRF token from a real /all-bids page", () => {
    const page = fixture("portals/gem-all-bids-real.html");
    expect(csrfToken(page, "0698953a9690bb4ccd18ab2416531430")).toBe("0698953a9690bb4ccd18ab2416531430");
    expect(() => csrfToken(page, "deadbeef")).toThrow(PortalAccessError);
    expect(detectBlock(page, "https://bidplus.gem.gov.in/all-bids", "all-bids-data")).toBeNull();
  });
  it("detects the F5 challenge page and GePNIC maintenance notice", () => {
    expect(detectBlock(fixture("portals/gem-tspd.html"))).toBe("challenged");
    expect(detectBlock(fixture("portals/gepnic-announcement.html"), "https://eprocure.gov.in/Announcement.html")).toBe("down");
  });
  it("parses listings, IST dates and reverse auctions", () => {
    expect(gemDate("2026-12-14T21:00:00Z")).toBe("2026-12-14T21:00:00+05:30");
    const l = gemListing({ b_id: ["10253393"], b_bid_number: ["GEM/2026/B/8349608"], b_category_name: ["Office tables"], final_end_date_sort: ["2026-12-14T21:00:00Z"], b_total_quantity: ["1517"] }, "table")!;
    expect(l.bidEndAt).toBe("2026-12-14T21:00:00+05:30");
    expect(l.quantity).toBe(1517);
    const ra = gemListing({ b_id: ["5"], b_bid_number: ["GEM/2026/R/1"], b_id_parent: ["4"], b_bid_type: ["5"] }, "")!;
    expect(ra.isReverseAuction).toBe(true);
    expect(ra.detailUrl.endsWith("/4")).toBe(true);
    expect(gemListing({ b_id: ["9"], b_status: ["3"] }, "")).toBeNull();
    expect(extractDocs({ response: { response: { numFound: 1, docs: [{ b_id: 1 }] } } }).count).toBe(1);
    expect(() => extractDocs({ response: {} })).toThrow(PortalAccessError);
  });
  it("respects robots.txt for attachments", () => {
    expect(linkKind("https://bidplus.gem.gov.in/resources/upload_nas/x.xlsx").reason).toMatch(/robots/);
    expect(linkKind("https://fulfilment.gem.gov.in/contract/slafds?fileDownloadPath=x").kind).toBe("atc");
    expect(linkKind("https://mkp.gem.gov.in/uploaded_documents/a/spec.pdf").kind).toBe("spec");
  });
  it("drops keywords GeM search would reject", () => {
    expect(gemCursor(["bed", "ok", "chair?", "desk"]).queries).toEqual(["bed", "desk"]);
  });
});

describe("GePNIC listing rows", () => {
  it("parses a classic table without inventing fields", async () => {
    const html = `<table><tr><th>S.No</th><th>e-Published Date</th><th>Bid Submission Closing Date</th><th>Tender Opening Date</th><th>Title and Ref.No./Tender ID</th><th>Organisation Chain</th></tr>
      <tr><td>1.</td><td>10-Dec-2026 05:00 PM</td><td>24-Dec-2026 03:00 PM</td><td>26-Dec-2026 11:00 AM</td>
      <td><a href="?page=FrontEndTenderDetails&amp;TenderID=2026_DOE_123">Supply of steel almirahs for schools</a> [EE/12/2026] [2026_DOE_123]</td><td>Directorate of Education</td></tr></table>`;
    const rows = await parseTenderRows(html, "https://tntenders.gov.in/nicgep/app?page=FrontEndLatestActiveTenders", "tntenders");
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("Supply of steel almirahs for schools");
    expect(rows[0].bidEndAt).toBe("2026-12-24T15:00:00+05:30");
    expect(rows[0].buyerOrg).toBe("Directorate of Education");
    expect(rows[0].detailUrl).toContain("TenderID=2026_DOE_123");
  });
});

describe("browser command allow list", () => {
  it("accepts only safe commands", () => {
    expect(parseCommand("click e12")).toEqual({ cmd: "click", ref: "e12" });
    expect(parseCommand("DONE")).toEqual({ cmd: "done" });
    expect(parseCommand("scroll down 600")).toEqual({ cmd: "scroll", dir: "down", px: 600 });
    expect(parseCommand("type e3 hello")).toBeNull();
    expect(parseCommand("click e1; rm -rf /")).toBeNull();
  });
});

describe("GePNIC public feed", () => {
  const home = JSON.parse(fixture("portals/tntenders-feed-home.json"));
  const detail = JSON.parse(fixture("portals/tntenders-feed-detail.json"));
  const tn = DEFAULT_SETTINGS.portals.find((p) => p.portal === "tntenders")!;

  it("maps a public tender record to a listing without inventing fields", async () => {
    const { listingFromDetails } = await import("../src/agent/collect/gepnic-feed");
    const l = listingFromDetails(detail, "tntenders", tn.baseUrl, ["milk"]);
    expect(l.portalId).toBe("2026_TCMPF_728395_2");
    expect(l.refNo).toBe("1026/PI/2026/Thiru/Melathiru3");
    expect(l.title).toBe("Milk Collection route Melathirumanickam 3");
    expect(l.buyerOrg).toBe("Tamilnadu Co-op Milk Producers Federation Ltd.");
    expect(l.buyerDept).toBe("Madurai DCMPU - Madurai - TCMPF");
    expect(l.location).toBe("Madurai 625020, Tamil Nadu");
    expect(l.bidEndAt).toBe("2026-12-31T17:00:00+05:30");
    expect(l.bidOpenAt).toBe("2027-01-05T11:00:00+05:30");
    expect(l.documentUrls).toEqual([]);
    expect(l.detailUrl).toBe("https://tntenders.gov.in/nicgep/app#2026_TCMPF_728395_2");
  });

  it("reads the newest tenders, asks details only for keyword matches, and sends the portal referer", async () => {
    const { collectGepnicFeed } = await import("../src/agent/collect/gepnic-feed");
    const calls: { url: string; body: string; referer: string | null }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body), referer: new Headers(init.headers).get("referer") });
      const data = url.endsWith("/home/get-home-page-active-tenders") ? home : detail;
      return new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    try {
      const res = await collectGepnicFeed({} as Env, tn, ["melathirumanickam 3"], { remaining: 10 });
      expect(res.status).toBe("ok");
      expect(res.seen).toBe(10);
      expect(res.listings).toHaveLength(1);
      expect(res.listings[0].matchedTerms).toContain("melathirumanickam 3");
      expect(calls.map((c) => c.url)).toEqual([
        "https://tntenders.gov.in/nggepnic_home_service/home/get-home-page-active-tenders",
        "https://tntenders.gov.in/nggepnic_home_service/home/tender-details",
      ]);
      expect(JSON.parse(calls[1].body)).toEqual({ workItemId: "SI9eR5NCcwBcVvvchhKM5Q" });
      expect(calls.every((c) => c.referer === "https://tntenders.gov.in/")).toBe(true);
    } finally {
      globalThis.fetch = realFetch;
    }
  }, 20_000);

  it("reports a changed feed as drifted so the browser fallback can take over", async () => {
    const { collectGepnicFeed } = await import("../src/agent/collect/gepnic-feed");
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("<html>new site</html>", { headers: { "content-type": "text/html" } })) as typeof fetch;
    try {
      const res = await collectGepnicFeed({} as Env, { ...tn, portal: "tn-drift" }, ["milk"], { remaining: 5 });
      expect(res.status).toBe("drifted");
      expect(res.listings).toEqual([]);
    } finally {
      globalThis.fetch = realFetch;
    }
  }, 20_000);
});

describe("GeM item category", () => {
  const items = (text: string) => gemHeaderFields([{ page: 1, text } as never]).item_category;
  it("stops at the next row, whatever that row is", () => {
    expect(items("वस्तु श्रेणी /Item Category Steel Almirah / Cabinets (V4) (Q2)\nएमएसई को छूट /MSE Relaxation for Years of Experience and Turnover No\n")).toBe("Steel Almirah / Cabinets (V4) (Q2)");
  });
  it("keeps a list that wraps over lines", () => {
    expect(items("वस्तु श्रेणी /Item Category Metal Beds (V3) (Q2) , Steel\nAlmirah (V4) (Q2)\nकुल मात्रा /Total Quantity 12\n")).toBe("Metal Beds (V3) (Q2) , Steel Almirah (V4) (Q2)");
  });
});
