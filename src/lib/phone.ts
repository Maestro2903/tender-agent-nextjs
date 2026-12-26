"use client";
/**
 * Phones. Everything that opens over the page there (dialogs, menus, pickers, the calendar, confirmations) is a panel
 * from the bottom, and all of them go away with the same pull down. The shape is in styles/phone.css.
 */
import { useEffect, useSyncExternalStore } from "react";

const PHONE = "(max-width: 767px)";
const watch = (f: () => void) => {
  const m = matchMedia(PHONE);
  m.addEventListener("change", f);
  return () => m.removeEventListener("change", f);
};
export const usePhone = () => useSyncExternalStore(watch, () => matchMedia(PHONE).matches, () => false);
/** A finger, not a mouse: a field that takes the cursor by itself brings up the keyboard over what it belongs to. */
export const byTouch = () => matchMedia("(pointer: coarse)").matches;

const PANELS = ".sheet-in, .more-in, dialog.confirm, .menu, .picker, .datepop, .popbox";

function shut(el: HTMLElement) {
  if (el.matches(":popover-open")) return el.hidePopover();
  if (el instanceof HTMLDialogElement) return el.close("");
  el.querySelector<HTMLElement>("[aria-label=Close]")?.click(); // it asks first when something was typed
}

/** Once for the whole app. */
export function usePullDown() {
  useEffect(() => {
    const ac = new AbortController(), on = { passive: true, signal: ac.signal };
    let el: HTMLElement | null = null, x = 0, y = 0, t = 0, by = 0;
    const rest = () => {
      if (!el) return;
      el.style.transition = "transform 200ms cubic-bezier(0.23, 1, 0.32, 1)";
      el.style.transform = "";
      el = null;
    };
    document.addEventListener("touchstart", (e) => {
      const at = e.target as HTMLElement, panel = at.closest<HTMLElement>(PANELS);
      if (!panel || e.touches.length > 1 || !matchMedia(PHONE).matches || at.closest("textarea, select, input[type=range]")) return;
      for (let n: HTMLElement | null = at; n; n = n === panel ? null : n.parentElement) if (n.scrollTop > 0) return; // that list scrolls first
      [el, x, y, t, by] = [panel, e.touches[0].clientX, e.touches[0].clientY, Date.now(), 0];
    }, on);
    document.addEventListener("touchmove", (e) => {
      if (!el) return;
      const dy = e.touches[0].clientY - y;
      if (by === 0 && (dy < 6 || Math.abs(e.touches[0].clientX - x) > dy)) {
        if (dy < -6 || Math.abs(e.touches[0].clientX - x) > 12) el = null; // scrolling up, or sideways
        return;
      }
      by = Math.max(0.1, dy);
      el.style.transition = "none";
      el.style.transform = `translateY(${by}px)`;
    }, on);
    document.addEventListener("touchend", () => {
      if (!el) return;
      const fast = by / Math.max(1, Date.now() - t) > 0.5, gone = by > Math.min(120, el.offsetHeight / 3) || (fast && by > 30), was = el;
      if (!gone) return rest();
      was.style.transition = ""; // from where the finger left it, the rest of the way down
      if (was.matches(":popover-open, dialog.confirm")) was.style.transform = "";
      shut(was);
      setTimeout(() => { if (el === was) rest(); }, 60); // it asked first, and stays
    }, on);
    document.addEventListener("touchcancel", rest, on);
    return () => ac.abort();
  }, []);
}
