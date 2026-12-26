import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { PacedClient } from "../src/agent/collect/http";
import { collectSite, siteDownload, unpack } from "../src/agent/collect/sites";
import { closing, field, links, rows } from "../src/agent/collect/sites/page";
import { SITES } from "../src/agent/collect/sites/sites";
import { officePdf, sheetLines, wordLines } from "../src/agent/read/office";
import { readPdf } from "../src/agent/read/pdf";
import type { RunEvent } from "../src/agent/types";
import { jobsOf } from "../src/lib/run-steps";
import { DEFAULT_SETTINGS } from "../src/agent/settings";
import type { Listing } from "../src/agent/types";
import { isSite, portalLink, shortCompany } from "../src/lib/format";

const cfg = (portal: string) => DEFAULT_SETTINGS.portals.find((p) => p.portal === portal)!;
const NOW = Date.parse("2026-12-26T12:00:00+05:30"), fresh = async () => undefined;
/** A site answered from memory: each address, or the body posted to it, has one answer. */
const web = (answer: (url: string, body: string) => string | Uint8Array | Response, asked: string[] = []) => async (url: string, init: RequestInit) => {
  asked.push(url);
  const a = answer(url, String(init.body ?? ""));
  return a instanceof Response ? a : new Response(a as BodyInit);
};
const read = (portal: string, answer: Parameters<typeof web>[0], known: (id: string) => Promise<string | null | undefined> = fresh, asked?: string[]) =>
  collectSite(cfg(portal), ["furniture", "chair", "table"], { remaining: 20 }, known, web(answer, asked), NOW);

// the shape of each page as the site served it on 26 Dec 2026, with made-up tenders
const UCO = (rowsHtml: string) => `<table><tr><th>Sr. No.</th><th>Tender Details</th></tr>${rowsHtml}</table>`;
const ucoRow = (file: string, title: string, day: string) => `<tr class="odd"><td>1</td><td><div><a href="/documents/1/${file}/aa-bb" target="_blank">${title}&nbsp;<img alt="x">&nbsp;(5 MB)</a></div></td><!-- <td>-</td> --><td data-order="1">${day}</td><!-- <td>29/12/2026</td> --></tr>`;

describe("reading a page", () => {
  it("sees what a visitor sees, not what the site commented out", () => {
    expect(rows(ucoRow("a b.pdf", "Chairs &amp; tables", "24/12/2026"))[0]).toHaveLength(3);
    expect(links('<a class="x" href="/a?b=1&amp;c=2">Go &#39;on&#39;</a>')).toEqual([{ href: "/a?b=1&c=2", text: "Go 'on'" }]);
    expect(field('<input type="hidden" name="ctl00$x" id="y" value="a&quot;b" />', "ctl00$x")).toBe('a"b');
  });
  it("keeps a tender open until its closing day ends when no hour is given", () => {
    expect(closing("13 Jan 2027")).toBe("2027-01-13T23:59:00+05:30");
    expect(closing("07-Jan-2027 03:10 PM")).toBe("2027-01-07T15:10:00+05:30");
    expect(closing("2027-01-14T09:30:00Z")).toBe("2027-01-14T15:00:00+05:30");
    expect(closing("N/A")).toBeNull();
  });
});

