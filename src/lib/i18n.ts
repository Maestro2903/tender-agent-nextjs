/**
 * Hindi and Tamil. English is written in the components; the words people read on screen are looked up in a
 * dictionary by their English text (src/lib/words), so every page is covered without a second copy of it.
 * Whatever is not in the dictionary stays English, and tender text is never touched.
 */
export const LANGS = { en: "English", hi: "हिन्दी", ta: "தமிழ்" } as const;
export type Lang = keyof typeof LANGS;
export const langOf = (v: string | undefined): Lang => (v === "hi" || v === "ta" ? v : "en");
/** `exact`: whole phrases. `parts`: phrases with something in them, "{n} days late". */
export interface Words { exact: Record<string, string>; parts: Record<string, string> }

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** {n} is a number, {d} a time or date, {x} anything; {x} is itself looked up. */
const HOLE: Record<string, string> = { n: "([\\d,.]+)", d: "([\\d,.:/ –-]*(?:[A-Z][a-z]{2,8}[\\d,.:/ –-]*)?(?:IST)?)", x: "(.+?)" };
export function translator(w: Words): (text: string) => string | null {
  const parts = Object.entries(w.parts).map(([en, to]) => {
    const names: string[] = [];
    const re = en.split(/(\{[ndx]\d?\})/).map((p) => (/^\{[ndx]\d?\}$/.test(p) ? (names.push(p), HOLE[p[1]]) : escape(p))).join("");
    return { re: new RegExp(`^${re}$`), to, names };
  });
  const seen = new Map<string, string | null>();
  const find = (t: string, deep: number): string | null => {
    if (Object.hasOwn(w.exact, t)) return w.exact[t];
    for (const p of parts) {
      const m = p.re.exec(t);
      if (m) return p.names.reduce((out, name, i) => out.replace(name, () => (name[1] === "x" && deep ? find(m[i + 1], deep - 1) : null) ?? m[i + 1]), p.to);
    }
    return null;
  };
  return (text) => {
    const t = text.replace(/\s+/g, " ").trim();
    if (!t || !/[A-Za-z]/.test(t) || t.length > 400) return null;
    if (!seen.has(t)) {
      if (seen.size > 5000) seen.clear();
      seen.set(t, find(t, 1));
    }
    const got = seen.get(t);
    return got === null || got === undefined ? null : text.replace(/^(\s*)[\s\S]*?(\s*)$/, (_, a: string, b: string) => a + got + b);
  };
}
