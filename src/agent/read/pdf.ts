/**
 * PDF -> per-page plain text + link annotations, using unpdf (a serverless build of pdf.js that runs
 * inside Workers). The page text is what the quote verifier checks claims against, so it is kept
 * exactly as extracted; markdown is built from it with <!-- page: N --> anchors.
 */
import { extractLinks, extractText, getDocumentProxy } from "unpdf";
import type { PageText } from "../types";

export interface PdfText {
  pages: PageText[];
  links: string[];
  pageCount: number;
}

const MIN_TEXT_CHARS = 25; // a page with less than this has no usable text layer (likely a scan)

export async function readPdf(bytes: Uint8Array): Promise<PdfText> {
  // pdf.js takes ownership of the buffer it is given, so hand it a copy.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const pages: PageText[] = text.map((t, i) => {
      const clean = t.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      return { number: i + 1, text: clean, noTextLayer: clean.replace(/\s/g, "").length < MIN_TEXT_CHARS };
    });
    let links: string[] = [];
    try {
      const res = await extractLinks(pdf);
      links = [...new Set(res.links.flat().filter((u) => /^https?:\/\//i.test(u)))];
    } catch {
      links = [];
    }
    return { pages, links, pageCount: totalPages };
  } finally {
    await Promise.resolve((pdf as { destroy?: () => unknown }).destroy?.()).catch(() => undefined);
  }
}

export const isPdf = (bytes: Uint8Array) =>
  bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Full markdown of a document with page anchors. */
export function pagesToMarkdown(pages: PageText[]): string {
  return pages.map((p) => `<!-- page: ${p.number} -->\n${p.text}`).join("\n\n");
}
