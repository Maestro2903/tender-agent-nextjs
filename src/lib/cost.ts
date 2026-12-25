/** What a bid costs us and what it leaves. Plain sums, done the same way on the page and on the server; no model. */
export interface CostLine { item: string; productId: string | null; quantity: number; unitCost: number | null }
export interface CostSheet {
  lines: CostLine[];
  freight: number;
  installation: number;
  other: number; // samples, testing, bank charges
  overheadPct: number; // on the cost of the goods
  profitPct: number; // added on top of the whole cost
  gstPct: number;
}
export interface CostResult {
  goods: number;
  overhead: number;
  cost: number; // everything we spend, before tax
  profit: number;
  beforeTax: number;
  gst: number;
  total: number; // what we would quote, tax included
  floor: number; // the same with no profit: below it we lose money
  missing: number; // lines without a cost; the result is not complete while there are any
}
const paise = (n: number) => Math.round(n * 100) / 100;

export function work(s: CostSheet): CostResult {
  const goods = s.lines.reduce((n, l) => n + l.quantity * (l.unitCost ?? 0), 0);
  const overhead = (goods * s.overheadPct) / 100;
  const cost = goods + overhead + s.freight + s.installation + s.other;
  const profit = (cost * s.profitPct) / 100;
  const beforeTax = cost + profit;
  const gst = (beforeTax * s.gstPct) / 100;
  return { goods: paise(goods), overhead: paise(overhead), cost: paise(cost), profit: paise(profit), beforeTax: paise(beforeTax), gst: paise(gst), total: paise(beforeTax + gst), floor: paise(cost * (1 + s.gstPct / 100)), missing: s.lines.filter((l) => l.unitCost === null).length };
}

/** What a tax-included price leaves us: in rupees, and as a share of the price before tax. */
export function leaves(price: number, s: CostSheet): { profit: number; pct: number } {
  const net = price / (1 + s.gstPct / 100), profit = net - work(s).cost;
  return { profit: paise(profit), pct: net > 0 ? (profit / net) * 100 : 0 };
}
export function middle(n: number[]): number | null {
  if (!n.length) return null;
  const s = [...n].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
