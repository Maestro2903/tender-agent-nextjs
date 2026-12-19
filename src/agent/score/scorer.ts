/**
 * Deterministic scoring: rubric answers + gates -> score, range, escalation and the decision rule.
 * The score range stays open while inputs are missing, instead of scoring missing data as 0.5.
 */
import type { Thresholds } from "../settings";
import type { Answer, Decision, Gate, ScoreCard, TenderFields } from "../types";
import { RUBRIC } from "./rubric";

const clamp01 = (v: number) => Math.max(0, Math.min(1, Number(v) || 0));

function subScore(qid: string, a: Answer): number {
  if (qid === "cat") {
    if (a.value === "none") return 0;
    if (a.value === "other") return Math.min(0.2, clamp01(a.pAct));
    return clamp01(a.pAct);
  }
  if (a.primitive === "noul") return clamp01(a.pAct);
  if (a.primitive === "score") return clamp01((a.score ?? Number(a.value || 0)) / 3);
  return clamp01(a.pAct);
}

/** Deterministic PRNG for the spot-check sample, seeded per tender version (mulberry32). */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function scoreTender(args: {
  tenderId: string;
  answers: Record<string, Answer>;
  gates: Gate[];
  fields: TenderFields;
  th: Thresholds;
  rubricVersion: string;
  rng: () => number;
  now?: Date;
  scorer: string;
}): ScoreCard {
  const { tenderId, answers, gates, fields, th, rubricVersion, rng, scorer } = args;
  const now = args.now ?? new Date();

  let fitKnown = 0;
  let fitMax = 0;
  const missing: string[] = [];
  for (const item of RUBRIC) {
    const a = answers[item.id];
    if (!a) {
      missing.push(item.id);
      fitMax += item.weight;
    } else {
      const s = subScore(item.id, a);
      fitKnown += item.weight * s;
      fitMax += item.weight * s;
    }
  }
  const score = Math.round(100 * fitKnown);
  const scoreMin = score;
  const scoreMax = Math.round(100 * fitMax);

  const decisive = RUBRIC.filter((r) => r.decisive).map((r) => r.id);
  const cMin = decisive.length ? Math.min(...decisive.map((id) => answers[id]?.pAct ?? 0)) : 0;
  const failed = gates.filter((g) => g.status === "fail");
  const unknown = gates.filter((g) => g.status === "unknown");
  const exempt = gates.filter((g) => g.status === "pass_exempt");
  const missingDecisive = decisive.some((id) => !answers[id]);

  const reasons: string[] = [];
  if (exempt.length) reasons.push(`Exemptions applied: ${exempt.map((g) => g.label).join(", ")}`);
  if (missing.length === RUBRIC.length) reasons.push("System 1 could not answer, so there is no score yet; a person should read this one");
  else if (missing.length) reasons.push(`System 1 did not answer ${missing.map((id) => RUBRIC.find((r) => r.id === id)!.label.toLowerCase()).join(", ")}; score range ${scoreMin}–${scoreMax}`);

  let hoursLeft: number | null = null;
  let expiring = false;
  if (fields.bidEndAt) {
    hoursLeft = (new Date(fields.bidEndAt).getTime() - now.getTime()) / 3_600_000;
    expiring = hoursLeft > 0 && hoursLeft < th.expiringHours;
  }

  let decision: Decision;
  let escalate = false;
  if (failed.length) {
    decision = "ineligible";
    reasons.push(
      `Ineligible: ${failed
        .map((g) => `${g.label}: tender asks ${g.required}, ${g.gateId === "bid_end_in_future" ? `checked at ${g.ours}` : `we have ${g.ours}`}`)
        .join("; ")}`,
    );
  } else if (unknown.length || missingDecisive) {
    decision = "review";
    escalate = true;
    const notStated = unknown.filter((g) => !g.required || g.required.toLowerCase().startsWith("missing")).map((g) => g.label);
    const judged = unknown
      .filter((g) => g.required && !g.required.toLowerCase().startsWith("missing"))
      .map((g) => `${g.label}: tender asks ${g.required}, we have ${g.ours}`);
    if (judged.length) reasons.push(`Needs a person: ${judged.join("; ")}`);
    if (notStated.length) reasons.push(`Not stated or not verified in the documents: ${notStated.join(", ")}`);
    if (missingDecisive && missing.length !== RUBRIC.length) reasons.push("System 1 could not answer the decisive questions");
  } else if (expiring && hoursLeft !== null) {
    decision = "expiring";
    escalate = true;
    reasons.push(`Closes in ${hoursLeft.toFixed(0)} h, inside the ${th.expiringHours} h prep buffer; score ${score}/100`);
  } else if (score >= th.shortlistScore && cMin >= th.cMin) {
    decision = "shortlist";
    escalate = true;
    reasons.push(`Strong fit: score ${score}/100 (shortlist at ${th.shortlistScore}), confidence ${cMin.toFixed(2)}`);
  } else if (score >= th.reviewScore || cMin < th.cMin) {
    decision = "review";
    escalate = true;
    reasons.push(`Close call: score ${score}/100, confidence ${cMin.toFixed(2)}`);
  } else if (cMin < th.rejectEscalateBelow) {
    decision = "reject";
    escalate = true;
    reasons.push(`Low-confidence reject, sent to System 2 for a second look: score ${score}/100, confidence ${cMin.toFixed(2)}`);
  } else if (rng() < th.spotCheckRate) {
    decision = "spot_check";
    reasons.push(`Picked for the ${Math.round(th.spotCheckRate * 100)}% spot check of confident rejects: score ${score}/100`);
  } else {
    decision = "reject";
    reasons.push(`Confident reject: score ${score}/100 is under ${th.reviewScore}, confidence ${cMin.toFixed(2)}`);
  }

  return {
    tenderId,
    score,
    scoreMin,
    scoreMax,
    fit: Math.round(fitKnown * 10_000) / 10_000,
    cMin: Math.round(cMin * 10_000) / 10_000,
    decision,
    escalate,
    reasons,
    answers: RUBRIC.filter((r) => answers[r.id]).map((r) => answers[r.id]),
    gates,
    rubricVersion,
    thresholdVersion: th.version,
    matchedProducts: [],
    scorer,
  };
}
