"use client";
/** Puts the chosen language on the page after React has drawn it, and on whatever changes later. */
import { useEffect } from "react";
import { type Lang, translator } from "@/lib/i18n";

/** Left alone: what buyers wrote, what people typed, codes, and anything marked translate="no". */
const SKIP = "script, style, textarea, pre, code, .mono, .textLayer, [data-raw], [translate=no], [contenteditable]";
const ATTRS = ["placeholder", "title", "aria-label", "data-tip", "data-label"];

export function Translate({ lang }: { lang: Lang }) {
  useEffect(() => {
    const root = document.documentElement;
    if (lang === "en") return;
    let gone = false, stop = () => {};
    void (lang === "hi" ? import("@/lib/words/hi") : import("@/lib/words/ta")).then(({ words }) => {
      if (gone) return;
      const say = translator(words);
      // React writes "1", " deposit", "s" as neighbours, so a line is looked up whole. What React wrote is
      // remembered, because it later changes only the piece that is different.
      const english = new WeakMap<Text, string>(), shown = new WeakMap<Text, string>();
      const was = (n: Text) => {
        if (shown.get(n) !== n.data || !english.has(n)) english.set(n, n.data);
        return english.get(n)!;
      };
      const put = (n: Text, v: string) => {
        shown.set(n, v);
        if (n.data !== v) n.data = v;
      };
      // React compares the page with its own words once, part by part, as each part starts up. Until then they
      // must stay as they are. A part that has started carries React's mark; what never gets one is not React's.
      let waiting = new Set<Element>();
      const begun = performance.now();
      const ready = (e: Element) => {
        if (!document.body.contains(e) || performance.now() - begun > 4000) return true;
        for (const k in e) if (k.startsWith("__reactFiber$")) return true;
        waiting.add(e);
        return false;
      };
      const text = (n: Text) => {
        if (!n.data.trim() && !shown.has(n)) return;
        if (!n.parentElement || n.parentElement.closest(SKIP) || !ready(n.parentElement)) return;
        const line = [n];
        for (const way of ["previousSibling", "nextSibling"] as const) for (let x = n[way]; x && (x.nodeType === 3 || x.nodeType === 8); x = x[way]) if (x.nodeType === 3) way === "nextSibling" ? line.push(x as Text) : line.unshift(x as Text);
        const parts = line.map(was), whole = line.length > 1 ? say(parts.join("")) : null;
        line.forEach((x, i) => put(x, whole === null ? say(parts[i]) ?? parts[i] : i ? "" : whole));
      };
      const attrs = (e: Element) => {
        if (!ATTRS.some((a) => e.hasAttribute(a)) || e.closest("[translate=no], [data-raw]") || !ready(e)) return;
        for (const a of ATTRS) {
          const v = e.getAttribute(a), to = v && say(v);
          if (to && to !== v) e.setAttribute(a, to);
        }
      };
      const all = (n: Node) => {
        if (n.nodeType === 3) return text(n as Text);
        if (n.nodeType !== 1) return;
        attrs(n as Element);
        const walk = document.createTreeWalker(n, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        for (let x = walk.nextNode(); x; x = walk.nextNode()) if (x.nodeType === 3) text(x as Text); else attrs(x as Element);
      };
      const watch = new MutationObserver((list) => {
        for (const m of list) if (m.type === "childList") {
          m.addedNodes.forEach(all);
          for (const x of m.target.childNodes) if (x.nodeType === 3) text(x as Text);
        } else if (m.type === "characterData") text(m.target as Text); else attrs(m.target as Element);
      });
      all(document.body);
      watch.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
      const again = setInterval(() => {
        const now = waiting;
        waiting = new Set();
        now.forEach((e) => {
          if (!e.isConnected) return;
          attrs(e);
          for (const x of e.childNodes) if (x.nodeType === 3) text(x as Text);
        });
        if (!waiting.size) root.dataset.said = "";
        if (performance.now() - begun > 4500) clearInterval(again);
      }, 40);
      stop = () => {
        clearInterval(again);
        watch.disconnect();
      };
    }).catch(() => (root.dataset.said = ""));
    return () => {
      gone = true;
      stop();
    };
  }, [lang]);
  return null;
}
