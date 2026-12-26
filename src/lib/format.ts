/** Display helpers. Indian number formatting (en-IN groups by lakh), IST everywhere. */
import { fmtIst, hoursUntil, istParts } from "../agent/time";
import { parseIstDatetime } from "../agent/extract/parsers";
import { DECISION_MODELS, MODEL_OPTIONS } from "../agent/settings-options";
import type { Decision, GateStatus, ModelCost, PortalStatus, Tender, VerifyStatus } from "../agent/types";

export { fmtIst };

const inrFull = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** ₹1.94 Cr, ₹96 L, ₹4,800 */
export function inr(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  if (n >= 10_000_000) return `₹${trim(n / 10_000_000)} Cr`;
  if (n >= 100_000) return `₹${trim(n / 100_000)} L`;
  return `₹${inrFull.format(n)}`;
}

const trim = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.0+$/, "").replace(/(\.\d)0$/, "$1");

export const int = (n: number | null | undefined) => (n === null || n === undefined ? "" : inrFull.format(n));

export interface Deadline {
  text: string; // "in 4 days", "in 9 h", "closed"
  tone: "ok" | "warn" | "severe" | "bad" | "quiet";
  date: string; // "24 Dec, 12:00 IST"
  day: string; // "Thu 24 Dec"
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function deadline(iso: string | null | undefined, now = new Date()): Deadline | null {
  const h = hoursUntil(iso, now);
  if (h === null || !iso) return null;
  const p = istParts(new Date(iso));
  const day = `${DAYS[p.dow]} ${fmtIst(iso, { time: false })}`;
  const date = fmtIst(iso);
  if (h <= 0) return { text: "closed", tone: "quiet", date, day };
  if (h < 24) return { text: `in ${Math.max(1, Math.round(h))} h`, tone: "bad", date, day };
  const d = Math.round(h / 24);
  if (h < 72) return { text: `in ${d} day${d === 1 ? "" : "s"}`, tone: "severe", date, day };
  if (h < 24 * 7) return { text: `in ${d} days`, tone: "warn", date, day };
  return { text: `in ${d} days`, tone: "ok", date, day };
}

export const toneClass = (tone: string) =>
  ({ ok: "st-ok", warn: "st-warn", severe: "st-severe", bad: "st-bad", quiet: "st-quiet", info: "st-info" })[tone] ?? "";

export const DECISION_LABEL: Record<Decision, string> = {
  shortlist: "Shortlist",
  review: "Review",
  expiring: "Expiring",
  ineligible: "Ineligible",
  reject: "Rejected",
  spot_check: "Spot check",
  queued: "To read",
};

export const DECISION_TONE: Record<Decision, string> = {
  shortlist: "ok",
  review: "warn",
  expiring: "severe",
  ineligible: "bad",
  reject: "quiet",
  spot_check: "info",
  queued: "info",
};

export const HUMAN_LABEL: Record<string, string> = { bid: "Bid", no_bid: "No bid", hold: "On hold", cleared: "Decision cleared" };

export const GATE_LABEL: Record<GateStatus, { text: string; tone: string }> = {
  pass: { text: "Pass", tone: "ok" },
  pass_exempt: { text: "Exempt", tone: "ok" },
  fail: { text: "Fails", tone: "bad" },
  unknown: { text: "Needs a person", tone: "warn" },
};

export const VERIFY_LABEL: Record<VerifyStatus, { text: string; tone: string }> = {
  verified: { text: "Verified", tone: "ok" },
  moved: { text: "Verified, page corrected", tone: "ok" },
  fuzzy: { text: "Near match", tone: "warn" },
  not_found: { text: "Not found in the PDF", tone: "bad" },
  value_mismatch: { text: "Number not in quote", tone: "bad" },
  unchecked: { text: "Not checked", tone: "quiet" },
};

export const PORTAL_STATUS: Record<PortalStatus, { text: string; tone: string }> = {
  ok: { text: "OK", tone: "ok" },
  empty: { text: "Nothing new", tone: "quiet" },
  challenged: { text: "Blocked by a check", tone: "bad" },
  login_required: { text: "Needs login", tone: "bad" },
  down: { text: "Down", tone: "bad" },
  drifted: { text: "Page changed", tone: "severe" },
  rate_limited: { text: "Request limit reached", tone: "warn" },
  failed: { text: "Failed", tone: "bad" },
  skipped: { text: "Off", tone: "quiet" },
};

/** A company as people say it: "Acme Works Private Limited (note)" is "Acme Works". */
export const shortCompany = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, "").replace(/[\s,]+(?:(?:private|pvt\.?|public)\s+)?(?:limited|ltd\.?|llp|inc\.?)$/i, "").trim() || name;