describe("the buyers' own sites", () => {
  it("each have an entry, a name and an address that opens", () => {
    const set = DEFAULT_SETTINGS.portals.filter((p) => p.kind === "site");
    expect(set.map((p) => p.portal).sort()).toEqual(Object.keys(SITES).sort());
    for (const p of set) expect([isSite(p.portal), p.baseUrl.startsWith("https://")]).toEqual([true, true]);
  });
  it("UCO: files with the same words are one tender, and old notices are left out", async () => {
    const r = await read("uco", () => UCO(ucoRow("a.zip", "Furniture for Gaura", "24/12/2026") + ucoRow("b.pdf", "Furniture for Gaura", "24/12/2026") + ucoRow("c.pdf", "Office chairs", "01/10/2026") + ucoRow("d.pdf", "Road work", "24/12/2026")));
    expect(r).toMatchObject({ status: "ok", seen: 3 });
    expect(r.listings).toHaveLength(1);
    expect(r.listings[0]).toMatchObject({ buyerOrg: "UCO Bank", title: "Furniture for Gaura", bidEndAt: null, documentUrls: ["https://www.uco.bank.in/documents/1/a.zip/aa-bb", "https://www.uco.bank.in/documents/1/b.pdf/aa-bb"] });
    expect(portalLink(r.listings[0])).toMatchObject({ href: "https://www.uco.bank.in/en/tenders", copy: "Furniture for Gaura", name: "UCO Bank" });
  });
  it("IOB: its number, its dates and its own page", async () => {
    const r = await read("iob", () => `<table class="tender-table"><tr><td>1</td><td><a href="https://www.iob.bank.in/en/tenders?a=1&amp;id=5">Furniture at Raipur</a><ul><li> Tender2312 </li></ul></td><td>24-12-2026 10:53 AM</td><td>04-01-2027 03:00 PM</td></tr></table>`);
    expect(r.listings[0]).toMatchObject({ portalId: "Tender2312", refNo: "Tender2312", publishedAt: "2026-12-24T10:53:00+05:30", bidEndAt: "2027-01-04T15:00:00+05:30", detailUrl: "https://www.iob.bank.in/en/tenders?a=1&id=5" });
  });
  it("PNB: presses the link of a new tender only, with the page's own values", async () => {
    const row = (n: string, t: string) => `<tr><td>1</td><td><span>CO GAYA</span></td><td><h2><a href="javascript:__doPostBack(&#39;ctl00$g$ctl0${n}$lbtnTenderTitle&#39;,&#39;&#39;)">${t}</a></h2><span>Publish Date : <b>25-Dec-2026 10:00 AM</b></span><br /><span>End Date :<b>08-Jan-2027 05:00 PM</b></span></td></tr>`;
    const bodies: string[] = [];
    const r = await read("pnb", (_u, body) => {
      if (body) {
        bodies.push(body);
        return Object.defineProperty(new Response("<p>one tender</p>"), "url", { value: "https://pnb.bank.in/ViewTender.aspx?tenTitle=x&tenID=11825&cmdName=Tender" });
      }
      return `<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="v/1=" /><table>${row("1", "Furniture for Salugarah")}${row("2", "Electrical audit")}</table>`;
    });
    expect(bodies).toHaveLength(1);
    expect(new URLSearchParams(bodies[0]).get("__EVENTTARGET")).toBe("ctl00$g$ctl01$lbtnTenderTitle");
    expect(new URLSearchParams(bodies[0]).get("__VIEWSTATE")).toBe("v/1=");
    expect(r.listings[0]).toMatchObject({ buyerOffice: "CO GAYA", bidEndAt: "2027-01-08T17:00:00+05:30", detailUrl: expect.stringContaining("tenID=11825") });
  }, 15_000);
  const ts = (id: string, kind: string, title: string) => ["Dept", id, `NIT ${id}`, kind, title, null, "26/12/2026 01:21 PM", "26/12/2026 01:30 PM", "31/12/2026 11:00 AM", `<a href='#' onclick="fnviewTenderDocuments(11,22);">`];
  it("Telangana: building work counts only when it says furniture, and a broken answer is asked again", async () => {
    let asked = 0;
    const r = await read("telangana", (u) => (!u.includes("Json") ? '<input type="hidden" name="CSRFToken" value="t1">' : asked++ ? JSON.stringify({ iTotalDisplayRecords: 3, aaData: [ts("1", "WORKS", "Raising the water table"), ts("2", "WORKS", "Class rooms with furniture"), ts("3", "PRODUCTS", "Steel chairs")] }) : '{"aaData":[["cut'));
    expect(asked).toBe(2);
    expect(r.listings.map((l) => l.portalId)).toEqual(["2", "3"]);
    expect(r.listings[1]).toMatchObject({ detailUrl: "https://tender.telangana.gov.in/login.html#3", documentUrls: ["https://tender.telangana.gov.in/ViewTenderDocuments.html#11-22"] });
  }, 25_000);
  it("leaves out what has closed or has not changed", async () => {
    const list = JSON.stringify({ results: [["1", "31-12-2026"], ["2", "31-12-2026"], ["3", "20-12-2026"]].map(([id, end]) => ({ id, T_REF_NO: `R${id}`, T_TITLE: "Office furniture", T_DOC_START_DATE: "04-12-2026", T_DOC_END_DATE: end })) });
    const r = await read("hal", () => list, async (id) => (id === "1" ? "2026-12-31T23:59:00+05:30" : undefined));
    expect(r.listings.map((l) => l.refNo)).toEqual(["R2"]);
  });
  it("says so when a page has no tenders on it, instead of saying there are none", async () => {
    expect(await read("sai", () => "<h1>We have moved</h1>")).toMatchObject({ status: "drifted", listings: [] });
    expect(await read("sai", () => new Response("no", { status: 403 }))).toMatchObject({ status: "challenged", listings: [] });
  }, 15_000);
});

