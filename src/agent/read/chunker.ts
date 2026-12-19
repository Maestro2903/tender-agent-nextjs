/**
 * Capped, page-aware chunks. Models get worse as the input grows and when the part that matters sits
 * in the middle, so every chunk stays under a fixed size and the agent pulls only the chunks it needs.
 *
 * Rules: cap at `chunkChars` (`chunkCharsDevanagari` when more than 30% of the text is Devanagari);
 * break between paragraphs, then between lines; never inside a line unless one line alone is over the
 * cap (then the chunk is marked `truncated`); every chunk carries its page range and page anchors.
 */
import type { Chunk, PageText } from "../types";
import type { ReadConfig } from "../settings";

const DEVANAGARI = /[\u0900-\u097F]/g;

function devanagariRatio(text: string): number {
  const nonSpace = text.replace(/\s/g, "").length;
  if (!nonSpace) return 0;
  return (text.match(DEVANAGARI)?.length ?? 0) / nonSpace;
}

interface Piece {
  text: string;
  page: number;
  truncated: boolean;
}

/** Split a page into paragraph pieces, and over-long paragraphs into lines, then hard cuts. */
function piecesOf(page: PageText, cap: number): Piece[] {
  const out: Piece[] = [];
  for (const para of page.text.split(/\n{2,}/)) {
    if (!para.trim()) continue;
    if (para.length <= cap) {
      out.push({ text: para, page: page.number, truncated: false });
      continue;
    }
    let buf = "";
    for (const line of para.split("\n")) {
      if (line.length > cap) {
        if (buf) out.push({ text: buf, page: page.number, truncated: false });
        buf = "";
        for (let i = 0; i < line.length; i += cap) out.push({ text: line.slice(i, i + cap), page: page.number, truncated: true });
        continue;
      }
      if (buf.length + line.length + 1 > cap) {
        out.push({ text: buf, page: page.number, truncated: false });
        buf = line;
      } else {
        buf = buf ? `${buf}\n${line}` : line;
      }
    }
    if (buf) out.push({ text: buf, page: page.number, truncated: false });
  }
  return out;
}

export function chunkPages(tenderId: string, fileId: string, pages: PageText[], cfg: ReadConfig): Chunk[] {
  const all = pages.map((p) => p.text).join("\n");
  const cap = devanagariRatio(all) > 0.3 ? Math.min(cfg.chunkChars, cfg.chunkCharsDevanagari) : cfg.chunkChars;
  const anchorRoom = 40;
  const pieces = pages.flatMap((p) => piecesOf(p, cap - anchorRoom * 2));

  const chunks: Omit<Chunk, "total">[] = [];
  let parts: string[] = [];
  let len = 0;
  let pageStart = 0;
  let pageEnd = 0;
  let lastPage = 0;
  let truncated = false;
  const flush = () => {
    if (!parts.length) return;
    const text = parts.join("\n\n");
    const index = chunks.length;
    chunks.push({
      tenderId,
      fileId,
      chunkId: `${fileId}-c${String(index).padStart(3, "0")}`,
      index,
      pageStart,
      pageEnd,
      text,
      chars: text.length,
      truncated,
    });
    parts = [];
    len = 0;
    lastPage = 0;
    truncated = false;
  };
  for (const piece of pieces) {
    const anchor = piece.page !== lastPage ? `<!-- page: ${piece.page} -->\n` : "";
    const add = anchor.length + piece.text.length + 2;
    if (len + add > cap) flush();
    const anchorNow = piece.page !== lastPage ? `<!-- page: ${piece.page} -->\n` : "";
    if (!parts.length) pageStart = piece.page;
    parts.push(anchorNow + piece.text);
    len += anchorNow.length + piece.text.length + 2;
    pageEnd = piece.page;
    lastPage = piece.page;
    truncated ||= piece.truncated;
  }
  flush();
  return chunks.map((c) => ({ ...c, total: chunks.length }));
}
