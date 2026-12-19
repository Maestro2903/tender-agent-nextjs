/**
 * System 1 scorers.
 *
 * JevScorer: a typed decision model (Perplexity's free pplx-decider by default, or TypeSafe's Jev). It does
 * not write text; it answers typed questions (choice / true-false / rubric score) with calibrated
 * probabilities. Called through OpenRouter's decisions endpoint, or TypeSafe directly for Jev. The free
 * model shares a rate-limited pool, so a 429 is retried with backoff before the fallback scorer steps in. True/false ("noul") answers carry only P(yes),
 * so their confidence is derived as |2p - 1|.
 *
 * LLMScorer: the fallback when Jev is unavailable. One structured call to a chat model that returns a
 * probability for every option; renormalised in code.
 */
import { z } from "zod";
import { systemPrompt } from "../prompts";
import { optionsOf, type Question } from "../score/rubric";
import { secret, type Settings } from "../settings";
import type { Answer } from "../types";
import { fetchRetry, ModelUnavailable, type ChatRouter, type RunBudget } from "./router";

export const REASON_CODES = ["insufficient_evidence", "ambiguous_spec", "multiple_categories", "not_in_documents"] as const;

const OPENROUTER_DECISIONS = "https://openrouter.ai/api/v1/decisions";
const TYPESAFE_SYSTEMONE = "https://api.typesafe.ai/v1/systemone";
const JEV_MAX_STATE_CHARS = 120_000; // well inside Jev's 64k-token request limit

const clamp01 = (v: number) => Math.max(0, Math.min(1, Number(v) || 0));

export interface Scorer {
  name: string;
  score(state: Record<string, unknown>, questions: Record<string, Question>): Promise<Record<string, Answer>>;
}

function toWire(q: Question): Record<string, unknown> {
  const out: Record<string, unknown> = { type: q.type, instructions: q.instructions };
  if (q.type === "choice" || q.type === "score") out.criteria = q.criteria;
  else if (!Array.isArray(q.criteria) && Object.keys(q.criteria).length) out.criteria = q.criteria;
  return out;
}

/** Shrink the largest state fields until the payload fits; never silent (a warning is returned). */
function trimState(state: Record<string, unknown>): { state: Record<string, unknown>; warning: string } {
  let s = structuredClone(state);
  const size = () => JSON.stringify(s).length;
  if (size() <= JEV_MAX_STATE_CHARS) return { state: s, warning: "" };
  const before = size();
  if (Array.isArray(s.boq)) s.boq = (s.boq as unknown[]).slice(0, 10);
  if (typeof s.matched_products === "string" && size() > JEV_MAX_STATE_CHARS) {
    s.matched_products = (s.matched_products as string).slice(0, 20_000) + "\n...[trimmed]";
  }
  if (size() > JEV_MAX_STATE_CHARS) s = { ...s, boq: [], items_summary: String(s.items_summary ?? "").slice(0, 4000) };
  return { state: s, warning: `Trimmed the System 1 state from ${before} to ${size()} characters` };
}

