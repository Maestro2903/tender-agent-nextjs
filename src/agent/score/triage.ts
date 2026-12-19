/**
 * Listing triage: System 1 scores every collected tender from its portal listing alone (title, buyer,
 * place, quantity), before any document is downloaded. Reading a tender in full costs a Claude call, so
 * the run reads the likely fits first and never spends money on a pump rod or an oil tank.
 *
 * The verdict is code, not the model: the decision model answers the same rubric as the full score, and
 * this file decides what happens next. A tender is set aside only when System 1 says it is not
 * furniture or it is unlikely we make it; anything else waits in "To read", ranked by its listing score.
 */
import type { Thresholds } from "../settings";
import type { Answer, ScoreCard } from "../types";

/**
 * Version of the set-aside rule. Listing scores made under an older rule are judged again, from the
 * answers already stored, so changing the rule never costs a model call.
 */
export const TRIAGE_RULES = "tr-2";

/** Below this chance that the listing is in one of our furniture segments, it is set aside. */
export const NOT_FURNITURE_BELOW = 0.3;

export const LISTING_NOTE = "Scored from the portal listing (title, buyer, place, quantity); the documents are not read yet";

const pct = (p: number) => `${Math.round(p * 100)}%`;

/**
 * Set aside only what System 1 calls "not furniture". Its category answer is reliable on a bare listing;
 * its "do we make it" answer is not (it gave steel lockers to IS 3314, which we hold a licence for, a 10%
 * chance), so "we make it" only ranks the queue and never drops a tender.
 */
export function isNotOurs(answers: Record<string, Answer>): boolean {
  const cat = answers.cat;
  return !!cat && cat.value === "none" && cat.pAct < NOT_FURNITURE_BELOW;
}

/**
 * Turns a full-rubric card computed from listing data into the listing verdict. `final` means the
 * tender is done (set aside or picked for the spot check); otherwise it is queued for the full read.
 */
export function listingVerdict(card: ScoreCard, answers: Record<string, Answer>, th: Thresholds, rng: () => number): { card: ScoreCard; final: boolean } {
  const out: ScoreCard = { ...card, stage: "listing", triageRules: TRIAGE_RULES, escalate: false, gates: [] };
  if (isNotOurs(answers)) {
    const why = `System 1 reads it as not furniture (${pct(1 - answers.cat!.pAct)} sure)`;
    const spot = rng() < th.spotCheckRate;
    out.decision = spot ? "spot_check" : "reject";
    out.reasons = [
      `Not something we make, judged from the listing: ${why}`,
      ...(spot ? [`Picked for the ${Math.round(th.spotCheckRate * 100)}% spot check, so a person sees some of what gets set aside`] : []),
      LISTING_NOTE,
    ];
    return { card: out, final: true };
  }
  out.decision = "queued";
  out.reasons = [
    `Listing score ${card.score}; the documents are read next, best fit first`,
    LISTING_NOTE,
    ...card.reasons.filter((r) => r.startsWith("System 1 did not answer")),
  ];
  return { card: out, final: false };
}

/** Order for the full read: fits first (by listing score band), then the soonest deadline. */
export function readPriority(card: ScoreCard | null | undefined, keywordMatch: boolean, th: Thresholds): number {
  if (card && card.stage !== "listing") return 3; // already read; only cheap steps are left (a write-up, a re-score)
  const score = card?.stage === "listing" ? card.score : keywordMatch ? th.reviewScore : 0;
  return score >= th.reviewScore ? 2 : score > 0 ? 1 : 0;
}
