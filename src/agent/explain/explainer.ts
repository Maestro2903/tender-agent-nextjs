/**
 * System 2: the write-up for escalated tenders only. Every sentence must cite a verbatim quote with a
 * file and page; the verifier checks each quote, and every number, IS code and rupee amount in a
 * sentence must also appear in its quote. Unsupported sentences are dropped, and a write-up whose
 * verified share falls under the threshold is hidden.
 */
import { z } from "zod";
import { clientSummary, type KnowledgeBase } from "../kb";
import { systemPrompt } from "../prompts";
import type { ChatRouter } from "../models/router";
import type { Thresholds } from "../settings";
import type { Claim, Explanation, ReadResult, Tender } from "../types";
import { isVerified } from "../types";
import { verifyClaims } from "../verify/verifier";
import { allChunks, docBlock, selectChunks } from "../extract/select";

export const SECTIONS = ["What is being asked", "What fits", "What doesn't", "Why this decision"] as const;

const Payload = z.object({
  sections: z.array(
    z.object({
      heading: z.enum(SECTIONS),
      sentences: z.array(z.object({ text: z.string(), quote: z.string(), file_id: z.string(), page: z.number().int() })),
    }),
  ),
});

const IS_CODE = /\b(?:IS|BIS)\s*[:\-]?\s*(\d{2,6})\b/gi;
const NUM_UNIT = /(?<![\w.])([0-9][0-9,]*(?:\.[0-9]+)?)\s*(crores?|cr\.?|lakhs?|lacs?|thousands?)?(?!\w)/gi;
const RUPEE_K = /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*k\b/gi;

function scaledNumbers(text: string): number[] {
  const out: number[] = [];
  for (const m of (text ?? "").matchAll(RUPEE_K)) out.push(Number(m[1].replace(/,/g, "")) * 1000);
  for (const m of (text ?? "").matchAll(NUM_UNIT)) {
    const base = Number(m[1].replace(/,/g, ""));
    if (!Number.isFinite(base)) continue;
    const unit = (m[2] ?? "").toLowerCase().replace(/\.$/, "");
    if (["crore", "crores", "cr"].includes(unit)) out.push(base * 10_000_000);
    else if (["lakh", "lakhs", "lac", "lacs"].includes(unit)) out.push(base * 100_000);
    else if (["thousand", "thousands"].includes(unit)) out.push(base * 1000);
    else out.push(base);
  }
  return out;
}

/** True iff every IS code, number and rupee amount in the sentence also appears in its quote. */
export function specificsInQuote(sentence: string, quote: string): boolean {
  if (!sentence || !quote) return false;
  for (const m of sentence.matchAll(IS_CODE)) {
    const code = m[1].replace(/^0+/, "") || "0";
    if (!new RegExp(`\\b(?:IS|BIS)\\s*[:\\-]?\\s*0*${code}\\b`, "i").test(quote)) return false;
  }
  const want = scaledNumbers(sentence);
  if (!want.length) return true;
  const have = scaledNumbers(quote);
  return want.every((n) => have.some((q) => Math.abs(n - q) <= 0.001));
}

export async function explain(
  tender: Tender,
  reads: ReadResult[],
  kb: KnowledgeBase,
  router: ChatRouter,
  th: Thresholds,
): Promise<{ explanation: Explanation; claims: Claim[] }> {
  const chunks = allChunks(reads);
  const budget = router.budgetChars("system2");
  let selected = selectChunks(chunks, budget);
  if (chunks.reduce((s, c) => s + c.chars, 0) > budget && tender.chunksRead.length) {
    const read = new Set(tender.chunksRead);
    const prior = chunks.filter((c) => read.has(c.chunkId));
    if (prior.length) selected = prior;
  }
  const card = tender.scorecard;
  const matched = card?.matchedProducts.map((id) => kb.product(id)).filter((p) => p !== undefined) ?? [];
  const summary = card
    ? {
        score: card.score,
        decision: card.decision,
        reasons: card.reasons,
        gates: card.gates.map((g) => ({ gate: g.label, status: g.status, tender_asks: g.required, we_have: g.ours })),
      }
    : {};
  const { boq: _boq, claimIds: _ids, ...fields } = tender.fields;
  const user =
    `Tender: ${tender.tenderId} (${tender.listing.refNo}): ${tender.listing.title}\nBuyer: ${tender.listing.buyerOrg}\n` +
    `Scorecard (computed in code): ${JSON.stringify(summary)}\nVerified fields: ${JSON.stringify(fields)}\n` +
    `Our matching catalogue products:\n${matched.length ? kb.catalogueText(matched) : "None matched."}\n\n` +
    selected.map(docBlock).join("\n\n---\n\n");

  const res = await router.complete("system2", systemPrompt("explain", clientSummary(kb.client)), [{ role: "user", content: user }], { schema: Payload, maxTokens: 12_000, effort: "high" });
  const raw: Claim[] = [];
  const order: [string, string[]][] = [];
  let seq = 0;
  for (const sec of res.parsed!.sections) {
    const ids: string[] = [];
    for (const s of sec.sentences) {
      const id = `${tender.tenderId}-exp-${++seq}`;
      raw.push({
        claimId: id,
        tenderId: tender.tenderId,
        field: "explanation",
        value: "",
        text: s.text.trim(),
        quote: s.quote,
        fileId: s.file_id,
        page: Math.max(1, s.page),
        charStart: null,
        charEnd: null,
        status: "unchecked",
        source: "system2",
        model: res.model,
      });
      ids.push(id);
    }
    order.push([sec.heading, ids]);
  }
  const pages = Object.fromEntries(reads.map((r) => [r.fileId, r.pages]));
  const checked = verifyClaims(raw, pages).map((c) => (isVerified(c) && !specificsInQuote(c.text, c.quote) ? { ...c, status: "value_mismatch" as const } : c));
  const byId = new Map(checked.map((c) => [c.claimId, c]));
  const grouped = new Map<string, string[]>(SECTIONS.map((h) => [h, []]));
  for (const [h, ids] of order) grouped.get(h)?.push(...ids.filter((id) => byId.get(id) && isVerified(byId.get(id)!)));
  const kept = checked.filter(isVerified);
  const ratio = checked.length ? kept.length / checked.length : 0;
  const why = grouped.get("Why this decision") ?? [];
  const summaryClaim = (why.length ? byId.get(why[0]) : undefined) ?? kept[0];
  return {
    explanation: {
      tenderId: tender.tenderId,
      summary: summaryClaim?.text ?? "",
      sections: SECTIONS.map((h) => ({ heading: h, claimIds: grouped.get(h) ?? [] })),
      verifiedRatio: Math.round(ratio * 10_000) / 10_000,
      hidden: ratio < th.minVerifiedRatio,
      model: res.model,
    },
    claims: checked,
  };
}
