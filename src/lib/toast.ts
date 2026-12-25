/**
 * Toasts, after Sonner (emilkowalski/sonner, what shadcn/ui uses): one stack in the bottom-right corner, on a
 * phone just above the menu. The newest is in front and the ones before it show only their edge; pointing at
 * the stack, or tapping it, opens it up. Nothing leaves while it is open or the tab is hidden. A toast can be
 * swiped away. The stack lives on <html>, outside <body>, so moving between pages keeps it.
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

const SHOWN = 3, GAP = 10;
const live = new Set<{ el: HTMLElement; left: number; from: number; timer: number; close: () => void }>();

/** Where each one sits: `--n` how many are in front of it, `--up` how far up it goes when the stack is open. */
function arrange(box: HTMLElement) {
  const list = [...box.querySelectorAll<HTMLElement>(".toast2:not(.out)")].reverse();
  let up = 0;
  list.forEach((t, n) => {
    const h = t.offsetHeight;
    t.style.setProperty("--n", String(n));
    t.style.setProperty("--up", `${-up}px`);
    t.style.zIndex = String(100 - n);
    t.classList.toggle("far", n >= SHOWN);
    t.toggleAttribute("inert", n > 0 && !box.classList.contains("open"));
    if (n < SHOWN) up += h + GAP;
  });
  box.style.setProperty("--front", `${list[0]?.offsetHeight ?? 0}px`);
  box.style.setProperty("--all", `${Math.max(0, up - GAP)}px`);
}
function pause() {
  for (const t of live) if (t.timer) { clearTimeout(t.timer); t.timer = 0; t.left -= Date.now() - t.from; }
}
function resume() {
  for (const t of live) if (!t.timer) { t.from = Date.now(); t.timer = window.setTimeout(t.close, Math.max(1200, t.left)); }
}
function setOpen(box: HTMLElement, open: boolean) {
  box.classList.toggle("open", open);
  arrange(box);
  if (open) pause();
  else if (!document.hidden) resume();
}

function stack(): HTMLElement {
  let el = document.querySelector<HTMLElement>(".toaster");
  if (!el) {
    const box = (el = document.createElement("section"));
    box.className = "toaster";
    box.popover = "manual";
    box.setAttribute("aria-label", "Notifications");
    box.setAttribute("aria-live", "polite");
    box.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && setOpen(box, true));
    box.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && setOpen(box, false));
    box.addEventListener("focusin", (e) => (e.target as HTMLElement).matches(":focus-visible") && setOpen(box, true));
    box.addEventListener("focusout", (e) => !box.contains(e.relatedTarget as Node) && !box.matches(":hover") && setOpen(box, false));
    document.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse") return;
      const inside = box.contains(e.target as Node);
      if (inside !== box.classList.contains("open")) setOpen(box, inside);
    });
    document.addEventListener("visibilitychange", () => (document.hidden ? pause() : !box.classList.contains("open") && resume()));
    addEventListener("resize", () => arrange(box));
    document.documentElement.appendChild(box);
  }
  return el;
}

export function toast(title: string, opts: ToastOptions = {}) {
  const tone = opts.tone ?? "ok";
  const box = stack();
  const t = document.createElement("div");
  t.className = `toast2 ${tone}${opts.action && !opts.text ? " inline" : ""}`;
  t.setAttribute("role", tone === "bad" ? "alert" : "status");
  const act = !opts.action ? "" : opts.action.href ? `<a class="t-act" href="${esc(opts.action.href)}">${esc(opts.action.label)}</a>` : `<button type="button" class="t-act">${esc(opts.action.label)}</button>`;
  t.innerHTML = `
    <span class="t-ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[tone]}</svg></span>
    <div class="t-main"><b>${esc(title)}</b>${opts.text ? `<span>${esc(opts.text)}</span>` : ""}</div>
    ${act}
    <button type="button" class="t-x" aria-label="Dismiss"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>`;
  box.appendChild(t);
  // to the front of the top layer, so an open sheet or dialog cannot cover it
  if (box.matches(":popover-open")) box.hidePopover();
  box.showPopover();
  arrange(box);
  const me = { el: t, left: opts.ms ?? (tone === "bad" ? 8000 : opts.action ? 6000 : 4500), from: 0, timer: 0, close };
  live.add(me);
  if (!box.classList.contains("open") && !document.hidden) resume();
  // the ones nobody will get to see leave at once
  for (const x of [...live].slice(0, -8)) x.close();
  requestAnimationFrame(() => t.classList.add("in"));
  function close() {
    clearTimeout(me.timer);
    if (!live.delete(me)) return;
    t.classList.remove("in");
    t.classList.add("out");
    arrange(box);
    if (!live.size) box.classList.remove("open");
    setTimeout(() => { t.remove(); if (!box.childElementCount) box.hidePopover(); }, 260);
  }
  t.querySelector(".t-x")!.addEventListener("click", close);
  t.querySelector(".t-act")?.addEventListener("click", () => {
    close();
    opts.action?.run?.();
  });
  // swipe it off to the side
  let x0: number | null = null, dx = 0;
  t.addEventListener("pointerdown", (e) => { if (!(e.target as HTMLElement).closest("a, button")) { x0 = e.clientX; dx = 0; t.setPointerCapture(e.pointerId); } });
  t.addEventListener("pointermove", (e) => {
    if (x0 === null) return;
    dx = e.clientX - x0;
    if (Math.abs(dx) > 4) { t.classList.add("drag"); t.style.setProperty("--dx", `${dx}px`); }
  });
  const drop = () => {
    if (x0 === null) return;
    x0 = null;
    t.classList.remove("drag");
    if (Math.abs(dx) > 60) { t.style.setProperty("--dx", `${Math.sign(dx) * 420}px`); close(); } else t.style.removeProperty("--dx");
  };
  t.addEventListener("pointerup", drop);
  t.addEventListener("pointercancel", drop);
}
