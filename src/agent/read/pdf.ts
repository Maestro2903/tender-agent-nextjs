/**
 * PDF -> per-page plain text + link annotations, using unpdf (a serverless build of pdf.js), in a thread of its own (pdf-worker.mjs). The page text is what the quote verifier checks claims against, so it is kept
 * exactly as extracted; markdown is built from it with <!-- page: N --> anchors.
 */
import { Worker } from "node:worker_threads";
import type { PageText } from "../types";

export interface PdfText {
  pages: PageText[];
  links: string[];
  pageCount: number;
}

const MIN_TEXT_CHARS = 25; // a page with less than this has no usable text layer (likely a scan)

type Job = { kind: "text" } | { kind: "pictures"; pages: number[] };
export interface PageDrawing { n: number; largest: number; paths: number }
interface RawText { totalPages: number; text: string[]; links: string[] }

const TOO_LONG_MS = 3 * 60_000;
let line: Promise<unknown> = Promise.resolve(); // one PDF at a time: two large ones together would not fit

/** Runs in a thread that ends with the job, so that what the PDF took goes back to the server. */
function inThread<T>(job: Job, bytes: Uint8Array): Promise<T> {
  const run = () => new Promise<T>((done, fail) => {
    const own = new Uint8Array(bytes); // pdf.js takes the buffer it is given
    const w = new Worker(new URL("./pdf-worker.mjs", import.meta.url), { workerData: { job, bytes: own }, transferList: [own.buffer], execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 192 } });
    const timer = setTimeout(() => end(() => fail(new Error("The PDF took too long to open"))), TOO_LONG_MS);
    let over = false; // only the first of answer, error, exit and the time limit counts
    const end = (then: () => void) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      void w.terminate().then(then, then); // the next one starts when this one's memory is back
    };
    w.once("message", (m: T) => end(() => done(m)));
    w.once("error", (e) => end(() => fail(e)));
    w.once("exit", () => end(() => fail(new Error("The PDF could not be opened"))));
  });
  const next = line.then(run, run);
  line = next.catch(() => undefined);
  return next;
}

export async function readPdf(bytes: Uint8Array): Promise<PdfText> {
  const { totalPages, text, links } = await inThread<RawText>({ kind: "text" }, bytes);
  const pages: PageText[] = text.map((t, i) => {
    const clean = t.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    return { number: i + 1, text: clean, noTextLayer: clean.replace(/\s/g, "").length < MIN_TEXT_CHARS };
  });
  return { pages, links: [...new Set(links.filter((u) => /^https?:\/\//i.test(u)))], pageCount: totalPages };
}

/** What is drawn on these pages, for the ones worth looking at. */
export const pageDrawings = (bytes: Uint8Array, pages: number[]): Promise<PageDrawing[]> =>
  pages.length ? inThread<PageDrawing[]>({ kind: "pictures", pages }, bytes).catch(() => []) : Promise.resolve([]);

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
