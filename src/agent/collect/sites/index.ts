/**
 * Tenders from the buyers' own sites (banks, government bodies and companies): the list once a day, in the full
 * run, and the files of the ones worth reading. sites.ts says how each site is read; this keeps what matches,
 * and never lets one site's trouble stop the others.
 */
import { unzipSync } from "fflate";
import { officePdf } from "../../read/office";
import { isPdf, readPdf, sha256Hex } from "../../read/pdf";
import type { PortalConfig } from "../../settings";
import type { DocKind, Listing, PortalStatus, SkippedLink } from "../../types";
import type { FetchedDoc } from "../gem";
import { keywordMatch } from "../gepnic-feed";
import { detectBlock, PacedClient, PortalAccessError, type FetchFn } from "../http";
import { fileName, GEM_NUMBER } from "./page";
import { SITES, type Site, type SiteFile, type SiteRow } from "./sites";

export const SITE_AGENT = "Mozilla/5.0 (compatible; TenderDesk/1.0)"; // says what it is
const ALSO = ["furnishing"]; // how banks word furniture for a branch
const FURNITURE = /furnitur|furnish|almirah|cupboard|workstation/i;
const MAX_FILES = 8; // for one tender
const MAX_UNPACKED = 60 * 2 ** 20;

export const siteClient = (cfg: PortalConfig, budget: { remaining: number }, send?: FetchFn) => new PacedClient(cfg.portal, cfg.minDelayS * 1000, budget, send, SITE_AGENT);

function toListing(portal: string, site: Site, r: SiteRow, matchedTerms: string[]): Listing {
  return {
    portal, portalId: r.id.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 120), refNo: r.refNo.slice(0, 200), title: r.title.slice(0, 500), buyerOrg: site.buyer, buyerDept: "", buyerOffice: (r.office ?? "").slice(0, 300),
    location: (r.location ?? "").slice(0, 200), categoryIds: [], quantity: null, publishedAt: r.publishedAt, bidEndAt: r.bidEndAt, bidOpenAt: null, detailUrl: r.detailUrl, documentUrls: r.files, matchedTerms, isReverseAuction: false, parentPortalId: null,
  };
}

export interface SiteResult { status: PortalStatus; message: string; seen: number; listings: Listing[] }

/** `known` gives the closing time we hold for a tender, or undefined when it is new. */
export async function collectSite(cfg: PortalConfig, keywords: string[], budget: { remaining: number }, known: (portalId: string) => Promise<string | null | undefined>, send?: FetchFn, now = Date.now()): Promise<SiteResult> {
  const site: Site | undefined = SITES[cfg.portal], listings: Listing[] = [];
  let seen = 0;
  if (!site) return { status: "failed", message: "this version of the agent does not know this site", seen, listings };
  try {
    const found = await site.list(siteClient(cfg, budget, send), cfg.baseUrl, cfg.maxPagesPerQuery);
    seen = found.length;
    if (!seen) throw new PortalAccessError("drifted", "no tender could be read from its page; the page may have changed");
    for (const r of found) {
      const terms = keywordMatch(r.title, [...keywords, ...ALSO]), old = site.days && (!r.publishedAt || now - Date.parse(r.publishedAt) > site.days * 86_400_000);
      if (!terms.length || old || (r.works && !FURNITURE.test(r.title)) || (r.bidEndAt && Date.parse(r.bidEndAt) < now)) continue;
      const l = toListing(cfg.portal, site, r, terms), held = await known(l.portalId);
      if (held !== undefined && held === l.bidEndAt) continue;
      listings.push(r.open && budget.remaining > 0 ? { ...l, ...(await r.open()) } : l);
    }
    return { status: listings.length ? "ok" : "empty", message: `${seen} tenders read, ${listings.length} new or changed ones match the keywords`, seen, listings };
  } catch (e) {
    const known = e instanceof PortalAccessError; // what was found before the trouble is kept
    return { status: known ? e.status : "failed", message: known ? e.message : `could not be read: ${e instanceof Error ? e.message : String(e)}`, seen, listings };
  }
}

const kindOf = (name: string, first: boolean): DocKind =>
  /corrig|addend|amend/i.test(name) ? "corrigendum" : /boq|bill of quant|price ?bid|financial/i.test(name) ? "boq" : /spec|drawing/i.test(name) ? "spec" : first ? "bid" : "other";
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
const WORDS = /\.(docx|xlsx)$/i; // their words are read; the older .doc and .xls are left for a person
const CLOSED = /\.(doc|xls|rar|pptx?|odt|ods)$/i;

