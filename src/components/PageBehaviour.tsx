"use client";
/** What every page can do: filters that apply at once, busy buttons, confirmations, copy buttons, paging keys. */
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { typing } from "@/lib/keys";
import { confirmDialog } from "@/lib/confirm";
import { FORWARD } from "@/lib/motion";
import { reportProblem } from "@/lib/report";
import { toast } from "@/lib/toast";
import { type Base, rememberPlace } from "@/lib/way-back";

export function PageBehaviour() {
  const router = useRouter();
  useEffect(() => {
    const ac = new AbortController();
    addEventListener("error", (e) => e.error && reportProblem(e.error), { signal: ac.signal });
    addEventListener("unhandledrejection", (e) => reportProblem(e.reason), { signal: ac.signal });
    const on = <K extends keyof DocumentEventMap>(type: K, fn: (e: DocumentEventMap[K]) => void, capture = false) =>
      document.addEventListener(type, fn, { signal: ac.signal, capture });

    on("change", (e) => {
      const sel = e.target as HTMLSelectElement;
      if (sel.matches?.("form[data-autosubmit-size] select, form[data-autosubmit] select, select[data-autosubmit]")) sel.form?.requestSubmit();
    });
    on("submit", (e) => {
      const form = e.target as HTMLFormElement;
      if (form.dataset.confirm && form.dataset.confirmed === undefined) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const by = e.submitter as HTMLButtonElement | null;
        void confirmDialog({ title: form.dataset.confirm, text: form.dataset.confirmText, action: by?.textContent?.trim() || "Continue" }).then((yes) => {
          if (!yes) return;
          form.dataset.confirmed = "";
          form.requestSubmit(by);
        });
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
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || (e.key !== "[" && e.key !== "]")) return;
      const pager = document.querySelector<HTMLElement>("[data-pager]");
      const to = e.key === "[" ? pager?.dataset.prev : pager?.dataset.next;
      if (to) router.push(to);
    });
    // Remember the order of the list a record is opened from, for its back and forward buttons (RecordNav).
    on("click", (e) => {
      const el = e.target as HTMLElement;
      const href = el.closest("a[href]")?.getAttribute("href") ?? el.closest<HTMLElement>("tr[data-href]")?.dataset.href ?? "";
      const base = /^\/(tenders|products|runs|orders|bids)\/[^/?#]+(?=[?#]|$)/.exec(href)?.[1];
      const list = base && el.closest(".scrollbody, table, ul, .products, .orderlink");
      if (!list) return;
      const ids = [...list.querySelectorAll(`a[href^="/${base}/"]`)].map((a) => /^\/\w+\/([^/?#]+)(?=[?#]|$)/.exec(a.getAttribute("href")!)?.[1]).filter((x) => !!x).map((x) => decodeURIComponent(x!));
      if (!e.metaKey && !e.ctrlKey && !e.shiftKey) rememberPlace(`/${base}` as Base, [...new Set(ids)]);
    });
    // A row that leads somewhere opens from anywhere on it; its link stays for the keyboard and screen readers.
    const openRow = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      const to = el.closest<HTMLElement>("tr[data-href]")?.dataset.href;
      if (!to || el.closest("a, button, input, select, label, summary, [popover]") || String(getSelection())) return;
      if (e.metaKey || e.ctrlKey || e.button === 1) window.open(to, "_blank", "noopener");
      else if (e.button === 0) router.push(to, { transitionTypes: FORWARD });
    };
    on("click", openRow);
    on("auxclick", openRow);
    on("click", async (e) => {
      // Copy a value (a bid number, a Tender ID) as the link opens, and say so.
      const copy = (e.target as HTMLElement).closest<HTMLElement>("[data-copy]");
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
    return () => ac.abort();
  }, [router]);
  return null;
}

/** Remembers a choice made in the address (row density) for a year. */
export function Remember({ name, value }: { name: string; value: string }) {
  useEffect(() => {
    document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
  }, [name, value]);
  return null;
}