/** Buyers' own sites (src/agent/collect/sites). */
const SITE_NAME: Record<string, string> = { uco: "UCO Bank", iob: "Indian Overseas Bank", centralbank: "Central Bank", pnb: "PNB", bob: "Bank of Baroda", sai: "Sports Authority", telangana: "Telangana", nmdc: "NMDC", hal: "HAL", bpcl: "Bharat Petroleum" };
export const isSite = (portal: string) => portal in SITE_NAME;
export const PORTAL_NAME: Record<string, string> = { ...SITE_NAME, gem: "GeM", cppp: "CPPP", tntenders: "TN tenders", kerala: "Kerala", maharashtra: "Maharashtra", puducherry: "Puducherry", upload: "Uploaded", indiatenders: "India Tenders" };

/** One line saying how the gates stand. */
export function gateSummary(t: Tender): { text: string; tone: string } {
  const gates = t.scorecard?.gates ?? [];
  if (!gates.length) return { text: "Not checked yet", tone: "quiet" };
  const fail = gates.filter((g) => g.status === "fail");
  const unknown = gates.filter((g) => g.status === "unknown");
  if (fail.length) return { text: `Fails ${fail.map((g) => g.label.toLowerCase()).join(", ")}`, tone: "bad" };
  if (unknown.length) return { text: `${unknown.length} of ${gates.length} need a person`, tone: "warn" };
  return { text: `All ${gates.length} pass`, tone: "ok" };
}

export const pct = (r: number | null | undefined) => (r === null || r === undefined ? "" : `${Math.round(r * 100)}%`);

export function since(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "";
  const s = (now.getTime() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return fmtIst(iso);
}

export function duration(a: string | null | undefined, b: string | null | undefined): string {
  if (!a || !b) return "";
  const s = Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
}

/** Minimal, safe markdown for agent answers: escaped text, headings, lists, bold, code, and citation chips. */
export function renderAnswer(md: string, claims: { claimId: string; tenderId: string; fileId: string; page: number; quote?: string }[], multi: boolean): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const byId = new Map(claims.map((c) => [c.claimId, c]));
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\[c:([A-Za-z0-9_-]+)\]/g, (_, id: string) => {
        const c = byId.get(id);
        if (!c) return "";
        const label = `${multi ? `${c.tenderId.replace(/^gem-/, "")} · ` : ""}p.${c.page} ${c.fileId}`;
        const title = c.quote ? ` title="${esc(`“${c.quote.slice(0, 240)}”`)}"` : "";
        // Opens the site's PDF viewer at the page, in a new tab, so the conversation stays put.
        return `<a class="cite" target="_blank" rel="noopener"${title} href="${docViewUrl(c.tenderId, c.fileId, c.page)}">${esc(label)}</a>`;
      })
      .replace(/\[unverified\]/g, '<span class="cite unverified" title="The quote for this citation was not found in the PDF">unverified</span>');
  const out: string[] = [];
  let rows: string[][] = []; // a table, until a line that is not part of it
  const table = () => {
    if (!rows.length) return;
    const [head, ...rest] = rows, cells = (r: string[], tag: string) => head.map((_, i) => `<${tag}>${inline(r[i] ?? "")}</${tag}>`).join("");
    out.push(`<div class="answer-table"><table><thead><tr>${cells(head, "th")}</tr></thead><tbody>${rest.map((r) => `<tr>${cells(r, "td")}</tr>`).join("")}</tbody></table></div>`);
    rows = [];
  };
  let list: { tag: "ul" | "ol"; start: number; items: { html: string; sub: string[] }[] } | null = null;
  let gap = false; // a blank line was just read
  const flush = () => {
    if (list) {
      const li = list.items.map((i) => `<li>${i.html}${i.sub.length ? `<ul>${i.sub.map((s) => `<li>${s}</li>`).join("")}</ul>` : ""}</li>`).join("");
      out.push(list.tag === "ol" ? `<ol${list.start > 1 ? ` start="${list.start}"` : ""}>${li}</ol>` : `<ul>${li}</ul>`);
    }
    list = null;
  };
  for (const raw of md.split("\n")) {
    const line = raw.trim();
    if (/^\|.*\|$/.test(line)) {
      flush();
      gap = false;
      if (!/^\|[\s:|-]+\|$/.test(line)) rows.push(line.slice(1, -1).split("|").map((x) => x.trim()));
      continue;
    }
    table();
    if (!line) {
      gap = true; // a list goes on across blank lines
      continue;
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^(\d+)[.)]\s+(.*)$/.exec(line);
    // points under a numbered item belong to it, unless a new unindented list starts after a gap
    if (bullet && list?.tag === "ol" && (/^\s/.test(raw) || !gap)) list.items.at(-1)!.sub.push(inline(bullet[1]));
    else if (bullet || numbered) {
      const tag = bullet ? "ul" : "ol";
      if (list && list.tag !== tag) flush();
      (list ??= { tag, start: numbered ? Number(numbered[1]) : 1, items: [] }).items.push({ html: inline(bullet ? bullet[1] : numbered![2]), sub: [] });
    }
    gap = false;
    if (bullet || numbered) continue;
    flush();
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) out.push(`<h4>${inline(heading[1])}</h4>`);
    else if (line) out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  table();
  return out.join("");
}

