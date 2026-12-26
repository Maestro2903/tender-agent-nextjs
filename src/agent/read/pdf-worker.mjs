/**
 * Opens one PDF in a thread of its own (started by pdf.ts), and ends with it. pdf.js unpacks every picture on a
 * page, hundreds of MB for some tenders, and the memory only goes back when the thread is gone.
 * Plain JavaScript, so the thread does not have to load the TypeScript runner too.
 */
import { parentPort, workerData } from "node:worker_threads";
import { extractLinks, extractText, getDocumentProxy } from "unpdf";

const { job, bytes } = workerData;
parentPort.on("message", () => {}); // keeps the thread open while pdf.js works; pdf.ts ends it
const pdf = await getDocumentProxy(bytes); // the thread was given its own copy

async function text() {
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const links = await extractLinks(pdf).then((r) => r.links.flat(), () => []);
  return { totalPages, text, links };
}

/** For each page asked about: the share of it the largest picture covers, and how many lines are drawn on it. */
async function pictures(numbers) {
  const { OPS } = await import("unpdf/pdfjs");
  const out = [];
  try {
    for (const n of numbers) {
      const page = await pdf.getPage(n);
      const [x0, y0, x1, y1] = page.view, area = Math.abs((x1 - x0) * (y1 - y0)) || 1;
      const ops = await page.getOperatorList();
      const stack = [];
      let m = [1, 0, 0, 1, 0, 0], paths = 0, largest = 0;
      ops.fnArray.forEach((fn, i) => {
        const a = ops.argsArray[i];
        if (fn === OPS.save) stack.push(m);
        else if (fn === OPS.restore) m = stack.pop() ?? m;
        else if (fn === OPS.transform) m = [m[0] * a[0] + m[2] * a[1], m[1] * a[0] + m[3] * a[1], m[0] * a[2] + m[2] * a[3], m[1] * a[2] + m[3] * a[3], 0, 0];
        else if (fn === OPS.constructPath) paths++;
        else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) largest = Math.max(largest, Math.abs(m[0] * m[3] - m[1] * m[2]) / area);
      });
      out.push({ n, largest, paths });
      page.cleanup();
    }
  } catch {
    // a page PDF.js cannot analyse is simply not looked at
  }
  return out;
}

parentPort.postMessage(job.kind === "text" ? await text() : await pictures(job.pages));
