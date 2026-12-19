/**
 * Model router. Every chat-style model call goes through here, and the model for each job comes from
 * Settings, so switching models is a setting, not a code change. (Jev is a typed decision API, not a
 * chat model, so it has its own port in ./jev.ts.)
 *
 * Providers, picked from the model id prefix:
 *   anthropic/<model>   Anthropic SDK; structured outputs (output_config.format) + prompt caching
 *   gemini/<model>      Google Generative Language REST API with a response JSON schema
 *   openrouter/<model>  OpenRouter chat completions with json_schema response format
 *   workers-ai/<model>  Workers AI through the AI binding (JSON mode); needs no third-party key
 *
 * When the provider for a job has no key set, the call goes to `settings.models.fallback` (Workers AI by
 * default) instead of failing, and the result names the model that really answered.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { priceFor, secret, type Settings } from "../settings";
import type { ModelCost } from "../types";

export type Role = "browser" | "extract" | "system2" | "chat" | "scorer";
export type Effort = "low" | "medium" | "high";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatOptions<T> {
  schema?: z.ZodType<T>;
  maxTokens?: number;
  model?: string; // overrides the role's model
  effort?: Effort;
  cacheFirstTurn?: boolean; // cache the first user turn (e.g. tender documents reused across questions)
}

export interface ChatResult<T> {
  text: string;
  parsed: T | null;
  model: string;
  fellBackFrom: string | null; // the configured model, when its key was missing
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number; // input tokens served from Claude's prompt cache (billed at a tenth)
  costUsd: number;
}

export class BudgetExceeded extends Error {}
export class ModelUnavailable extends Error {}

/** One spend cap per run, shared by every model call in that run. */
export class RunBudget {
  private byModel = new Map<string, ModelCost>();

  constructor(public capUsd: number, public spentUsd = 0, carried: ModelCost[] = []) {
    for (const c of carried) this.byModel.set(c.model, { ...c });
  }
  check() {
    if (this.capUsd > 0 && this.spentUsd >= this.capUsd) {
      throw new BudgetExceeded(`Model budget for this run ($${this.capUsd.toFixed(2)}) is used up`);
    }
  }
  record(usd: number, model = "unknown", inputTokens = 0, outputTokens = 0, cachedTokens = 0) {
    const cost = Math.max(0, usd || 0);
    this.spentUsd += cost;
    const m = this.byModel.get(model) ?? { model, calls: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0, usd: 0 };
    m.calls++;
    m.inputTokens += Math.max(0, inputTokens || 0);
    m.outputTokens += Math.max(0, outputTokens || 0);
    m.cachedTokens = (m.cachedTokens ?? 0) + Math.max(0, cachedTokens || 0);
    m.usd += cost;
    this.byModel.set(model, m);
  }
  /** Per-model spend, most expensive first (dollars rounded to 1/100 of a cent). */
  breakdown(): ModelCost[] {
    return [...this.byModel.values()]
      .map((m) => ({ ...m, usd: Math.round(m.usd * 10_000) / 10_000 }))
      .sort((a, b) => b.usd - a.usd || b.calls - a.calls);
  }
}

function roleModel(settings: Settings, role: Role): string {
  switch (role) {
    case "browser": return settings.models.browser;
    case "extract": return settings.models.extract;
    case "system2": return settings.models.system2;
    case "chat": return settings.models.chat;
    case "scorer": return settings.models.scorerLlm;
  }
}

// Models with server-side refusal fallback ("default" routes by refusal category).
const FALLBACK_MODELS = new Set(["claude-sonnet-5-5", "claude-opus-5-5", "claude-fable-5-2", "claude-fable-5-1", "claude-opus-5"]);

function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { target: "draft-2020-12" }) as Record<string, unknown>;
  delete js.$schema;
  return js;
}