/** The PDF, Word and Excel files in a ZIP. Its sizes are checked before anything is unpacked. */
export function unpack(bytes: Uint8Array, limit: number): { files: { name: string; bytes: Uint8Array }[]; left: string[] } {
  const left: string[] = [];
  let total = 0, count = 0;
  const out = unzipSync(bytes, {
    filter: (f) => {
      if (f.name.endsWith("/") || /(^|\/)(__MACOSX|\.)/.test(f.name)) return false;
      const ok = /\.(pdf|docx|xlsx)$/i.test(f.name) && f.originalSize <= limit && total + f.originalSize <= MAX_UNPACKED && count < MAX_FILES;
      if (ok) { total += f.originalSize; count++; } else left.push(f.name.split("/").pop()!);
      return ok;
    },
  });
  return { files: Object.entries(out).map(([name, b]) => ({ name: name.split("/").pop()!, bytes: b })), left };
}

/** The body, given up as soon as it is over the limit. */
async function body(res: Response, limit: number): Promise<Uint8Array | null> {
  if (Number(res.headers.get("content-length") ?? 0) > limit) {
    await res.body?.cancel();
    return null;
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const p of (res.body ?? []) as AsyncIterable<Uint8Array>) {
    if ((size += p.length) > limit) return null; // leaving the loop closes the connection
    parts.push(p);
  }
  return new Uint8Array(Buffer.concat(parts));
}

export async function siteDownload(client: PacedClient, l: Listing, limit: number): Promise<{ docs: FetchedDoc[]; skipped: SkippedLink[] }> {
  const site: Site | undefined = SITES[l.portal], docs: FetchedDoc[] = [], skipped: SkippedLink[] = [], host = new URL(l.detailUrl).host;
  const files: SiteFile[] = site?.files ? await site.files(client, l) : l.documentUrls.map((url): SiteFile => ({ url, name: fileName(url) }));
  const skip = (reason: string) => skipped.push({ url: l.detailUrl, reason });
  if (!files.length) skip(GEM_NUMBER.test(l.refNo) ? `This is GeM bid ${l.refNo}. Download its PDF on GeM and drop it on Add a tender` : site?.noFiles ?? "No file was found on the site. Open the tender there to look");
  const add = async (name: string, bytes: Uint8Array) => {
    if (!isPdf(bytes)) {
      const made = isZip(bytes) && WORDS.test(name) ? await officePdf(name, bytes) : null;
      if (!made) return void skip(`${name}: could not be read. Download it from the site`);
      bytes = made;
    }
    const sha256 = await sha256Hex(bytes);
    if (docs.some((d) => d.sha256 === sha256)) return;
    if (docs.length >= MAX_FILES) return void skip(`${name}: more than ${MAX_FILES} files`);
    const pages = await readPdf(bytes).then((r) => r.pageCount).catch(() => null);
    if (pages === null) return void skip(`${name}: this PDF could not be opened`);
    const kind = kindOf(name, !docs.some((d) => d.kind === "bid")), n = docs.filter((d) => d.kind === kind).length;
    docs.push({ fileId: n ? `${kind}-${n + 1}` : kind, kind, sourceUrl: l.detailUrl, bytes, sha256, pages, mime: "application/pdf" });
  };
  for (const f of files) {
    if (f.leave) { skip(`${f.name || "PDF"}: ${f.leave}`); continue; }
    if (new URL(f.url).host !== host) { skip(`${f.name}: kept on another site, so it was not fetched`); continue; }
    if (CLOSED.test(f.name)) { skip(`${f.name}: this kind of file is not read. Download it from the site`); continue; }
    try {
      const res = await client.request(f.url, f.init);
      const bytes = await body(res, limit);
      if (!bytes) { skip(`${f.name}: larger than ${Math.round(limit / 2 ** 20)} MB. Download it from the site`); continue; }
      if (isPdf(bytes) || (isZip(bytes) && WORDS.test(f.name))) await add(f.name, bytes);
      else if (isZip(bytes)) {
        const { files: inside, left } = unpack(bytes, limit);
        for (const p of inside) await add(p.name, p.bytes);
        if (left.length) skip(`In ${f.name}, not read: ${left.slice(0, 6).join(", ")}${left.length > 6 ? ` and ${left.length - 6} more` : ""}`);
      } else {
        const block = detectBlock(new TextDecoder().decode(bytes.slice(0, 4096)));
        if (block) throw new PortalAccessError(block, `the site gave a ${block.replace("_", " ")} page instead of a file`);
        skip(`${f.name}: not a PDF. Download it from the site`);
      }
    } catch (e) {
      // one bad file is listed for a person; a block or an outage stops the site
      if (e instanceof PortalAccessError && !["drifted", "failed"].includes(e.status)) throw e;
      skip(`${f.name}: could not be fetched (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  return { docs, skipped };
}
