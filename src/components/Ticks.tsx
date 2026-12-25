"use client";
/** Choosing rows in a table, as in the Inbox: a box in front of each, one for the whole page, Shift for a range, and a bar with what can be done. */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

export function useTicks(view: string[]) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const last = useRef(-1);
  const clear = () => setPicked(new Set());
  const on = view.filter((id) => picked.has(id)), every = view.length > 0 && on.length === view.length;
  const all = () => setPicked((was) => { const next = new Set(was); for (const id of view) if (every) next.delete(id); else next.add(id); return next; });
  const pick = (n: number, shift: boolean) => {
    const from = last.current;
    last.current = n;
    setPicked((was) => {
      const next = new Set(was), add = !was.has(view[n]), [a, b] = shift && from >= 0 ? [Math.min(from, n), Math.max(from, n)] : [n, n];
      for (let i = a; i <= b; i++) if (add) next.add(view[i]); else next.delete(view[i]);
      return next;
    });
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("dialog[open], .menu:popover-open") && setPicked(new Set());
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, []);
  return {
    picked, clear, all, every,
    head: <th className="tick"><input type="checkbox" aria-label="Select everything on this page" checked={every} ref={(b) => { if (b) b.indeterminate = on.length > 0 && !every; }} onChange={all} /></th>,
    cell: (n: number, what: string) => <td className="tick"><input type="checkbox" aria-label={`Select ${what}`} checked={picked.has(view[n])} onChange={() => undefined} onClick={(e) => pick(n, e.shiftKey)} /></td>,
  };
}

export function BulkBar({ ticks, count, children }: { ticks: ReturnType<typeof useTicks>; count: number; children: ReactNode }) {
  if (!count) return null;
  return (
    <div className="bulkbar" role="toolbar" aria-label="Selected rows">
      <span><b>{count}</b> selected</span>
      <button type="button" onClick={ticks.all}>{ticks.every ? "None on this page" : "All on this page"}</button>
      <i />
      {children}
      <button type="button" aria-label="Clear the selection" onClick={ticks.clear}><Icon name="x" size={14} /></button>
    </div>
  );
}
