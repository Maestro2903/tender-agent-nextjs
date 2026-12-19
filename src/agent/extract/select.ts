/**
 * Which chunks a model reads. Short tenders are sent whole (retrieval cost 17 F1 points in the one
 * ablation study we found); long ones send the cover chunk, every chunk whose head mentions a critical
 * section (dates, eligibility, EMD, BoQ, ...), then the BM25-best of the rest, inside a character budget.
 */
import { BM25, tokenize } from "../kb/bm25";
import type { Chunk, ReadResult } from "../types";

const ALWAYS_READ =
  /(critical\s+dates|bid\s+end|bid\s+opening|pre[-\s]?bid|eligib|pre[-\s]?qualification|turnover|experience|earnest\s+money|\bemd\b|\bboq\b|bill\s+of\s+quantit|schedule\s+of\s+quantit|corrigend|amendment|\bbis\b|\bisi\b|\boem\b|authoris|authoriz|consignee|delivery)/i;

const QUERY =
  "bid end date opening prebid EMD earnest money MSE exemption startup turnover OEM authorisation BIS ISI standard delivery location days BOQ quantity item";

export const allChunks = (reads: ReadResult[]): Chunk[] => reads.flatMap((r) => r.chunks);

export function selectChunks(chunks: Chunk[], budgetChars: number, query = QUERY, k = 8): Chunk[] {
  if (!chunks.length) return [];
  if (chunks.reduce((s, c) => s + c.chars, 0) <= budgetChars) return chunks;
  const picked: Chunk[] = [];
  const ids = new Set<string>();
  let used = 0;
  const add = (c: Chunk) => {
    if (ids.has(c.chunkId + c.fileId) || used + c.chars > budgetChars) return;
    picked.push(c);
    ids.add(c.chunkId + c.fileId);
    used += c.chars;
  };
  for (const c of chunks) if (c.index === 0 || ALWAYS_READ.test(c.text.slice(0, 800))) add(c);
  const rest = chunks.filter((c) => !ids.has(c.chunkId + c.fileId));
  if (rest.length && used < budgetChars) {
    const bm = new BM25(rest.map((c) => tokenize(c.text)));
    const scores = bm.scores(tokenize(query));
    rest
      .map((c, i) => ({ c, s: scores[i] }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, k)
      .forEach((x) => add(x.c));
  }
  return picked.sort((a, b) => (a.fileId === b.fileId ? a.index - b.index : a.fileId.localeCompare(b.fileId)));
}

export const docBlock = (c: Chunk) => `[file_id=${c.fileId} | chunk=${c.chunkId} | pages=${c.pageStart}-${c.pageEnd}]\n${c.text}`;
