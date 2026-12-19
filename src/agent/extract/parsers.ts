/**
 * Deterministic parsers for Indian tender dates (IST), INR amounts, booleans and numbers.
 * Numbers and dates are always parsed here in code, never by a model.
 */
import { istWallClock, toIstIso } from "../time";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function to24(h: number, ampm: string | undefined): number {
  if (!ampm) return h;
  const pm = ampm.toLowerCase().startsWith("p");
  if (h === 12) return pm ? 12 : 0;
  return pm ? h + 12 : h;
}

/** Parse a date/time string into an IST ISO string. Day-first, as Indian portals print dates. */
export function parseIstDatetime(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let text = String(raw).trim().replace(/\s+/g, " ");
  if (!text || ["na", "n/a", "null", "none", "-"].includes(text.toLowerCase())) return null;
  text = text.replace(/\b(IST|hrs\.?|hours?)\b/gi, "").replace(/[,;]+/g, " ").replace(/\s+/g, " ").trim();

  // ISO 8601 (an explicit offset or Z is honoured; none means IST wall clock)
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(text);
  if (m) {
    const [, y, mo, d, h = "0", mi = "0", s = "0", tz] = m;
    if (tz) {
      const date = new Date(`${y}-${mo}-${d}T${h.padStart(2, "0")}:${mi}:${s.padStart(2, "0")}${tz === "Z" ? "Z" : tz.length === 5 ? `${tz.slice(0, 3)}:${tz.slice(3)}` : tz}`);
      return Number.isNaN(date.getTime()) ? null : toIstIso(date);
    }
    const date = istWallClock(+y, +mo, +d, +h, +mi, +s);
    return date ? toIstIso(date) : null;
  }

  // 24-12-2026 12:00:00 / 24/12/2026 12:00 PM / 24.12.2026
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?(?: ?([AaPp]\.?[Mm]\.?))?)?$/.exec(text);
  if (m) {
    const [, d, mo, y, h = "0", mi = "0", s = "0", ap] = m;
    const date = istWallClock(+y, +mo, +d, to24(+h, ap), +mi, +s);
    return date ? toIstIso(date) : null;
  }

  // 24-Dec-2026 12:00 PM / 24 Dec 2026 / 24 December 2026 12:00
  m = /^(\d{1,2})[- ]([A-Za-z]{3,9})[- ,]*(\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?(?: ?([AaPp]\.?[Mm]\.?))?)?$/.exec(text);
  if (m) {
    const [, d, mon, y, h = "0", mi = "0", s = "0", ap] = m;
    const mo = MONTHS[mon.slice(0, 4).toLowerCase()] ?? MONTHS[mon.slice(0, 3).toLowerCase()];
    if (!mo) return null;
    const date = istWallClock(+y, mo, +d, to24(+h, ap), +mi, +s);
    return date ? toIstIso(date) : null;
  }

  // Dec 24, 2026 12:00
  m = /^([A-Za-z]{3,9}) (\d{1,2}) (\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?(?: ?([AaPp]\.?[Mm]\.?))?)?$/.exec(text);
  if (m) {
    const [, mon, d, y, h = "0", mi = "0", s = "0", ap] = m;
    const mo = MONTHS[mon.slice(0, 3).toLowerCase()];
    if (!mo) return null;
    const date = istWallClock(+y, mo, +d, to24(+h, ap), +mi, +s);
    return date ? toIstIso(date) : null;
  }
  return null;
}

const AMOUNT_RE = /(?:rs\.?|inr|₹)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(crores?|cr\.?|lakhs?|lacs?|thousands?|k)?/i;

/** Parse an Indian currency string (commas, Rs./INR/₹, lakh, crore) into rupees. */
export function parseInrAmount(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim().replace(/\s+/g, " ");
  if (!text || text.includes("%")) return null;
  if (["nil", "none", "na", "n/a", "exempt", "not applicable", "null", "-"].includes(text.toLowerCase())) return null;
  const cleaned = text.replace(/\(\s*s\s*\)/gi, "").trim(); // GeM tables: "96 Lakh (s)"
  const m = AMOUNT_RE.exec(cleaned);
  if (!m) return null;
  let val = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(val)) return null;
  const unit = (m[2] ?? "").toLowerCase().replace(/\.$/, "");
  if (["crore", "crores", "cr"].includes(unit)) val *= 10_000_000;
  else if (["lakh", "lakhs", "lac", "lacs"].includes(unit)) val *= 100_000;
  else if (["thousand", "thousands", "k"].includes(unit)) val *= 1_000;
  return Math.round(val * 100) / 100;
}

const TRUE_WORDS = new Set(["yes", "y", "true", "required", "exempt", "exempted", "applicable", "allowed", "enabled"]);
const FALSE_WORDS = new Set(["no", "n", "false", "not required", "not applicable", "not exempt", "nil", "disabled"]);

/** Parse a yes/no answer conservatively; anything unclear is null. */
export function parseBool(raw: string | boolean | null | undefined): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (raw === null || raw === undefined) return null;
  const low = String(raw).trim().toLowerCase().replace(/\s+/g, " ");
  if (!low || ["na", "n/a", "null", "none", "unknown", "-"].includes(low)) return null;
  if (TRUE_WORDS.has(low) || /^yes[\s|]/.test(low)) return true;
  if (FALSE_WORDS.has(low) || /^no[\s|]/.test(low)) return false;
  return null;
}

export function parseNumber(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || typeof raw === "boolean") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const m = /-?\d+(?:\.\d+)?/.exec(String(raw).replace(/,/g, ""));
  return m ? Number(m[0]) : null;
}

export function parseIntLoose(raw: string | number | null | undefined): number | null {
  const v = parseNumber(raw);
  return v === null ? null : Math.round(v);
}

/** Format a number for Claim.value without a spurious ".0". */
export function formatNumericClaimValue(val: number): string {
  if (Number.isInteger(val)) return String(val);
  return val.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
}
