/**
 * Where a record was opened from, kept for the tab, so its back button can return there.
 *   from  the page it was opened on, with the records listed there
 *   home  the last real list (not another record), used when `from` does not lead to this record
 */
export type Base = "/tenders" | "/products" | "/runs" | "/orders" | "/bids";
interface Place { url: string; ids: string[]; top: number; page: number }

const read = (key: string): Place | null => {
  try {
    const place = JSON.parse(sessionStorage.getItem(key) ?? "null") as Place | null;
    return place && Array.isArray(place.ids) && typeof place.url === "string" ? place : null; // a tab open since an older version
  } catch {
    return null; // private mode
  }
};
const isRecord = (url: string) => /^\/(tenders|products|runs|orders|bids)\/[^/?#]/.test(url);
const list = () => document.querySelector(".scrollbody");

export function rememberPlace(base: Base, ids: string[]): void {
  const place: Place = { url: location.pathname + location.search + location.hash, ids, top: list()?.scrollTop ?? 0, page: scrollY };
  try {
    sessionStorage.setItem(`from:${base}`, JSON.stringify(place));
    if (!isRecord(place.url)) sessionStorage.setItem(`home:${base}`, JSON.stringify(place));
  } catch {
    // private mode: back goes to where the page belongs
  }
}

/** The records of the list this one was opened from, in its order; null if it was opened another way. */
export const listed = (base: Base, id: string): string[] | null => {
  const ids = read(`from:${base}`)?.ids;
  return ids && ids.length > 1 && ids.includes(id) ? ids : null;
};

export function wayBack(base: Base, id: string): Place | null {
  const from = read(`from:${base}`);
  if (!from?.ids.includes(id)) return read(`home:${base}`);
  // A product and a tender can each have been opened from the other: use such a step once, then the list.
  if (isRecord(from.url)) sessionStorage.removeItem(`from:${base}`);
  return from;
}

/** Scroll the list to where it was, once it is on screen again. */
export function returnTo({ url, top, page }: Place): void {
  const until = performance.now() + 4000;
  const old = list();
  const look = () => {
    if (performance.now() > until) return;
    const el = list();
    const there = location.pathname + location.search === url.split("#")[0] && !document.querySelector(".backlink");
    if (!there || (top > 0 && (!el || el === old))) return void requestAnimationFrame(look);
    requestAnimationFrame(() => {
      if (el) el.scrollTop = top;
      if (page > 0) scrollTo(0, page);
    });
  };
  if (top > 0 || page > 0) look();
}
