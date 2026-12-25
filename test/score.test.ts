import { describe, expect, it } from "vitest";
import { parseBool, parseInrAmount, parseIstDatetime } from "../src/agent/extract/parsers";
import { getKb } from "../src/agent/kb";
import { evaluateGates } from "../src/agent/score/gates";
import { RUBRIC } from "../src/agent/score/rubric";
import { scoreTender, seededRandom } from "../src/agent/score/scorer";
import { DEFAULT_SETTINGS } from "../src/agent/settings";
import { fmtIst, toIstIso } from "../src/agent/time";
import type { Answer, Claim, TenderFields } from "../src/agent/types";
import { emptyFields } from "../src/agent/types";

describe("parsers", () => {
  it("parses Indian dates as IST", () => {
    expect(parseIstDatetime("24-12-2026 12:00:00")).toBe("2026-12-24T12:00:00+05:30");
    expect(parseIstDatetime("24/12/2026 02:30 PM")).toBe("2026-12-24T14:30:00+05:30");
    expect(parseIstDatetime("24-Dec-2026 10:00 IST")).toBe("2026-12-24T10:00:00+05:30");
    expect(parseIstDatetime("2026-12-24T06:30:00Z")).toBe("2026-12-24T12:00:00+05:30");
    expect(parseIstDatetime("31-02-2026")).toBeNull();
    expect(parseIstDatetime("NA")).toBeNull();
  });
  it("parses rupee amounts with lakh and crore", () => {
    expect(parseInrAmount("96 Lakh (s)")).toBe(9_600_000);
    expect(parseInrAmount("Rs. 1,93,000")).toBe(193_000);
    expect(parseInrAmount("₹1.5 Cr")).toBe(15_000_000);
    expect(parseInrAmount("2%")).toBeNull();
    expect(parseInrAmount("Exempt")).toBeNull();
  });
  it("parses yes/no conservatively", () => {
    expect(parseBool("Yes | Complete")).toBe(true);
    expect(parseBool("No")).toBe(false);
    expect(parseBool("maybe")).toBeNull();
  });
  it("formats IST", () => {
    expect(fmtIst("2026-12-24T12:00:00+05:30", { year: true })).toBe("24 Dec 2026, 12:00 IST");
    expect(toIstIso(new Date("2026-12-24T06:30:00Z"))).toBe("2026-12-24T12:00:00+05:30");
  });
});

const kb = getKb();
const now = new Date("2026-12-10T10:00:00+05:30");

function verified(field: string, value: string, quote: string): Claim {
  return { claimId: `c-${field}`, tenderId: "t", field, value, text: "", quote, fileId: "bid", page: 1, charStart: 0, charEnd: 1, status: "verified", source: "header_regex", model: "" };
}

function fieldsWith(patch: Partial<TenderFields>, claims: Claim[]): TenderFields {
  const f = { ...emptyFields(), ...patch };
  for (const c of claims) f.claimIds[c.field] = c.claimId;
  return f;
}

describe("gates", () => {
  it("passes turnover we meet, fails turnover we do not", () => {
    const c = [verified("minTurnoverInr", "9600000", "96 Lakh")];
    const pass = evaluateGates(fieldsWith({ minTurnoverInr: 9_600_000 }, c), c, kb.client, now);
    expect(pass.find((g) => g.gateId === "turnover")!.status).toBe("pass");
    const c2 = [verified("minTurnoverInr", "401800000", "4018 Lakh")];
    const fail = evaluateGates(fieldsWith({ minTurnoverInr: 401_800_000 }, c2), c2, kb.client, now);
    expect(fail.find((g) => g.gateId === "turnover")!.status).toBe("fail");
  });
  it("treats an unverified field as unknown, never fail", () => {
    const c = [{ ...verified("minTurnoverInr", "401800000", "x"), status: "not_found" as const }];
    const g = evaluateGates(fieldsWith({ minTurnoverInr: 401_800_000 }, c), c, kb.client, now);
    expect(g.find((x) => x.gateId === "turnover")!.status).toBe("unknown");
  });
  it("uses the MSE exemption only with a verified relaxation and a Udyam registration", () => {
    const c = [verified("minTurnoverInr", "401800000", "4018 Lakh"), verified("mseRelaxation", "true", "MSE Relaxation Yes")];
    const g = evaluateGates(fieldsWith({ minTurnoverInr: 401_800_000, mseRelaxation: true }, c), c, kb.client, now);
    expect(g.find((x) => x.gateId === "turnover")!.status).toBe("pass_exempt");
  });
  it("fails a past deadline, maps cities to states, and sends far-away delivery to a person", () => {
    const c = [verified("bidEndAt", "01-12-2026", "Bid End 01-12-2026"), verified("deliveryLocation", "Mumbai", "Mumbai")];
    const g = evaluateGates(fieldsWith({ bidEndAt: "2026-12-01T12:00:00+05:30", deliveryLocation: "Mumbai" }, c), c, kb.client, now);
    expect(g.find((x) => x.gateId === "bid_end_in_future")!.status).toBe("fail");
    expect(g.find((x) => x.gateId === "location")!.status).toBe("pass");
    const c2 = [verified("deliveryLocation", "Kolkata", "Kolkata")];
    const g2 = evaluateGates(fieldsWith({ deliveryLocation: "Kolkata" }, c2), c2, kb.client, now);
    expect(g2.find((x) => x.gateId === "location")!.status).toBe("unknown");
    expect(g2.find((x) => x.gateId === "location")!.ours).toMatch(/^Outside/);
  });
});

