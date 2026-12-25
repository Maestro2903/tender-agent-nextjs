/**
 * Pagination for a table: what is in view on the left; rows per page, page n of m, and first / previous /
 * numbered / next / last on the right. `[` and `]` page too. Every page has its own address.
 */
import Form from "next/form";
import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

interface Props {
  page: number;
  size: number;
  total: number;
  sizes: readonly number[];
  noun: string; // "tenders"
  /** The address for a page and size; empty values are dropped from the query. */
  href: (patch: Record<string, string>) => string;
  /** Query parameters to keep when the rows-per-page form submits. */
  keep: Record<string, string>;
  extra?: string; // e.g. "$1.73 on models"
  children?: ReactNode;
}

export function Pager({ page, size, total, sizes, noun, href, keep, extra, children }: Props) {
  const pages = Math.max(1, Math.ceil(total / size));
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(total, page * size);
  // 1 … 4 5 6 … 12: the first, the last, and two either side of the current page
  const nums: (number | "gap")[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1 || (page <= 3 && p <= 4) || (page >= pages - 2 && p >= pages - 3)) nums.push(p);
    else if (nums.at(-1) !== "gap") nums.push("gap");
  }
  const at = (p: number) => href({ page: p > 1 ? String(p) : "" });
  return (
    <nav className="pager pager2" aria-label="Pages" data-pager data-prev={page > 1 ? at(page - 1) : undefined} data-next={page < pages ? at(page + 1) : undefined}>
      <span className="small muted pager-info">
        {total ? <>Viewing <b className="mono">{from}–{to}</b> of <b className="mono">{total}</b> {noun}</> : `No ${noun}`}{extra ? <>, {extra}</> : null}
      </span>
      {children}
      <Form key={size} className="pager-size" data-autosubmit-size action="">
        {Object.entries(keep).filter(([, v]) => v).map(([k, v], ki) => <input key={ki} type="hidden" name={k} value={v} />)}
        <label htmlFor="pagesize" className="small muted">Rows per page</label>
        <select defaultValue={size} id="pagesize" name="size">
          {sizes.map((n, ki) => <option key={ki} value={n}>{n}</option>)}
        </select>
        </Form>
      {pages > 1 && (
        <div className="pager-nav">
          <span className="small muted pager-of">Page <b className="mono">{page}</b> of <b className="mono">{pages}</b></span>
          {page > 1 ? <Link className="pbtn" href={at(1)} aria-label="First page" title="First page"><Icon name="chevronsLeft" size={14} /></Link> : <span className="pbtn" aria-disabled="true"><Icon name="chevronsLeft" size={14} /></span>}
          {page > 1 ? <Link className="pbtn" href={at(page - 1)} aria-label="Previous page" title="Previous page ( [ )"><Icon name="chevronLeft" size={14} /></Link> : <span className="pbtn" aria-disabled="true"><Icon name="chevronLeft" size={14} /></span>}
          {nums.map((n, i) => (n === "gap" ? <span key={i} className="pgap" aria-hidden="true">…</span> : <Link key={i} className="pbtn num" href={at(n)} aria-current={n === page ? "page" : undefined} aria-label={`Page ${n}`}>{n}</Link>))}
          {page < pages ? <Link className="pbtn" href={at(page + 1)} aria-label="Next page" title="Next page ( ] )"><Icon name="chevronRight" size={14} /></Link> : <span className="pbtn" aria-disabled="true"><Icon name="chevronRight" size={14} /></span>}
          {page < pages ? <Link className="pbtn" href={at(pages)} aria-label="Last page" title="Last page"><Icon name="chevronsRight" size={14} /></Link> : <span className="pbtn" aria-disabled="true"><Icon name="chevronsRight" size={14} /></span>}
        </div>
      )}
    </nav>
  );
}
