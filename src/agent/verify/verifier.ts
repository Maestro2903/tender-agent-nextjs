/**
 * Deterministic, code-only quote verifier.
 *
 * Matching is layered:
 *   1. exact substring on the claimed page (and across the break into the next page);
 *   2. normalised substring on the same candidates, offsets mapped back to the original text;
 *   3. exact / normalised on the other pages of the same file -> MOVED (page corrected);
 *   4. bounded fuzzy match (at most len(quote)/3 edits) on the claimed page and its neighbours -> FUZZY,
 *      never VERIFIED;
 *   5. otherwise NOT_FOUND.
 * A numeric claim value is then checked against the matched source span, so a fuzzy edit can never
 * silently rewrite a figure. The input claim is never mutated.
 */
import type { Claim, PageText, VerifyStatus } from "../types";
import { mappedSpan, normalise, normaliseWithMap, numericForms } from "./normalise";

export const MIN_QUOTE_CHARS = 8;
const FUZZY_MAX_QUOTE = 600;
const FUZZY_MAX_TEXT = 80_000;

interface Candidate {
  page: number;
  text: string;
  claimed: boolean;
  near: boolean; // claimed page or a direct neighbour (fuzzy search is limited to these)
  boundary: number | null; // index of the inserted page break, if any
}

interface Match {
  status: VerifyStatus;
  page: number;
  start: number;
  end: number;
  source: string;
}

function pageIndex(pages: PageText[], n: number): number | null {
  const i = pages.findIndex((p) => p.number === n);
  if (i >= 0) return i;
  return n >= 1 && n <= pages.length ? n - 1 : null;
}

function candidates(pages: PageText[], claimed: number): Candidate[] {
  const out: Candidate[] = [];
  const ci = pageIndex(pages, claimed);
  const push = (i: number, isClaimed: boolean) => {
    const p = pages[i];
    const near = ci !== null && Math.abs(i - ci) <= 1;
    out.push({ page: p.number, text: p.text, claimed: isClaimed, near, boundary: null });
    if (i + 1 < pages.length) {
      out.push({
        page: p.number,
        text: `${p.text}\n${pages[i + 1].text}`,
        claimed: isClaimed,
        near,
        boundary: p.text.length,
      });
    }
  };
  if (ci !== null) push(ci, true);
  pages.forEach((_, i) => {
    if (i !== ci) push(i, false);
  });
  return out;
}

/** A concatenated candidate only counts when the quote really spans the page break. */
const crosses = (c: Candidate, [s, e]: [number, number]) => c.boundary === null || (s < c.boundary && c.boundary < e);

function exact(text: string, quote: string): [number, number] | null {
  const s = text.indexOf(quote);
  return s < 0 ? null : [s, s + quote.length];
}

function normalised(text: string, nq: string): { span: [number, number]; source: string } | null {
  const { norm, map } = normaliseWithMap(text);
  const s = norm.indexOf(nq);
  if (s < 0) return null;
  return { span: mappedSpan(map, s, s + nq.length), source: norm.slice(s, s + nq.length) };
}

/**
 * Semi-global edit distance (Sellers): the best-matching substring of `text` for `pattern`.
 * O(len(text) * len(pattern)) time, O(len(pattern)) memory; tracks the start of the best alignment.
 */
export function bestSubstring(pattern: string, text: string): { dist: number; start: number; end: number } | null {
  const m = pattern.length;
  if (!m || !text.length) return null;
  let prev = new Array<number>(m + 1);
  let prevStart = new Array<number>(m + 1);
  let cur = new Array<number>(m + 1);
  let curStart = new Array<number>(m + 1);
  for (let i = 0; i <= m; i++) {
    prev[i] = i;
    prevStart[i] = 0;
  }
  let best = { dist: prev[m], start: 0, end: 0 };
  for (let j = 1; j <= text.length; j++) {
    cur[0] = 0;
    curStart[0] = j; // a match may begin anywhere in the text
    const tc = text.charCodeAt(j - 1);
    for (let i = 1; i <= m; i++) {
      const cost = pattern.charCodeAt(i - 1) === tc ? 0 : 1;
      let v = prev[i - 1] + cost;
      let st = prevStart[i - 1];
      if (prev[i] + 1 < v) {
        v = prev[i] + 1;
        st = prevStart[i];
      }
      if (cur[i - 1] + 1 < v) {
        v = cur[i - 1] + 1;
        st = curStart[i - 1];
      }
      cur[i] = v;
      curStart[i] = st;
    }
    if (cur[m] < best.dist) best = { dist: cur[m], start: curStart[m], end: j };
    [prev, cur] = [cur, prev];
    [prevStart, curStart] = [curStart, prevStart];
  }
  return best.end > best.start ? best : null;
}

