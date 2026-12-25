/**
 * Ask across everything: Claude answers with tools that look things up in our own data. Every tool only
 * reads. Nothing here can decide, price or submit, so a tender document that carries instructions has
 * nothing to act with. A page citation counts only if a tool showed that page during this answer.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { boardItems } from "../lib/board";
import { LANES, type LaneId } from "../lib/lanes";
import { priceOptions } from "./bids/pricing";
import { getDb } from "./db";
import { clientSummary, getKb } from "./kb";
import { BM25, tokenize } from "./kb/bm25";
import { companyDocContext, loadCompany } from "./kb/company";
import type { ChatTurn } from "./models/router";
import { systemPrompt } from "./prompts";
import { priceFor, secret, type Settings } from "./settings";
import type { SpaceResult } from "./space";
import { TenderStore } from "./store";
import { fmtIst } from "./time";
import type { Claim, Tender } from "./types";

const MAX_STEPS = 10;
/** With the weekday: a model gets it wrong when it has to work it out. */
const when = (iso: string | null) =>
  iso ? `${new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" }).format(new Date(iso))}, ${fmtIst(iso, { year: true })}` : "not stated";
const line = (t: Tender) => ({
  id: t.tenderId, number: t.listing.refNo, title: t.listing.title.slice(0, 160), buyer: t.listing.buyerOffice || t.listing.buyerOrg,
  place: t.fields.deliveryLocation || t.listing.location, closes: when(t.fields.bidEndAt ?? t.listing.bidEndAt),
  score: t.scorecard?.score ?? null, lane: t.scorecard?.decision ?? "not scored",
});

