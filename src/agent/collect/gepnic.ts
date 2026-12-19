/**
 * CPPP and state GePNIC portals (eprocure.gov.in, tntenders.gov.in, ...). These are built for people
 * clicking through them, so the agent uses a real browser. It opens the public "latest active tenders"
 * page; if the listing table is not there, the cheaper browser model drives a bounded loop of
 * allow-listed commands until it is. A CAPTCHA, login or maintenance page stops the portal with a
 * status and a human alert: never solved, never bypassed.
 *
 * Tender documents on GePNIC sit behind a CAPTCHA, so they are not downloaded; the listing is stored
 * and the detail link is shown to a person.
 */
import { z } from "zod";
import { openBrowser, parseCommand, type BrowserSession } from "../browser";
import type { ChatRouter } from "../models/router";
import { systemPrompt } from "../prompts";
import { parseIstDatetime } from "../extract/parsers";
import type { PortalConfig } from "../settings";
import type { Listing, PortalStatus } from "../types";
import { detectBlock, PortalAccessError } from "./http";

const MAX_STEPS = 12;

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };
const decode = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const strip = (s: string) => decode(s.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

interface Row {
  cells: string[];
  links: { href: string; text: string }[];
}

/** Table rows with their cell text and links (enough for GePNIC's classic server-rendered tables). */
export function tableRows(html: string): Row[] {
  const rows: Row[] = [];
  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const inner = tr[1];
    if (/<tr\b/i.test(inner)) continue; // a wrapper row around a nested table
    const cells = [...inner.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => strip(m[1]));
    const links = [...inner.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: decode(m[1]), text: strip(m[2]) }));
    if (cells.some(Boolean)) rows.push({ cells, links });
  }
  return rows;
}

const portalDate = (s: string) => (/\d/.test(s) ? parseIstDatetime(s) : null);