// ------------------------------------------------------------------ files

const docx = (body: string) => zipSync({ "word/document.xml": strToU8(`<w:document><w:body>${body}</w:body></w:document>`) });
const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const xlsx = zipSync({
  "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="BOQ" sheetId="1" r:id="rId1"/><sheet name="Old" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>'),
  "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'),
  "xl/sharedStrings.xml": strToU8("<sst><si><t>Item</t></si><si><r><t>Steel </t></r><r><t>almirah</t></r></si></sst>"),
  "xl/worksheets/sheet1.xml": strToU8('<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Qty</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"/><c r="C2"><f>A1*2</f><v>120</v></c><c r="D2"><v>10.123456789</v></c></row></sheetData>'),
  "xl/worksheets/sheet2.xml": strToU8('<sheetData><row><c t="s"><v>0</v></c></row></sheetData>'),
});

describe("Word and Excel files", () => {
  it("gives a document's words in order, a table row on one line", () => {
    const d = docx(`${p("Supply of chairs")}<w:p/><w:tbl><w:tr><w:tc>${p("Chair")}</w:tc><w:tc>${p("40")}${p("Nos")}</w:tc></w:tr></w:tbl>${p("EMD Rs 5,000 &amp; fee")}`);
    expect(wordLines(d)).toEqual(["Supply of chairs", "Chair | 40 Nos", "EMD Rs 5,000 & fee"]);
  });
  it("gives a sheet's rows with results, and not the hidden sheets", () => expect(sheetLines(xlsx)).toEqual(["Sheet: BOQ", "Item | Qty", "Steel almirah | 120 | 10.12"]));
  it("makes a PDF whose words can be found again, and says what it is", async () => {
    const pdf = await officePdf("tender.docx", docx(Array.from({ length: 90 }, (_, i) => p(`Clause ${i + 1}: the bidder shall supply ₹ ${i} worth of furniture`)).join("")));
    const got = await readPdf(pdf!);
    expect(got.pageCount).toBeGreaterThan(1);
    expect(got.pages[0].text).toContain("only in the original file");
    expect(got.pages.map((x) => x.text).join(" ")).toContain("Clause 90: the bidder shall supply Rs. 89 worth of furniture");
  });
  it("leaves Hindi, damaged and locked files for a person", async () => {
    expect(await officePdf("a.docx", docx(p("फर्नीचर की आपूर्ति के लिए निविदा")))).toBeNull();
    expect(await officePdf("a.docx", strToU8("PK not really a zip"))).toBeNull();
  });
});