function parseJson<T>(text: string, schema?: z.ZodType<T>): T | null {
  if (!schema) return null;
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    const r = schema.safeParse(JSON.parse(trimmed));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

const KEY_FOR: Record<string, string | null> = {
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  "workers-ai": null,
};

const split = (id: string) => {
  const slash = id.indexOf("/");
  return slash > 0 ? { provider: id.slice(0, slash), model: id.slice(slash + 1) } : { provider: "anthropic", model: id };
};

export class ChatRouter {
  private anthropic: Anthropic | null = null;

  constructor(private env: Env, public settings: Settings, public budget: RunBudget) {}

  private available(id: string): boolean {
    const { provider } = split(id);
    if (provider === "workers-ai") return !!(this.env as unknown as { AI?: unknown }).AI;
    const key = KEY_FOR[provider];
    return key ? !!secret(this.env, key) : false;
  }

  /** The model that will actually answer for a role (the configured one, or the fallback). */
  resolve(role: Role, override?: string): { id: string; fellBackFrom: string | null } {
    const configured = override ?? roleModel(this.settings, role);
    if (this.available(configured)) return { id: configured, fellBackFrom: null };
    const fb = this.settings.models.fallback;
    if (fb && fb !== configured && this.available(fb)) return { id: fb, fellBackFrom: configured };
    return { id: configured, fellBackFrom: null };
  }

  /** How many characters of tender text a role's model can take (Workers AI models have smaller windows). */
  budgetChars(role: Role): number {
    const { provider } = split(this.resolve(role).id);
    const base = this.settings.read.wholeDocBudgetChars;
    return provider === "workers-ai" ? Math.min(base, 45_000) : base;
  }

  async complete<T = unknown>(role: Role, system: string, turns: ChatTurn[], opts: ChatOptions<T> = {}): Promise<ChatResult<T>> {
    this.budget.check();
    const { id, fellBackFrom } = this.resolve(role, opts.model);
    const { provider, model } = split(id);
    let res: ChatResult<T>;
    if (provider === "anthropic") res = await this.callAnthropic(model, system, turns, opts, role);
    else if (provider === "gemini") res = await this.callGemini(model, system, turns, opts);
    else if (provider === "openrouter") res = await this.callOpenRouter(model, system, turns, opts);
    else if (provider === "workers-ai") res = await this.callWorkersAi(model, system, turns, opts);
    else throw new ModelUnavailable(`Unknown model provider in "${id}"`);
    res.fellBackFrom = fellBackFrom;
    const price = priceFor(id);
    if (!res.costUsd) res.costUsd = (res.inputTokens * price.inPerM + res.outputTokens * price.outPerM) / 1_000_000;
    this.budget.record(res.costUsd, id, res.inputTokens, res.outputTokens, res.cacheReadTokens ?? 0);
    if (opts.schema && res.parsed === null) {
      throw new ModelUnavailable(`${id} did not return output matching the schema`);
    }
    return res;
  }

  // ------------------------------------------------------------ Anthropic

  private async callAnthropic<T>(model: string, system: string, turns: ChatTurn[], opts: ChatOptions<T>, role: Role): Promise<ChatResult<T>> {
    const key = secret(this.env, "ANTHROPIC_API_KEY");
    if (!key) throw new ModelUnavailable("ANTHROPIC_API_KEY is not set");
    this.anthropic ??= new Anthropic({ apiKey: key, maxRetries: 2, timeout: 120_000 });
    const effort: Effort = opts.effort ?? (role === "extract" || role === "system2" ? "medium" : "low");
    const messages: Anthropic.Beta.BetaMessageParam[] = turns.map((t, i) => ({
      role: t.role,
      content:
        i === 0 && opts.cacheFirstTurn
          ? [{ type: "text" as const, text: t.content, cache_control: { type: "ephemeral" as const } }]
          : t.content,
    }));
    const useFallback = FALLBACK_MODELS.has(model);
    const params = {
      model,
      max_tokens: opts.maxTokens ?? 16_000,
      system: [{ type: "text" as const, text: system, cache_control: { type: "ephemeral" as const } }],
      messages,
      ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
      output_config: {
        effort,
        ...(opts.schema ? { format: betaZodOutputFormat(opts.schema as z.ZodType) } : {}),
      },
    };
    const client = this.anthropic;
    // Long outputs are streamed so a big max_tokens never hits an HTTP timeout.
    const res = opts.schema
      ? await client.beta.messages.parse(params as Parameters<typeof client.beta.messages.parse>[0])
      : await client.beta.messages.stream(params as Parameters<typeof client.beta.messages.stream>[0]).finalMessage();
    if (res.stop_reason === "refusal") {
      throw new ModelUnavailable(`${model} declined this request${res.stop_details?.category ? ` (${res.stop_details.category})` : ""}`);
    }
    if (res.stop_reason === "max_tokens") {
      throw new ModelUnavailable(`${model} ran out of output tokens (${opts.maxTokens ?? 16_000})`);
    }
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const u = res.usage;
    const price = priceFor(`anthropic/${res.model ?? model}`);
    const cacheRead = u.cache_read_input_tokens ?? 0;
    const cacheWrite = u.cache_creation_input_tokens ?? 0;
    const cost =
      (u.input_tokens * price.inPerM + cacheRead * price.inPerM * 0.1 + cacheWrite * price.inPerM * 1.25 + u.output_tokens * price.outPerM) /
      1_000_000;
    const parsedOutput = (res as { parsed_output?: T | null }).parsed_output ?? null;
    return {
      text,
      parsed: parsedOutput ?? parseJson(text, opts.schema),
      model: res.model ?? model,
      fellBackFrom: null,
      inputTokens: u.input_tokens + cacheRead + cacheWrite,
      outputTokens: u.output_tokens,
      cacheReadTokens: cacheRead,
      costUsd: cost,
    };
  }

  // ------------------------------------------------------------ Gemini

  private async callGemini<T>(model: string, system: string, turns: ChatTurn[], opts: ChatOptions<T>): Promise<ChatResult<T>> {
    const key = secret(this.env, "GEMINI_API_KEY");
    if (!key) throw new ModelUnavailable("GEMINI_API_KEY is not set");
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.content }] })),
      generationConfig: {
        maxOutputTokens: opts.maxTokens ?? 8_000,
        ...(opts.schema ? { responseMimeType: "application/json", responseJsonSchema: jsonSchemaOf(opts.schema) } : {}),
      },
    };
    const r = await fetchRetry(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new ModelUnavailable(`Gemini ${model} returned HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const data = (await r.json()) as {
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
    };
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const text = parts.filter((p) => !p.thought).map((p) => p.text ?? "").join("");
    const u = data.usageMetadata ?? {};
    return {
      text,
      parsed: parseJson(text, opts.schema),
      model: `gemini/${model}`,
      fellBackFrom: null,
      inputTokens: u.promptTokenCount ?? 0,
      outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
      costUsd: 0,
    };
  }

  // ------------------------------------------------------------ Workers AI

  private async callWorkersAi<T>(model: string, system: string, turns: ChatTurn[], opts: ChatOptions<T>): Promise<ChatResult<T>> {
    const ai = (this.env as unknown as { AI?: { run(model: string, input: Record<string, unknown>): Promise<WorkersAiResponse> } }).AI;
    if (!ai) throw new ModelUnavailable("The Workers AI binding (AI) is not configured");
    const input: Record<string, unknown> = {
      messages: [{ role: "system", content: system }, ...turns],
      max_tokens: Math.min(opts.maxTokens ?? 4000, 8000),
    };
    if (opts.schema) input.response_format = { type: "json_schema", json_schema: jsonSchemaOf(opts.schema) };
    let data: WorkersAiResponse;
    try {
      data = await ai.run(model, input);
    } catch (e) {
      throw new ModelUnavailable(`Workers AI ${model} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    const raw = data.response;
    const text = typeof raw === "string" ? raw : JSON.stringify(raw ?? "");
    let parsed: T | null = null;
    if (opts.schema) {
      const r = typeof raw === "object" && raw !== null ? opts.schema.safeParse(raw) : null;
      parsed = r?.success ? r.data : parseJson(text, opts.schema);
    }
    return {
      text,
      parsed,
      model: `workers-ai/${model}`,
      fellBackFrom: null,
      inputTokens: data.usage?.prompt_tokens ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
      costUsd: 0,
    };
  }

  // ------------------------------------------------------------ OpenRouter

  private async callOpenRouter<T>(model: string, system: string, turns: ChatTurn[], opts: ChatOptions<T>): Promise<ChatResult<T>> {
    const key = secret(this.env, "OPENROUTER_API_KEY");
    if (!key) throw new ModelUnavailable("OPENROUTER_API_KEY is not set");
    const body: Record<string, unknown> = {
      model,
      max_tokens: opts.maxTokens ?? 8_000,
      messages: [{ role: "system", content: system }, ...turns],
      usage: { include: true },
      ...(opts.schema
        ? { response_format: { type: "json_schema", json_schema: { name: "output", strict: true, schema: jsonSchemaOf(opts.schema) } } }
        : {}),
    };
    const r = await fetchRetry("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}`, "x-title": "Tender agent" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new ModelUnavailable(`OpenRouter ${model} returned HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const data = (await r.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    return {
      text,
      parsed: parseJson(text, opts.schema),
      model: `openrouter/${model}`,
      fellBackFrom: null,
      inputTokens: data.usage?.prompt_tokens ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
      costUsd: data.usage?.cost ?? 0,
    };
  }
}

export interface WorkersAiResponse {
  response?: unknown;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504, 524, 529]);

/** fetch with a timeout and two retries on transient errors (jittered backoff). */
export async function fetchRetry(
  url: string,
  init: RequestInit,
  opts: { retries?: number; timeoutMs?: number; baseDelayMs?: number; maxDelayMs?: number } = {},
): Promise<Response> {
  const retries = opts.retries ?? 2;
  const base = opts.baseDelayMs ?? 400;
  const cap = opts.maxDelayMs ?? 6000;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let retryAfterMs = 0;
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(opts.timeoutMs ?? 90_000) });
      if (!RETRYABLE.has(r.status) || attempt === retries) return r;
      retryAfterMs = (Number(r.headers.get("retry-after")) || 0) * 1000;
      lastErr = new Error(`HTTP ${r.status}`);
    } catch (e) {
      lastErr = e;
      if (attempt === retries) break;
    }
    const backoff = base * 2 ** attempt * (0.75 + Math.random() / 2);
    await new Promise((res) => setTimeout(res, Math.min(cap, Math.max(retryAfterMs, backoff))));
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
