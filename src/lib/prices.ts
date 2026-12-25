/** Sums over past winning prices. A portal shows the whole bid with GST, so our own prices are compared with GST too. */
import { middle } from "./cost";
import type { Award } from "./views";

export const GST = 18;
export const each = (a: Pick<Award, "amount" | "quantity">) => a.amount / a.quantity;
export const withGst = (n: number) => n * (1 + GST / 100);
type P = { id: string; name: string; price: [number, number] };

export interface ProductPrices { product: P; count: number; usual: number; low: number; high: number; ours: [number, number]; gap: number } // gap: how far our lowest price is above the usual winner, in %
export function byProduct(awards: Award[], products: P[]): ProductPrices[] {
  return products.flatMap((product) => {
    const e = awards.filter((a) => a.product_id === product.id).map(each);
    if (!e.length) return [];
    const usual = middle(e)!, ours: [number, number] = [withGst(product.price[0]), withGst(product.price[1])];
    return [{ product, count: e.length, usual, low: Math.min(...e), high: Math.max(...e), ours, gap: ((ours[0] - usual) / usual) * 100 }];
  }).sort((a, b) => b.count - a.count || a.product.name.localeCompare(b.product.name));
}

export interface Winner { name: string; ours: boolean; count: number; total: number; products: string[]; last: string | null; against: number | null } // against: their price beside the usual one, in %
export function byWinner(awards: Award[], products: P[]): Winner[] {
  const usual = new Map(byProduct(awards, products).filter((p) => p.count > 1).map((p) => [p.product.id, p.usual]));
  const groups = new Map<string, Award[]>();
  for (const a of awards) if (a.winner || a.ours) {
    const key = a.ours ? " us" : a.winner!.toLowerCase().replace(/\b(m\/s|pvt|private|ltd|limited|llp|co|company)\b|[^\p{L}\p{N}]+/gu, "") || a.winner!.toLowerCase(); // "ABC Pvt Ltd" and "M/s ABC" are one firm
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  return [...groups.values()].map((g) => {
    const off = g.flatMap((a) => (a.product_id && usual.has(a.product_id) ? [(each(a) / usual.get(a.product_id)! - 1) * 100] : []));
    return { name: g[0].winner ?? "Your company", ours: !!g[0].ours, count: g.length, total: g.reduce((n, a) => n + a.amount, 0), products: [...new Set(g.map((a) => a.product).filter((x): x is string => !!x))], last: g.map((a) => a.awarded_on).filter((x): x is string => !!x).sort().at(-1) ?? null, against: middle(off) };
  }).sort((a, b) => b.count - a.count || b.total - a.total);
}

export const plain = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** Whether a past price is one we won with. A lost bid keeps the winner's price here too, so its id says nothing: only a bid marked won, or our own name, does. */
export const isOurs = (wonBid: boolean, winner: string | null, us: string[]): boolean => wonBid || (!!winner && us.includes(plain(winner)));
