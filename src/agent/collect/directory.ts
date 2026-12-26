/**
 * India Tenders (github.com/s-hari-haran/india-mcp): a free public list of tenders from banks, government
 * companies and state sites that the agent does not read itself. It is an MCP server, asked over plain HTTP.
 * Someone else keeps it, so it is only a pointer: it gives the closing day without the hour and no documents,
 * and "Open on portal" goes to the official site. Portals the agent reads itself are left out.
 */
import { z } from "zod";
import { parseIstDatetime } from "../extract/parsers";
import type { PortalConfig } from "../settings";
import type { Listing, PortalStatus } from "../types";
import { keywordMatch } from "./gepnic-feed";
import { PacedClient, PortalAccessError, type FetchFn } from "./http";

const str = z.string().nullish();
const Found = z.object({ id: z.string(), title: z.string(), buyer: str, state: str, location: str, closes: str, published: str }).passthrough();
const Page = z.object({ tenders: z.array(Found), more_available: z.boolean().nullish() }).passthrough();
const Detail = z.object({ department: str, reference: str }).passthrough();
type Found = z.infer<typeof Found>;

const PAGE = 25; // the most it gives at once
const LAST_OFFSET = 75; // and the furthest it goes
const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const HOST = /^(?=.{4,100}$)([a-z0-9-]+\.)+[a-z]{2,}$/i;
export const DAY_ONLY = "Found through India Tenders, which gives the closing day but not the hour, and no documents. Check both on the official site.";

/** A day as "2027-01-02". The hour is not known, so the tender stays open until that day ends. */
const day = (d: string | null | undefined, time: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d ?? "");
  return m ? parseIstDatetime(`${m[3]}-${m[2]}-${m[1]} ${time}`) : null;
};

/** Its ids are "<official site>:<number there>". Anything else is not taken in. */
export function splitId(id: string): { host: string; number: string } | null {
  const i = id.indexOf(":"), host = id.slice(0, i).toLowerCase(), number = clean(id.slice(i + 1));
  return i > 0 && number && HOST.test(host) ? { host, number } : null;
}

export function directoryListing(portal: string, f: Found, d: z.infer<typeof Detail> | null, matchedTerms: string[]): Listing | null {
  const id = splitId(f.id);
  if (!id) return null;
  const place = clean(f.location), state = clean(f.state);
  return {
    portal,
    portalId: f.id.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 120),
    refNo: (clean(d?.reference) || id.number).slice(0, 200),
    title: clean(f.title).slice(0, 500),
    buyerOrg: clean(f.buyer).slice(0, 300),
    buyerDept: clean(d?.department).slice(0, 300),
    buyerOffice: "",
    location: [place, state && !place.toLowerCase().includes(state.toLowerCase()) ? state : ""].filter(Boolean).join(", ").slice(0, 200),
    categoryIds: [],
    quantity: null,
    publishedAt: day(f.published, "00:00:00"),
    bidEndAt: day(f.closes, "23:59:00"),
    bidOpenAt: null,
    detailUrl: `https://${id.host}/#${encodeURIComponent(id.number)}`,
    documentUrls: [],
    matchedTerms,
    isReverseAuction: false,
    parentPortalId: null,
  };
}

export interface DirectoryResult { status: PortalStatus; message: string; needsHuman: boolean; seen: number; listings: Listing[]; steps: string[] }

/** `known` gives the closing time we hold for a tender, or undefined when it is new: only news costs a detail request. */
export async function collectDirectory(
  cfg: PortalConfig, keywords: string[], own: string[], budget: { remaining: number }, known: (portalId: string) => Promise<string | null | undefined>, send?: FetchFn,
): Promise<DirectoryResult> {
  const steps: string[] = [], listings: Listing[] = [], found = new Map<string, Found>();
  const client = new PacedClient(cfg.portal, cfg.minDelayS * 1000, budget, send);
  let id = 0;
  const call = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    steps.push(`${name} ${JSON.stringify(args)}`);
    const res = await client.request(cfg.baseUrl, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }),
    });
    const body = (await res.json().catch(() => null)) as { result?: { isError?: boolean; structuredContent?: unknown } } | null;
    if (!body?.result) throw new PortalAccessError("drifted", "India Tenders gave an answer the agent does not understand");
    return body.result.isError ? null : body.result.structuredContent;
  };
  const done = (status: PortalStatus, message: string, needsHuman = false): DirectoryResult => ({ status, message, needsHuman, seen: found.size, listings, steps });
  try {
    for (const sector of cfg.categoryIds) {
      for (let offset = 0; offset <= LAST_OFFSET && offset < cfg.maxPagesPerQuery * PAGE && budget.remaining > 0; offset += PAGE) {
        const page = Page.safeParse(await call("search_tenders", { sector, sort: "newest", limit: PAGE, offset }));
        if (!page.success) throw new PortalAccessError("drifted", "India Tenders changed the shape of its list");
        for (const f of page.data.tenders) found.set(f.id, f);
        client.say(`${found.size} tenders read`);
        if (!page.data.more_available) break;
      }
    }
    const now = Date.now(), ours = new Set(own.map((h) => h.toLowerCase()));
    for (const f of found.values()) {
      const at = splitId(f.id), terms = keywordMatch(clean(f.title), keywords), ends = day(f.closes, "23:59:00");
      if (!at || ours.has(at.host) || !terms.length || (ends && Date.parse(ends) < now)) continue;
      const bare = directoryListing(cfg.portal, f, null, terms)!;
      const held = await known(bare.portalId);
      if (held !== undefined && held === bare.bidEndAt) continue;
      if (budget.remaining <= 0) break;
      client.say(`${found.size} tenders read, asking about new one ${listings.length + 1}`);
      const d = Detail.safeParse(await call("get_tender", { id: f.id }));
      listings.push(d.success ? directoryListing(cfg.portal, f, d.data, terms)! : bare);
    }
    return done(listings.length ? "ok" : "empty", `${found.size} tenders read, ${listings.length} new or changed ones match the keywords${budget.remaining <= 0 ? "; the request limit was reached, so the rest wait for the next run" : ""}`);
  } catch (e) {
    // what was found before the failure is kept
    if (e instanceof PortalAccessError) return done(e.status, e.message, false);
    return done("failed", `India Tenders could not be read: ${e instanceof Error ? e.message : String(e)}`);
  }
}
