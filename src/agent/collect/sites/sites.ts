/**
 * The buyers' own sites, one entry each: where the list is, what a row says, and how its files are reached.
 * Every list here opens for any visitor. A site that asks for a CAPTCHA, a sign-in or an OTP is not read,
 * even when an address behind the page would answer without one (Karnataka, Bihar), and files a site's
 * robots.txt keeps from robots are left for a person (Bank of Baroda's PDFs).
 */
import { z } from "zod";
import { parseIstDatetime } from "../../extract/parsers";
import type { Listing } from "../../types";
import { PortalAccessError, type PacedClient } from "../http";
import { closing, field, GEM_NUMBER, idOf, isFile, links, rows, visible, words } from "./page";

export interface SiteRow {
  id: string;
  refNo: string;
  title: string;
  office?: string;
  location?: string;
  publishedAt: string | null;
  bidEndAt: string | null;
  detailUrl: string; // "<list>#<what to look for>" when the site has no page for one tender
  files: string[];
  works?: boolean; // building work: kept only when it says furniture
  open?: () => Promise<Partial<SiteRow>>; // one more request, made only for a new tender that matches
}
export interface SiteFile { url: string; name: string; init?: RequestInit; leave?: string }
export interface Site {
  buyer: string;
  days?: number; // for a list that shows no closing date: how old a notice may be
  list(client: PacedClient, base: string, pages: number): Promise<SiteRow[]>;
  files?(client: PacedClient, listing: Listing): Promise<SiteFile[]>;
  noFiles?: string;
}

const page = async (c: PacedClient, url: string, init?: RequestInit) => {
  const res = await c.request(url, init);
  return { url: res.url || url, html: await res.text() };
};
const form = (body: Record<string, string>): RequestInit => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body).toString() });
const abs = (href: string, base: string) => new URL(href, base).href;
const at = (list: string, what: string) => `${list.split("#")[0]}#${encodeURIComponent(what)}`;
const gem = (title: string) => GEM_NUMBER.exec(title)?.[0].toUpperCase() ?? "";
const day = (d: string) => parseIstDatetime(d);

