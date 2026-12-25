"use client";
/** The same paging under every list that is already in the page: what is in view, rows per page, and the pages. (Pager.tsx is the one whose pages have an address.) */
import { useRef, useState } from "react";
import { Icon } from "./Icon";

export const SIZES = [10, 25, 50, 100] as const;
/** The part of a list in view. `reset` goes back to the first page, for when what is shown changes. */
export function usePages<T>(list: T[], first: number = 10) {
  const [page, setPage] = useState(1), [size, setSize] = useState(first);
  const pages = Math.max(1, Math.ceil(list.length / size)), at = Math.min(page, pages);
  return { rows: list.slice((at - 1) * size, at * size), reset: () => setPage(1), pager: { at, pages, size, total: list.length, turn: (p: number) => setPage(p), resize: (n: number) => { setSize(n); setPage(1); } } };
}
/** 1 … 4 5 6 … 12: the first, the last, and those beside the open one. */
export function pageNumbers(at: number, pages: number): (number | "gap")[] {
  const out: (number | "gap")[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - at) <= 1 || (at <= 3 && p <= 4) || (at >= pages - 2 && p >= pages - 3)) out.push(p);
    else if (out.at(-1) !== "gap") out.push("gap");
  }
  return out;
}

export function ListPager({ at, pages, size, total, turn, resize, noun, sizes = SIZES }: ReturnType<typeof usePages>["pager"] & { noun: string; sizes?: readonly number[] }) {
  const nav = useRef<HTMLElement>(null);
  if (!total) return null;
  // only the rows move: they go back to their own top, the page stays where it is
  const top = () => nav.current?.parentElement?.querySelector(".scrollbody")?.scrollTo({ top: 0 });
  const go = (p: number) => { turn(p); top(); };
  const step = (label: string, icon: "chevronsLeft" | "chevronLeft" | "chevronRight" | "chevronsRight", to: number, ok: boolean) => <button className="pbtn" type="button" disabled={!ok} aria-label={label} title={label} onClick={() => go(to)}><Icon name={icon} size={14} /></button>;
  return (
    <nav className="pager pager2" aria-label="Pages" ref={nav}>
      <span className="small muted pager-info">Viewing <b className="mono">{(at - 1) * size + 1}–{Math.min(total, at * size)}</b> of <b className="mono">{total}</b> {noun}</span>
      {total > sizes[0] && <label className="pager-size"><span className="small muted">Rows per page</span><select value={size} onChange={(e) => { resize(Number(e.target.value)); top(); }}>{sizes.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>}
      {pages > 1 && <div className="pager-nav">
        <span className="small muted pager-of">Page <b className="mono">{at}</b> of <b className="mono">{pages}</b></span>
        {step("First page", "chevronsLeft", 1, at > 1)}{step("Previous page", "chevronLeft", at - 1, at > 1)}
        {pageNumbers(at, pages).map((n, i) => (n === "gap" ? <span key={`g${i}`} className="pgap" aria-hidden="true">…</span> : <button key={n} className="pbtn num" type="button" aria-current={n === at ? "page" : undefined} aria-label={`Page ${n}`} onClick={() => go(n)}>{n}</button>))}
        {step("Next page", "chevronRight", at + 1, at < pages)}{step("Last page", "chevronsRight", pages, at < pages)}
      </div>}
    </nav>
  );
}
