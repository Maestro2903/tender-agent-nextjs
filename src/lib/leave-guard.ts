import { confirmDialog } from "./confirm";

/** Asks before leaving a page with unsaved changes: a full unload, or a link to another page of the app. */
export function guardLeaving(dirty: () => boolean, question: string): () => void {
  const ac = new AbortController();
  window.addEventListener("beforeunload", (e) => dirty() && e.preventDefault(), { signal: ac.signal });
  // On window and in the capture phase, so it runs before the router sees the click.
  window.addEventListener(
    "click",
    (e) => {
      const a = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || !dirty() || a.target || a.getAttribute("href")!.startsWith("#") || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void confirmDialog({ title: question, action: "Leave", danger: true }).then((yes) => {
        if (!yes) return;
        ac.abort();
        a.click();
      });
    },
    { capture: true, signal: ac.signal },
  );
  return () => ac.abort();
}

/** The section list on the left follows the scroll. */
export function followSections(): () => void {
  const links = new Map([...document.querySelectorAll<HTMLAnchorElement>("[data-setnav]")].map((a) => [a.dataset.setnav!, a]));
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) if (en.isIntersecting) links.forEach((a, id) => a.toggleAttribute("aria-current", id === en.target.id));
    },
    { rootMargin: "-20% 0px -70% 0px" },
  );
  document.querySelectorAll("section.sset").forEach((s) => io.observe(s));
  return () => io.disconnect();
}
