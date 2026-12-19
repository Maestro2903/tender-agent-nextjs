import { describe, expect, it } from "vitest";
import type { Claim, PageText } from "../src/agent/types";
import { bestSubstring, coverage, verifyClaim } from "../src/agent/verify/verifier";
import { decimalForm, normalise, numericForms, shiftDecimal } from "../src/agent/verify/normalise";

const pages: Record<string, PageText[]> = {
  bid: [
    { number: 1, text: "Bid Details\nBid End Date/Time 24-12-2026 12:00:00\nBid Opening\nDate/Time 25-12-2026 12:00:00" },
    { number: 2, text: "Minimum Average Annual Turnover of the bidder (For the last 3 Financial Years) 96 Lakh (s)\nEMD Amount 193000" },
    { number: 3, text: "The supplier shall deliver within 45 days to Safdarjung Hospital, New Delhi. Eligi-\nbility criteria apply." },
  ],
};

function claim(quote: string, page: number, value = ""): Claim {
  return {
    claimId: "c1", tenderId: "gem-1", field: "x", value, text: "", quote, fileId: "bid", page,
    charStart: null, charEnd: null, status: "unchecked", source: "extractor", model: "test",
  };
}

describe("quote verifier", () => {
  it("accepts an exact quote on the claimed page and records offsets", () => {
    const r = verifyClaim(claim("EMD Amount 193000", 2, "193000"), pages);
    expect(r.status).toBe("verified");
    expect(pages.bid[1].text.slice(r.charStart!, r.charEnd!)).toBe("EMD Amount 193000");
  });

  it("accepts a quote with different whitespace, curly quotes and dashes", () => {
    expect(verifyClaim(claim("Bid  End Date/Time\n24–12–2026 12:00:00", 1), pages).status).toBe("verified");
    expect(verifyClaim(claim("Bid   End Date/Time 24-12-2026 12:00:00", 1), pages).status).toBe("verified");
  });

  it("joins end-of-line hyphenation", () => {
    expect(verifyClaim(claim("Eligibility criteria apply", 3), pages).status).toBe("verified");
  });

  it("corrects the page when the quote lives elsewhere (moved)", () => {
    const r = verifyClaim(claim("EMD Amount 193000", 1, "193000"), pages);
    expect(r.status).toBe("moved");
    expect(r.page).toBe(2);
  });

  it("matches a quote that crosses a page break", () => {
    const r = verifyClaim(claim("Date/Time 25-12-2026 12:00:00 Minimum Average Annual Turnover", 1), pages);
    expect(["verified", "fuzzy"]).toContain(r.status);
  });

  it("rejects a one-digit mutation of a number", () => {
    const r = verifyClaim(claim("EMD Amount 193001", 2, "193001"), pages);
    expect(r.status).not.toBe("verified");
    expect(r.status).not.toBe("moved");
  });

  it("rejects a value that is not in the quote even when the quote is real", () => {
    expect(verifyClaim(claim("EMD Amount 193000", 2, "250000"), pages).status).toBe("value_mismatch");
  });

  it("covers lakh scaling in the value check", () => {
    expect(verifyClaim(claim("Financial Years) 96 Lakh (s)", 2, "9600000"), pages).status).toBe("verified");
  });

  it("rejects an invented sentence and a too-short quote", () => {
    expect(verifyClaim(claim("The buyer requires ISI marked fowler beds only", 1), pages).status).toBe("not_found");
    expect(verifyClaim(claim("EMD", 2), pages).status).toBe("not_found");
  });

  it("computes coverage over verified and moved claims", () => {
    const a = verifyClaim(claim("EMD Amount 193000", 2), pages);
    const b = verifyClaim(claim("made up text that is nowhere", 2), pages);
    expect(coverage([a, b])).toBe(0.5);
  });
});

describe("normalisation helpers", () => {
  it("normalises without touching digits", () => {
    expect(normalise("“Rs. 1,25,000” — **bold** |cell|")).toBe('"Rs. 1,25,000" - bold cell');
  });
  it("canonicalises numbers with string math", () => {
    expect(decimalForm("1,25,000.50")).toBe("125000.5");
    expect(decimalForm("3.00")).toBe("3");
    expect(shiftDecimal("1.25", 5)).toBe("125000");
    expect([...numericForms("1.25 lakh")]).toContain("125000");
    expect([...numericForms("1.25")]).not.toContain("125000");
  });
  it("finds the best approximate substring", () => {
    const hit = bestSubstring("turnover of 96 lakh", "minimum average annual turnover of 96 lakhs for three years")!;
    expect(hit.dist).toBeLessThanOrEqual(1);
  });
});
