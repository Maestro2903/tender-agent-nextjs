/**
 * What people change on a tender. A person's value is kept apart from what the agent read (tenders.edits) and
 * put back every time the tender is saved, so a later run cannot overwrite it. In the eligibility checks it
 * counts as a verified claim with the source "person". Checks and score are recomputed at once, in code.
 */
import { evaluateGates } from "./score/gates";
import { scoreTender, seededRandom } from "./score/scorer";
import type { ClientProfile } from "./kb";
import type { Settings } from "./settings";
import type { Answer, Claim, Tender } from "./types";

export type EditValue = string | number | null;
export type Edits = Record<string, { value: EditValue; by: string; at: string; was: { value: EditValue; claim?: string } }>;

const LISTING = new Set(["title", "buyer", "refNo"]);

export function applyEdits(t: Tender, edits: Edits | null): Tender {
  t.claims = t.claims.filter((c) => c.source !== "person");
  for (const [k, id] of Object.entries(t.fields.claimIds)) if (id.startsWith("person-")) delete t.fields.claimIds[k];
  if (!edits) return t;
  const fields = t.fields as unknown as Record<string, unknown>;
  for (const [k, e] of Object.entries(edits)) {
    if (LISTING.has(k)) {
      const v = String(e.value ?? "");
      if (k === "title") t.listing.title = v;
      else if (k === "refNo") t.listing.refNo = v;
      else Object.assign(t.listing, { buyerOrg: v, buyerOffice: "", buyerDept: "" });
      continue;
    }
    fields[k] = k === "deliveryLocation" ? String(e.value ?? "") : e.value;
    const claim: Claim = {
      claimId: `person-${k}`, tenderId: t.tenderId, field: k, value: String(e.value ?? ""), text: `Entered by ${e.by}`, quote: "",
      fileId: "", page: 0, charStart: null, charEnd: null, status: "verified", source: "person", model: e.by,
    };
    t.claims.push(claim);
    t.fields.claimIds[k] = claim.claimId;
  }
  return t;
}

/** The checks and the score again from the answers already given: no model, no cost. */
export function recheck(t: Tender, client: ClientProfile, settings: Settings): void {
  const old = t.scorecard;
  if (!old || old.stage === "listing") return;
  const now = new Date();
  const answers = Object.fromEntries(old.answers.map((a) => [a.questionId, a])) as Record<string, Answer>;
  const card = scoreTender({
    tenderId: t.tenderId, answers, gates: evaluateGates(t.fields, t.claims, client, now), fields: t.fields, th: settings.thresholds,
    rubricVersion: old.rubricVersion, rng: seededRandom(`${t.tenderId}:${t.version}`), now, scorer: old.scorer,
  });
  t.scorecard = { ...card, matchedProducts: old.matchedProducts, stage: old.stage, escalate: old.escalate };
}
