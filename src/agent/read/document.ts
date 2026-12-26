/** Reads one saved PDF into pages, chunks and header fields. Used by a run and by "Read the documents". */
import type { ChatRouter } from "../models/router";
import type { Settings } from "../settings";
import type { TenderStore } from "../store";
import type { DocumentFile, ReadResult, Tender } from "../types";
import { chunkPages } from "./chunker";
import { gemHeaderFields, stripGemarptsPages } from "./gem";
import { readScans } from "./ocr";
import { readPdf } from "./pdf";

export interface ReadOptions {
  looks: number; // pages that may still be looked at for this tender
  affordable: () => boolean;
  onHeader: (h: Record<string, string>) => void;
  onPages?: (done: number, total: number) => Promise<void> | void;
}
export interface DocumentRead {
  state: "same" | "missing" | "read" | "skipped"; // skipped: opening it stopped the server before
  pages: number;
  looked: number;
  read: number;
  figures: number;
  unread: number; // pages no reader could read, or that there was no budget for
  stopped: boolean;
  problem: string | null;
  warnings: string[];
}

export async function readDocument(ctx: { store: TenderStore; router: ChatRouter; settings: Settings }, t: Tender, d: DocumentFile, opts: ReadOptions): Promise<DocumentRead> {
  const none = { pages: 0, looked: 0, read: 0, figures: 0, unread: 0, stopped: false, problem: null, warnings: [] };
  const existing = await ctx.store.loadRead(t.tenderId, d.fileId);
  const same = existing?.sha256 === d.sha256 ? existing : null;
  if (same && !same.pages.some((p) => !p.looked && (p.noTextLayer || d.kind !== "bid"))) return { state: "same", ...none, pages: same.pages.length };
  const bytes = await ctx.store.fileBytes(d.key);
  if (!bytes) return { state: "missing", ...none };
  if ((await ctx.store.opening(d.key)) > 2) {
    await ctx.store.opened();
    return { state: "skipped", ...none };
  }
  const pdf = await readPdf(bytes).catch(async (e: Error & { code?: string }) => {
    await ctx.store.opened(); // the server is still here, so this try does not count
    if (e.code === "ERR_WORKER_OUT_OF_MEMORY") return null;
    throw e;
  });
  if (!pdf) return { state: "skipped", ...none };
  const warnings: string[] = [];
  let pages = pdf.pages;
  let header: Record<string, string> = {};
  const looksLikeGemBid = /Bid\s+Number:?\s*GEM\/\d{4}\/[BR]\/\d+/i.test(pages.slice(0, 2).map((p) => p.text).join("\n"));
  if ((t.listing.portal === "gem" && d.kind === "bid") || looksLikeGemBid) {
    header = gemHeaderFields(pages);
    opts.onHeader(header);
    const stripped = stripGemarptsPages(pages);
    if (stripped.removed) warnings.push("Removed GeM's unrelated GeMARPTS search block");
    pages = stripped.pages;
  }
  // pages an earlier try already looked at keep what it found, so nothing is paid for twice
  if (same) pages = pages.map((p) => same.pages.find((o) => o.number === p.number && o.looked) ?? p);
  const save = (now: typeof pages, notes: string[]) => {
    const r: ReadResult = { tenderId: t.tenderId, fileId: d.fileId, sha256: d.sha256, pages: now, chunks: chunkPages(t.tenderId, d.fileId, now, ctx.settings.read), headerFields: header, links: pdf.links, warnings: notes };
    return ctx.store.saveRead(r);
  };
  const out: DocumentRead = { state: "read", ...none, pages: pages.length, warnings };
  // GeM prints its bid documents itself, so only their scanned pages need a look
  if (d.kind !== "bid" || pages.some((p) => p.noTextLayer && !p.looked)) {
    const seen = await readScans(ctx.router, d.fileId, bytes, pages, {
      allowed: opts.looks,
      affordable: opts.affordable,
      onBatch: async (now, done, total) => {
        await save(now, warnings);
        await opts.onPages?.(done, total);
      },
    });
    out.looked = seen.pages.filter((p, i) => p.looked && !pages[i].looked).length;
    pages = seen.pages;
    Object.assign(out, { read: seen.read, figures: seen.figures, unread: seen.left, stopped: seen.stopped, problem: seen.problem });
  }
  const scans = pages.filter((p) => p.noTextLayer && !p.ocr).length;
  if (scans) warnings.push(`${scans} of ${pages.length} pages are scans nobody has read yet; a person should read those pages`);
  await save(pages, warnings);
  await ctx.store.opened();
  return out;
}
