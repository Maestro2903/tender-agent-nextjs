import { describe, expect, it } from "vitest";
import { groupDigits, onlyNumber, pastedNumber, readDay, readTime, showDay, TIDY } from "../src/lib/typed";

describe("typed numbers", () => {
  it("keep the number and drop the rest", () => {
    expect(["7,76,790 eghwreh", "abc", "-500", "1.2.3", "12.", ".5", "007", "1.999", "4e5", "Rs. 500"].map((s) => onlyNumber(s))).toEqual(["776790", "", "500", "1.23", "12.", "0.5", "7", "1.99", "45", "500"]);
    expect([onlyNumber("12.5", { whole: true }), onlyNumber("20265", { digits: 4 })]).toEqual(["12", "2026"]);
  });
  it("are grouped the Indian way", () => {
    expect(["", "7", "790", "6790", "776790", "12345678.5", "12."].map(groupDigits)).toEqual(["", "7", "790", "6,790", "7,76,790", "1,23,45,678.5", "12."]);
  });
  it("may be pasted with a unit", () => {
    expect(["₹7.5 lakh", "2 Cr", "1,20,000", "₹ 7,76,790.50/-", "3L", "12 kg"].map((s) => pastedNumber(s))).toEqual(["750000", "20000000", "120000", "776790.50", "300000", "12"]);
  });
});

describe("typed dates", () => {
  const today = "2026-12-26"; // a Saturday
  it("are read day first, with or without a year", () => {
    expect(["27/8/26", "27-08-2026", "27 Aug 2026", "27aug", "aug 27, 2026", "27th August 2026", "2026-08-27", "270826", "27082026"].map((s) => readDay(s, today))).toEqual(Array(9).fill("2026-08-27"));
    expect(["today", "Tomorrow", "+7", "in 3 days", "friday", "saturday"].map((s) => readDay(s, today))).toEqual(["2026-12-26", "2026-12-27", "2027-01-02", "2026-12-29", "2027-01-01", "2027-01-02"]);
    expect(["31/2/2026", "13/13/2026", "hello", "", "27 xyz 2026", "5"].map((s) => readDay(s, today))).toEqual(Array(6).fill(null));
    expect(showDay("2026-08-07")).toBe("7 Aug 2026");
    expect(readDay(showDay("2026-08-07"), today)).toBe("2026-08-07");
  });
  it("times too", () => {
    expect(["9", "930", "9:30 pm", "21.30", "12 am", "12pm", "noon", "10:30 IST"].map(readTime)).toEqual(["09:00", "09:30", "21:30", "21:30", "00:00", "12:00", "12:00", "10:30"]);
    expect(["25:00", "9:75", "13 pm", "soon", ""].map(readTime)).toEqual(Array(5).fill(null));
  });
});

it("IDs, phone numbers and years are tidied as they are typed", () => {
  expect([TIDY.id("33 abcde1234f1z5"), TIDY.phone("+91 98abc765"), TIDY.fy("2025"), TIDY.fy("20252"), TIDY.fy("2025-26"), TIDY.fy("2025-2026"), TIDY.email("a @b.in ")]).toEqual(["33ABCDE1234F1Z5", "+91 98765", "2025", "2025-2", "2025-26", "2025-26", "a@b.in"]);
});
