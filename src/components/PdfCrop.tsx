"use client";
/** A drawing cut straight out of the buyer's PDF, so what you see is the original. Click it for the full size. */
import { useEffect, useRef, useState } from "react";
import type { Figure } from "@/agent/types";
import { docViewUrl, fileUrl } from "@/lib/format";
import { Icon } from "./Icon";

type Pdf = import("pdfjs-dist").PDFDocumentProxy;
const open = new Map<string, Promise<Pdf>>(); // one download per file, however many drawings it holds
function load(src: string): Promise<Pdf> {
  let pdf = open.get(src);
  if (!pdf) {
    pdf = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      return pdfjs.getDocument({ url: src, disableRange: true, disableStream: true }).promise;
    });
    pdf.catch(() => open.delete(src));
    open.set(src, pdf);
  }
  return pdf;
}

async function draw(canvas: HTMLCanvasElement, src: string, f: Figure, width: number, gone: () => boolean) {
  const page = await (await load(src)).getPage(f.page);
  if (gone()) return;
  const [x0, y0, x1, y1] = f.box;
  const rotation = (page.rotate + f.turn) % 360;
  const base = page.getViewport({ scale: 1, rotation });
  const scale = Math.min(6, (width * Math.min(devicePixelRatio || 1, 2)) / (base.width * (x1 - x0)));
  const vp = page.getViewport({ scale, rotation, offsetX: -x0 * base.width * scale, offsetY: -y0 * base.height * scale });
  canvas.width = Math.round((x1 - x0) * base.width * scale);
  canvas.height = Math.round((y1 - y0) * base.height * scale);
  await page.render({ canvas, viewport: vp }).promise;
}

function Crop({ tenderId, figure, width }: { tenderId: string; figure: Figure; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"wait" | "ok" | "bad">("wait");
  useEffect(() => {
    let gone = false;
    const el = ref.current!;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      draw(el, fileUrl(tenderId, figure.fileId), figure, width, () => gone).then(() => !gone && setState("ok"), () => !gone && setState("bad"));
    }, { rootMargin: "300px" });
    io.observe(el);
    return () => {
      gone = true;
      io.disconnect();
    };
  }, [tenderId, figure, width]);
  return (
    <span className={`crop ${state}`}>
      <canvas ref={ref} role="img" aria-label={figure.title || "Drawing from the buyer's document"} />
      {state === "bad" && <span>The drawing could not be shown. Open the page instead.</span>}
    </span>
  );
}

export function Drawing({ tenderId, figure: f }: { tenderId: string; figure: Figure }) {
  const [big, setBig] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (big) dialog.current?.showModal();
  }, [big]);
  const name = [f.title, f.drawingNo].filter(Boolean).join(", ") || (f.kind === "photo" ? "Photo" : "Drawing");
  return (
    <figure className="drawing">
      <button type="button" onClick={() => setBig(true)} aria-label={`Enlarge ${name}`}><Crop tenderId={tenderId} figure={f} width={640} /><span className="zoomhint"><Icon name="maximize" size={14} /></span></button>
      <figcaption><span title={name}>{name}</span><a className="cite" href={docViewUrl(tenderId, f.fileId, f.page)}>p.{f.page} {f.fileId}</a></figcaption>
      {big && (
        <dialog ref={dialog} className="lightbox" aria-label={name} onClose={() => setBig(false)} onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
          <header><b>{name}</b><button type="button" className="btn sm" onClick={() => setZoomed(!zoomed)}><Icon name={zoomed ? "minus" : "plus"} size={13} />{zoomed ? "Fit" : "Full size"}</button><a className="btn sm" href={docViewUrl(tenderId, f.fileId, f.page)}><Icon name="file" size={13} />Open the page</a><button type="button" className="iconbtn" aria-label="Close" onClick={() => dialog.current?.close()}><Icon name="x" size={16} /></button></header>
          <div className={zoomed ? "zoomed" : undefined} onClick={() => setZoomed(!zoomed)}><Crop tenderId={tenderId} figure={f} width={1700} /></div>
        </dialog>
      )}
    </figure>
  );
}
