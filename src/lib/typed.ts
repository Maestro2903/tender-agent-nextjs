/** What a person types into a number, date or time field, read the way people in India write it. */
import { addDays } from "./month";

// ------------------------------------------------------------------ numbers
const MAX_DIGITS = 13;
/** 7767900.5 as 77,67,900.5, keeping an unfinished "12." as it is. */
export function groupDigits(s: string): string {
  const [int, ...rest] = s.split("."), head = int.slice(0, -3), tail = int.slice(-3);
  return `${head ? `${head.replace(/\B(?=(\d{2})+$)/g, ",")},` : ""}${tail}${rest.length ? `.${rest.join("")}` : ""}`;
}
/** Only the number in it: letters and signs go, one point stays, two places after it. */
export function onlyNumber(raw: string, { whole = false, digits = MAX_DIGITS }: { whole?: boolean; digits?: number } = {}): string {
  const s = raw.replace(/^[^\d.]+\.?(?=\s*\d)/, "").replace(/[^\d.]/g, ""), at = s.indexOf(".");
  const int = (at < 0 ? s : s.slice(0, at)).replace(/^0+(?=\d)/, "").slice(0, digits);
  if (whole || at < 0) return int;
  return `${int || "0"}.${s.slice(at + 1).replace(/\./g, "").slice(0, 2)}`;
}
const TIMES: Record<string, number> = { k: 1e3, l: 1e5, lac: 1e5, lakh: 1e5, lakhs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7 };
/** Pasted text may carry its unit: "₹7.5 lakh", "2 Cr". */
export function pastedNumber(raw: string, o?: { whole?: boolean; digits?: number }): string {
  const m = /([\d,]*\.?\d+)\s*(k|l|lac|lakhs?|cr|crores?)\b/i.exec(raw);
  return onlyNumber(m ? String(Math.round(Number(m[1].replace(/,/g, "")) * TIMES[m[2].toLowerCase()] * 100) / 100) : raw, o);
}

// ------------------------------------------------------------------ dates and times
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEK = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const two = (n: number) => String(n).padStart(2, "0");
const real = (y: number, m: number, d: number): string | null => {
  const day = `${y}-${two(m)}-${two(d)}`, at = new Date(`${day}T00:00:00Z`);
  return y >= 1900 && y <= 2100 && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day) ? day : null;
};
const year = (s: string | undefined, today: string) => (!s ? Number(today.slice(0, 4)) : s.length === 2 ? 2000 + Number(s) : Number(s));

/** "27/8/26", "27 Aug", "2026-08-27", "270826", "tomorrow", "friday" or "+7", as YYYY-MM-DD; null when it is no date. Day before month. */
export function readDay(text: string, today: string): string | null {
  const s = text.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/,/g, " ").replace(/\s+/g, " ");
  if (s === "today") return today;
  if (s === "tomorrow") return addDays(today, 1);
  if (s === "yesterday") return addDays(today, -1);
  let m = /^(?:\+|in )(\d{1,4})(?: days?)?$/.exec(s);
  if (m) return addDays(today, Number(m[1]));
  m = /^(?:next )?(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/.exec(s);
  if (m) return addDays(today, (WEEK.indexOf(m[1]) - new Date(today).getUTCDay() + 7) % 7 || 7);
  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return real(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/. ](\d{1,2})(?:[-/. ](\d{4}|\d{2}))?$/.exec(s) ?? /^(\d{2})(\d{2})(\d{4}|\d{2})$/.exec(s);
  if (m) return real(year(m[3], today), +m[2], +m[1]);
  m = /^(\d{1,2})[-/. ]?([a-z]{3,9})\.?(?:[-/. ]?(\d{4}|\d{2}))?$/.exec(s);
  const back = m ? null : /^([a-z]{3,9})\.? (\d{1,2})(?: (\d{4}|\d{2}))?$/.exec(s);
  const [d, name, y] = m ? [m[1], m[2], m[3]] : back ? [back[2], back[1], back[3]] : [];
  if (!d || !name) return null;
  const k = MONTHS.indexOf(name.slice(0, 3));
  return k < 0 ? null : real(year(y, today), k + 1, +d);
}
export const showDay = (day: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1].replace(/^./, (c) => c.toUpperCase())} ${day.slice(0, 4)}` : day);

/** "9", "930", "9.30 pm", "21:30" or "noon" as HH:MM. */
export function readTime(text: string): string | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, " ").replace(/ ?ist$/, "");
  if (s === "noon") return "12:00";
  const m = /^(\d{1,2})(?:[:. ]?(\d{2}))?(?::\d{2})? ?([ap])?\.?m?\.?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === "p" ? 12 : 0);
  }
  return h < 24 && min < 60 ? `${two(h)}:${two(min)}` : null;
}

export const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
export const todayIst = (): string => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// ------------------------------------------------------------------ IDs and the like
export const TIDY = {
  id: (s: string) => s.toUpperCase().replace(/[^A-Z0-9/-]/g, ""),
  phone: (s: string) => s.replace(/[^\d+()\-,/ ]/g, ""),
  email: (s: string) => s.replace(/\s/g, ""),
  /** 2025-26: the dash comes by itself. */
  fy: (s: string) => { const d = s.replace(/\D/g, "").replace(/^(\d{4})20(\d{2})$/, "$1$2").slice(0, 6); return d.length > 4 ? `${d.slice(0, 4)}-${d.slice(4)}` : d; },
} as const;
export type Tidy = keyof typeof TIDY;