/** The pages an answer actually cites, once each, in the order they first appear. */
export function answerSources(md: string, claims: { claimId: string; tenderId: string; fileId: string; page: number }[]): { tenderId: string; fileId: string; page: number }[] {
  const byId = new Map(claims.map((c) => [c.claimId, c]));
  const seen = new Set<string>();
  const out: { tenderId: string; fileId: string; page: number }[] = [];
  for (const m of md.matchAll(/\[c:([A-Za-z0-9_-]+)\]/g)) {
    const c = byId.get(m[1]);
    if (!c) continue;
    const k = `${c.tenderId}/${c.fileId}/${c.page}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ tenderId: c.tenderId, fileId: c.fileId, page: c.page });
  }
  return out;
}

/** A score means something only when System 1 answered. */
export const hasScore = (s: { answers: unknown[] } | null | undefined) => !!s && s.answers.length > 0;

/** "A, B, A" -> "A, B" (buyer office / org / location often repeat on GeM). */
export const joinUnique = (parts: (string | null | undefined)[]) => {
  const seen = new Set<string>();
  return parts
    .map((p) => (p ?? "").trim())
    .filter((p) => p && !seen.has(p.toLowerCase()) && (seen.add(p.toLowerCase()), true))
    .join(", ");
};

/** GeM titles repeat items and space commas oddly: "Chair (V5),Chair (V5) , Desk" -> "Chair (V5), Desk". */
export const tidyTitle = (s: string) =>
  [...new Set((s ?? "").split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean))].join(", ").replace(/\s{2,}/g, " ");

/** Dollars for model spend: cents normally, finer when it is under a cent, "free" for $0 models. */
export function usd(n: number | null | undefined): string {
  const v = Number(n) || 0;
  if (v === 0) return "$0.00";
  if (v < 0.01) return `$${v.toFixed(4).replace(/0+$/, "")}`;
  return `$${v.toFixed(2)}`;
}

const MODEL_LABELS: Record<string, string> = Object.fromEntries([
  ...MODEL_OPTIONS.map((m) => [m.id, m.label.replace(/ \(.*\)$/, "")]),
  ...DECISION_MODELS.map((m) => [`openrouter/${m.id}`, m.label]),
  ...DECISION_MODELS.map((m) => [`typesafe/${m.id.replace(/^typesafe\//, "")}`, m.label]),
]);

/** A person-readable model name for a provider/model id. */
export function modelLabel(id: string): string {
  if (MODEL_LABELS[id]) return MODEL_LABELS[id];
  // Providers report the bare model name ("claude-sonnet-5-5"); match it to a known provider/model id.
  // Providers also add a release date ("pplx-decider-v1.3-20261112") or drop ":free"; compare without both.
  const bare = id.replace(/-\d{8}$/, "").replace(/:free$/, "");
  const known = Object.keys(MODEL_LABELS).find((k) => k.endsWith(`/${id}`) || k.replace(/:free$/, "").endsWith(`/${bare}`));
  if (known) return MODEL_LABELS[known];
  return id.replace(/^(anthropic|gemini|openrouter|workers-ai|typesafe)\//, "").replace(/^@cf\/[^/]+\//, "");
}

/** A short one-line summary of per-model spend, for tables. */
export function costLine(byModel: ModelCost[] | undefined, max = 2): string {
  if (!byModel?.length) return "";
  const parts = byModel.slice(0, max).map((m) => `${modelLabel(m.model)} ${m.usd === 0 ? "free" : usd(m.usd)}`);
  return byModel.length > max ? `${parts.join(" · ")} · +${byModel.length - max} more` : parts.join(" · ");
}

/**
 * Where "Open on <portal>" goes. It is the portal's own site, never the PDF (that is "Open PDF"). GeM has
 * no web page for an active bid (its bid number links straight to the PDF), and the GePNIC front end cannot
 * open a tender from a link, so the button opens the portal's search and copies the number to paste there.
 */
export function portalLink(l: Tender["listing"]): { href: string; copy: string; note: string; name: string } | null {
  if (l.portal === "gem") {
    const bid = l.refNo || l.portalId;
    return { href: "https://bidplus.gem.gov.in/all-bids", copy: bid, note: `Bid number ${bid} copied. Paste it into GeM's search box.`, name: "GeM" };
  }
  if (l.portal === "upload" || !l.detailUrl) return null;
  const [home, tag] = l.detailUrl.split("#");
  const id = tag ? decodeURIComponent(tag) : l.refNo || l.portalId;
  // India Tenders only pointed to it: the button goes to the buyer's own site
  const name = l.portal === "indiatenders" ? new URL(home).hostname.replace(/^www\./, "") : PORTAL_NAME[l.portal] ?? "the portal";
  if (isSite(l.portal)) return { href: tag ? home : l.detailUrl, copy: id, note: tag ? `Copied “${id.length > 60 ? `${id.slice(0, 57)}…` : id}”. Find it in the list on ${name}.` : `Opened on ${name}`, name };
  return { href: tag ? home : l.detailUrl, copy: id, note: `Tender ID ${id} copied. Search for it on ${name}.`, name };
}

export const DOC_LABEL: Record<string, string> = { bid: "Bid document", atc: "Buyer's terms (ATC)", spec: "Specification", corrigendum: "Corrigendum", boq: "Bill of quantities", nit: "Tender notice", other: "Document" };

export const fileSize = (b: number) => (b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** The in-site PDF viewer for one of a tender's documents, optionally at a page. */
export const docViewUrl = (tenderId: string, fileId: string, page?: number | null) =>
  `/tenders/${encodeURIComponent(tenderId)}/docs/${encodeURIComponent(fileId)}${page ? `?page=${page}` : ""}`;

/** The raw PDF (the browser's own viewer when opened in a tab; `download` saves it instead). */
export const fileUrl = (tenderId: string, fileId: string, opts: { page?: number | null; download?: boolean } = {}) =>
  `/files/${encodeURIComponent(tenderId)}/${encodeURIComponent(fileId)}${opts.download ? "?download=1" : ""}${opts.page ? `#page=${opts.page}` : ""}`;

/** A cited value as a person reads it: dates in IST, rupees in lakh/crore, yes/no, years and days. */
/** A title for a list or a heading. GeM cuts its titles at about 100 letters, often inside a word: end at the last whole one. */
export const titleLine = (s: string) => (s.trim().length >= 98 && !/[.)]$/.test(s.trim()) ? `${tidyTitle(s.trim().replace(/[\s,]+[^\s,]*$/, ""))}…` : tidyTitle(s));
/** Without the "N/a" some portals write for an office they do not name. */
export const buyerLine = (s: string) => s.replace(/(,\s*N\/a)+\s*$/i, "").trim();
/** What a tender is for, in one line: the items as read, without the rows an older reading ran into, or its title. */
export const itemLine = (items: string, title: string) => tidyTitle(items.trim() ? claimValue("itemsSummary", items) : title);

export function claimValue(field: string, value: string): string {
  const v = (value ?? "").trim();
  if (!v) return "–";
  // tenders read before the parser stopped at the next (Hindi) row still carry the rows after the items
  if (field === "itemsSummary") return v.replace(/\s*[\u0900-\u097F][\s\S]*$/, "") || v;
  if (/^(true|false)$/i.test(v)) return /^true$/i.test(v) ? "Yes" : "No";
  if (/At$/.test(field)) {
    const iso = parseIstDatetime(v);
    return iso ? fmtIst(iso) : v;
  }
  if (/Inr$/.test(field) && /^[\d,.]+$/.test(v)) return inr(Number(v.replace(/,/g, ""))) || v;
  if (field === "pastExperienceYears" && /^\d+(\.\d+)?$/.test(v)) return `${v} year${v === "1" ? "" : "s"}`;
  if (field === "deliveryDays" && /^\d+$/.test(v)) return `${v} days`;
  if (field === "totalQuantity" && /^\d+$/.test(v)) return int(Number(v));
  return v;
}

/** "Asha Rao" -> "AR", for an avatar. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";