function mapJevAnswer(qid: string, q: Question, raw: Record<string, unknown>, model: string, latencyMs: number): Answer {
  const base = { questionId: qid, primitive: q.type, reasonCode: "", model, latencyMs, score: null as number | null };
  if (raw.type === "refusal") {
    return { ...base, value: "", probabilities: {}, pAct: 0.5, confidence: 0, reasonCode: "insufficient_evidence" };
  }
  if (q.type === "choice") {
    const chosen = String(raw.choice ?? "");
    const probs = Object.fromEntries(Object.entries((raw.probabilities as Record<string, number>) ?? {}).map(([k, v]) => [k, clamp01(v)]));
    const act = q.actOn ?? [chosen];
    const pAct = clamp01(act.reduce((s, k) => s + (probs[k] ?? 0), 0));
    let confidence: number;
    if (typeof raw.confidence === "number") confidence = clamp01(raw.confidence);
    else {
      const n = Object.keys(probs).length;
      confidence = n > 1 ? clamp01((n * Math.max(...Object.values(probs)) - 1) / (n - 1)) : 1;
    }
    return { ...base, value: chosen, probabilities: probs, pAct, confidence };
  }
  if (q.type === "noul") {
    const p = clamp01(Number(raw.noul));
    const probs = { true: p, false: 1 - p };
    const act = (q.actOn ?? ["true"]).map((k) => k.toLowerCase());
    const pAct = clamp01(act.reduce((s, k) => s + (probs[k as "true" | "false"] ?? 0), 0));
    return { ...base, value: p >= 0.5 ? "true" : "false", probabilities: probs, pAct, confidence: Math.abs(2 * p - 1) };
  }
  const expected = Number(raw.score);
  const probs = Object.fromEntries(Object.entries((raw.probabilities as Record<string, number>) ?? {}).map(([k, v]) => [k, clamp01(v)]));
  const modal = Object.keys(probs).length ? Object.entries(probs).sort((a, b) => b[1] - a[1])[0][0] : String(Math.round(expected));
  const pAct = q.actOn
    ? clamp01(q.actOn.reduce((s, k) => s + (probs[k] ?? 0), 0))
    : clamp01(Object.entries(probs).reduce((s, [k, v]) => s + (Number(k) >= 2 ? v : 0), 0));
  return { ...base, value: modal, probabilities: probs, pAct, confidence: clamp01(Number(raw.confidence ?? 0)), score: Number.isFinite(expected) ? expected : null };
}

export class JevScorer implements Scorer {
  name = "jev";
  warnings: string[] = [];
  private failures = 0;

  constructor(private env: Env, private settings: Settings, private budget: RunBudget) {}

