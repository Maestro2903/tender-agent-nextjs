/** Calendar files (RFC 5545): one event to add, or a feed a calendar app keeps reading. */
export interface CalEvent {
  uid: string; // the same every time, so a changed deadline moves the event instead of adding another
  start: string; // ISO time, or a date (YYYY-MM-DD) for a whole day
  minutes?: number;
  title: string;
  text?: string;
  url?: string;
  place?: string;
  alarms?: number[]; // hours before
}

const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r\n|\r|\n/g, "\\n");
const utc = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10).replaceAll("-", "");

/** No line over 75 bytes, and no character cut in two. */
export function foldLine(line: string): string {
  const out: string[] = [];
  let now = "", size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > (out.length ? 74 : 75)) {
      out.push(now);
      now = "";
      size = 0;
    }
    now += ch;
    size += n;
  }
  return [...out, now].join("\r\n ");
}

export function calendar(name: string, events: CalEvent[], now = Date.now()): string {
  const body = events.flatMap((e) => {
    const at = Date.parse(e.start), whole = /^\d{4}-\d{2}-\d{2}$/.test(e.start);
    if (!Number.isFinite(at)) return [];
    return [
      "BEGIN:VEVENT",
      `UID:${e.uid}@tender-desk`,
      `DTSTAMP:${utc(now)}`,
      ...(whole ? [`DTSTART;VALUE=DATE:${day(at)}`, `DTEND;VALUE=DATE:${day(at + 86_400_000)}`] : [`DTSTART:${utc(at)}`, `DTEND:${utc(at + (e.minutes ?? 30) * 60_000)}`]),
      `SUMMARY:${esc(e.title)}`,
      ...(e.text ? [`DESCRIPTION:${esc(e.text)}`] : []),
      ...(e.place ? [`LOCATION:${esc(e.place)}`] : []),
      ...(e.url ? [`URL:${e.url}`] : []),
      "TRANSP:TRANSPARENT",
      ...(e.alarms ?? []).flatMap((h) => ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-PT${h}H`, "END:VALARM"]),
      "END:VEVENT",
    ];
  });
  return `${["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Tender desk//Deadlines//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(name)}`, "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H", ...body, "END:VCALENDAR"].map(foldLine).join("\r\n")}\r\n`;
}
