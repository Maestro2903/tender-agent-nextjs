/**
 * Hard fields: GeM header claims (regex, no model) + one structured model call for the rest + BoQ.
 * Every field carries {file, page, quote}; the verifier checks each quote in code. An unverified field
 * is left empty, which makes its gate UNKNOWN, which makes the tender REVIEW, never REJECT.
 */
import { z } from "zod";
import type { ChatRouter } from "../models/router";
import { systemPrompt } from "../prompts";
import type { BoqLine, Claim, ReadResult, Tender, TenderFields } from "../types";
import { emptyFields, isVerified } from "../types";
import { verifyClaims } from "../verify/verifier";
import { formatNumericClaimValue, parseBool, parseInrAmount, parseIntLoose, parseIstDatetime, parseNumber } from "./parsers";
import { allChunks, docBlock, selectChunks } from "./select";

type Kind = "datetime" | "inr" | "bool" | "float" | "int" | "str";
type FieldName = Exclude<keyof TenderFields, "boq" | "claimIds">;

const FIELD_KINDS: Record<FieldName, Kind> = {
  bidEndAt: "datetime",
  bidOpenAt: "datetime",
  prebidAt: "datetime",
  emdAmountInr: "inr",
  emdExemptMse: "bool",
  estimatedValueInr: "inr",
  minTurnoverInr: "inr",
  oemTurnoverInr: "inr",
  pastExperienceYears: "float",
  mseRelaxation: "bool",
  startupRelaxation: "bool",
  bisIsiRequired: "bool",
  oemAuthorisationRequired: "bool",
  deliveryLocation: "str",
  deliveryDays: "int",
  totalQuantity: "float",
  itemsSummary: "str",
};

const HEADER_TO_FIELD: Record<string, FieldName> = {
  bid_end_at: "bidEndAt",
  bid_open_at: "bidOpenAt",
  emd_amount: "emdAmountInr",
  estimated_value: "estimatedValueInr",
  min_turnover: "minTurnoverInr",
  oem_turnover: "oemTurnoverInr",
  past_experience_years: "pastExperienceYears",
  mse_exemption: "mseRelaxation",
  startup_exemption: "startupRelaxation",
  total_quantity: "totalQuantity",
  item_category: "itemsSummary",
};

/** Field labels a person sees. */
export const FIELD_LABELS: Record<string, string> = {
  bidEndAt: "Bid closes",
  bidOpenAt: "Bid opens",
  prebidAt: "Pre-bid meeting",
  emdAmountInr: "EMD",
  emdExemptMse: "EMD exempt for MSE",
  estimatedValueInr: "Estimated value",
  minTurnoverInr: "Minimum turnover",
  oemTurnoverInr: "OEM turnover",
  pastExperienceYears: "Past experience",
  mseRelaxation: "MSE relaxation",
  startupRelaxation: "Startup relaxation",
  bisIsiRequired: "BIS / ISI required",
  oemAuthorisationRequired: "OEM authorisation",
  deliveryLocation: "Delivery location",
  deliveryDays: "Delivery period",
  totalQuantity: "Total quantity",
  itemsSummary: "Items",
  boq: "BoQ line",
};

const Cited = z.object({ value: z.string(), quote: z.string(), file_id: z.string(), page: z.number().int() }).nullable();

const ExtractPayload = z.object({
  bid_end_at: Cited,
  bid_open_at: Cited,
  prebid_at: Cited,
  emd_amount_inr: Cited,
  emd_exempt_mse: Cited,
  estimated_value_inr: Cited,
  min_turnover_inr: Cited,
  oem_turnover_inr: Cited,
  past_experience_years: Cited,
  mse_relaxation: Cited,
  startup_relaxation: Cited,
  bis_isi_required: Cited,
  oem_authorisation_required: Cited,
  delivery_location: Cited,
  delivery_days: Cited,
  total_quantity: Cited,
  items_summary: Cited,
  boq: z.array(
    z.object({
      item: z.string(),
      description: z.string(),
      quantity: z.string().nullable(),
      unit: z.string(),
      quote: z.string(),
      file_id: z.string(),
      page: z.number().int(),
    }),
  ),
});

