/**
 * Toasts, after Sonner (emilkowalski/sonner, the toaster most open-source dashboards use): a stack in the
 * bottom-right corner, newest at the bottom, each with an icon, a title, optional text and one action.
 * They leave by themselves after a few seconds and wait while the pointer is over them. The stack lives
 * on <html>, outside <body>, so moving between pages keeps it.
 */
export type Tone = "ok" | "info" | "warn" | "bad";
export interface ToastOptions {
  text?: string;
  tone?: Tone;
  action?: { label: string; href?: string; run?: () => void };
  ms?: number;
}

const ICONS: Record<Tone, string> = {
  ok: '<path d="M20 6 9 17l-5-5"/>',
  info: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  warn: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  bad: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function stack(): HTMLElement {
  let el = document.querySelector<HTMLElement>(".toaster");
  if (!el) {
    el = document.createElement("section");
    el.className = "toaster";
    el.popover = "manual";
    el.setAttribute("aria-label", "Notifications");
    el.setAttribute("aria-live", "polite");
    document.documentElement.appendChild(el);
  }
  return el;
}

export function toast(title: string, opts: ToastOptions = {}) {
  const tone = opts.tone ?? "ok";
  const box = stack();
  const t = document.createElement("div");
  t.className = `toast2 ${tone}`;
  t.setAttribute("role", tone === "bad" ? "alert" : "status");
  t.innerHTML = `
    <span class="t-ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[tone]}</svg></span>
    <div class="t-main"><b>${esc(title)}</b>${opts.text ? `<span>${esc(opts.text)}</span>` : ""}</div>
    ${opts.action ? (opts.action.href ? `<a class="t-act" href="${esc(opts.action.href)}">${esc(opts.action.label)}</a>` : `<button type="button" class="t-act">${esc(opts.action.label)}</button>`) : ""}
    <button type="button" class="t-x" aria-label="Dismiss"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>`;
  box.appendChild(t);
  // to the front of the top layer, so an open sheet or dialog cannot cover it
  if (box.matches(":popover-open")) box.hidePopover();
  box.showPopover();
  // at most four visible; the oldest goes first
  while (box.children.length > 4) box.firstElementChild?.remove();
  requestAnimationFrame(() => t.classList.add("in"));
  let left = opts.ms ?? (tone === "bad" ? 8000 : 4500);
  let started = Date.now();
  let timer = window.setTimeout(close, left);
  function close() {
    clearTimeout(timer);
    t.classList.remove("in");
    t.classList.add("out");
    setTimeout(() => t.remove(), 220);
  }
  t.addEventListener("mouseenter", () => {
    clearTimeout(timer);
    left -= Date.now() - started;
  });
  t.addEventListener("mouseleave", () => {
    started = Date.now();
    timer = window.setTimeout(close, Math.max(1200, left));
  });
  t.querySelector(".t-x")!.addEventListener("click", close);
  t.querySelector(".t-act")?.addEventListener("click", () => {
    close();
    opts.action?.run?.();
  });
}
