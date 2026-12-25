import { describe, expect, it } from "vitest";
import { checkBrief } from "../src/agent/extract/brief";
import { agreement } from "../src/agent/read/ocr";
import type { Claim, Figure, PageText, ReadResult } from "../src/agent/types";
import { verifyClaim } from "../src/agent/verify/verifier";

const scan = (text: string, second: string): PageText => ({ number: 1, text, noTextLayer: true, looked: true, ocr: { second, agree: 1 } });
const claim = (quote: string, value = ""): Claim => ({ claimId: "a", tenderId: "t", field: "f", value, text: "", quote, fileId: "atc-1", page: 1, charStart: null, charEnd: null, status: "not_found", source: "extractor", model: "m" });

describe("a value read from a scan", () => {
  const first = "Overall size of almirah shall be 1120mm long and 440mm wide";
  it("is verified only when the second reader saw the same numbers", () => {
    expect(verifyClaim(claim(first, "1120"), { "atc-1": [scan(first, "OVERALL size of almirah shall be 1120mm long and 440 mm wide")] }).status).toBe("verified");
    expect(verifyClaim(claim(first, "1120"), { "atc-1": [scan(first, first.replace("1120", "1170"))] }).status).toBe("fuzzy");
    expect(verifyClaim(claim(first, "1120"), { "atc-1": [scan(first, "")] }).status).toBe("fuzzy");
  });
  it("needs no second reader when the PDF has its own text", () => {
    expect(verifyClaim(claim(first, "1120"), { "atc-1": [{ number: 1, text: first }] }).status).toBe("verified");
  });
  it("measures how far two readings agree", () => {
    expect(agreement(first, first)).toBe(1);
    expect(agreement(first, first.replace("1120", "9999"))).toBeLessThan(0.9);
    expect(agreement("", first)).toBe(0); // a page one reader gave back empty
    expect(agreement(first, `${first}. Three hundred more chairs, 344 nos, on the next line`)).toBeLessThan(0.7);
  });
});

describe("the list of items and terms", () => {
  const text = "Table size 900mm x 600mm x 760mm in teak. Payment within 30 days of delivery and acceptance.";
  const reads = [{ tenderId: "t", fileId: "spec-1", sha256: "", pages: [{ number: 1, text }], chunks: [], headerFields: {}, links: [], warnings: [] }] satisfies ReadResult[];
  const figure = { id: "spec-1-p1-1", fileId: "spec-1", page: 1, turn: 0, kind: "drawing", title: "", drawingNo: "", box: [0, 0, 1, 1] } satisfies Figure;
  const at = { file: "spec-1", page: 1 };
  const run = (item: object, terms: object[] = []) => checkBrief("t", { items: [{ name: "Table", orders: [], pages: [], unit: "nos", width_mm: 900, depth_mm: 600, height_mm: 750, figures: ["spec-1-p1-1", "made-up"], specs: [{ label: "Size", value: "900 x 600 x 760 mm", quote: "Table size 900mm x 600mm x 760mm", ...at }], ...item }], terms } as never, reads, [figure], "m");
  it("keeps a size only when its number stands in a checked quote", () => {
    const i = run({}).items[0];
    expect([i.width, i.depth, i.height, i.figures]).toEqual([900, 600, null, ["spec-1-p1-1"]]);
  });
  it("takes the length as our width when a schedule says long and wide", () => {
    const r = [{ ...reads[0], pages: [{ number: 1, text: "Overall size shall be 840mm Long,310mm wide and 1675mm high in steel." }] }];
    const i = checkBrief("t", { items: [{ name: "Book case", orders: [], pages: [], unit: "", width_mm: 310, depth_mm: null, height_mm: 1675, figures: [], specs: [{ label: "Size", value: "840 x 310 x 1675", quote: "840mm Long,310mm wide and 1675mm high", ...at }] }], terms: [] } as never, r, [], "m").items[0];
    expect([i.width, i.depth, i.height]).toEqual([840, 310, 1675]);
  });
  it("adds up quantities itself, and marks a count its row does not hold", () => {
    const rows = [{ number: 1, text: "15 | FD-1038 | Racks Six Tier Steel | Each | 10\n16 | FD-1042 | Board Notice | Each | 1\n4 | FD-1038 | Racks Six Tier Steel | Each | 5" }];
    const r = [{ ...reads[0], pages: rows }];
    const make = (orders: object[], printed: number | null = null) => checkBrief("t", { items: [{ name: "Rack", orders: orders.map((q) => ({ ...q, ...at })), pages: [], unit: "", width_mm: null, depth_mm: null, height_mm: null, figures: [], specs: [] }], terms: [] } as never, r, [], "m", printed);
    const good = make([{ count: 10, row_start: "15 | FD-1038 | Racks Six", row_end: "Six Tier Steel | Each | 10" }, { count: 5, row_start: "4 | FD-1038 | Racks Six Tier Steel | Each | 5", row_end: "4 | FD-1038 | Racks Six Tier Steel | Each | 5" }], 15);
    expect([good.items[0].quantity, good.items[0].counts.map((q) => q.ok), good.total]).toEqual([15, [true, true], { added: 15, printed: 15 }]);
    // the count of the row below, which is on the page but not in this row
    expect(make([{ count: 1, row_start: "15 | FD-1038 | Racks Six", row_end: "FD-1042 | Board Notice | Each | 1" }]).items[0].counts[0].ok).toBe(false);
    expect(make([{ count: 1, row_start: "15 | FD-1038 | Racks Six", row_end: "Six Tier Steel | Each | 10" }]).items[0].counts[0].ok).toBe(false);
  });
  it("drops what is not on the page, and marks a number its quote does not hold", () => {
    const b = run({}, [
      { topic: "payment", summary: "Paid in 45 days.", quote: "Payment within 30 days of delivery", ...at },
      { topic: "payment", summary: "Paid in 30 days.", quote: "Payment within 30 days of delivery", ...at },
      { topic: "inspection", summary: "Accepted within 10 days.", quote: "30 days of delivery and acceptance", ...at },
      { topic: "penalty", summary: "2% a week.", quote: "Liquidated damages at 2% a week of delay", ...at },
    ]);
    expect(b.terms.map((t) => [t.summary, t.ok])).toEqual([["Paid in 30 days.", true], ["Accepted within 10 days.", false]]);
  });
});
