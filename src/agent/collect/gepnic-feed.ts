/**
 * GePNIC portals (CPPP at eprocure.gov.in, tntenders.gov.in and the other NIC state portals) now run a
 * Vue front end over a JSON service at /nggepnic_home_service. Two of its calls are open to anyone:
 *   POST /home/get-home-page-active-tenders   the home page's "Latest Tenders" box (the 10 newest)
 *   POST /home/tender-details {workItemId}    one tender's public record (organisation, dates, value, EMD)
 * The full active-tender list, every search page and the document downloads ask for a CAPTCHA, so the
 * agent does not call them. Each run therefore reads the 10 newest tenders; running more often sees more.
 *
 * Requests go through the PacedClient (3 s apart, per-run budget).
 */
import { z } from "zod";
import { parseIstDatetime } from "../extract/parsers";
import { PORTAL_STATE, type PortalConfig } from "../settings";
import type { Listing, PortalStatus } from "../types";
import { PacedClient, PortalAccessError } from "./http";

const LatestTender = z.object({
  tenderTitle: z.string().nullish(),
  referenceNo: z.string().nullish(),
  id: z.string(),
  closingDate: z.string().nullish(),
  BidOpeningDate: z.string().nullish(),
});
const HomeFeed = z.object({
  latestTenders: z.object({ latestTendersList: z.array(LatestTender) }),
  latestCorregendum: z.object({ latestCorregendumList: z.array(z.object({ referenceNo: z.string().nullish(), corrigendumTitle: z.string().nullish() }).passthrough()) }).nullish(),
});

const str = z.string().nullish();
const Docs = z.array(z.object({ documentName: str, docSize: z.union([z.string(), z.number()]).nullish() }).passthrough()).nullish();
const Details = z.object({
  tenderDetails: z
    .object({ tenderId: z.string(), tenderRefNo: str, tenderTitle: str, orgChain: str, tenderStatus: str, id: str })
    .passthrough(),
  tenderOtherInfo: z
    .object({
      tenderWorkItemDetails: z
        .object({ tenderTitle: str, workDescription: str, productCategory: str, location: str, pincode: z.union([z.number(), z.string()]).nullish(), tenderValue: str })
        .passthrough()
        .nullish(),
      tenderCriticalDates: z.object({ publishDate: str, bidSubEndDate: str, bidOpeningDate: str }).passthrough().nullish(),
      emdfeeDetails: z.object({ emdAmount: z.union([z.string(), z.number()]).nullish() }).passthrough().nullish(),
      nitDocuments: Docs,
      workItemDocuments: Docs,
      tenderInvitingAuthority: z.object({ invitingOfficer: str, invitingOfficerAddress: str }).passthrough().nullish(),
    })
    .passthrough(),
});
export type GepnicDetails = z.infer<typeof Details>;

export interface FeedResult {
  status: PortalStatus;
  message: string;
  needsHuman: boolean;
  seen: number;
  listings: Listing[];
  steps: string[];
}

/** The JSON service and the address of the portal's front end, from the configured base URL. */
export function feedUrls(baseUrl: string): { origin: string; service: string } {
  const origin = new URL(baseUrl.trim()).origin;
  return { origin, service: `${origin}/nggepnic_home_service` };
}

