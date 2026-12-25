/**
 * The PDF viewer in the browser, drawn with PDF.js: pages fit the panel, are drawn as they scroll near, and
 * a fact clicked in the side list jumps to its page and highlights the quote.
 */
import * as pdfjs from "pdfjs-dist";

// 100% means a page at its printed size on a 96 dpi screen (PDF points are 1/72 inch).
const CSS_UNITS = 96 / 72;
const STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

export function initPdfViewer(): () => void {
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const box = document.querySelector<HTMLElement>("[data-pdf]");
  if (!box) return () => {};
  const scroller = box.querySelector<HTMLElement>("[data-pdf-scroll]")!;
  const holder = box.querySelector<HTMLElement>("[data-pdf-pages]")!;
  const loading = box.querySelector<HTMLElement>("[data-pdf-loading]")!;
  const fallback = box.querySelector<HTMLElement>("[data-pdf-fallback]")!;
  const input = document.querySelector<HTMLInputElement>("#pg");
  const newTab = document.querySelector<HTMLAnchorElement>("[data-pdf-newtab]");
  const zoomLabel = document.querySelector<HTMLButtonElement>("[data-zoom=fit]");
  const src = box.dataset.src!;

  holder.replaceChildren();
  const task = pdfjs.getDocument({ url: src, disableRange: true, disableStream: true });
  const ac = new AbortController();
  const { signal } = ac;
  const path = location.pathname;
  const quiet = (e: unknown) => {
    if (!signal.aborted) throw e; // leaving while a page is being drawn stops PDF.js mid-way; nobody is waiting for it
  };
  let stopObservers = () => {};
  const start = async () => {
  let pdf: pdfjs.PDFDocumentProxy;
  try {
    pdf = await task.promise;
  } catch {
    if (signal.aborted) return;
    scroller.hidden = true;
    fallback.hidden = false;
    return;
  }
  if (signal.aborted) return;
  loading.hidden = true;

  const first = await pdf.getPage(1);
  if (signal.aborted) return;
  const base = first.getViewport({ scale: 1 });
  let mode: "fit" | number = "fit";
  let scale = 1;
  const fitScale = () => Math.max(0.3, (scroller.clientWidth - 40) / base.width);
  const setScale = () => {
    scale = mode === "fit" ? fitScale() : mode;
    if (zoomLabel) zoomLabel.textContent = mode === "fit" ? "Fit" : `${Math.round((scale / CSS_UNITS) * 100)}%`;
  };
  setScale();

  // One sized slot per page; a page is drawn when it scrolls near and dropped back to a slot far away.
  type Slot = { el: HTMLDivElement; n: number; drawn: number; task: pdfjs.RenderTask | null };
  const slots: Slot[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const el = document.createElement("div");
    el.className = "pdfpage";
    el.dataset.page = String(n);
    el.setAttribute("aria-label", `Page ${n}`);
    holder.appendChild(el);
    slots.push({ el, n, drawn: 0, task: null });
  }
  const sizeSlot = (s: Slot, w = base.width, h = base.height) => {
    s.el.style.width = `${Math.floor(w * scale)}px`;
    s.el.style.height = `${Math.floor(h * scale)}px`;
    s.el.style.setProperty("--scale-factor", String(scale));
  };
  slots.forEach((s) => sizeSlot(s));

  const draw = async (s: Slot) => {
    if (s.drawn === scale) return;
    s.drawn = scale;
    s.task?.cancel();
    const page = await pdf.getPage(s.n);
    const vp = page.getViewport({ scale });
    sizeSlot(s, vp.width / scale, vp.height / scale);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(vp.width * dpr);
    canvas.height = Math.floor(vp.height * dpr);
    canvas.style.width = `${Math.floor(vp.width)}px`;
    canvas.style.height = `${Math.floor(vp.height)}px`;
    const text = document.createElement("div");
    text.className = "textLayer";
    s.task = page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
    try {
      await s.task.promise;
    } catch {
      return; // cancelled by a newer draw
    }
    if (s.drawn !== scale) return;
    s.el.replaceChildren(canvas, text);
    s.el.classList.add("drawn");
    await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport: vp }).render();
    s.el.dispatchEvent(new Event("pdf:text"));
  };
  const undraw = (s: Slot) => {
    s.task?.cancel();
    s.drawn = 0;
    s.el.replaceChildren();
    s.el.classList.remove("drawn");
  };

  let current = Number(box.dataset.page) || 1;
  const near = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const s = slots[Number((e.target as HTMLElement).dataset.page) - 1];
        if (e.isIntersecting) void draw(s).catch(quiet);
        else if (Math.abs(s.n - current) > 6) undraw(s);
      }
    },
    { root: scroller, rootMargin: "800px 0px" },
  );
  slots.forEach((s) => near.observe(s.el));

  // The page shown in the "Page" box follows the scroll.
  const show = (n: number) => {
    current = n;
    if (input) input.value = String(n);
    if (newTab) newTab.href = `${src}#page=${n}`;
    const url = new URL(location.href);
    url.searchParams.set("page", String(n));
    // the next page may already own the address while this one is still closing
    if (!signal.aborted && location.pathname === path) window.history.replaceState(window.history.state, "", url);
  };
  const onScroll = () => {
    const mid = scroller.scrollTop + scroller.clientHeight * 0.35;
    const s = slots.find((x) => x.el.offsetTop + x.el.offsetHeight > mid) ?? slots[slots.length - 1];
    if (s.n !== current) show(s.n);
  };
  scroller.addEventListener("scroll", onScroll, { passive: true, signal });

  const go = (n: number, smooth = false) => {
    const p = Math.max(1, Math.min(pdf.numPages, Math.round(n) || 1));
    scroller.scrollTo({ top: slots[p - 1].el.offsetTop - 16, behavior: smooth ? "smooth" : "auto" });
    show(p);
  };

  // Highlight a quote on its page once that page's text is in place.
  const highlight = (n: number, quote: string) => {
    holder.querySelectorAll(".hl").forEach((x) => x.classList.remove("hl"));
    const s = slots[n - 1];
    const mark = () => {
      const spans = [...s.el.querySelectorAll<HTMLElement>(".textLayer span")].filter((x) => x.textContent);
      let all = "";
      const at: { el: HTMLElement; from: number; to: number }[] = [];
      for (const el of spans) {
        const t = norm(el.textContent!);
        if (!t) continue;
        at.push({ el, from: all.length, to: all.length + t.length });
        all += t + " ";
      }
      let q = norm(quote);
      let i = all.indexOf(q);
      while (i < 0 && q.length > 24) {
        q = q.slice(0, Math.floor(q.length * 0.7)).trim(); // quotes can run across a line break the PDF split oddly
        i = all.indexOf(q);
      }
      if (i < 0) return;
      const hit = at.filter((a) => a.to > i && a.from < i + q.length);
      hit.forEach((a) => a.el.classList.add("hl"));
      hit[0]?.el.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    if (s.el.querySelector(".textLayer span")) mark();
    else s.el.addEventListener("pdf:text", mark, { once: true });
  };

  // Zoom keeps the current page in view.
  const rezoom = () => {
    const keep = current;
    setScale();
    slots.forEach((s) => {
      sizeSlot(s);
      if (s.drawn) s.drawn = -1; // stale: redraw when seen
    });
    go(keep);
    slots.filter((s) => s.drawn === -1).forEach((s) => void draw(s).catch(quiet));
  };
  const step = (dir: 1 | -1) => {
    const now = scale / CSS_UNITS;
    const next = dir > 0 ? STEPS.find((z) => z > now + 0.01) : [...STEPS].reverse().find((z) => z < now - 0.01);
    if (!next) return;
    mode = next * CSS_UNITS;
    rezoom();
  };
  document.querySelector("[data-zoom=in]")?.addEventListener("click", () => step(1), { signal });
  document.querySelector("[data-zoom=out]")?.addEventListener("click", () => step(-1), { signal });
  zoomLabel?.addEventListener("click", () => {
    mode = "fit";
    rezoom();
  }, { signal });
  let resizeTimer = 0;
  const resize = new ResizeObserver(() => {
    if (mode !== "fit") return;
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (Math.abs(fitScale() - scale) > 0.01) rezoom();
    }, 150);
  });
  resize.observe(scroller);

  document.querySelector<HTMLFormElement>("[data-pagejump]")?.addEventListener("submit", (e) => {
    e.preventDefault();
    go(Number(input?.value), true);
  }, { signal });
  document.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((b) =>
    b.addEventListener("click", () => {
      const to = (Number(input?.value) || current) + Number(b.dataset.step);
      if (to < 1 || to > (Number(input?.max) || Infinity)) return;
      if (input) input.value = String(to);
      go(to, true);
    }, { signal }),
  );
  document.querySelectorAll<HTMLButtonElement>("[data-goto]").forEach((b) =>
    b.addEventListener("click", () => {
      document.querySelectorAll(".fact.on").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      const n = Number(b.dataset.goto);
      go(n, true);
      if (b.dataset.quote) highlight(n, b.dataset.quote);
    }, { signal }),
  );

  go(current);
  stopObservers = () => {
    near.disconnect();
    resize.disconnect();
  };
  };
  void start().catch(quiet);
  return () => {
    ac.abort();
    stopObservers();
    void task.destroy();
  };
}
