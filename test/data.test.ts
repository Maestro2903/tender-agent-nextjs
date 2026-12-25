import { describe, expect, it } from "vitest";
import { mailHtml, mailText } from "../src/agent/mail";
import { calendar, foldLine } from "../src/lib/ics";
import { addDays, addMonths, days } from "../src/lib/month";

describe("calendar files", () => {
  const ics = calendar("Tender desk", [
    { uid: "a", start: "2026-12-29T15:00:00.000Z", title: "Bid closes: desks, benches; and more", text: "one\ntwo", alarms: [24] },
    { uid: "b", start: "2027-01-31", title: "Licence expires" },
    { uid: "c", start: "not a date", title: "left out" },
  ], Date.UTC(2026, 11, 25));
  it("writes times in UTC, whole days as dates, and escapes text", () => {
    expect(ics).toContain("DTSTART:20261229T150000Z\r\nDTEND:20261229T153000Z\r\nSUMMARY:Bid closes: desks\\, benches\\; and more\r\nDESCRIPTION:one\\ntwo\r\n");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270131\r\nDTEND;VALUE=DATE:20270201");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  });
  it("keeps every line within 75 bytes without cutting a letter", () => {
    const line = `SUMMARY:${"स्टील अलमारी ".repeat(12)}`;
    const folded = foldLine(line);
    expect(folded.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect(folded.replaceAll("\r\n ", "")).toBe(line);
  });
});

describe("emails", () => {
  const m = { subject: "2 tenders", sections: [{ title: "Waiting", rows: [{ title: "<script>x</script> & desks", note: "Score 80", href: "https://x.test/a?b=1&c=2" }] }], settingsUrl: "https://x.test/settings" };
  it("never lets a tender's title become markup", () => {
    expect(mailHtml(m)).toContain("&lt;script&gt;x&lt;/script&gt; &amp; desks");
    expect(mailHtml(m)).not.toContain("<script>");
    expect(mailText(m)).toContain("- <script>x</script> & desks");
  });
});

describe("the calendar's days", () => {
  it("fills whole weeks from Monday, across years and leap days", () => {
    const dec = days("2026-12");
    expect([dec[0], dec.at(-1), dec.length]).toEqual(["2026-11-30", "2027-01-03", 35]);
    expect(days("2027-02")).toHaveLength(28); // starts on a Monday and ends on a Sunday
    expect(days("2028-02")).toContain("2028-02-29");
    expect([addMonths("2026-12", 1), addMonths("2026-01", -1), addDays("2026-12-31", 1)]).toEqual(["2027-01", "2025-12", "2027-01-01"]);
  });
});
