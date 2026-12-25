/**
 * The agent space: ask about one tender, compare two, or have the agent dig out every detail of one.
 * Every tender is already a folder of capped markdown, so the agent reads only what it needs: the whole
 * tender when it fits the budget, otherwise the BM25-best chunks for the question. Every factual sentence
 * cites {tender, file, page, quote}; citations are verified against the page text, and an unverifiable
 * one is shown as unverified, never as a link.
 */
import { z } from "zod";
import { clientSummary } from "./kb";
import { companyDocContext, loadCompany } from "./kb/company";
import { systemPrompt } from "./prompts";
import { BM25, tokenize } from "./kb/bm25";
import { runbook } from "./text";
import { ChatRouter, RunBudget, type ChatTurn } from "./models/router";
import type { Settings } from "./settings";
import type { Proposal, Step } from "./tools";
import { TenderStore } from "./store";
import { fmtIst } from "./time";
import type { Chunk, Claim, PageText, Tender } from "./types";
import { verifyClaims } from "./verify/verifier";

const MAX_CONTEXT = 90_000;
const TOP_K = 8;

const Answer = z.object({
  answer: z.string(),
  citations: z.array(z.object({ n: z.number().int(), tender_id: z.string(), file_id: z.string(), page: z.number().int(), quote: z.string() })),
  not_in_documents: z.boolean(),
});

export interface SpaceResult {
  answer: string; // markdown with [c:<claimId>] markers for verified citations and [unverified] for the rest
  claims: Claim[];
  chunksRead: string[];
  notInDocuments: boolean;
  model: string;
  costUsd: number;
  cachedTokens?: number; // input tokens served from the prompt cache on this answer
  steps?: Step[]; // what was looked up, as the person saw it
  proposals?: Proposal[]; // cards that wait for a click
  next?: string[]; // what to ask next
}

function header(t: Tender): string {
  const l = t.listing;
  const s = t.scorecard;
  const lines = [
    `# Tender ${t.tenderId} (${l.refNo}) v${t.version}`,
    `Title: ${l.title}`,
    `Buyer: ${[l.buyerOrg, l.buyerDept, l.buyerOffice].filter(Boolean).join(", ")}`,
    `Closes: ${fmtIst(t.fields.bidEndAt ?? l.bidEndAt, { year: true }) || "unknown"}`,
  ];
  if (s) {
    lines.push(`Agent score: ${s.score} (${s.scoreMin}-${s.scoreMax}), decision: ${s.decision}; reasons: ${s.reasons.slice(0, 4).join("; ")}`);
    lines.push(`Gates: ${s.gates.map((g) => `${g.label}=${g.status}`).join(", ")}`);
  }
  return lines.join("\n");
}

