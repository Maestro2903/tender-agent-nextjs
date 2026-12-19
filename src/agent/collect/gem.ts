/**
 * GeM BidPlus: a deterministic HTTP adapter. The live probe found a JSON listing endpoint
 * (POST /all-bids-data with a CSRF cookie) and direct PDFs (/showbidDocument/<b_id>): no login, no
 * CAPTCHA, so a model clicking through the site would only be slower, costlier and less reliable.
 * GeM labels IST wall-clock times with a misleading "Z"; they are parsed as IST.
 */
import { readPdf, isPdf, sha256Hex } from "../read/pdf";
import { istWallClock, toIstIso } from "../time";
import type { DocKind, Listing, SkippedLink } from "../types";
import { detectBlock, PacedClient, PortalAccessError } from "./http";

export const GEM_BASE = "https://bidplus.gem.gov.in";
const CSRF_RE = /['"]csrf_bd_gem_nk['"]\s*:\s*['"]([0-9a-f]{32})['"]/;
const INVALID_SEARCH = /[`~!#$%^*@+=\\[\];{}|":<>?]/;
export const MAX_DOC_BYTES = 40 * 1024 * 1024;
const MAX_ATTACHMENTS = 8;

const first = (doc: Record<string, unknown>, key: string): string => {
  const v = doc[key];
  if (Array.isArray(v)) return v.length ? String(v[0] ?? "") : "";
  return v === null || v === undefined ? "" : String(v);
};

/** "2026-12-24T12:00:00Z" from GeM means 12:00 IST. */
export function gemDate(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(value.trim());
  if (!m) return null;
  const d = istWallClock(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0));
  return d ? toIstIso(d) : null;
}

export function csrfToken(page: string, cookie: string | undefined): string {
  const m = CSRF_RE.exec(page);
  if (!m || !cookie || m[1] !== cookie) {
    throw new PortalAccessError("drifted", "GeM page did not expose a matching CSRF token and csrf_gem_cookie");
  }
  return m[1];
}

export function gemListing(doc: Record<string, unknown>, term: string): Listing | null {
  const portalId = first(doc, "b_id").trim();
  if (!portalId) return null;
  if (["3", "5"].includes(first(doc, "b_status"))) return null; // cancelled / archived
  const bidNumber = first(doc, "b_bid_number").trim() || portalId;
  const bidType = first(doc, "b_bid_type");
  const isRa = bidType === "2" || bidType === "5" || bidNumber.includes("/R/");
  const parent = first(doc, "b_id_parent").trim() || null;
  const docId = isRa && parent ? parent : portalId;
  const qty = Number(first(doc, "b_total_quantity"));
  return {
    portal: "gem",
    portalId,
    refNo: bidNumber,
    title: first(doc, "b_category_name").trim(),
    buyerOrg: first(doc, "ba_official_details_minName").trim(),
    buyerDept: first(doc, "ba_official_details_deptName").trim(),
    buyerOffice: first(doc, "ba_official_details_ofcName").trim(),
    location: (first(doc, "b_state") || first(doc, "b_city")).trim(),
    categoryIds: first(doc, "b_cat_id").split(",").map((s) => s.trim()).filter(Boolean),
    quantity: Number.isFinite(qty) && first(doc, "b_total_quantity") !== "" ? qty : null,
    publishedAt: gemDate(first(doc, "final_start_date_sort")),
    bidEndAt: gemDate(first(doc, "final_end_date_sort")),
    bidOpenAt: null,
    detailUrl: `${GEM_BASE}/showbidDocument/${docId}`,
    documentUrls: [`${GEM_BASE}/showbidDocument/${docId}`],
    matchedTerms: term ? [term] : [],
    isReverseAuction: isRa,
    parentPortalId: parent,
  };
}

async function jsonBody(res: Response, endpoint: string): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    const parsed = JSON.parse(text); // GeM serves JSON as text/html
    if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
  } catch {
    // fall through
  }
  const block = detectBlock(text);
  if (block) throw new PortalAccessError(block, `GeM served a ${block} page from ${endpoint}`);
  throw new PortalAccessError("drifted", `GeM ${endpoint} returned non-JSON content`);
}

export function extractDocs(body: Record<string, unknown>): { count: number; docs: Record<string, unknown>[] } {
  if (body.code === 404) return { count: 0, docs: [] };
  const inner = (body.response as { response?: { numFound?: unknown; docs?: unknown } } | undefined)?.response;
  const count = Number(inner?.numFound);
  if (!inner || !Number.isFinite(count) || !Array.isArray(inner.docs)) {
    throw new PortalAccessError("drifted", "GeM listing response omitted numFound or docs");
  }
  return { count, docs: inner.docs as Record<string, unknown>[] };
}

export interface GemCursor {
  queries: string[];
  query: number;
  page: number;
  seen: number;
  done: boolean;
}

export function gemCursor(keywords: string[]): GemCursor {
  const queries = [...new Set(keywords.map((k) => k.trim()).filter((k) => k.length >= 3 && !INVALID_SEARCH.test(k)))];
  return { queries, query: 0, page: 1, seen: 0, done: queries.length === 0 };
}

async function openSession(client: PacedClient, base: string): Promise<string> {
  const res = await client.request(`${base}/all-bids`, { headers: { accept: "text/html,application/xhtml+xml" } });
  const page = await res.text();
  const block = detectBlock(page, `${base}/all-bids`, "all-bids-data");
  if (block) throw new PortalAccessError(block, `GeM /all-bids returned ${block}`);
  return csrfToken(page, client.cookie("csrf_gem_cookie"));
}

/**
 * One time-boxed slice of the keyword search. Returns the listings found in this slice and the
 * advanced cursor; the graph calls it again until the cursor is done.
 */
export async function gemSearchSlice(args: {
  base: string;
  cursor: GemCursor;
  since: Date | null;
  maxPages: number;
  client: PacedClient;
  maxRequests: number;
  deadline: number;
}): Promise<{ cursor: GemCursor; listings: Listing[] }> {
  const { base, since, maxPages, client, maxRequests, deadline } = args;
  const cursor = { ...args.cursor };
  const found = new Map<string, Listing>();
  if (cursor.done) return { cursor, listings: [] };
  const token = await openSession(client, base);
  while (!cursor.done && client.requests < maxRequests && Date.now() < deadline) {
    const term = cursor.queries[cursor.query];
    const payload = {
      param: { searchBid: term, searchType: "fullText" },
      filter: { bidStatusType: "ongoing_bids", byType: "all", highBidValue: "", byEndDate: { from: "", to: "" }, sort: "Bid-Start-Date-Latest" },
      page: cursor.page,
    };
    const res = await client.request(`${base}/all-bids-data`, {
      method: "POST",
      headers: {
        accept: "application/json, text/javascript, */*; q=0.01",
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
        "x-requested-with": "XMLHttpRequest",
        referer: `${base}/all-bids`,
      },
      body: new URLSearchParams({ payload: JSON.stringify(payload), csrf_bd_gem_nk: token }).toString(),
    });
    const { count, docs } = extractDocs(await jsonBody(res, "/all-bids-data"));
    cursor.seen += docs.length;
    let olderThanSince = false;
    for (const doc of docs) {
      const start = gemDate(first(doc, "final_start_date_sort"));
      if (since && start && new Date(start) < since) {
        olderThanSince = true;
        continue;
      }
      const l = gemListing(doc, term);
      if (!l) continue;
      const known = found.get(l.portalId);
      if (known) {
        if (!known.matchedTerms.includes(term)) known.matchedTerms.push(term);
      } else found.set(l.portalId, l);
    }
    if (olderThanSince || !docs.length || cursor.page * 10 >= count || cursor.page >= maxPages) {
      cursor.query++;
      cursor.page = 1;
      if (cursor.query >= cursor.queries.length) cursor.done = true;
    } else cursor.page++;
  }
  return { cursor, listings: [...found.values()] };
}

/** Whether GeM's public bid-details endpoint flags a corrigendum. */
export async function gemCorrigendum(client: PacedClient, base: string, portalId: string): Promise<boolean> {
  const token = await openSession(client, base);
  const res = await client.request(`${base}/public-bid-other-details/${portalId}`, {
    method: "POST",
    headers: { "x-requested-with": "XMLHttpRequest", referer: `${base}/all-bids`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrf_bd_gem_nk: token }).toString(),
  });
  const body = await jsonBody(res, "/public-bid-other-details");
  const flag = (body.response as { corrigendum?: unknown } | undefined)?.corrigendum;
  if (typeof flag !== "boolean") throw new PortalAccessError("drifted", "GeM corrigendum response omitted its flag", false);
  return flag;
}

/** Which bid-PDF link annotations are attachments we fetch, and which we leave for a person. */
export function linkKind(url: string): { kind: DocKind | null; reason: string | null } {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { kind: null, reason: null };
  }
  const host = u.hostname.toLowerCase();
  const path = u.pathname;
  if ((host === "bidplus.gem.gov.in" || host === "assets-bg.gem.gov.in") && path.startsWith("/resources/")) {
    return { kind: null, reason: "robots.txt disallows /resources/ (BoQ spreadsheets and general terms); open it on GeM" };
  }
  if (host === "bidplus.gem.gov.in" && path.includes("/showCatalogue/")) return { kind: null, reason: "GeM catalogue link, not a tender attachment" };
  if (host === "fulfilment.gem.gov.in" && path.startsWith("/contract/slafds")) return { kind: "atc", reason: null };
  if (host === "mkp.gem.gov.in" && path.startsWith("/uploaded_documents/") && path.toLowerCase().endsWith(".pdf")) return { kind: "spec", reason: null };
  return { kind: null, reason: null };
}

export interface FetchedDoc {
  fileId: string;
  kind: DocKind;
  sourceUrl: string;
  bytes: Uint8Array;
  sha256: string;
  pages: number | null;
  mime: string;
}

async function fetchPdf(client: PacedClient, url: string, referer: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const res = await client.request(url, { headers: { accept: "application/pdf,application/octet-stream;q=0.9,*/*;q=0.8", referer } });
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > MAX_DOC_BYTES) {
    throw new PortalAccessError("drifted", `document larger than ${MAX_DOC_BYTES / 2 ** 20} MB, not stored`, false);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_DOC_BYTES) throw new PortalAccessError("drifted", "document too large, not stored", false);
  if (!isPdf(bytes)) {
    const head = new TextDecoder().decode(bytes.slice(0, 4096));
    const block = detectBlock(head);
    if (block) throw new PortalAccessError(block, `GeM served a ${block} page instead of a document`);
    throw new PortalAccessError("drifted", `document URL did not return a PDF: ${new URL(url).pathname}`, false);
  }
  return { bytes, mime: (res.headers.get("content-type") ?? "application/pdf").split(";")[0] };
}

/** Download a GeM bid PDF and the ATC/spec PDFs its link annotations point to. */
export async function gemDownload(client: PacedClient, listing: Listing): Promise<{ docs: FetchedDoc[]; skipped: SkippedLink[] }> {
  const url = listing.detailUrl || listing.documentUrls[0] || `${GEM_BASE}/showbidDocument/${listing.portalId}`;
  const bid = await fetchPdf(client, url, `${GEM_BASE}/all-bids`);
  const text = await readPdf(bid.bytes);
  const docs: FetchedDoc[] = [
    { fileId: "bid", kind: "bid", sourceUrl: url, bytes: bid.bytes, sha256: await sha256Hex(bid.bytes), pages: text.pageCount, mime: bid.mime },
  ];
  const skipped: SkippedLink[] = [];
  const counts: Record<string, number> = {};
  const seen = new Set<string>();
  for (const link of text.links) {
    const { kind, reason } = linkKind(link);
    if (reason) {
      skipped.push({ url: link, reason });
      continue;
    }
    if (!kind || seen.has(link)) continue;
    if (seen.size >= MAX_ATTACHMENTS) {
      skipped.push({ url: link, reason: `more than ${MAX_ATTACHMENTS} attachments` });
      continue;
    }
    seen.add(link);
    try {
      const got = await fetchPdf(client, link, url);
      counts[kind] = (counts[kind] ?? 0) + 1;
      const pages = await readPdf(got.bytes).then((r) => r.pageCount).catch(() => null);
      docs.push({ fileId: `${kind}-${counts[kind]}`, kind, sourceUrl: link, bytes: got.bytes, sha256: await sha256Hex(got.bytes), pages, mime: got.mime });
    } catch (e) {
      // One odd attachment (HTML instead of a PDF, too big, a dead link) is listed for a person and the
      // bid is kept. A challenge, login wall, outage or used-up budget still stops the portal.
      if (e instanceof PortalAccessError && (e.status === "drifted" || e.status === "failed")) {
        skipped.push({ url: link, reason: `${kind} attachment not stored: ${e.message}` });
        continue;
      }
      throw e;
    }
  }
  return { docs, skipped };
}