/** Asked a second time when the answer makes no sense: some of these servers cut one short now and then. */
async function json<T>(c: PacedClient, url: string, shape: z.ZodType<T>, init?: RequestInit): Promise<T> {
  for (let again = false; ; again = true) {
    const raw = await (await c.request(url, init)).text();
    let body: unknown = null;
    try { body = JSON.parse(raw); } catch {
      // some sites put a buyer's line breaks and backslashes into their JSON as they are
      try { body = JSON.parse(raw.replace(/[\u0000-\u001f]/g, " ").replace(/\\(?!["\\/bfnrt]|u[0-9a-f]{4})/gi, "\\\\")); } catch { /* not JSON */ }
    }
    const got = shape.safeParse(body);
    if (got.success) return got.data;
    if (again) throw new PortalAccessError("drifted", `the list changed its shape (${got.error.issues[0]?.path.join(".") || "not JSON"})`);
  }
}

// ------------------------------------------------------------------ banks

/** UCO shows no closing date: the PDF has it. The files of one tender are separate rows with the same words. */
const uco: Site = {
  buyer: "UCO Bank", days: 30,
  async list(c, base) {
    const { html } = await page(c, base), found = new Map<string, SiteRow>();
    for (const cells of rows(html)) {
      const a = links(cells[1] ?? "")[0], published = day(words(cells[2] ?? ""));
      if (!a || !isFile(a.href) || !published) continue;
      const title = a.text.replace(/\s*\([\d.]+\s*[KM]B\)$/i, ""), id = idOf(title, published), known = found.get(id);
      if (known) known.files.push(abs(a.href, base));
      else found.set(id, { id, refNo: gem(title), title, publishedAt: published, bidEndAt: null, detailUrl: at(base, title), files: [abs(a.href, base)] });
    }
    return [...found.values()];
  },
};

const iob: Site = {
  buyer: "Indian Overseas Bank",
  async list(c, base) {
    const { html } = await page(c, base);
    return rows(html).flatMap((cells): SiteRow[] => {
      const a = links(cells[1] ?? "")[0];
      if (!a || cells.length < 4) return [];
      const ref = words(/<li\b[^>]*>([\s\S]*?)<\/li>/i.exec(cells[1])?.[1] ?? "");
      return [{ id: ref || idOf(a.text), refNo: gem(a.text) || ref, title: a.text, publishedAt: day(words(cells[2])), bidEndAt: closing(words(cells[3])), detailUrl: abs(a.href, base), files: [] }];
    });
  },
  async files(c, l) {
    const { html, url } = await page(c, l.detailUrl);
    return links(visible(html)).filter((a) => a.href.includes("/documents/") && isFile(a.href)).map((a) => ({ url: abs(a.href, url), name: a.text }));
  },
};

const central: Site = {
  buyer: "Central Bank of India",
  async list(c, base, pages) {
    const out: SiteRow[] = [];
    for (let n = 0; n < pages; n++) {
      const { html } = await page(c, n ? `${base}?page=${n}` : base);
      for (const cells of rows(html)) {
        if (cells.length < 6) continue;
        const time = (h: string) => /datetime="([^"]+)"/.exec(h)?.[1] ?? words(h), ref = words(cells[1]), title = words(cells[2]);
        if (title) out.push({ id: idOf(ref, title), refNo: gem(title) || ref, title, publishedAt: day(time(cells[3])), bidEndAt: closing(time(cells[4])), detailUrl: at(base, ref || title), files: links(cells[5]).filter((a) => isFile(a.href)).map((a) => abs(a.href, base)) });
      }
      c.say(`${out.length} tenders read`);
      if (!html.includes(`?page=${n + 1}"`)) break;
    }
    return out;
  },
};

/** PNB's links are form posts: the page's own hidden values go back with the name of the link. */
const press = (html: string, target: string) => form({ __EVENTTARGET: target, __EVENTARGUMENT: "", __VIEWSTATE: field(html, "__VIEWSTATE"), __VIEWSTATEGENERATOR: field(html, "__VIEWSTATEGENERATOR"), __EVENTVALIDATION: field(html, "__EVENTVALIDATION") });
const target = (href: string) => /__doPostBack\('([^']+)'/.exec(href)?.[1] ?? "";
const pnb: Site = {
  buyer: "Punjab National Bank",
  async list(c, base, pages) {
    const out: SiteRow[] = [];
    let html = (await page(c, base)).html;
    for (let n = 1; ; n++) {
      const now = html;
      for (const cells of rows(html)) {
        const a = links(cells[2] ?? "").find((x) => target(x.href).endsWith("lbtnTenderTitle"));
        if (!a) continue;
        const said = words(cells[2]), office = words(cells[1]), published = /Publish Date\s*:\s*(.+?)\s*End Date/i.exec(said)?.[1] ?? "", ends = /End Date\s*:\s*(.+)$/i.exec(said)?.[1] ?? "";
        out.push({
          id: idOf(office, a.text, published), refNo: gem(a.text), title: a.text, office, publishedAt: day(published), bidEndAt: closing(ends), detailUrl: at(base, a.text), files: [],
          open: async () => {
            const { url } = await page(c, base, press(now, target(a.href)));
            return /ViewTender\.aspx\?.*tenID=\d+/i.test(url) ? { detailUrl: url } : {};
          },
        });
      }
      c.say(`${out.length} tenders read`);
      const more = links(visible(html)).find((x) => x.text === String(n + 1) && target(x.href).includes("rptPager"));
      if (!more || n >= pages) return out;
      html = (await page(c, base, press(html, target(more.href)))).html;
    }
  },
  async files(c, l) {
    const { html, url } = await page(c, l.detailUrl);
    return rows(html).flatMap((cells) => {
      const a = links(cells.join(" ")).find((x) => target(x.href).endsWith("lnkFile"));
      return a ? [{ url, name: words(cells.join(" ")).match(/FileName\s*:\s*(\S.*?\.[a-z]{3,4})\b/i)?.[1] ?? "document", init: press(html, target(a.href)) }] : [];
    });
  },
};

const BobPage = z.object({ showLoadMore: z.boolean().nullish(), ZonalTender: z.array(z.object({ title: z.string(), zone: z.string().nullish(), region: z.string().nullish(), tenid: z.string(), pubDate: z.string().nullish(), expDate: z.string().nullish(), cta: z.string() })) });
const bob: Site = {
  buyer: "Bank of Baroda",
  async list(c, base, pages) {
    const out = new Map<string, SiteRow>(), service = abs("/handlers/bob/countrywebsites/india/get-tenderzonal-json-data.ashx", base);
    for (let n = 1; n <= pages; n++) {
      const got = await json(c, service, BobPage, form({ page: String(n), archive: "false", zoneid: "", regionid: "", year: "", month: "", searchtext: "", likeditemids: "" })), before = out.size;
      for (const t of got.ZonalTender) {
        const title = words(t.title), id = t.tenid.replace(/[{}]/g, "");
        out.set(id, { id, refNo: gem(title), title, office: [t.region, t.zone].filter(Boolean).join(", "), publishedAt: day(t.pubDate ?? ""), bidEndAt: closing(t.expDate), detailUrl: abs(t.cta, base), files: [] });
      }
      c.say(`${out.size} tenders read`);
      if (!got.showLoadMore || out.size === before) break;
    }
    return [...out.values()];
  },
  async files(c, l) {
    const { html, url } = await page(c, l.detailUrl);
    return links(visible(html)).filter((a) => /\/tenders?\d*\//i.test(a.href) && isFile(a.href))
      .map((a) => ({ url: abs(a.href, url), name: a.text, ...(/\.pdf$/i.test(a.href) ? { leave: "Bank of Baroda asks robots not to fetch its PDFs; open the tender there to download it" } : {}) }));
  },
};

// ------------------------------------------------------------------ government bodies

const sai: Site = {
  buyer: "Sports Authority of India",
  async list(c, base) {
    const { html } = await page(c, base);
    return rows(html).flatMap((cells): SiteRow[] => {
      const files = links(cells.join(" ")).filter((a) => isFile(a.href)).map((a) => abs(a.href, base)), title = words(cells[1] ?? "");
      if (cells.length < 6 || !title) return [];
      return [{ id: idOf(title), refNo: gem(title), title, publishedAt: null, bidEndAt: closing(words(cells[4])), detailUrl: at(base, title), files: files.reverse() }]; // the tender itself is linked last
    });
  },
};

const Telangana = z.object({ iTotalDisplayRecords: z.coerce.number(), aaData: z.array(z.array(z.string().nullable().transform((x) => x ?? ""))) });
const TS_SAME = { hdnEncryptNames: "hdnEncryptNames", hdnEncryptValues: "hdnEncryptValues" };
const TS_EMPTY = Object.fromEntries("nTenderID subDeptId ddlDistrict ddlMandal biddingType sProcurementType mECVValue1 mECVValue2 dtBidClosingselect dtBidClosing1 dtBidClosing2 dtTenderOpening1 dtTenderOpening2 hdnSearch4 hdnSearch hdncorrigendumsDetails hdncorrigendumsDetails1 hdnnoSearch hdncorrigendumsDetails2 hdnPreviousPage hdnIndentID hdnTenderCategory hdnProcurementID hdnadvsearch hdnFromStatus typeOfWorkFromConsolidation popUPRequestParameter selectedCircleDivison selectedDepartmentID selectedProcurementType selectedTypeofWork aid".split(" ").map((k) => [k, ""]));
const TS_FORM = { ...TS_EMPTY, nDepartmentID: "0", hdnType: "current", hdnPreviousPge: "TenderDetailsHome.html", ...TS_SAME };
/** The site's "Live Tenders" link: its home page gives the visit a token, and the list opens with it. */
async function telanganaHome(c: PacedClient, base: string): Promise<string> {
  const home = await page(c, base), token = field(home.html, "CSRFToken");
  if (!token) throw new PortalAccessError("drifted", "the home page changed");
  const { html } = await page(c, abs("/TenderDetailsHome.html", base), form({ hdnType: "current", hdnImmediatePreviousPage: "login.html", hdnPreviousPage: "login.html", CSRFToken: token, ...TS_SAME }));
  return field(html, "CSRFToken") || token;
}
const telangana: Site = {
  buyer: "Government of Telangana",
  async list(c, base, pages) {
    await telanganaHome(c, base);
    const out = new Map<string, SiteRow>(), SIZE = 100;
    for (let n = 0; n < pages; n++) {
      const cols = Object.fromEntries([...Array(10).keys()].flatMap((i) => [[`mDataProp_${i}`, String(i)], [`bSortable_${i}`, String(i !== 9)]]));
      const q = new URLSearchParams({ ...TS_FORM, sEcho: String(n + 1), iColumns: "10", sColumns: ",,,,,,,,,", iDisplayStart: String(n * SIZE), iDisplayLength: String(SIZE), ...cols, iSortCol_0: "6", sSortDir_0: "desc", iSortingCols: "1" });
      const got = await json(c, `${abs("/TenderDetailsHomeJson.html", base)}?${q}`, Telangana, { headers: { "x-requested-with": "XMLHttpRequest" } });
      for (const r of got.aaData) {
        const [office, id, ref, category, title, , published, , ends, act = ""] = r.map((x, i) => (i === 9 ? x : words(x))), doc = /fnviewTenderDocuments\((\d+),\s*(\d+)\)/.exec(act);
        if (id && title) out.set(id, { id, refNo: ref || id, title, office, location: "Telangana", publishedAt: day(published), bidEndAt: closing(ends), detailUrl: at(base, id), files: doc ? [abs(`/ViewTenderDocuments.html#${doc[1]}-${doc[2]}`, base)] : [], works: !/product/i.test(category) });
      }
      c.say(`${out.size.toLocaleString("en-IN")} of ${got.iTotalDisplayRecords.toLocaleString("en-IN")} tenders read`);
      if ((n + 1) * SIZE >= got.iTotalDisplayRecords || !got.aaData.length) break;
    }
    return [...out.values()];
  },
  async files(c, l) {
    const own = /^(.+)#(\d+)-(\d+)$/.exec(l.documentUrls[0] ?? "");
    if (!own) return [];
    const [, url, procurement, indent] = own, ids = { hdnProcurementID: procurement, hdnIndentID: indent, hdnPreviousPage: "TenderDetailsHome.html" };
    const token = await telanganaHome(c, l.detailUrl.split("#")[0]);
    const { html } = await page(c, url, form({ ...TS_FORM, ...ids, hdnFromStatus: "moretenders", popUPRequestParameter: "popUPRequestParameter", CSRFToken: token }));
    return [...html.matchAll(/downloadFun\('([^']*)','([^']*)','([^']*)'\)/g)].map(([, doc, name, path]) => ({
      url: abs("/DownLoadFile.html", url), name: words(name),
      init: form({ ...ids, hdnTenderId: field(html, "hdnTenderId"), hdndocIds: doc, hdndocName: words(name), hdnsPath: path, CSRFToken: field(html, "CSRFToken") || token, ...TS_SAME }),
    }));
  },
};

// ------------------------------------------------------------------ government companies: the list only

const Nmdc = z.object({ totalPages: z.number().nullish(), data: z.array(z.object({ tender_Number: z.string().nullish(), title: z.string(), notification_Date: z.string().nullish(), tender_Submit_Last_Date: z.string().nullish(), location: z.string().nullish(), enc_Id: z.string() })) });
const nmdc: Site = {
  buyer: "NMDC", noFiles: "NMDC lists this tender without its files. Open it there to see how to get them.",
  async list(c, base, pages) {
    const out: SiteRow[] = [], root = base.replace(/\/$/, "");
    for (let n = 1; n <= pages; n++) {
      const got = await json(c, `${root}/Home/GetData`, Nmdc, form({ PageNumber: String(n), PageSize: "50", Search: "", from_date: "", to_date: "", location_id: "", dept_id: "" }));
      for (const t of got.data) out.push({ id: idOf(t.tender_Number ?? "", t.title), refNo: words(t.tender_Number ?? ""), title: words(t.title), location: words(t.location ?? ""), publishedAt: day(t.notification_Date ?? ""), bidEndAt: closing(t.tender_Submit_Last_Date), detailUrl: `${root}/home/tender-details?enc=${encodeURIComponent(t.enc_Id)}`, files: [] });
      c.say(`${out.length} tenders read`);
      if (n >= (got.totalPages ?? 1)) break;
    }
    return out;
  },
};

const Hal = z.object({ results: z.array(z.object({ id: z.string(), T_REF_NO: z.string().nullish(), T_TITLE: z.string().nullish(), T_DESC: z.string().nullish(), T_DOC_START_DATE: z.string().nullish(), T_DOC_END_DATE: z.string().nullish(), Division_name: z.string().nullish() })) });
const hal: Site = {
  buyer: "Hindustan Aeronautics Limited", noFiles: "HAL lists this tender without its files here. Open it there to see how to get them.",
  async list(c, base) {
    const got = await json(c, abs("/backend/wp-json/hal/v1/tenders-list?lang=en", base), Hal, { method: "POST" });
    return got.results.map((t) => ({ id: t.id, refNo: words(t.T_REF_NO ?? ""), title: words(t.T_TITLE || t.T_DESC || ""), office: words(t.Division_name ?? ""), publishedAt: day(t.T_DOC_START_DATE ?? ""), bidEndAt: closing(t.T_DOC_END_DATE), detailUrl: at(base, words(t.T_REF_NO ?? "") || t.id), files: [] }));
  },
};

const bpcl: Site = {
  buyer: "Bharat Petroleum", noFiles: "Bharat Petroleum keeps the files on its own tender system. Open the tender there to get them.",
  async list(c, base) {
    const { html } = await page(c, base), show = visible(html);
    return [...show.matchAll(/id="gvTender_lblTenderReferenceNumber_(\d+)"/g)].flatMap(([, n]): SiteRow[] => {
      const get = (k: string) => words(new RegExp(`<span id="gvTender_${k}_${n}">([\\s\\S]*?)</span>`).exec(show)?.[1] ?? ""), title = get("lblTenderName");
      const more = links(show).find((a) => a.href.includes("view-tenders-details")) && new RegExp(`href="([^"]+)" id="gvTender_ancKnowMore_${n}"`).exec(show)?.[1];
      return title ? [{ id: /id=(\d+)/.exec(more ?? "")?.[1] ?? idOf(title), refNo: get("lblTenderReferenceNumber"), title, office: get("lblTenderInvitedBy"), publishedAt: day(get("lblDateAvailableFrom")), bidEndAt: closing(get("lblDueDate")), detailUrl: more ? abs(more, base) : at(base, title), files: [] }] : [];
    });
  },
};

export const SITES: Record<string, Site> = { uco, iob, centralbank: central, pnb, bob, sai, telangana, nmdc, hal, bpcl };
