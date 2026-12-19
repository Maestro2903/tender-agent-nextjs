/**
 * Toasts, after Sonner (emilkowalski/sonner, the toaster most open-source dashboards use): a stack in the
 * bottom-right corner, newest at the bottom, each with an icon, a title, optional text and one action.
 * They leave by themselves after a few seconds and wait while the pointer is over them. The stack lives
 * on <html>, outside <body>, so a page swap by the router keeps it.
 */
export type Tone = "ok" | "info" | "warn" | "bad";
export interface ToastOptions {
  text?: string;
  tone?: Tone;
  action?: { label: string; href: string };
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
    ${opts.action ? `<a class="t-act" href="${esc(opts.action.href)}">${esc(opts.action.label)}</a>` : ""}
    <button type="button" class="t-x" aria-label="Dismiss"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>`;
  box.appendChild(t);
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
  t.querySelector(".t-act")?.addEventListener("click", close);
}

/**
 * A page asks for a toast by rendering <template data-flash="Title" data-flash-text=".." data-flash-tone="ok">
 * (after a form posts back with ?saved=1, say). The toast shows once, and the query flag is dropped from
 * the address so a reload does not repeat it.
 */
export function flashFromPage() {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-flash]"))) {
    toast(el.dataset.flash!, { text: el.dataset.flashText, tone: (el.dataset.flashTone as Tone) || "ok" });
    el.remove();
  }
  const url = new URL(location.href);
  let changed = false;
  for (const k of ["saved", "rescore", "queued"]) {
    if (url.searchParams.has(k)) {
      url.searchParams.delete(k);
      changed = true;
    }
  }
  if (changed) history.replaceState(history.state, "", url);
}

/** New notifications (alerts, reminders, run results) pop up as toasts on whatever page is open. */
let lastId = -1;
let pollTimer = 0;
export function watchNotifications() {
  const body = document.body;
  const fromPage = Number(body.dataset.lastNote ?? 0);
  if (lastId < 0 || fromPage > lastId) lastId = fromPage;
  clearTimeout(pollTimer);
  const poll = async () => {
    if (document.visibilityState === "visible") {
      try {
        const r = await fetch(`/api/notifications?after=${lastId}`, { headers: { accept: "application/json" } });
        if (r.ok) {
          const d = (await r.json()) as { unread: number; items: { id: number; kind: string; title: string; body: string; tender_id: string | null }[] };
          for (const n of d.items) {
            lastId = Math.max(lastId, n.id);
            toast(n.title, {
              text: n.body ? n.body.slice(0, 140) : undefined,
              tone: n.kind === "alert" ? "warn" : n.kind === "deadline" ? "warn" : "info",
              action: n.tender_id ? { label: "Open", href: `/tenders/${encodeURIComponent(n.tender_id)}` } : { label: "View", href: "/notifications" },
              ms: 8000,
            });
          }
          for (const badge of Array.from(document.querySelectorAll<HTMLElement>("[data-unread]"))) {
            badge.textContent = d.unread > 99 ? "99+" : String(d.unread);
            badge.hidden = d.unread === 0;
          }
        }
      } catch {}
    }
    pollTimer = window.setTimeout(poll, 30_000);
  };
  pollTimer = window.setTimeout(poll, 15_000);
}
