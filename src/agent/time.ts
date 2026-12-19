/**
 * IST helpers. India has one zone and no daylight saving, so IST is always UTC+05:30
 * and we can do the arithmetic ourselves instead of carrying a timezone database.
 */

export const IST_OFFSET_MIN = 330;
const MS = 60_000;

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export interface IstParts {
  y: number;
  m: number; // 1-12
  d: number;
  h: number;
  mi: number;
  s: number;
  dow: number; // 0 = Sunday
}

export function istParts(date: Date): IstParts {
  const t = new Date(date.getTime() + IST_OFFSET_MIN * MS);
  return {
    y: t.getUTCFullYear(),
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    h: t.getUTCHours(),
    mi: t.getUTCMinutes(),
    s: t.getUTCSeconds(),
    dow: t.getUTCDay(),
  };
}

/** A wall-clock time in IST -> Date. Returns null for impossible dates (31-02-2026). */
export function istWallClock(y: number, m: number, d: number, h = 0, mi = 0, s = 0): Date | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const utc = Date.UTC(y, m - 1, d, h, mi, s) - IST_OFFSET_MIN * MS;
  const date = new Date(utc);
  const p = istParts(date);
  if (p.y !== y || p.m !== m || p.d !== d) return null;
  return date;
}

/** ISO 8601 with the IST offset: 2026-12-24T12:00:00+05:30 */
export function toIstIso(date: Date): string {
  const p = istParts(date);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}+05:30`;
}

export const nowIso = () => toIstIso(new Date());

/** YYYY-MM-DD in IST */
export function istDate(date: Date = new Date()): string {
  const p = istParts(date);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function istHm(date: Date = new Date()): string {
  const p = istParts(date);
  return `${pad(p.h)}:${pad(p.mi)}`;
}

/** "HH:MM" -> minutes after midnight, or null */
export function hmToMinutes(hm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 24 Dec 2026, 12:00 IST */
export function fmtIst(iso: string | null | undefined, opts: { time?: boolean; year?: boolean } = {}): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const p = istParts(date);
  const withYear = opts.year ?? p.y !== istParts(new Date()).y;
  const day = `${p.d} ${MONTHS[p.m - 1]}${withYear ? ` ${p.y}` : ""}`;
  return opts.time === false ? day : `${day}, ${pad(p.h)}:${pad(p.mi)} IST`;
}

/** DD-MM-YYYY HH:MM IST, the format GeM itself prints */
export function fmtIstGem(date: Date): string {
  const p = istParts(date);
  return `${pad(p.d)}-${pad(p.m)}-${p.y} ${pad(p.h)}:${pad(p.mi)} IST`;
}

export const hoursUntil = (iso: string | null | undefined, now = new Date()): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : (t - now.getTime()) / 3_600_000;
};
