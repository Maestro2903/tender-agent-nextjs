/**
 * The System 1 rubric: a fixed set of typed questions written in our code. Jev (or the fallback
 * scorer) answers each with a probability; code combines them into the score. The model says what the
 * tender is; code decides what we do.
 */
import type { KnowledgeBase, Product } from "../kb";
import type { Primitive, Tender } from "../types";

export interface Question {
  type: Primitive;
  instructions: string;
  criteria: Record<string, string> | string[];
  actOn: string[] | null; // options we act on (internal, not sent to Jev)
}

export interface RubricItem {
  id: string;
  primitive: Primitive;
  weight: number;
  decisive: boolean;
  label: string;
}

export const RUBRIC: RubricItem[] = [
  { id: "cat", primitive: "choice", weight: 0.15, decisive: false, label: "Category" },
  { id: "make", primitive: "noul", weight: 0.25, decisive: true, label: "We make it" },
  { id: "spec", primitive: "score", weight: 0.25, decisive: true, label: "Spec fit" },
  { id: "qty", primitive: "score", weight: 0.15, decisive: true, label: "Quantity vs capacity" },
  { id: "value", primitive: "score", weight: 0.1, decisive: false, label: "Value band" },
  { id: "geo", primitive: "noul", weight: 0.1, decisive: false, label: "Geography" },
];

const SEGMENT_CRITERIA: Record<string, string> = {
  school: "School classroom desks, benches, chairs, library furniture",
  hospital: "Hospital beds, fowler beds, ward lockers, trolleys, medical furniture",
  office: "Office desks, conference tables, ergonomic/revolving chairs, steel almirahs, workstations",
  hostel: "Hostel bunk beds, cots, study tables, lockers, mess furniture",
  lab: "Laboratory workbenches, lab stools, fume/storage cabinets",
  other: "Other furniture or mixed items not in primary segments",
  none: "Non-furniture goods, IT hardware, consumables, or unrelated services",
};

const inr = (n: number) => `INR ${Math.round(n).toLocaleString("en-IN")}`;

/** Compact System 1 `state` and the typed `questions` for one tender. */
export function buildQuestions(
  tender: Tender,
  products: Product[],
  kb: KnowledgeBase,
): { state: Record<string, unknown>; questions: Record<string, Question> } {
  const client = kb.client;
  const f = tender.fields;
  const l = tender.listing;
  const segments = client.segments.length ? client.segments : ["school", "hospital", "office", "hostel", "lab"];
  const actSegments = segments.filter((s) => s in SEGMENT_CRITERIA);

  const state: Record<string, unknown> = {
    tender_id: tender.tenderId,
    ref_no: l.refNo,
    title: l.title,
    buyer_org: l.buyerOrg,
    location: f.deliveryLocation || l.location || l.buyerOffice,
    items_summary: f.itemsSummary || l.title,
    total_quantity: f.totalQuantity ?? l.quantity,
    estimated_value_inr: f.estimatedValueInr,
    delivery_days: f.deliveryDays,
    boq: f.boq.slice(0, 30).map((b) => ({ item: b.item, description: b.description.slice(0, 180), quantity: b.quantity, unit: b.unit })),
    matched_products: products.length ? kb.catalogueText(products) : "No matching catalogue products found.",
    client: {
      is_manufacturer: client.is_manufacturer,
      segments,
      states_served: client.states_served,
      min_order_inr: client.min_order_inr,
      max_order_inr: client.max_order_inr,
      typical_delivery_days: client.typical_delivery_days,
      fastest_delivery_days: client.delivery?.fastest_days ?? null,
      monthly_capacity_units: client.plant?.monthly_capacity_units ?? null,
      avg_turnover_inr: client.avg_turnover_inr,
      years_in_business: client.years_in_business,
      make_in_india: client.make_in_india ?? null,
      // past supply of the same kind of furniture is what "similar work" clauses ask for
      similar_past_orders: (client.past_orders ?? [])
        .filter((o) => segments.includes(o.segment))
        .slice(0, 6)
        .map((o) => ({ fy: o.fy, items: o.items, quantity: o.quantity, value_inr: o.value_inr })),
      does_not_make: client.does_not_make,
    },
  };

  const dnm = client.does_not_make.length ? ` (Excluded items client does_not_make: ${client.does_not_make.join(", ")})` : "";
  const states = client.states_served.length ? client.states_served.join(", ") : "client service areas";
  const band = `${inr(client.min_order_inr)} to ${inr(client.max_order_inr)}`;

  const questions: Record<string, Question> = {
    cat: {
      type: "choice",
      instructions: "Which primary furniture segment/category does this tender buy?",
      criteria: Object.fromEntries(
        Object.entries(SEGMENT_CRITERIA).filter(([k]) => actSegments.includes(k) || k === "other" || k === "none"),
      ),
      actOn: actSegments,
    },
    make: {
      type: "noul",
      instructions: `Does the client manufacture the primary furniture items requested in this tender?${dnm}`,
      criteria: {
        true: "Primary items match the matched catalogue products and are not in does_not_make",
        false: "Primary items are missing from the catalogue or belong to does_not_make",
      },
      actOn: ["true"],
    },
    spec: {
      type: "score",
      instructions:
        "How closely do the tender's item specifications, materials, dimensions, and standards match the client's matched catalogue products?",
      criteria: [
        "Poor fit: unrelated product or incompatible materials/specs",
        "Partial fit: same family but requires major customisation or excluded accessories",
        "Strong fit: specifications align well with only minor variations",
        "Exact match: dimensions, materials, and standards match our catalogue directly",
      ],
      actOn: ["2", "3"],
    },
    qty: {
      type: "score",
      instructions:
        "Can the client fulfil the requested quantity within the tender delivery period given the matched products' monthly production capacity?",
      criteria: [
        "Cannot fulfil: quantity far exceeds capacity for the delivery window",
        "Tight: capacity is strained or delivery window is risky",
        "Feasible: deliverable comfortably with normal production planning",
        "Ideal: easily within monthly capacity and typical delivery lead time",
      ],
      actOn: ["2", "3"],
    },
    value: {
      type: "score",
      instructions: `How well does the tender's estimated value fit the client's target order band (${band})?`,
      criteria: [
        "Outside band: far too small or far exceeds max order capacity",
        "Borderline: slightly below min_order or slightly above max_order",
        "In band: comfortably within the target order value range",
        "Sweet spot: squarely in the core target order range",
      ],
      actOn: ["2", "3"],
    },
    geo: {
      type: "noul",
      instructions: `Is the tender delivery location within or practical from the client's served states (${states})?`,
      criteria: {
        true: "Delivery location is inside served states or adjacent with normal freight",
        false: "Delivery location is outside served states with prohibitive logistics/support burden",
      },
      actOn: ["true"],
    },
  };
  return { state, questions };
}

/** The options a question can take, in order. */
export function optionsOf(q: Question): string[] {
  if (q.type === "choice") return Array.isArray(q.criteria) ? q.criteria.map(String) : Object.keys(q.criteria);
  if (q.type === "noul") return ["true", "false"];
  return (q.criteria as string[]).map((_, i) => String(i));
}