describe("downloading", () => {
  const pdf = () => officePdf("x.docx", docx(p("The tender itself")));
  const at = (portal: string, documentUrls: string[], detailUrl = cfg(portal).baseUrl) => ({ portal, portalId: "1", refNo: "", title: "t", detailUrl, documentUrls }) as unknown as Listing;
  const client = (portal: string, answer: Parameters<typeof web>[0], asked?: string[]) => new PacedClient(portal, 3000, { remaining: 9 }, web(answer, asked));
  it("opens a ZIP, reads what it can and names the rest", async () => {
    const zip = zipSync({ "in/Tender.pdf": (await pdf())!, "in/BOQ.xlsx": xlsx, "in/old.doc": strToU8("x"), "__MACOSX/._a.pdf": strToU8("x") });
    const r = await siteDownload(client("uco", () => zip), at("uco", ["https://www.uco.bank.in/documents/1/Tender%20a.zip/aa-bb"]), 1e7);
    expect(r.docs.map((d) => [d.fileId, d.kind, d.pages])).toEqual([["bid", "bid", 1], ["boq", "boq", 1]]);
    expect(r.skipped.map((s) => s.reason)).toEqual(["In Tender a.zip, not read: old.doc"]);
  });
  it("does not unpack more than the limit", () => {
    const { files, left } = unpack(zipSync({ "big.pdf": new Uint8Array(50_000), "small.pdf": new Uint8Array(100) }), 1000);
    expect([files.map((f) => f.name), left]).toEqual([["small.pdf"], ["big.pdf"]]);
  });
  it("fetches nothing from another site, and leaves what the bank keeps from robots", async () => {
    const asked: string[] = [];
    const far = await siteDownload(client("sai", () => "x", asked), at("sai", ["https://elsewhere.example/a.pdf"]), 1e7);
    expect([asked, far.docs, far.skipped[0].reason]).toEqual([[], [], "a.pdf: kept on another site, so it was not fetched"]);
    const bob = await siteDownload(client("bob", () => '<a href="/-/media/India/tenders2/2026/a.pdf">Notice</a><a href="/-/media/India/pdfs2/other.pdf">Other</a>', asked), at("bob", [], "https://bankofbaroda.bank.in/tenders/zonal-regional-offices/x"), 1e7);
    expect(asked).toEqual(["https://bankofbaroda.bank.in/tenders/zonal-regional-offices/x"]);
    expect(bob.skipped).toHaveLength(1);
  });
  it("stops at a CAPTCHA page, and lists a file that is too large", async () => {
    await expect(siteDownload(client("sai", () => "<p>Please enter the captcha</p>"), at("sai", [`${cfg("sai").baseUrl}/a.pdf`]), 1e7)).rejects.toMatchObject({ status: "challenged" });
    const big = await siteDownload(client("sai", () => new Uint8Array(3 * 2 ** 20)), at("sai", [`${cfg("sai").baseUrl}/a.pdf`]), 2 ** 20);
    expect(big.skipped[0].reason).toContain("larger than 1 MB");
  }, 15_000);
});

it("a company is called what people call it", () => {
  expect(["Demo Furniture Works Private Limited (fictional)", "Acme Pvt. Ltd.", "Shree Steel LLP", "Limited", "Godrej & Boyce"].map(shortCompany)).toEqual(["Demo Furniture Works", "Acme", "Shree Steel", "Limited", "Godrej & Boyce"]);
});

describe("a paused run's log", () => {
  it("gives a pause, a resume and the end a line each", () => {
    const at = (n: number, message: string, stage = "run") => ({ n, ts: `2026-12-26T09:00:0${n}Z`, stage, level: "info", message, portal: null, tenderId: null }) as unknown as RunEvent;
    const lines = jobsOf([at(1, "Run started (started by hand)"), at(2, "Run paused by a person"), at(3, "Run resumed by a person"), at(4, "Run paused by a person"), { ...at(5, "Score 60"), stage: "classify", tenderId: "x" }, at(6, "Run stopped by a person")], {});
    expect(lines.map((l) => l.name)).toEqual(["Started", "Paused", "Resumed", "Paused", "x", "Finished"]);
  });
});
