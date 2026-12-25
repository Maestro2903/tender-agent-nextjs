"use client";
/** What every page can do: shortcuts, theme, sidebar, copy buttons, busy buttons, toasts, live run status. */
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast, watchNotifications } from "../lib/toast";

const typing = (el: HTMLElement) => /input|textarea|select/i.test(el.tagName) || el.isContentEditable;

function toggleSide() {
  const root = document.documentElement;
  const folded = root.dataset.side !== "collapsed";
  if (folded) root.dataset.side = "collapsed";
  else delete root.dataset.side;
  document.cookie = `td_side=${folded ? "collapsed" : ""}; path=/; max-age=${folded ? 31_536_000 : 0}; samesite=lax`;
  document.querySelector("[data-side-toggle]")?.setAttribute("aria-label", folded ? "Expand the sidebar" : "Collapse the sidebar");
}

function toggleTheme() {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try {
    localStorage.setItem("theme", root.dataset.theme);
  } catch {}
}

export function DeskClient({ lastNote, runId, reloadOnRunEnd }: { lastNote: number; runId: string | null; reloadOnRunEnd: boolean }) {
  const router = useRouter();

  useEffect(() => {
    const ac = new AbortController();
    const on = <K extends keyof DocumentEventMap>(type: K, fn: (e: DocumentEventMap[K]) => void, capture = false) =>
      document.addEventListener(type, fn, { signal: ac.signal, capture });

    // Filters, rows per page and the tender picker apply at once.
    on("change", (e) => {
      const sel = e.target as HTMLSelectElement;
      if (sel.matches?.("form[data-autosubmit-size] select, form[data-autosubmit] select, select[data-autosubmit]")) sel.form?.requestSubmit();
    });
    // Confirm, then show a spinner on the button of a form that leaves the page.
    on("submit", (e) => {
      const form = e.target as HTMLFormElement;
      if (form.dataset.confirm && !window.confirm(form.dataset.confirm)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      const btn = e.submitter as HTMLButtonElement | null;
      if (!btn || form.method !== "post" || form.dataset.company !== undefined) return;
      btn.setAttribute("aria-busy", "true");
      setTimeout(() => (btn.disabled = true), 0);
    }, true);
    // Coming back with the Back button shows the page as it was left: free the button again.
    window.addEventListener("pageshow", (e) => {
      if (!e.persisted) return;
      document.querySelectorAll<HTMLButtonElement>("button[aria-busy]").forEach((b) => {
        b.removeAttribute("aria-busy");
        b.disabled = false;
      });
    }, { signal: ac.signal });

    on("keydown", (e) => {
      const el = e.target as HTMLElement;
      if (typing(el)) return;
      if (e.key.toLowerCase() === "b" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        toggleSide();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "[" || e.key === "]") {
        const pager = document.querySelector<HTMLElement>("[data-pager]");
        const to = e.key === "[" ? pager?.dataset.prev : pager?.dataset.next;
        if (to) router.push(to);
      } else if (e.key === "/") {
        e.preventDefault();
        const q = document.querySelector<HTMLInputElement>("#q");
        if (q) q.focus();
        else router.push("/?lane=all#q");
      }
    });
    on("click", async (e) => {
      const el = e.target as HTMLElement;
      if (el.closest("[data-side-toggle]")) return toggleSide();
      if (el.closest("[data-theme-toggle]")) return toggleTheme();
      // Copy a value (a bid number, a Tender ID) as the link opens, and say so.
      const copy = el.closest<HTMLElement>("[data-copy]");
      if (!copy?.dataset.copy) return;
      try {
        await navigator.clipboard.writeText(copy.dataset.copy);
        toast("Copied", { text: copy.dataset.copyNote || copy.dataset.copy, tone: "info" });
      } catch {
        toast(`Search the portal for ${copy.dataset.copy}`, { tone: "info" });
      }
    });

    // Mark a scrolled table so its header can show its shadow.
    for (const sb of document.querySelectorAll<HTMLElement>(".scrollbody")) {
      const mark = () => sb.toggleAttribute("data-scrolled", sb.scrollTop > 0);
      sb.addEventListener("scroll", mark, { passive: true, signal: ac.signal });
      mark();
    }
    if (location.hash === "#q") document.querySelector<HTMLInputElement>("#q")?.focus();
    return () => ac.abort();
  }, [router]);

  useEffect(() => watchNotifications(lastNote), [lastNote]);

  // A run that is going updates the sidebar; pages that ask for it reload when it ends.
  useEffect(() => {
    if (!runId) return;
    let timer = 0;
    let gone = false;
    const poll = async () => {
      try {
        const r = await fetch("/api/run/status", { headers: { accept: "application/json" } });
        const s = (await r.json()) as { running: boolean; run: { progress: { done: number; total: number }; stage: string; costUsd: number } };
        if (gone) return;
        const text = document.querySelector("[data-run-text]");
        if (r.ok && !s.running) {
          if (reloadOnRunEnd) location.reload();
          else if (text) text.textContent = "finished";
          return;
        }
        const p = s.run.progress;
        if (text) text.textContent = `${p.total ? `${p.done}/${p.total}` : s.run.stage} · $${Number(s.run.costUsd || 0).toFixed(2)}`;
        const bar = document.querySelector<HTMLElement>("[data-run-bar]");
        if (bar && p.total) bar.style.width = `${Math.round((p.done / p.total) * 100)}%`;
      } catch {}
      if (!gone) timer = window.setTimeout(poll, 4000);
    };
    timer = window.setTimeout(poll, 4000);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [runId, reloadOnRunEnd]);
  return null;
}

/** Remembers a choice made in the address (row density) for a year. */
export function Remember({ name, value }: { name: string; value: string }) {
  useEffect(() => {
    document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
  }, [name, value]);
  return null;
}