export async function ask(env: Env, settings: Settings, tenderIds: string[], question: string, history: ChatTurn[] = []): Promise<SpaceResult> {
  const store = new TenderStore(env);
  const tenders = (await Promise.all(tenderIds.slice(0, 3).map((id) => store.get(id)))).filter((t): t is Tender => !!t);
  if (!tenders.length) return { answer: "I could not find those tenders.", claims: [], chunksRead: [], notInDocuments: true, model: "", costUsd: 0 };

  const reads = new Map(await Promise.all(tenders.map(async (t) => [t.tenderId, await store.loadReads(t)] as const)));
  const hist = history.filter((h) => h.content).slice(-8).map((h) => ({ role: h.role, content: h.content.slice(0, 4000) }));
  const fixed = 6000 + runbook.length + hist.reduce((s, h) => s + h.content.length, 0) + question.length;
  const router = new ChatRouter(env, settings, new RunBudget(0));
  const budget = Math.max(8_000, Math.min(router.budgetChars("chat"), MAX_CONTEXT) - fixed);
  const total = [...reads.values()].flat().reduce((s, r) => s + r.chunks.reduce((a, c) => a + c.chars, 0), 0);
  const perTender = Math.floor(budget / tenders.length);

  const [company, companyDocs] = await Promise.all([loadCompany(env), companyDocContext(env, question)]);
  // the company profile sits in the cached system prompt; question-matched company documents go here
  const system = `${systemPrompt("ask", clientSummary(company))}\n\n${runbook}`;
  const parts: string[] = [];
  if (companyDocs) parts.push(`# Our company documents (knowledge base, not a tender)\n${companyDocs}`);
  const chunksRead: string[] = [];
  for (const t of tenders) {
    parts.push(header(t));
    let chunks: Chunk[] = (reads.get(t.tenderId) ?? []).flatMap((r) => r.chunks);
    if (total > budget && chunks.length) {
      const bm = new BM25(chunks.map((c) => tokenize(c.text)));
      const scores = bm.scores(tokenize(question));
      const k = Math.max(2, Math.floor(TOP_K / tenders.length));
      const picked: Chunk[] = [];
      let used = 0;
      for (const { c } of chunks.map((c, i) => ({ c, s: scores[i] })).sort((a, b) => b.s - a.s)) {
        if (picked.length >= k) break;
        if (used + c.chars > perTender && picked.length) continue;
        const take = used + c.chars > perTender ? { ...c, text: c.text.slice(0, perTender), chars: perTender } : c;
        picked.push(take);
        used += take.chars;
      }
      chunks = picked.sort((a, b) => (a.fileId === b.fileId ? a.index - b.index : a.fileId.localeCompare(b.fileId)));
    }
    if (!chunks.length) parts.push("(No documents were downloaded for this tender; only the listing above is available.)");
    for (const c of chunks) {
      parts.push(`<document tender_id="${t.tenderId}" file_id="${c.fileId}" pages="${c.pageStart}-${c.pageEnd}">\n${c.text}\n</document>`);
      chunksRead.push(`${t.tenderId}/${c.chunkId}`);
    }
  }

  const turns: ChatTurn[] = [{ role: "user", content: `Tender documents:\n${parts.join("\n\n")}` }];
  if (hist.length) {
    turns.push({ role: "assistant", content: "I have read the documents. What would you like to know?" });
    for (const h of hist) turns.push(h);
  }
  if (turns[turns.length - 1].role === "user") turns.push({ role: "assistant", content: "Understood." });
  turns.push({ role: "user", content: question });
  const res = await router.complete("chat", system, turns, { schema: Answer, maxTokens: 4000, effort: "medium", cacheFirstTurn: true });
  const out = res.parsed!;

  const pages: Record<string, PageText[]> = {};
  for (const t of tenders) for (const r of reads.get(t.tenderId) ?? []) pages[`${t.tenderId}/${r.fileId}`] = r.pages;
  const prefix = crypto.randomUUID().slice(0, 8);
  const claims = verifyClaims(
    out.citations.map((c) => ({
      claimId: `q-${prefix}-${c.n}`,
      tenderId: c.tender_id,
      field: "answer",
      value: "",
      text: String(c.n),
      quote: c.quote,
      fileId: `${c.tender_id}/${c.file_id}`,
      page: Math.max(1, c.page),
      charStart: null,
      charEnd: null,
      status: "unchecked",
      source: "system2",
      model: res.model,
    })),
    pages,
  ).map((c) => ({ ...c, fileId: c.fileId.split("/").slice(1).join("/") }));
  const byN = new Map(claims.map((c) => [c.text, c]));
  const answer = out.answer.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (_, nums: string) =>
    [...new Set(nums.split(/\s*,\s*/).map((n) => {
      const c = byN.get(n);
      return c && (c.status === "verified" || c.status === "moved") ? `[c:${c.claimId}]` : "[unverified]";
    }))].join(""),
  );
  return { answer, claims, chunksRead, notInDocuments: out.not_in_documents, model: res.model, costUsd: res.costUsd, cachedTokens: res.cacheReadTokens ?? 0 };
}
