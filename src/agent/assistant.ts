/**
 * The assistant: a lead agent that answers from our own data with the tools in tools.ts. For work on several
 * tenders it sends a reader to each at the same time (study_tenders) and puts their reports together; a simple
 * question stays with one agent. A page citation counts only if that page was read during this answer.
 */
import Anthropic from "@anthropic-ai/sdk";
import { clientSummary, getKb } from "./kb";
import { loadCompany } from "./kb/company";
import type { ChatTurn } from "./models/router";
import { systemPrompt } from "./prompts";
import { priceFor, secret } from "./settings";
import type { SpaceResult } from "./space";
import { TenderStore } from "./store";
import { line, toolsFor, when, type Desk, type Step } from "./tools";
import type { Claim } from "./types";

const MAX_STEPS = 14;
export type Live = { t: "step"; step: Step } | { t: "text"; d: string } | { t: "reset" };

/** The last line of an answer offers what to ask next: "NEXT: a | b | c". */
export function splitNext(text: string): { text: string; next: string[] } {
  const m = /\n+\**NEXT:\**\s*([^\n]+)\s*$/.exec(text);
  return m ? { text: text.slice(0, m.index).trim(), next: m[1].split("|").map((x) => x.trim().replace(/^["“]|["”]$/g, "")).filter((x) => x.length > 3 && x.length < 140).slice(0, 3) } : { text: text.trim(), next: [] };
}

export async function assist(desk: Omit<Desk, "step" | "kb">, question: string, history: ChatTurn[], about: string[] = [], live: (e: Live) => void = () => undefined, signal?: AbortSignal): Promise<SpaceResult> {
  const { env, settings } = desk, key = secret(env, "ANTHROPIC_API_KEY");
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set");
  const chat = settings.models.chat;
  const model = chat.startsWith("anthropic/") ? chat.slice("anthropic/".length) : "claude-sonnet-5-5"; // the tools need Claude
  const company = await loadCompany(env), steps = new Map<string, Step>();
  const { tools, pages, used, proposals, spend, total } = toolsFor({ ...desk, kb: getKb(), step: (s) => { steps.set(s.id, s); live({ t: "step", step: s }); } });
  const store = new TenderStore(env), subject = (await Promise.all(about.map((id) => store.get(id)))).filter((t) => !!t).map(line);
  const facts = [`Now: ${when(new Date().toISOString())}`, ...(subject.length ? [`This chat is about ${subject.length === 1 ? "this tender" : "these tenders"}: ${JSON.stringify(subject)}`] : [])];

  const client = new Anthropic({ apiKey: key, maxRetries: 2, timeout: 120_000 });
  const runner = client.beta.messages.toolRunner({
    model,
    stream: true,
    max_tokens: 16_000,
    max_iterations: MAX_STEPS,
    system: [{ type: "text", text: systemPrompt("assist", clientSummary(company)), cache_control: { type: "ephemeral" } }],
    cache_control: { type: "ephemeral" },
    output_config: { effort: "low" },
    tools,
    messages: [...history.filter((h) => h.content).slice(-8).map((h) => ({ role: h.role, content: h.content.replace(/\[c:[^\]]+\]/g, "").slice(0, 4000) })), { role: "user" as const, content: `${question}\n\n(${facts.join("\n")})` }],
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  }, { signal });
  let cachedTokens = 0;
  let last: Anthropic.Beta.Messages.BetaMessage | null = null;
  for await (const stream of runner) {
    let wrote = false;
    stream.on("text", (d) => {
      wrote = true;
      live({ t: "text", d });
    });
    const m = await stream.finalMessage();
    last = m;
    const u = m.usage, p = priceFor(`anthropic/${m.model}`), read = u.cache_read_input_tokens ?? 0;
    cachedTokens += read;
    spend((u.input_tokens * p.inPerM + read * p.inPerM * 0.1 + (u.cache_creation_input_tokens ?? 0) * p.inPerM * 1.25 + u.output_tokens * p.outPerM) / 1_000_000);
    if (wrote && m.stop_reason === "tool_use") live({ t: "reset" }); // words between look-ups are not the answer
  }
  if (last?.stop_reason === "refusal") throw new Error("The model declined this question");
  if (last?.stop_reason === "tool_use") throw new Error("That needed too many steps. Ask about fewer tenders at once");
  const { text, next } = splitNext(last?.content.map((b) => (b.type === "text" ? b.text : "")).join("") ?? "");
  if (!text) throw new Error("The model gave no answer");

  // [[tender|file|page]] becomes a link only when that page was really read
  const claims: Claim[] = [];
  const answer = text.replace(/\[\[([^|\]]+)\|([^|\]]+)\|(\d+)\]\]/g, (_, id: string, file: string, page: string) => {
    const quote = pages.get(`${id}|${file}|${page}`);
    if (quote === undefined) return "[unverified]";
    const claimId = `a-${claims.length + 1}`;
    claims.push({ claimId, tenderId: id, field: "answer", value: "", text: "", quote, fileId: file, page: Number(page), charStart: null, charEnd: null, status: "verified", source: "system2", model } as Claim);
    return `[c:${claimId}]`;
  });
  return { answer, claims, chunksRead: used, notInDocuments: false, model: last!.model, costUsd: total(), cachedTokens, steps: [...steps.values()], proposals, next };
}