const SNAKE: Record<FieldName, keyof z.infer<typeof ExtractPayload>> = {
  bidEndAt: "bid_end_at",
  bidOpenAt: "bid_open_at",
  prebidAt: "prebid_at",
  emdAmountInr: "emd_amount_inr",
  emdExemptMse: "emd_exempt_mse",
  estimatedValueInr: "estimated_value_inr",
  minTurnoverInr: "min_turnover_inr",
  oemTurnoverInr: "oem_turnover_inr",
  pastExperienceYears: "past_experience_years",
  mseRelaxation: "mse_relaxation",
  startupRelaxation: "startup_relaxation",
  bisIsiRequired: "bis_isi_required",
  oemAuthorisationRequired: "oem_authorisation_required",
  deliveryLocation: "delivery_location",
  deliveryDays: "delivery_days",
  totalQuantity: "total_quantity",
  itemsSummary: "items_summary",
};

function parseTyped(raw: string, kind: Kind): { typed: unknown; value: string } | null {
  switch (kind) {
    case "datetime": {
      const iso = parseIstDatetime(raw);
      // Keep the raw date string as the claim value so every digit matches the quote verbatim.
      return iso ? { typed: iso, value: raw.trim().replace(/\s+/g, " ") } : null;
    }
    case "inr": {
      const v = parseInrAmount(raw);
      return v === null ? null : { typed: v, value: formatNumericClaimValue(v) };
    }
    case "bool": {
      const b = parseBool(raw);
      return b === null ? null : { typed: b, value: b ? "true" : "false" };
    }
    case "float": {
      const f = parseNumber(raw);
      return f === null ? null : { typed: f, value: formatNumericClaimValue(f) };
    }
    case "int": {
      const i = parseIntLoose(raw);
      return i === null ? null : { typed: i, value: String(i) };
    }
    default: {
      const s = raw.trim().replace(/\s+/g, " ");
      return s ? { typed: s, value: s } : null;
    }
  }
}

function claim(partial: Omit<Claim, "charStart" | "charEnd" | "status">): Claim {
  return { ...partial, charStart: null, charEnd: null, status: "unchecked" };
}

/** Claims from the deterministic GeM header fields (no model involved). */
export function headerClaims(tenderId: string, reads: ReadResult[]): { claims: Claim[]; typed: Map<FieldName, { typed: unknown; claim: Claim }> } {
  const claims: Claim[] = [];
  const typed = new Map<FieldName, { typed: unknown; claim: Claim }>();
  let seq = 0;
  for (const r of reads) {
    const hf = r.headerFields ?? {};
    for (const [key, field] of Object.entries(HEADER_TO_FIELD)) {
      if (typed.has(field)) continue;
      const raw = hf[key];
      const quote = hf[`${key}__quote`];
      if (!raw || !quote) continue;
      const parsed = parseTyped(raw, FIELD_KINDS[field]);
      if (!parsed) continue;
      const c = claim({
        claimId: `${tenderId}-hdr-${field}-${++seq}`,
        tenderId,
        field,
        value: parsed.value,
        text: `${FIELD_LABELS[field]}: ${raw}`,
        quote,
        fileId: r.fileId,
        page: Number(hf[`${key}__page`]) || 1,
        source: "header_regex",
        model: "gem-header-regex",
      });
      claims.push(c);
      typed.set(field, { typed: parsed.typed, claim: c });
    }
  }
  return { claims, typed };
}