function fuzzy(text: string, nq: string): { span: [number, number]; source: string } | null {
  const maxEdits = Math.floor(nq.length / 3);
  if (maxEdits < 1 || nq.length > FUZZY_MAX_QUOTE) return null;
  const { norm, map } = normaliseWithMap(text);
  if (norm.length > FUZZY_MAX_TEXT) return null;
  const hit = bestSubstring(nq, norm);
  if (!hit || hit.dist > maxEdits) return null;
  return { span: mappedSpan(map, hit.start, hit.end), source: norm.slice(hit.start, hit.end) };
}

/** Every digit string in the claim value must occur in the matched source. */
function valueMatches(value: string, source: string): boolean {
  const wanted = numericForms(value);
  if (!wanted.size) return true;
  const have = numericForms(source);
  for (const w of wanted) if (!have.has(w)) return false;
  return true;
}

/** Every number of the span, and nine in ten of its words, stand in the other reading. */
function alsoIn(source: string, other: string): boolean {
  if (!valueMatches(source, other)) return false;
  const words = (s: string) => normalise(s).toLowerCase().match(/[\p{L}\p{M}]{3,}/gu) ?? [];
  const seen = new Set(words(other));
  const mine = words(source);
  return !mine.length || mine.filter((w) => seen.has(w)).length / mine.length >= 0.9;
}

export function verifyClaim(claim: Claim, pages: Record<string, PageText[]>): Claim {
  const result: Claim = { ...claim, charStart: null, charEnd: null };
  const quote = claim.quote ?? "";
  const nq = normalise(quote);
  if (nq.length < MIN_QUOTE_CHARS) return { ...result, status: "not_found" };
  const filePages = pages[claim.fileId] ?? [];
  if (!filePages.length) return { ...result, status: "not_found" };

  const cands = candidates(filePages, claim.page);
  let found: Match | null = null;
  for (const c of cands) {
    const span = exact(c.text, quote);
    if (span && crosses(c, span)) {
      found = {
        status: c.claimed ? "verified" : "moved",
        page: c.page,
        start: span[0],
        end: span[1],
        source: normalise(c.text.slice(span[0], span[1])),
      };
      break;
    }
    const n = normalised(c.text, nq);
    if (n && crosses(c, n.span)) {
      found = { status: c.claimed ? "verified" : "moved", page: c.page, start: n.span[0], end: n.span[1], source: n.source };
      break;
    }
  }
  if (!found) {
    // Fuzzy is the last resort and never becomes VERIFIED/MOVED; limited to the claimed page and its
    // neighbours so a bad quote costs bounded CPU.
    for (const c of cands.filter((x) => x.near)) {
      const f = fuzzy(c.text, nq);
      if (f && crosses(c, f.span)) {
        found = { status: "fuzzy", page: c.page, start: f.span[0], end: f.span[1], source: f.source };
        break;
      }
    }
  }
  if (!found) return { ...result, status: "not_found" };

  // A scan is read by a model, so its text alone proves nothing: the second reader must have seen it too.
  // A quote that runs over the page break is checked against both pages.
  const from = filePages.findIndex((p) => p.number === found.page);
  const here = filePages.slice(from, from + (found.end > filePages[from].text.length ? 2 : 1));
  const scan = here.some((p) => p.ocr) ? { second: here.map((p) => p.ocr?.second ?? p.text).join("\n") } : null;
  if (scan && (found.status === "verified" || found.status === "moved") && !alsoIn(found.source, scan.second)) found.status = "fuzzy";

  const value = claim.value ?? "";
  // The number must be in both the model's quote and the source span we aligned to.
  const ok = valueMatches(value, quote) && valueMatches(value, found.source);
  return {
    ...result,
    page: found.page,
    charStart: found.start,
    charEnd: found.end,
    status: ok ? found.status : "value_mismatch",
  };
}

export const verifyClaims = (claims: Claim[], pages: Record<string, PageText[]>) => claims.map((c) => verifyClaim(c, pages));

export function coverage(claims: Claim[]): number {
  if (!claims.length) return 0;
  return claims.filter((c) => c.status === "verified" || c.status === "moved").length / claims.length;
}