function answers(p: number, level: number): Record<string, Answer> {
  const out: Record<string, Answer> = {};
  for (const r of RUBRIC) {
    out[r.id] = {
      questionId: r.id, primitive: r.primitive, value: r.primitive === "score" ? String(level) : r.id === "cat" ? "hospital" : "true",
      probabilities: {}, pAct: p, confidence: p, score: r.primitive === "score" ? level : null, reasonCode: "", model: "test", latencyMs: 1,
    };
  }
  return out;
}

describe("score and decision", () => {
  const th = DEFAULT_SETTINGS.thresholds;
  const passGates = evaluateGates(emptyFields(), [], kb.client, now).map((g) => ({ ...g, status: "pass" as const }));
  it("shortlists a strong, confident fit", () => {
    const card = scoreTender({ tenderId: "t", answers: answers(0.9, 3), gates: passGates, fields: emptyFields(), th, rubricVersion: "r", rng: seededRandom("a"), now, scorer: "jev" });
    expect(card.decision).toBe("shortlist");
    expect(card.score).toBeGreaterThanOrEqual(70);
    expect(card.escalate).toBe(true);
  });
  it("sends unknown gates to review, failed gates to ineligible", () => {
    const unknown = passGates.map((g, i) => (i === 0 ? { ...g, status: "unknown" as const, required: "Missing or unverified" } : g));
    expect(scoreTender({ tenderId: "t", answers: answers(0.9, 3), gates: unknown, fields: emptyFields(), th, rubricVersion: "r", rng: seededRandom("a"), now, scorer: "jev" }).decision).toBe("review");
    const failed = passGates.map((g, i) => (i === 0 ? { ...g, status: "fail" as const } : g));
    expect(scoreTender({ tenderId: "t", answers: answers(0.9, 3), gates: failed, fields: emptyFields(), th, rubricVersion: "r", rng: seededRandom("a"), now, scorer: "jev" }).decision).toBe("ineligible");
  });
  it("keeps the range open while System 1 answers are missing", () => {
    const card = scoreTender({ tenderId: "t", answers: {}, gates: passGates, fields: emptyFields(), th, rubricVersion: "r", rng: seededRandom("a"), now, scorer: "none" });
    expect(card.scoreMin).toBe(0);
    expect(card.scoreMax).toBe(100);
    expect(card.decision).toBe("review");
  });
  it("flags an expiring tender", () => {
    const f = { ...emptyFields(), bidEndAt: "2026-12-11T10:00:00+05:30" };
    expect(scoreTender({ tenderId: "t", answers: answers(0.9, 3), gates: passGates, fields: f, th, rubricVersion: "r", rng: seededRandom("a"), now, scorer: "jev" }).decision).toBe("expiring");
  });
  it("sends a low-confidence answer to review, and escalates a borderline-confidence reject", () => {
    const unsure = scoreTender({ tenderId: "t", answers: answers(0.3, 0), gates: passGates, fields: emptyFields(), th, rubricVersion: "r", rng: seededRandom("a"), now, scorer: "jev" });
    expect(unsure.decision).toBe("review");
    const card = scoreTender({ tenderId: "t", answers: { ...answers(0.65, 0), cat: { ...answers(0.65, 0).cat, value: "none" } }, gates: passGates, fields: emptyFields(), th, rubricVersion: "r", rng: seededRandom("a"), now, scorer: "jev" });
    expect(card.decision).toBe("reject");
    expect(card.escalate).toBe(true);
  });
});

describe("knowledge base", () => {
  it("matches the items of a multi-item hospital tender", () => {
    const ids = kb.search("Fowler Bed, Patient Bed Mattress, Wheel Chair, Bed side locker, Over bed table, Patient Trolleys", 10).map((m) => m.product.id);
    expect(ids).toContain("hospital_fowler_bed");
    expect(ids).toContain("hospital_bedside_locker");
    expect(ids).toContain("hospital_overbed_table");
  });
  it("returns nothing for unrelated goods", () => {
    expect(kb.search("Ammonia gas cylinder, LAN cable cat6", 5)).toEqual([]);
  });
});

describe("the BIS check", () => {
  const licence = (standard: string, valid_till: string) => ({ standard, product: "Chairs", licence: "CM/L-1", valid_till });
  const check = (quote: string, bis: ReturnType<typeof licence>[]) => {
    const fields = { ...emptyFields(), bisIsiRequired: true, claimIds: { bisIsiRequired: "c1" } } as TenderFields;
    const claims = [{ claimId: "c1", field: "bisIsiRequired", value: "Yes", quote, status: "verified" }] as unknown as Claim[];
    return evaluateGates(fields, claims, { ...kb.client, bis, bis_licences: bis.map((b) => b.standard) }, now).find((g) => g.gateId === "bis_isi")!;
  };
  const chairs = licence("IS 17632:2022", "2027-09-30"), lockers = licence("IS 3314:1984", "2026-12-01"); // the second ran out before `now`
  it("passes only when every standard asked for is held", () => {
    expect(check("IS 17632 licence", [chairs]).status).toBe("pass");
    expect(check("IS 17632 and IS 3312 licence", [chairs])).toMatchObject({ status: "unknown", ours: "no licence for IS 3312" });
    expect(check("IS 3312 licence", [chairs]).status).toBe("fail");
  });
  it("does not count a licence that has run out", () => {
    expect(check("IS 3314 licence", [chairs, lockers])).toMatchObject({ status: "unknown", ours: "IS 3314 has run out" });
    expect(check("IS 3314 licence", [chairs, lockers, licence("IS 3314:1984", "2027-12-01")]).status).toBe("pass");
    expect(check("BIS licence required", [lockers]).status).toBe("unknown");
    expect(check("BIS licence required", [chairs, lockers]).status).toBe("pass");
    expect(check("BIS licence required", []).status).toBe("fail");
  });
});