export async function extractFields(
  tender: Tender,
  reads: ReadResult[],
  router: ChatRouter | null,
): Promise<{ fields: TenderFields; claims: Claim[]; chunksRead: string[]; warnings: string[] }> {
  const warnings: string[] = [];
  const header = headerClaims(tender.tenderId, reads);
  const selected = selectChunks(allChunks(reads), router?.budgetChars("extract") ?? 120_000);
  const chunksRead = selected.map((c) => c.chunkId);

  const llmClaims: Claim[] = [];
  const llmTyped = new Map<FieldName, { typed: unknown; claim: Claim }>();
  const boqCandidates: { line: BoqLine; claim: Claim }[] = [];

  if (router && selected.length) {
    const already = Object.fromEntries([...header.typed.entries()].map(([k, v]) => [k, v.claim.value]));
    const user =
      `Tender: ${tender.tenderId} (${tender.listing.refNo})\nTitle: ${tender.listing.title}\n` +
      `Header fields already parsed by code: ${JSON.stringify(already)}\n\n` +
      selected.map(docBlock).join("\n\n---\n\n");
    try {
      const res = await router.complete("extract", systemPrompt("extract"), [{ role: "user", content: user }], { schema: ExtractPayload, maxTokens: 12_000 });
      if (res.fellBackFrom) warnings.push(`${res.fellBackFrom} has no key set; fields were extracted by ${res.model}`);
      const p = res.parsed!;
      let seq = 0;
      for (const field of Object.keys(FIELD_KINDS) as FieldName[]) {
        const got = p[SNAKE[field]] as z.infer<typeof Cited>;
        if (!got) continue;
        const parsed = parseTyped(got.value, FIELD_KINDS[field]);
        if (!parsed) continue;
        const c = claim({
          claimId: `${tender.tenderId}-ext-${field}-${++seq}`,
          tenderId: tender.tenderId,
          field,
          value: parsed.value,
          text: `${FIELD_LABELS[field]}: ${got.value}`,
          quote: got.quote,
          fileId: got.file_id,
          page: Math.max(1, got.page),
          source: "extractor",
          model: res.model,
        });
        llmClaims.push(c);
        llmTyped.set(field, { typed: parsed.typed, claim: c });
      }
      p.boq.slice(0, 40).forEach((item, i) => {
        const qty = item.quantity !== null ? parseNumber(item.quantity) : null;
        const c = claim({
          claimId: `${tender.tenderId}-ext-boq-${i + 1}`,
          tenderId: tender.tenderId,
          field: "boq",
          value: qty !== null ? formatNumericClaimValue(qty) : "",
          text: `BoQ: ${item.item}`,
          quote: item.quote,
          fileId: item.file_id,
          page: Math.max(1, item.page),
          source: "extractor",
          model: res.model,
        });
        llmClaims.push(c);
        boqCandidates.push({ line: { item: item.item, description: item.description, quantity: qty, unit: item.unit, claimId: c.claimId }, claim: c });
      });
    } catch (e) {
      // No key, budget spent or provider down: keep the model-free header fields and say so.
      warnings.push(`Field extraction model unavailable (${e instanceof Error ? e.message : String(e)}); header fields only`);
    }
  }

  const pages = Object.fromEntries(reads.map((r) => [r.fileId, r.pages]));
  const verified = verifyClaims([...header.claims, ...llmClaims], pages);
  const byId = new Map(verified.map((c) => [c.claimId, c]));

  const fields = emptyFields();
  const f = fields as unknown as Record<string, unknown>;
  for (const field of Object.keys(FIELD_KINDS) as FieldName[]) {
    for (const source of [header.typed, llmTyped]) {
      const hit = source.get(field);
      const v = hit && byId.get(hit.claim.claimId);
      if (v && isVerified(v)) {
        f[field] = hit!.typed;
        fields.claimIds[field] = v.claimId;
        break;
      }
    }
  }
  fields.boq = boqCandidates.filter((b) => isVerified(byId.get(b.claim.claimId) ?? b.claim)).map((b) => b.line);
  return { fields, claims: verified, chunksRead, warnings };
}
