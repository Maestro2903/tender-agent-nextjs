/** Days as YYYY-MM-DD, counted without a clock or a time zone. */
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const monthOf = (day: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) ? day.slice(0, 7) : iso(Date.now()).slice(0, 7));
export const addDays = (day: string, n: number): string => iso(Date.parse(day) + n * DAY);
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return iso(Date.UTC(y, m - 1 + n, 1)).slice(0, 7);
}
/** The whole weeks, Monday to Sunday, that a month touches. */
export function days(month: string): string[] {
  const first = Date.parse(`${month}-01`), last = Date.parse(`${addMonths(month, 1)}-01`) - DAY;
  const from = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY, to = last + ((7 - new Date(last).getUTCDay()) % 7) * DAY;
  return Array.from({ length: Math.round((to - from) / DAY) + 1 }, (_, i) => iso(from + i * DAY));
}
export const longDay = (day: string, year = false): string => new Date(day).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
export const monthName = (month: string): string => new Date(`${month}-01`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
