/**
 * The client's knowledge base (the RAG side of the agent): every product they make, what they can and
 * can't make, and the client profile the eligibility gates compare against. System 1 answers against
 * these real products, not against whatever a model happens to know about furniture.
 */
import catalogue from "./catalogue.json";
import clientJson from "./client.json";
import { BM25 } from "./bm25";

export interface Product {
  id: string;
  name: string;
  segment: "school" | "hospital" | "office" | "hostel" | "lab";
  category: string;
  gem_category_ids: string[];
  keywords: string[];
  materials: string[];
  dimensions_mm: { width: number; height: number; depth: number };
  specs: string[];
  standards: string[];
  monthly_capacity: number;
  unit_price_inr: [number, number];
  glb: string;
  image: string;
}

export interface ClientProfile {
  name: string;
  avg_turnover_inr: number;
  years_in_business: number;
  is_manufacturer: boolean;
  mse_udyam: boolean;
  udyam_no: string;
  startup_dpiit: boolean;
  bis_licences: string[];
  iso: string[];
  states_served: string[];
  min_order_inr: number;
  max_order_inr: number;
  typical_delivery_days: number;
  blacklisted: boolean;
  segments: string[];
  does_not_make: string[];
  // The fuller record: what a bid team keeps on file. All optional, so a thinner profile still works.
  profile?: { legal_name: string; constitution: string; incorporated: number; headquarters: string; ids: Record<string, string>; address?: string; phone?: string; email?: string; signatory_name?: string; signatory_title?: string };
  financials?: { fy: string; turnover_inr: number; net_profit_inr: number }[];
  net_worth_inr?: number;
  bank_solvency_inr?: number;
  mse_category?: string;
  make_in_india?: { class: string; local_content_pct: number };
  gem?: { seller_rating: number; vendor_assessment: string; orders_completed: number };
  certifications?: { name: string; scope: string; valid_till: string }[];
  bis?: { standard: string; product: string; licence: string; valid_till: string }[];
  past_orders?: { fy: string; buyer: string; items: string; segment: string; quantity: number; value_inr: number; portal: string; status: string }[];
  plant?: { location: string; area_sqft: number; workforce: number; shifts: number; monthly_capacity_units: number; max_concurrent_orders: number; equipment: string[] };
  delivery?: { typical_days: number; fastest_days: number; installation_cities: string[]; warranty_years: number };
  commercial?: { quote_validity_days: number; payment_terms: string; price_basis: string };
}

const lakhCr = (n: number) => (n >= 1e7 ? `Rs ${(n / 1e7).toFixed(2)} crore` : `Rs ${(n / 1e5).toFixed(1)} lakh`);

/** The company profile as plain text, for the Ask agent and System 1 (facts from the knowledge base, not a tender). */
export function clientSummary(c: ClientProfile): string {
  const lines = [
    `Company: ${c.profile?.legal_name ?? c.name}, ${c.profile?.constitution ?? ""}, ${c.years_in_business} years in business, ${c.is_manufacturer ? "manufacturer (OEM)" : "trader"}, based in ${c.profile?.headquarters ?? "India"}.`,
    `Average turnover (last 3 years): ${lakhCr(c.avg_turnover_inr)}${c.financials?.length ? ` (${c.financials.map((f) => `FY${f.fy} ${lakhCr(f.turnover_inr)}`).join(", ")})` : ""}.`,
    c.net_worth_inr ? `Net worth ${lakhCr(c.net_worth_inr)}; bank solvency ${lakhCr(c.bank_solvency_inr ?? 0)}.` : "",
    `MSE: ${c.mse_udyam ? `yes, ${c.mse_category ?? ""} (${c.udyam_no})` : "no"}; DPIIT startup: ${c.startup_dpiit ? "yes" : "no"}; blacklisted: ${c.blacklisted ? "yes" : "no"}.`,
    c.make_in_india ? `Make in India: ${c.make_in_india.class}, ${c.make_in_india.local_content_pct}% local content.` : "",
    `BIS licences: ${(c.bis?.length ? c.bis.map((b) => `${b.standard} ${b.product} (valid till ${b.valid_till})`) : c.bis_licences).join("; ")}.`,
    `Certifications: ${(c.certifications?.length ? c.certifications.map((x) => `${x.name} (valid till ${x.valid_till})`) : c.iso).join(", ")}.`,
    `States served: ${c.states_served.join(", ")}. Order band ${lakhCr(c.min_order_inr)} to ${lakhCr(c.max_order_inr)}. Typical delivery ${c.typical_delivery_days} days${c.delivery ? `, fastest ${c.delivery.fastest_days} days, ${c.delivery.warranty_years}-year warranty, installation teams in ${c.delivery.installation_cities.join(", ")}` : ""}.`,
    c.plant ? `Plant: ${c.plant.area_sqft} sq ft, ${c.plant.workforce} people, ${c.plant.shifts} shifts, about ${c.plant.monthly_capacity_units} units a month in all.` : "",
    c.past_orders?.length ? `Past government orders: ${c.past_orders.map((o) => `FY${o.fy} ${o.items}, ${o.quantity} units, ${lakhCr(o.value_inr)} for ${o.buyer} (${o.status})`).join("; ")}.` : "",
    `Does not make: ${c.does_not_make.join(", ")}.`,
  ];
  return lines.filter(Boolean).join("\n");
}

