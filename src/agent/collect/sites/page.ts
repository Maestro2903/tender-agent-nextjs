/** Small tools for reading a buyer's own web page: its table rows, links, dates and form values. */
import { createHash } from "node:crypto";
import { parseIstDatetime } from "../../extract/parsers";

const NAMED: Record<string, string> = { nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", amp: "&" };
export const decode = (s: string) => s.replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]+));/gi, (all, d?: string, x?: string, n?: string) => {
  if (n) return NAMED[n.toLowerCase()] ?? all;
  const code = d ? Number(d) : parseInt(x!, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
});

/** What a visitor sees: a cell the site commented out is not on the page. */
export const visible = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "");
export const words = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Rows of every table on the page, as the HTML of their cells. */
export const rows = (html: string): string[][] =>
  [...visible(html).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1])).filter((c) => c.length > 1);

export interface Link { href: string; text: string }
export const links = (html: string): Link[] =>
  [...html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: decode(m[1] ?? m[2]).trim(), text: words(m[3]) }));
export const isFile = (href: string) => /\.(pdf|zip|docx?|xlsx?|rar)(?=$|[/?#])/i.test(href);

/** The value of a hidden form field. */
export function field(html: string, name: string): string {
  const tag = [...html.matchAll(/<input\b[^>]*>/gi)].map((m) => m[0]).find((t) => new RegExp(`\\bname\\s*=\\s*["']${name.replace(/[$.*+?^{}()|[\]\\]/g, "\\$&")}["']`).test(t));
  return decode(/\bvalue\s*=\s*"([^"]*)"/i.exec(tag ?? "")?.[1] ?? "");
}

/** A closing time. A site that gives only the day leaves the tender open until that day ends. */
export function closing(raw: string | null | undefined): string | null {
  const at = parseIstDatetime(raw);
  return at && !/\d:\d\d/.test(raw!) ? at.replace(/T\d\d:\d\d:\d\d/, "T23:59:00") : at;
}

/** A steady id for a tender whose site gives it none. */
export const idOf = (...parts: string[]) => createHash("sha256").update(parts.join("|").toLowerCase().replace(/\s+/g, " ")).digest("hex").slice(0, 16);

export const GEM_NUMBER = /GEM\/\d{4}\/[BR]\/\d+/i;

/** The file's name in an address, in words: "/a/Tender%20Doc.pdf/61cb-…" gives "Tender Doc.pdf". */
export function fileName(url: string): string {
  const parts = new URL(url).pathname.split("/").filter(Boolean), last = parts.findLast((p) => /\.[a-z]{3,4}$/i.test(p)) ?? parts.at(-1) ?? "document";
  try { return decodeURIComponent(last).replace(/\+/g, " "); } catch { return last; }
}