  private endpoint(): { url: string; model: string; key: string | null } {
    const m = this.settings.models;
    if (m.jevVia === "typesafe") {
      const model = m.jevModel === "typesafe/jev-1.14" ? "jev-1.14.0" : m.jevModel.replace(/^typesafe\//, "");
      return { url: TYPESAFE_SYSTEMONE, model, key: secret(this.env, "TYPESAFE_API_KEY") };
    }
    return { url: OPENROUTER_DECISIONS, model: m.jevModel, key: secret(this.env, "OPENROUTER_API_KEY") };
  }

  async score(state: Record<string, unknown>, questions: Record<string, Question>): Promise<Record<string, Answer>> {
    if (this.failures >= 3) throw new ModelUnavailable(`${this.settings.models.jevModel} failed 3 times in a row this run; using the fallback scorer`);
    this.budget.check();
    const { url, model, key } = this.endpoint();
    if (!key) throw new ModelUnavailable(`No API key for ${model} via ${this.settings.models.jevVia}`);
    const trimmed = trimState(state);
    if (trimmed.warning) this.warnings.push(trimmed.warning);
    const payload = {
      model,
      state: trimmed.state,
      questions: Object.fromEntries(Object.entries(questions).map(([k, q]) => [k, toWire(q)])),
    };
    const t0 = Date.now();
    let data: { answers?: Record<string, Record<string, unknown>>; model?: string; usage?: { cost?: number; input_tokens?: number; output_tokens?: number } };
    try {
      const r = await fetchRetry(url, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify(payload),
      }, model.endsWith(":free") ? { timeoutMs: 30_000, retries: 4, baseDelayMs: 2500, maxDelayMs: 20_000 } : { timeoutMs: 30_000 });
      if (!r.ok) throw new Error(`${model} HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
      data = (await r.json()) as typeof data;
    } catch (e) {
      this.failures++;
      throw new ModelUnavailable(`${model} request failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    this.failures = 0;
    const latency = Date.now() - t0;
    const cost = data.usage?.cost ?? ((data.usage?.input_tokens ?? 0) * 0.042) / 1_000_000;
    this.budget.record(cost, `${this.settings.models.jevVia === "typesafe" ? "typesafe" : "openrouter"}/${model}`, data.usage?.input_tokens ?? 0, data.usage?.output_tokens ?? 0);
    const answers = data.answers ?? {};
    const out: Record<string, Answer> = {};
    for (const [qid, q] of Object.entries(questions)) {
      if (!answers[qid]) throw new ModelUnavailable(`${model} response is missing an answer for "${qid}"`);
      out[qid] = mapJevAnswer(qid, q, answers[qid], data.model ?? model, latency);
    }
    return out;
  }
}

const LlmScore = z.object({
  answers: z.array(
    z.object({
      question_id: z.string(),
      probabilities: z.array(z.object({ option: z.string(), probability: z.number() })),
      reason_code: z.enum(REASON_CODES).nullable(),
    }),
  ),
});

function renormalise(probs: Record<string, number>, options: string[]): Record<string, number> {
  const cleaned = Object.fromEntries(options.map((o) => [o, Math.max(0, Number(probs[o] ?? 0))]));
  const total = Object.values(cleaned).reduce((a, b) => a + b, 0);
  if (total <= 0) return Object.fromEntries(options.map((o) => [o, 1 / options.length]));
  return Object.fromEntries(Object.entries(cleaned).map(([k, v]) => [k, v / total]));
}

export class LLMScorer implements Scorer {
  name = "llm";
  constructor(private router: ChatRouter) {}

  async score(state: Record<string, unknown>, questions: Record<string, Question>): Promise<Record<string, Answer>> {
    const specs = Object.entries(questions).map(([qid, q]) => ({
      question_id: qid,
      type: q.type,
      instructions: q.instructions,
      options: optionsOf(q),
      criteria: q.criteria,
    }));
    const system = systemPrompt("score");
    const t0 = Date.now();
    const res = await this.router.complete("scorer", system, [{ role: "user", content: JSON.stringify({ state, questions: specs }) }], {
      schema: LlmScore,
      maxTokens: 4000,
      effort: "low",
    });
    const latency = Date.now() - t0;
    const byId = new Map(res.parsed!.answers.map((a) => [a.question_id, a]));
    const out: Record<string, Answer> = {};
    for (const [qid, q] of Object.entries(questions)) {
      const opts = optionsOf(q);
      const item = byId.get(qid);
      const probs = renormalise(Object.fromEntries((item?.probabilities ?? []).map((p) => [p.option, p.probability])), opts);
      const reason = item ? item.reason_code ?? "" : "insufficient_evidence";
      const base = { questionId: qid, primitive: q.type, reasonCode: reason, model: res.model, latencyMs: latency };
      if (q.type === "noul") {
        const p = clamp01(probs.true);
        const act = (q.actOn ?? ["true"]).map((k) => k.toLowerCase());
        out[qid] = { ...base, value: p >= 0.5 ? "true" : "false", probabilities: probs, pAct: clamp01(act.reduce((s, k) => s + (probs[k] ?? 0), 0)), confidence: Math.abs(2 * p - 1), score: null };
      } else if (q.type === "choice") {
        const chosen = Object.entries(probs).sort((a, b) => b[1] - a[1])[0][0];
        const act = q.actOn ?? [chosen];
        const n = opts.length;
        const confidence = n > 1 ? clamp01((n * Math.max(...Object.values(probs)) - 1) / (n - 1)) : 1;
        out[qid] = { ...base, value: chosen, probabilities: probs, pAct: clamp01(act.reduce((s, k) => s + (probs[k] ?? 0), 0)), confidence, score: null };
      } else {
        const expected = Object.entries(probs).reduce((s, [k, v]) => s + Number(k) * v, 0);
        const modal = Object.entries(probs).sort((a, b) => b[1] - a[1])[0][0];
        const act = q.actOn ?? ["2", "3"];
        const n = opts.length;
        const confidence = n > 1 ? clamp01((n * Math.max(...Object.values(probs)) - 1) / (n - 1)) : 1;
        out[qid] = { ...base, value: modal, probabilities: probs, pAct: clamp01(act.reduce((s, k) => s + (probs[k] ?? 0), 0)), confidence, score: expected };
      }
    }
    return out;
  }
}