const REF_PATTERNS = [
  /(?:tender\s*(?:id|no\.?|reference)\s*[:#-]?\s*|nit\s*(?:no\.?)?\s*[:#-]?\s*)([a-z0-9][a-z0-9_./()-]+)/i,
  /\b([A-Z0-9]{2,}(?:[/_-][A-Z0-9]+){1,})\b/,
];

async function shortHash(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 10).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Parse classic GePNIC listing rows without inventing fields. */
export async function parseTenderRows(html: string, pageUrl: string, portal: string): Promise<Listing[]> {
  const out: Listing[] = [];
  const seen = new Set<string>();
  for (const row of tableRows(html)) {
    const { cells, links } = row;
    const text = cells.join(" | ");
    if (cells.length < 3) continue;
    const headerish = cells.filter((c) => /e-published date|bid submission closing date|bid opening date|tender title|organisation chain/i.test(c)).length;
    if (!links.length && headerish >= 2) continue;
    const details = links.find((l) => /tenderdetails|directlink|tenderdetail/i.test(l.href))?.href ?? links[0]?.href ?? "";
    let detailUrl = pageUrl;
    try {
      if (details && !details.startsWith("javascript:")) detailUrl = new URL(details, pageUrl).toString();
    } catch {
      detailUrl = pageUrl;
    }
    let ref = "";
    for (const re of REF_PATTERNS) {
      const m = re.exec(text);
      if (m) {
        ref = m[1].replace(/[ .]+$/, "");
        break;
      }
    }
    if (!ref) {
      for (const l of links) {
        const m = /(?:TenderId|BidId|nitId)=([^&]+)/i.exec(l.href);
        if (m) {
          ref = decodeURIComponent(m[1]);
          break;
        }
      }
    }
    if (!ref) ref = await shortHash(text || detailUrl);
    if (seen.has(ref)) continue;
    seen.add(ref);
    const dates = cells.map(portalDate).filter((d): d is string => !!d);
    const titles = cells.filter((c) => c && !portalDate(c) && !/^\d+\.?$/.test(c));
    if (!titles.length) continue;
    const titleCell = titles.reduce((a, b) => (b.length > a.length ? b : a));
    const title = links.find((l) => l.text && titleCell.includes(l.text) && l.text.length > 8)?.text ?? titleCell;
    const org = [...cells].reverse().find((c) => c !== titleCell && c && !portalDate(c) && !/^\d+\.?$/.test(c)) ?? "";
    out.push({
      portal,
      portalId: ref.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 80),
      refNo: ref,
      title: title.slice(0, 500),
      buyerOrg: org.slice(0, 300),
      buyerDept: "",
      buyerOffice: "",
      location: portal === "tntenders" ? "Tamil Nadu" : "",
      categoryIds: [],
      quantity: null,
      publishedAt: dates[0] ?? null,
      bidEndAt: dates[1] ?? null,
      bidOpenAt: dates[2] ?? null,
      detailUrl,
      documentUrls: [],
      matchedTerms: [],
      isReverseAuction: false,
      parentPortalId: null,
    });
  }
  return out;
}

const Command = z.object({ command: z.string() });

async function nextCommand(router: ChatRouter, portal: string, snap: Awaited<ReturnType<BrowserSession["snapshot"]>>): Promise<string> {
  const system = systemPrompt("browser");
  const user = `Portal: ${portal}\nTitle: ${snap.title}\nInteractive elements:\n${snap.items.map((i) => `${i.ref} ${i.role} "${i.name}"`).join("\n")}\n\nVisible text (start):\n${snap.text.slice(0, 3000)}`;
  const res = await router.complete("browser", system, [{ role: "user", content: user }], { schema: Command, maxTokens: 300, effort: "low" });
  return res.parsed!.command;
}

export interface GepnicResult {
  status: PortalStatus;
  message: string;
  needsHuman: boolean;
  seen: number;
  listings: Listing[];
  steps: string[];
}

function keywordMatch(l: Listing, keywords: string[]): string[] {
  const title = l.title.toLowerCase();
  return keywords.filter((k) => new RegExp(`\\b${k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(title));
}

export async function collectGepnic(env: Env, cfg: PortalConfig, keywords: string[], backend: string, router: ChatRouter): Promise<GepnicResult> {
  const steps: string[] = [];
  const base = cfg.baseUrl.trim();
  if (!base) return { status: "failed", message: `No base URL configured for ${cfg.portal}`, needsHuman: false, seen: 0, listings: [], steps };
  // GePNIC portals navigate through JavaScript form posts and reject deep links without a live session
  // ("your session has expired"), so the agent starts where a person does: the portal's home page.
  const startUrl = base;
  let browser: BrowserSession | null = null;
  try {
    browser = await openBrowser(env, backend);
    await browser.open(startUrl);
    steps.push(`open ${startUrl}`);
    let html = await browser.html();
    let block = detectBlock(html, browser.url());
    if (block) throw new PortalAccessError(block, `${cfg.label || cfg.portal} showed a ${block.replace("_", " ")} page`);
    let rows = await parseTenderRows(html, browser.url(), cfg.portal);
    for (let i = 0; rows.length === 0 && i < MAX_STEPS; i++) {
      const snap = await browser.snapshot();
      block = detectBlock(snap.text, browser.url());
      if (block) throw new PortalAccessError(block, `${cfg.label || cfg.portal} showed a ${block.replace("_", " ")} page`);
      const raw = await nextCommand(router, cfg.portal, snap);
      const cmd = parseCommand(raw);
      steps.push(raw);
      if (!cmd) throw new PortalAccessError("drifted", `The browser model returned a command that is not allowed: "${raw.slice(0, 60)}"`);
      if (cmd.cmd === "done") break;
      if (cmd.cmd === "click") await browser.click(cmd.ref);
      else if (cmd.cmd === "scroll") await browser.scroll(cmd.dir, cmd.px);
      else await browser.wait(cmd.ms);
      html = await browser.html();
      block = detectBlock(html, browser.url());
      if (block) throw new PortalAccessError(block, `${cfg.label || cfg.portal} showed a ${block.replace("_", " ")} page`);
      rows = await parseTenderRows(html, browser.url(), cfg.portal);
    }
    if (!rows.length) {
      return { status: "drifted", message: "The active-tender page had no listing rows the agent could read", needsHuman: true, seen: 0, listings: [], steps };
    }
    // Recall-first: keep every row whose title matches a catalogue keyword; nothing is dropped by a model.
    const matched = rows
      .map((l) => ({ ...l, matchedTerms: keywordMatch(l, keywords) }))
      .filter((l) => l.matchedTerms.length && !(l.bidEndAt && new Date(l.bidEndAt) < new Date()));
    return { status: matched.length ? "ok" : "empty", message: `${rows.length} active tenders listed, ${matched.length} match the catalogue keywords`, needsHuman: false, seen: rows.length, listings: matched, steps };
  } catch (e) {
    if (e instanceof PortalAccessError) return { status: e.status, message: e.message, needsHuman: e.needsHuman, seen: 0, listings: [], steps };
    return { status: "failed", message: `Browser collection failed: ${e instanceof Error ? e.message : String(e)}`, needsHuman: false, seen: 0, listings: [], steps };
  } finally {
    await browser?.close();
  }
}
