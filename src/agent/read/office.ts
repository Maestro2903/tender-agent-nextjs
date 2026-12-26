/**
 * Word (.docx) and Excel (.xlsx) files, which many buyers publish instead of a PDF. Their words are set again
 * as a plain PDF, so the reader, the quote check and the viewer work on them like on any other document. The
 * first line of every page says so: pictures and layout are only in the original.
 */
import { unzipSync } from "fflate";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const MAX_PART = 30 * 2 ** 20; // one part, unpacked
const MAX_LINES = 6000;
const NOT_LATIN = 0.15; // the standard fonts have no Hindi or Tamil: such a file is left for a person

const NAMED: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
const text = (xml: string) => xml.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|quot|apos|amp));/gi, (_, d?: string, x?: string, n?: string) => (n ? NAMED[n.toLowerCase()] : String.fromCodePoint(Math.min(0x10ffff, d ? Number(d) : parseInt(x!, 16)))));

function parts(bytes: Uint8Array, want: RegExp): Record<string, string> {
  const got = unzipSync(bytes, { filter: (f) => want.test(f.name) && f.originalSize <= MAX_PART });
  return Object.fromEntries(Object.entries(got).map(([k, v]) => [k, new TextDecoder().decode(v)]));
}

/** Paragraphs in order; the cells of a table row are put on one line. */
export function wordLines(bytes: Uint8Array): string[] {
  const xml = parts(bytes, /^word\/document\.xml$/)["word/document.xml"];
  if (!xml) return [];
  const say = (p: string) => text(p.replace(/<w:(?:tab|br|cr)\b[^>]*\/>/g, " ").replace(/<w:(?:instrText|delText)\b[\s\S]*?<\/w:(?:instrText|delText)>/g, "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
  const out: string[] = [];
  let row: string[] | null = null, cell: string[] = [];
  for (const m of xml.matchAll(/<w:tr\b[^>]*>|<\/w:tr>|<\/w:tc>|<w:p\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:p>)/g)) {
    if (m[0] === "</w:tr>") { if (row?.some(Boolean)) out.push(row.filter(Boolean).join(" | ")); row = null; }
    else if (m[0] === "</w:tc>") { row?.push(cell.filter(Boolean).join(" ")); cell = []; }
    else if (m[0].startsWith("<w:tr")) { row = []; cell = []; }
    else { const line = say(m[0]); if (row) cell.push(line); else if (line) out.push(line); }
  }
  return out;
}

/** Every sheet, a line for each row, with the result of a formula and not the formula. */
export function sheetLines(bytes: Uint8Array): string[] {
  const p = parts(bytes, /^xl\/(?:workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/);
  const runs = (x: string) => text([...x.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join("")).replace(/\s+/g, " ").trim();
  const shared = [...(p["xl/sharedStrings.xml"] ?? "").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => runs(m[1] ?? ""));
  const attr = (tag: string, k: string) => new RegExp(`\\b${k}="([^"]*)"`).exec(tag)?.[1] ?? "";
  const files = Object.fromEntries([...(p["xl/_rels/workbook.xml.rels"] ?? "").matchAll(/<Relationship\b[^>]*>/g)].map(([t]) => [attr(t, "Id"), attr(t, "Target").replace(/^\/?(?:xl\/)?/, "xl/")]));
  const out: string[] = [];
  for (const [tag] of (p["xl/workbook.xml"] ?? "").matchAll(/<sheet\b[^>]*>/g)) {
    const xml = p[files[attr(tag, "r:id")] ?? ""];
    if (!xml || /hidden/i.test(attr(tag, "state"))) continue;
    const lines: string[] = [];
    for (const [, row] of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [...row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, a, inner = ""]) => {
        const type = attr(` ${a}`, "t"), v = text(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
        return type === "s" ? shared[Number(v)] ?? "" : type === "inlineStr" ? runs(inner) : /^-?\d+\.\d{5,}$/.test(v) ? String(Math.round(Number(v) * 100) / 100) : v;
      });
      if (cells.some(Boolean)) lines.push(cells.filter(Boolean).join(" | "));
    }
    if (lines.length) out.push(`Sheet: ${text(attr(tag, "name"))}`, ...lines);
  }
  return out;
}

const plain = (s: string) => s.normalize("NFC").replace(/₹/g, "Rs.").replace(/[‐‑‒−]/g, "-").replace(/[●▪■◦➢✓]/g, "•").replace(/≥/g, ">=").replace(/≤/g, "<=").replace(/[\u200b-\u200f\ufeff]/g, "").replace(/[^\x20-\x7e\xa0-\xff–—‘’“”•…€™]/g, "?");

/** The file as a PDF of its words, or null when it holds none that can be set. */
export async function officePdf(name: string, bytes: Uint8Array): Promise<Uint8Array | null> {
  let lines: string[];
  try {
    lines = /\.docx$/i.test(name) ? wordLines(bytes) : /\.xlsx$/i.test(name) ? sheetLines(bytes) : [];
  } catch {
    return null; // damaged, or locked with a password
  }
  const all = lines.join(""), lost = plain(all).split("?").length - all.split("?").length;
  if (!all.length || lost / all.length > NOT_LATIN) return null;
  const cut = lines.length > MAX_LINES;
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), size = 9.5, lead = 13, left = 48, width = 595 - left * 2;
  doc.setTitle(plain(name));
  const head = plain(`Words of “${name.length > 70 ? `${name.slice(0, 67)}…` : name}”. Pictures and layout are only in the original file.`);
  let page = doc.addPage([595, 842]), y = 0;
  const top = () => { page.drawText(head, { x: left, y: 806, size: 7.5, font, color: rgb(0.45, 0.45, 0.45) }); y = 784; };
  const put = (s: string) => {
    if (y < 48) { page = doc.addPage([595, 842]); top(); }
    if (s) page.drawText(s, { x: left, y, size, font });
    y -= lead;
  };
  top();
  for (const line of cut ? [...lines.slice(0, MAX_LINES), "The file is longer than this. Open the original for the rest."] : lines) {
    let now = "";
    for (const word of plain(line).split(" ").flatMap((w) => w.match(/.{1,80}/g) ?? [])) {
      const next = now ? `${now} ${word}` : word;
      if (now && font.widthOfTextAtSize(next, size) > width) { put(now); now = word; } else now = next;
    }
    put(now);
    y -= 3;
  }
  return doc.save();
}
