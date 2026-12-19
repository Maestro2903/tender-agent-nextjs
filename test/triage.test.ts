import { describe, expect, it } from "vitest";
import { scoreTender, seededRandom } from "../src/agent/score/scorer";
import { isNotOurs, listingVerdict, readPriority } from "../src/agent/score/triage";
import { DEFAULT_SETTINGS } from "../src/agent/settings";
import type { Answer } from "../src/agent/types";
import { emptyFields } from "../src/agent/types";

const th = DEFAULT_SETTINGS.thresholds;
const never = () => 0.99; // never picked for the spot check
const always = () => 0; // always picked

function a(questionId: string, value: string, pAct: number, primitive: Answer["primitive"] = "noul", score: number | null = null): Answer {
  return { questionId, primitive, value, probabilities: {}, pAct, confidence: 0.8, reasonCode: "", model: "test", latencyMs: 1, score };
}

function fit(make: number, catValue = "office"): Record<string, Answer> {
  return {
    cat: a("cat", catValue, catValue === "none" ? 0 : 0.9, "choice"),
    make: a("make", make >= 0.5 ? "true" : "false", make),
    spec: a("spec", "2", 0.7, "score", 2),
    qty: a("qty", "2", 0.7, "score", 2),
    value: a("value", "2", 0.7, "score", 2),
    geo: a("geo", "true", 0.8),
  };
}

const card = (answers: Record<string, Answer>) =>
  scoreTender({ tenderId: "t1", answers, gates: [], fields: emptyFields(), th, rubricVersion: "r", rng: seededRandom("x"), scorer: "jev" });

describe("listing triage", () => {
  it("sets aside listings that are not furniture", () => {
    const ans = fit(0.9, "none");
    expect(isNotOurs(ans)).toBe(true);
    const v = listingVerdict(card(ans), ans, th, never);
    expect(v.final).toBe(true);
    expect(v.card.decision).toBe("reject");
    expect(v.card.stage).toBe("listing");
    expect(v.card.reasons[0]).toContain("not furniture");
  });

  it("never drops furniture on a low 'we make it' (System 1 is unreliable there on a bare listing)", () => {
    const ans = fit(0.1, "hostel"); // e.g. steel clothes lockers to IS 3314
    const v = listingVerdict(card(ans), ans, th, never);
    expect(v.final).toBe(false);
    expect(v.card.decision).toBe("queued");
  });

  it("keeps a spot check of what it sets aside", () => {
    const ans = fit(0.1, "none");
    expect(listingVerdict(card(ans), ans, th, always).card.decision).toBe("spot_check");
  });

  it("queues possible fits for the full read, with a score and no gates", () => {
    const ans = fit(0.8);
    const v = listingVerdict(card(ans), ans, th, never);
    expect(v.final).toBe(false);
    expect(v.card.decision).toBe("queued");
    expect(v.card.score).toBeGreaterThan(0);
    expect(v.card.gates).toEqual([]);
    expect(v.card.escalate).toBe(false);
  });

  it("is recall-first: an unsure 'we make it' is still read", () => {
    const ans = fit(0.35);
    expect(listingVerdict(card(ans), ans, th, never).final).toBe(false);
  });

  it("reads already-read tenders first, then listing fits, then the rest", () => {
    const read = { ...card(fit(0.8)), stage: "documents" as const };
    const strong = listingVerdict(card(fit(0.9)), fit(0.9), th, never).card;
    const weak = { ...strong, score: 20 };
    expect(readPriority(read, false, th)).toBe(3);
    expect(readPriority(strong, false, th)).toBe(2);
    expect(readPriority(weak, false, th)).toBe(1);
    expect(readPriority(null, true, th)).toBe(2);
    expect(readPriority(null, false, th)).toBe(0);
  });
});