const STOPWORDS = new Set(["and", "for", "of", "the", "with", "or", "in", "to", "a"]);
const NOISE = /^(?:v?\d+|types?|nos?|qty|is|ss|set)$/; // "(V4)", "(4 types)", "IS 8126"
const SPLIT = /[,;\n|/]+/;

const SYNONYMS: Record<string, string[]> = {
  almirah: ["cupboard", "wardrobe", "cabinet"],
  cupboard: ["almirah", "wardrobe", "cabinet"],
  wardrobe: ["almirah", "cupboard", "cabinet"],
  fowler: ["hospital", "bed", "patient"],
  hospital: ["fowler", "patient"],
  revolving: ["swivel", "office", "chair"],
  swivel: ["revolving", "office", "chair"],
  classroom: ["student", "school"],
  bench: ["desk", "set", "classroom"],
  desk: ["bench", "classroom"],
  cloth: ["clothes"],
  cabinets: ["cabinet", "almirah"],
  couch: ["examination"],
};

const tokens = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** The token plus its singular, so "trolleys" and "trolley" meet. */
function forms(t: string): string[] {
  return t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? [t, t.slice(0, -1)] : [t];
}

export class KnowledgeBase {
  products: Product[] = [];
  client: ClientProfile; // replaced by loadCompany() with the record people edit in the app
  private bm25!: BM25;
  private docForms!: Set<string>[];
  private stamp = "";

  constructor(products: Product[], client: ClientProfile) {
    this.client = client;
    this.setProducts(products);
  }

  /** Replaces the catalogue, and rebuilds the search index only when something changed. */
  setProducts(products: Product[]) {
    const stamp = JSON.stringify(products);
    if (stamp === this.stamp) return;
    this.stamp = stamp;
    this.products = products;
    const docs = products.map((p) => tokens([p.name, p.category, ...p.keywords, ...p.specs, ...p.materials, p.segment].join(" ")));
    this.bm25 = new BM25(docs);
    this.docForms = docs.map((d) => new Set(d.flatMap(forms)));
  }

  /**
   * Products with real lexical evidence, ranked, or []. A tender title lists many items ("Fowler Bed,
   * Patient Bed Mattress, ... Bed side locker"), so each item is matched on its own: a product needs
   * 60% of one item's words, never 60% of the whole title. A product's score is its best item score.
   */
  search(text: string, k = 6): { product: Product; score: number }[] {
    if (k <= 0) return [];
    const best = new Map<number, number>();
    for (const item of text.split(SPLIT)) {
      for (const [i, s] of this.matchItem(item)) if (s > (best.get(i) ?? 0)) best.set(i, s);
    }
    return [...best.entries()]
      .map(([i, score]) => ({ product: this.products[i], score }))
      .sort((a, b) => b.score - a.score || a.product.id.localeCompare(b.product.id))
      .slice(0, k);
  }

  private matchItem(item: string): [number, number][] {
    const query = tokens(item).filter((t) => !STOPWORDS.has(t) && !NOISE.test(t));
    if (!query.length) return [];
    const expanded = [...query, ...query.flatMap((t) => SYNONYMS[t] ?? [])];
    const scores = this.bm25.scores(expanded);
    const unique = new Set(query).size;
    const out: [number, number][] = [];
    scores.forEach((score, i) => {
      if (score <= 0.05) return;
      const doc = this.docForms[i];
      let covered = 0;
      query.forEach((t, j) => {
        const joined = [j ? query[j - 1] + t : "", j + 1 < query.length ? t + query[j + 1] : ""];
        if (forms(t).some((f) => doc.has(f)) || joined.some((w) => w && doc.has(w)) || (SYNONYMS[t] ?? []).some((s) => doc.has(s))) {
          covered++;
        }
      });
      if (covered / unique >= 0.6) out.push([i, score]);
    });
    return out;
  }

  /** Compact, stable product lines for model context (cache-friendly). */
  catalogueText(products: Product[]): string {
    return products
      .map((p) => {
        const { width, height, depth } = p.dimensions_mm;
        return [
          `${p.name} [${p.id}; ${p.segment}]`,
          `Category: ${p.category}.`,
          `Dimensions: ${width}x${height}x${depth} mm.`,
          `Materials: ${p.materials.join(", ")}.`,
          `Specs: ${p.specs.join("; ")}.`,
          `Standards: ${p.standards.length ? p.standards.join(", ") : "not specified"}.`,
          `Monthly capacity: ${p.monthly_capacity}.`,
          `Unit price: INR ${p.unit_price_inr[0]}-${p.unit_price_inr[1]}.`,
        ].join(" ");
      })
      .join("\n");
  }

  /** Case-insensitively de-duplicated catalogue terms (for collectors). */
  keywords(): string[] {
    const terms = new Set<string>();
    for (const p of this.products) for (const t of [p.name, p.category, ...p.keywords]) if (t.trim()) terms.add(t.trim().toLowerCase());
    return [...terms].sort();
  }

  product(id: string): Product | undefined {
    return this.products.find((p) => p.id === id);
  }
}

let kb: KnowledgeBase | null = null;

export function getKb(): KnowledgeBase {
  kb ??= new KnowledgeBase(catalogue as Product[], clientJson as ClientProfile);
  return kb;
}