export async function assist(env: Env, settings: Settings, question: string, history: ChatTurn[]): Promise<SpaceResult> {
  const key = secret(env, "ANTHROPIC_API_KEY");
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set");
  const chat = settings.models.chat;
  const model = chat.startsWith("anthropic/") ? chat.slice("anthropic/".length) : "claude-sonnet-5-5"; // the tools need Claude
  const store = new TenderStore(env);
  const kb = getKb();
  const company = await loadCompany(env);
  const shown = new Set<string>();
  const used: string[] = [];
  const tender = async (id: string) => {
    const t = await store.get(id);
    if (!t) throw new Error(`No tender ${id}. Use search_tenders to find its id.`);
    return t;
  };
  const say = (v: unknown) => JSON.stringify(v);

  const tools = [
    betaZodTool({
      name: "search_tenders",
      description: "Find open tenders on the board. Leave text empty to list a whole lane. Returns up to 15, and how many match in all.",
      inputSchema: z.object({
        text: z.string().describe("Words in the title, buyer, place or bid number; empty for all"),
        lane: z.enum(LANES.map((l) => l.id) as [LaneId, ...LaneId[]]).describe("The board lane; 'all' for every open tender"),
        closing_within_days: z.number().nullable().describe("Only tenders that close within this many days from now, or null for all. This week is 7"),
        sort: z.enum(["score", "deadline", "newest"]).describe("Use score to find the best fits"),
      }),
      run: async (i) => {
        used.push("search_tenders");
        const r = await boardItems(env, { lane: i.lane, q: i.text, portal: "", sort: i.sort, size: 15, within: i.closing_within_days ?? undefined });
        return say({ matching: r.total, tenders: r.items.map((x) => ({ ...line(x.tender), decision: x.humanDecision })) });
      },
    }),
    betaZodTool({
      name: "get_tender",
      description: "Everything known about one tender: verified fields, eligibility checks against our company, the reasons for its score, and its documents.",
      inputSchema: z.object({ id: z.string() }),
      run: async ({ id }) => {
        used.push(`get_tender ${id}`);
        const t = await tender(id);
        const { claimIds: _, ...fields } = t.fields;
        return say({ ...line(t), fields, gates: t.scorecard?.gates.map((g) => ({ check: g.label, status: g.status, asks: g.required, we_have: g.ours })), reasons: t.scorecard?.reasons, documents: t.documents.map((d) => ({ file: d.fileId, kind: d.kind, pages: d.pages })) });
      },
    }),
    betaZodTool({
      name: "search_documents",
      description: "Search inside one tender's PDFs and get the best matching pages. Use it before stating what a document says.",
      inputSchema: z.object({ id: z.string(), query: z.string() }),
      run: async ({ id, query }) => {
        used.push(`search_documents ${id}`);
        const pages = (await store.loadReads(await tender(id))).flatMap((r) => r.pages.map((p) => ({ file: r.fileId, page: p.number, text: p.text })));
        if (!pages.length) return "This tender has no documents saved.";
        const scores = new BM25(pages.map((p) => tokenize(p.text))).scores(tokenize(query));
        const best = pages.map((p, i) => ({ p, s: scores[i] })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 5).map((x) => x.p);
        best.forEach((p) => shown.add(`${id}|${p.file}|${p.page}`));
        return best.length ? say(best.map((p) => ({ ...p, text: p.text.slice(0, 4000) }))) : "Nothing in the documents matches.";
      },
    }),
    betaZodTool({
      name: "search_company_documents",
      description: "Search our own uploaded documents: brochures, certificates, work orders, financial statements.",
      inputSchema: z.object({ query: z.string() }),
      run: async ({ query }) => {
        used.push("search_company_documents");
        return (await companyDocContext(env, query)) || "Nothing in our documents matches.";
      },
    }),
    betaZodTool({
      name: "search_catalogue",
      description: "Products we make that match a description, with sizes, standards, unit price range in rupees and monthly capacity.",
      inputSchema: z.object({ query: z.string() }),
      run: async ({ query }) => {
        used.push("search_catalogue");
        return say(kb.search(query, 6).map(({ product: p }) => ({ name: p.name, size_mm: p.dimensions_mm, materials: p.materials, standards: p.standards, unit_price_inr: p.unit_price_inr, monthly_capacity: p.monthly_capacity })));
      },
    }),
    betaZodTool({
      name: "price_options",
      description: "Our price options for a tender in rupees, from our catalogue range and the tender's quantities, before GST and freight. A person chooses the amount; never recommend one that is not listed.",
      inputSchema: z.object({ id: z.string() }),
      run: async ({ id }) => {
        used.push(`price_options ${id}`);
        return say(priceOptions(await tender(id), kb));
      },
    }),
    betaZodTool({
      name: "list_bids",
      description: "Bids people have started, with their status and approved amount.",
      inputSchema: z.object({}),
      run: async () => {
        used.push("list_bids");
        return say((await (await getDb(env)).prepare("SELECT b.tender_id, t.title, b.mode, b.status, b.amount, b.approved_by FROM bids b JOIN tenders t ON t.tender_id = b.tender_id WHERE b.status != 'withdrawn' ORDER BY b.updated_at DESC LIMIT 40").all()).results);
      },
    }),
  ];

  const client = new Anthropic({ apiKey: key, maxRetries: 2, timeout: 120_000 });
  const runner = client.beta.messages.toolRunner({
    model,
    max_tokens: 16_000,
    max_iterations: MAX_STEPS,
    system: [{ type: "text", text: systemPrompt("assist", clientSummary(company)), cache_control: { type: "ephemeral" } }],
    cache_control: { type: "ephemeral" },
    output_config: { effort: "low" },
    tools,
    messages: [...history.filter((h) => h.content).slice(-8).map((h) => ({ role: h.role, content: h.content.replace(/\[c:[^\]]+\]/g, "").slice(0, 4000) })), { role: "user" as const, content: `${question}\n\n(Now: ${when(new Date().toISOString())})` }],
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });
  let costUsd = 0;
  let cachedTokens = 0;
  let last: Anthropic.Beta.Messages.BetaMessage | null = null;
  for await (const m of runner) {
    last = m;
    const u = m.usage;
    const p = priceFor(`anthropic/${m.model}`);
    const read = u.cache_read_input_tokens ?? 0;
    cachedTokens += read;
    costUsd += (u.input_tokens * p.inPerM + read * p.inPerM * 0.1 + (u.cache_creation_input_tokens ?? 0) * p.inPerM * 1.25 + u.output_tokens * p.outPerM) / 1_000_000;
  }
  if (last?.stop_reason === "refusal") throw new Error("The model declined this question");
  if (last?.stop_reason === "tool_use") throw new Error("That needed too many steps. Ask about fewer tenders at once");
  const text = last?.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  if (!text) throw new Error("The model gave no answer");

  // [[tender|file|page]] becomes a link only when that page was really read
  const claims: Claim[] = [];
  const answer = text.replace(/\[\[([^|\]]+)\|([^|\]]+)\|(\d+)\]\]/g, (_, id: string, file: string, page: string) => {
    if (!shown.has(`${id}|${file}|${page}`)) return "[unverified]";
    const claimId = `a-${claims.length + 1}`;
    claims.push({ claimId, tenderId: id, field: "answer", value: "", text: "", quote: "", fileId: file, page: Number(page), charStart: null, charEnd: null, status: "verified", source: "system2", model } as Claim);
    return `[c:${claimId}]`;
  });
  return { answer, claims, chunksRead: used, notInDocuments: false, model: last!.model, costUsd, cachedTokens };
}
