/**
 * Prices a person can choose from, worked out in code from the catalogue's price range and the tender's
 * quantities. A model never suggests an amount. Lines we cannot price are listed, not guessed.
 */
import { itemLine } from "../../lib/format";
import type { KnowledgeBase, Product } from "../kb";
import type { Tender } from "../types";

export interface PriceLine {
  item: string;
  quantity: number;
  product: string;
  low: number;
  high: number;
}
export interface PriceOption {
  id: "low" | "competitive" | "middle" | "full";
  label: string;
  note: string;
  amount: number;
}
export interface Pricing {
  options: PriceOption[];
  lines: PriceLine[];
  unpriced: string[];
  estimate: number | null; // the buyer's own estimate, when the tender states one
}

const LEVELS = [
  { id: "low", label: "Lowest", note: "Bottom of our price range", at: 0 },
  { id: "competitive", label: "Competitive", note: "A quarter of the way up", at: 0.25 },
  { id: "middle", label: "Middle", note: "Halfway up our range", at: 0.5 },
  { id: "full", label: "Full price", note: "Top of our price range", at: 1 },
] as const;

/** Rupees to the nearest hundred, so an option reads like a price and not a calculation. */
const tidy = (n: number) => Math.round(n / 100) * 100;

export function priceOptions(t: Tender, kb: KnowledgeBase): Pricing {
  const best = (text: string): Product | undefined => kb.search(text, 1)[0]?.product;
  const wanted = t.fields.boq.length
    ? t.fields.boq.map((b) => ({ item: b.item, quantity: b.quantity }))
    : [{ item: itemLine(t.fields.itemsSummary, t.listing.title), quantity: t.fields.totalQuantity ?? t.listing.quantity }];
  const lines: PriceLine[] = [];
  const unpriced: string[] = [];
  for (const w of wanted) {
    const p = best(w.item);
    if (!p || !w.quantity || w.quantity <= 0) unpriced.push(w.item);
    else lines.push({ item: w.item, quantity: w.quantity, product: p.name, low: p.unit_price_inr[0] * w.quantity, high: p.unit_price_inr[1] * w.quantity });
  }
  const low = lines.reduce((s, l) => s + l.low, 0);
  const high = lines.reduce((s, l) => s + l.high, 0);
  // a total that leaves lines out would be a wrong bid, so there are options only when every line has a price
  const options = lines.length && !unpriced.length ? LEVELS.map(({ at, ...l }) => ({ ...l, amount: tidy(low + (high - low) * at) })) : [];
  return { options, lines, unpriced, estimate: t.fields.estimatedValueInr };
}