export function keywordMatch(text: string, keywords: string[]): string[] {
  const lower = text.toLowerCase();
  return keywords.filter((k) => new RegExp(`\\b${k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(lower));
}

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Turn one public tender record into a listing, without inventing anything it does not say. */
export function listingFromDetails(d: GepnicDetails, portal: string, portalHome: string, matchedTerms: string[]): Listing {
  const td = d.tenderDetails;
  const oi = d.tenderOtherInfo;
  const wi = oi.tenderWorkItemDetails ?? {};
  const cd = oi.tenderCriticalDates ?? {};
  const chain = clean(td.orgChain).split("||").map(clean).filter(Boolean);
  const place = [clean(wi.location), wi.pincode ? String(wi.pincode) : ""].filter((x) => x && x.toUpperCase() !== "NA").join(" ");
  const state = PORTAL_STATE[portal] ?? "";
  const location = [place, state && !place.toLowerCase().replace(/\s+/g, "").includes(state.toLowerCase().replace(/\s+/g, "")) ? state : ""].filter(Boolean).join(", ");
  const tenderId = td.tenderId;
  return {
    portal,
    portalId: tenderId.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 80),
    refNo: clean(td.tenderRefNo) || tenderId,
    title: (clean(wi.tenderTitle) || clean(td.tenderTitle)).slice(0, 500),
    buyerOrg: (chain[0] ?? "").slice(0, 300),
    buyerDept: chain.slice(1).join(" / ").slice(0, 300),
    buyerOffice: clean(oi.tenderInvitingAuthority?.invitingOfficer).slice(0, 300),
    location,
    categoryIds: [],
    quantity: null,
    publishedAt: parseIstDatetime(cd.publishDate),
    bidEndAt: parseIstDatetime(cd.bidSubEndDate),
    bidOpenAt: parseIstDatetime(cd.bidOpeningDate),
    // The front end cannot open a tender from a link (it keeps the selection in memory), so this is the
    // portal's home page tagged with the Tender ID, which a person searches for there.
    detailUrl: `${portalHome.trim().replace(/#.*$/, "")}#${encodeURIComponent(tenderId)}`,
    documentUrls: [],
    matchedTerms,
    isReverseAuction: false,
    parentPortalId: null,
    ...(td.id ? { feedId: td.id } : {}),
  };
}

async function postJson(client: PacedClient, url: string, origin: string, body: unknown): Promise<unknown> {
  const res = await client.request(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/plain, */*", referer: `${origin}/`, origin },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new PortalAccessError("drifted", `${url.replace(/^https?:\/\/[^/]+/, "")} did not return JSON`);
  }
}

/** The parts of a tender that buyers change. */
export interface Seen { closes: string | null; opens: string | null; status: string; emd: string; docs: { name: string; size: string }[] }
export function seenIn(d: GepnicDetails): Seen {
  const o = d.tenderOtherInfo, stated = (x: unknown) => (/^(na|nil|0|0\.0+)?$/i.test(clean(String(x ?? ""))) ? "" : `₹${clean(String(x))}`);
  return {
    closes: parseIstDatetime(o.tenderCriticalDates?.bidSubEndDate), opens: parseIstDatetime(o.tenderCriticalDates?.bidOpeningDate),
    status: clean(d.tenderDetails.tenderStatus), emd: stated(o.emdfeeDetails?.emdAmount),
    docs: [...(o.nitDocuments ?? []), ...(o.workItemDocuments ?? [])].map((x) => ({ name: clean(x.documentName), size: String(x.docSize ?? "") })).filter((x) => x.name),
  };
}
/** One tender as the portal has it now: one request. */
export async function readGepnicTender(client: PacedClient, baseUrl: string, feedId: string): Promise<{ id: string; seen: Seen }> {
  const { origin, service } = feedUrls(baseUrl);
  const d = Details.safeParse(await postJson(client, `${service}/home/tender-details`, origin, { workItemId: feedId }));
  if (!d.success) throw new PortalAccessError("drifted", "the portal's record of this tender changed shape");
  return { id: d.data.tenderDetails.tenderId.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 80), seen: seenIn(d.data) };
}

export async function collectGepnicFeed(env: Env, cfg: PortalConfig, keywords: string[], budget: { remaining: number }): Promise<FeedResult> {
  const steps: string[] = [];
  let origin: string;
  let service: string;
  try {
    ({ origin, service } = feedUrls(cfg.baseUrl));
  } catch {
    return { status: "failed", message: `The base URL for ${cfg.portal} is not a valid address`, needsHuman: false, seen: 0, listings: [], steps };
  }
  const client = new PacedClient(cfg.portal, cfg.minDelayS * 1000, budget);
  const listings: Listing[] = []; // outside the try, so what was read before a failure is kept
  let seen = 0;
  try {
    steps.push(`POST ${service}/home/get-home-page-active-tenders`);
    const raw = await postJson(client, `${service}/home/get-home-page-active-tenders`, origin, {});
    const feed = HomeFeed.safeParse(raw);
    if (!feed.success) throw new PortalAccessError("drifted", "The portal's latest-tenders feed changed shape");
    const latest = feed.data.latestTenders.latestTendersList;
    const now = Date.now();
    // Recall-first on the title; only the matches cost a detail request.
    const wanted = latest
      .map((t) => ({ t, terms: keywordMatch(clean(t.tenderTitle), keywords) }))
      .filter(({ t, terms }) => terms.length && !(parseIstDatetime(t.closingDate) && new Date(parseIstDatetime(t.closingDate)!).getTime() < now));
    seen = latest.length;
    for (const { t, terms } of wanted) {
      if (budget.remaining <= 0) break;
      steps.push(`POST ${service}/home/tender-details ${t.referenceNo ?? t.id}`);
      const det = Details.safeParse(await postJson(client, `${service}/home/tender-details`, origin, { workItemId: t.id }));
      if (!det.success) {
        steps.push(`skipped ${t.referenceNo ?? t.id}: the detail record changed shape`);
        continue;
      }
      const wi = det.data.tenderOtherInfo.tenderWorkItemDetails;
      const more = keywordMatch([wi?.workDescription, wi?.productCategory].map(clean).join(" "), keywords);
      listings.push(listingFromDetails(det.data, cfg.portal, cfg.baseUrl, [...new Set([...terms, ...more])]));
    }
    return {
      status: listings.length ? "ok" : "empty",
      message: `${latest.length} newest tenders read, ${listings.length} match the catalogue keywords (the full list needs a CAPTCHA, so only the newest are visible)`,
      needsHuman: false,
      seen: latest.length,
      listings,
      steps,
    };
  } catch (e) {
    if (e instanceof PortalAccessError) return { status: e.status, message: e.message, needsHuman: e.needsHuman, seen, listings, steps };
    return { status: "failed", message: `Feed read failed: ${e instanceof Error ? e.message : String(e)}`, needsHuman: false, seen, listings, steps };
  }
}
