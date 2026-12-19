/**
 * Text normalisation for quote verification.
 *
 * The verifier never rewrites the source: it builds a normalised copy of both the quote and the page
 * text and keeps a map from every normalised character back to its index in the original page, so a
 * match can be reported as char offsets on the real PDF text.
 *
 * Digits are left alone here ("1,25,000" stays "1,25,000"). Indian grouping and lakh/crore scaling
 * are handled by `numericForms`, which the value check uses.
 */

const SOFT_HYPHEN = "\u00ad";

const PUNCTUATION: Record<string, string> = {
  "\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'", "\u02bc": "'", "\u0060": "'", "\u00b4": "'",
  "\u201c": '"', "\u201d": '"', "\u201e": '"', "\u201f": '"',
  "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2015": "-", "\u2011": "-", "\u2212": "-",
};

// Markdown emphasis is presentation, not source text. A table pipe becomes a space.
const EMPHASIS = new Set(["*", "_", "`", "~"]);

const isSpace = (c: string) => /\s/.test(c);

/** Tolerant comparison form plus a normalised-index -> original-index map. */
export function normaliseWithMap(text: string): { norm: string; map: number[] } {
  const tokens: [string, number][] = [];
  const src = text ?? "";
  for (let i = 0; i < src.length; ) {
    const cp = src.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    for (const n of ch.normalize("NFKC")) {
      if (n === SOFT_HYPHEN) continue;
      tokens.push([PUNCTUATION[n] ?? n, i]);
    }
    i += ch.length;
  }

  const out: string[] = [];
  const map: number[] = [];
  let i = 0;
  while (i < tokens.length) {
    let [c, orig] = tokens[i];
    if (EMPHASIS.has(c)) {
      i++;
      continue;
    }
    if (c === "-") {
      // End-of-line hyphenation ("Eligi-\nbility") is one word in the PDF: drop the hyphen and the
      // whitespace run after it when that run contains a newline.
      let look = i + 1;
      let sawNewline = false;
      while (look < tokens.length && isSpace(tokens[look][0])) {
        if (tokens[look][0] === "\n") sawNewline = true;
        look++;
      }
      if (sawNewline) {
        i = look;
        continue;
      }
    }
    if (c === "|") c = " ";
    if (isSpace(c)) {
      if (out.length && out[out.length - 1] !== " ") {
        out.push(" ");
        map.push(orig);
      }
      i++;
      while (i < tokens.length && isSpace(tokens[i][0])) i++;
      continue;
    }
    out.push(c);
    map.push(orig);
    i++;
  }
  if (out.length && out[out.length - 1] === " ") {
    out.pop();
    map.pop();
  }
  return { norm: out.join(""), map };
}

export const normalise = (text: string) => normaliseWithMap(text).norm;

/** Translate a normalised span into offsets in the original text. */
export function mappedSpan(map: number[], start: number, end: number): [number, number] {
  if (start >= end || start >= map.length) return [0, 0];
  return [map[start], map[Math.min(end, map.length) - 1] + 1];
}

/** "1,25,000.50" -> "125000.5", "3.00" -> "3", "007" -> "7" (string math, no float rounding). */
export function decimalForm(raw: string): string {
  let s = raw.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return s;
  let [int, frac = ""] = s.split(".");
  int = int.replace(/^0+(?=\d)/, "");
  frac = frac.replace(/0+$/, "");
  s = frac ? `${int}.${frac}` : int;
  return s;
}

/** Multiply a canonical decimal string by 10^n without floats. */
export function shiftDecimal(canon: string, n: number): string {
  let [int, frac = ""] = canon.split(".");
  if (frac.length <= n) {
    int = int + frac + "0".repeat(n - frac.length);
    frac = "";
  } else {
    int = int + frac.slice(0, n);
    frac = frac.slice(n);
  }
  return decimalForm(frac ? `${int}.${frac}` : int);
}

const NUMBER_RE = /\d[\d,]*(?:\.\d+)?/g;

/**
 * Canonical digit strings in `text`. Indian grouping is removed and "3.00" equals "3". If the word
 * lakh or crore is present, the scaled value is added too, so "1.25 lakh" also covers "125000".
 * Without that word a bare "1.25" never becomes "125000".
 */
export function numericForms(text: string): Set<string> {
  const forms = new Set<string>();
  const t = text ?? "";
  const scales: number[] = [];
  if (/\b(lakh|lakhs|lac|lacs)\b/i.test(t)) scales.push(5);
  if (/\b(crore|crores)\b/i.test(t)) scales.push(7);
  for (const m of t.matchAll(NUMBER_RE)) {
    const canon = decimalForm(m[0]);
    forms.add(canon);
    for (const s of scales) forms.add(shiftDecimal(canon, s));
  }
  return forms;
}
