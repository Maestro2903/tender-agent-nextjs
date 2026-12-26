/**
 * The company record as a list of sections and fields. One definition drives the page, the "what is missing"
 * marks, the edit forms and reading a record out of a document, so they cannot disagree.
 */
import type { Tidy } from "./typed";

export type FieldType = "text" | "number" | "rupees" | "date" | "datetime" | "select" | "switch" | "code" | "tags" | "choices" | "textarea";
export interface Field {
  k: string; // where it lives: "profile.legal_name"
  label: string;
  type: FieldType;
  hint?: string;
  placeholder?: string;
  options?: readonly string[] | readonly { value: string; label: string }[];
  unit?: string;
  required?: boolean;
  half?: boolean; // two to a row
  /** Returns what is wrong with a value a person typed, or "". */
  check?: (v: string) => string;
  /** Written as typed, or tidied: upper case for IDs. */
  upper?: boolean;
  /** A number that may have a part after the point. */
  decimal?: boolean;
  /** Cleaned as it is typed (lib/typed.ts). */
  tidy?: Tidy;
  max?: number; // the most characters
  /** For a code from an app: a recovery code may be given instead. */
  recovery?: boolean;
}
export interface Records {
  key: string; // the array in the record
  one: string; // "licence"
  fields: Field[];
  empty: string;
}
export interface Section {
  id: string;
  label: string;
  about: string;
  icon: "building" | "shield" | "rupee" | "star" | "check" | "layers" | "package" | "clock" | "globe";
  fields?: Field[];
  records?: Records;
}

export const STATES = ["Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal"] as const;
export const SEGMENTS = [
  { value: "school", label: "Schools" },
  { value: "hospital", label: "Hospitals" },
  { value: "office", label: "Offices" },
  { value: "hostel", label: "Hostels" },
  { value: "lab", label: "Laboratories" },
] as const;

const pattern = (re: RegExp, say: string) => (v: string) => (!v || re.test(v) || placeholder(v) ? "" : say);
/** The demo record's made-up IDs ("33XXXXX0000X1ZX"): shown, but never counted as filled in. */
export const placeholder = (v: unknown) => typeof v === "string" && /X{4,}|-XX-/.test(v);
export const isGstin = (v: string) => /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v);
const year = (v: string) => (!v || /^(19|20)\d{2}-\d{2}$/.test(v) ? "" : "Write it as 2025-26");

export const COMPANY: Section[] = [
  {
    id: "identity", label: "Identity", icon: "building", about: "Copy the legal name exactly as it is on your GST certificate. A mismatch gets bids rejected.",
    fields: [
      { k: "profile.legal_name", label: "Legal name", type: "text", required: true },
      { k: "name", label: "Short name", type: "text", required: true, half: true, hint: "Used in this app" },
      { k: "profile.constitution", label: "Type of company", type: "select", required: true, half: true, options: ["Private limited company", "Public limited company", "Limited liability partnership", "Partnership", "Proprietorship", "Cooperative society", "Trust or society", "Government undertaking"] },
      { k: "profile.incorporated", label: "Started in", type: "number", required: true, half: true, hint: "The year", check: (v) => (!v || (Number(v) >= 1850 && Number(v) <= new Date().getFullYear()) ? "" : "Write the year, like 2009") },
      { k: "years_in_business", label: "Years in business", type: "number", required: true, half: true, unit: "years", hint: "Compared with the experience a tender asks for" },
      { k: "profile.headquarters", label: "Head office", type: "text", required: true, hint: "City and state" },
    ],
  },
  {
    id: "registrations", label: "Registrations", icon: "shield", about: "The numbers every bid form asks for. MSE and startup status can remove the EMD.",
    fields: [
      { k: "profile.ids.gstin", label: "GSTIN", type: "text", tidy: "id", max: 15, required: true, half: true, upper: true, hint: "15 characters, as on the GST certificate", check: pattern(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "A GSTIN has 15 characters, like 33ABCDE1234F1Z5") },
      { k: "profile.ids.pan", label: "PAN", type: "text", tidy: "id", max: 10, required: true, half: true, upper: true, hint: "10 characters", check: pattern(/^[A-Z]{5}\d{4}[A-Z]$/, "A PAN has 10 characters, like ABCDE1234F") },
      { k: "profile.ids.cin", label: "CIN", type: "text", tidy: "id", max: 21, half: true, upper: true, hint: "Companies only", check: pattern(/^[A-Z]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/, "A CIN has 21 characters") },
      { k: "profile.ids.gem_seller_id", label: "GeM seller ID", type: "text", required: true, half: true },
      { k: "mse_udyam", label: "Registered MSE (Udyam)", type: "switch" },
      { k: "udyam_no", label: "Udyam number", type: "text", tidy: "id", max: 19, half: true, upper: true, hint: "Starts with UDYAM", check: pattern(/^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/, "It looks like UDYAM-TN-00-0000000") },
      { k: "mse_category", label: "MSE category", type: "select", half: true, options: ["Micro", "Small", "Medium"] },
      { k: "startup_dpiit", label: "DPIIT-recognised startup", type: "switch" },
    ],
  },
  {
    id: "contact", label: "Contact and signatory", icon: "building", about: "Printed on the papers made for each bid. The signatory is the person authorised to sign for the company.",
    fields: [
      { k: "profile.address", label: "Address", type: "textarea", required: true, hint: "As on your GST certificate, with the PIN code" },
      { k: "profile.phone", label: "Phone", type: "text", tidy: "phone", required: true, half: true, check: pattern(/(\d\D*){8,}/, "A phone number has at least 8 digits") },
      { k: "profile.email", label: "Email", type: "text", tidy: "email", required: true, half: true, check: pattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "That is not an email address") },
      { k: "profile.signatory_name", label: "Who signs", type: "text", required: true, half: true },
      { k: "profile.signatory_title", label: "Their post", type: "text", required: true, half: true, hint: "Printed under the signature" },
    ],
  },
  {
    id: "finance", label: "Finances", icon: "rupee", about: "The turnover check uses the average of the latest three years.",
    fields: [
      { k: "net_worth_inr", label: "Net worth", type: "rupees", required: true, half: true },
      { k: "bank_solvency_inr", label: "Bank solvency", type: "rupees", half: true },
    ],
    records: {
      key: "financials", one: "year", empty: "Add the last three financial years.",
      fields: [
        { k: "fy", label: "Financial year", type: "text", tidy: "fy", max: 9, required: true, hint: "Written like 2025-26", check: year },
        { k: "turnover_inr", label: "Turnover", type: "rupees", required: true },
        { k: "net_profit_inr", label: "Net profit", type: "rupees" },
      ],
    },
  },
  {
    id: "compliance", label: "Compliance", icon: "shield", about: "Decides purchase preference, OEM clauses and blacklisting checks.",
    fields: [
      { k: "is_manufacturer", label: "We manufacture what we sell (OEM)", type: "switch", hint: "Off means a trader or reseller" },
      { k: "blacklisted", label: "Blacklisted or debarred", type: "switch", hint: "By any government buyer, now" },
      { k: "make_in_india.class", label: "Make in India class", type: "select", required: true, half: true, options: ["Class-I local supplier", "Class-II local supplier", "Non-local supplier"] },
      { k: "make_in_india.local_content_pct", label: "Local content", type: "number", decimal: true, required: true, half: true, unit: "%", check: (v) => (Number(v) > 100 ? "At most 100" : "") },
      { k: "gem.seller_rating", label: "GeM seller rating", type: "number", decimal: true, half: true, unit: "of 5", check: (v) => (Number(v) > 5 ? "At most 5" : "") },
      { k: "gem.orders_completed", label: "GeM orders completed", type: "number", half: true },
      { k: "gem.vendor_assessment", label: "Vendor assessment", type: "text", hint: "What GeM shows on your profile" },
    ],
  },
  {
    id: "licences", label: "BIS licences", icon: "check", about: "Compared with the IS numbers a tender asks for. You are reminded before one expires.",
    records: {
      key: "bis", one: "licence", empty: "Tenders that ask for a BIS licence go to a person until you add yours.",
      fields: [
        { k: "standard", label: "Standard", type: "text", required: true, hint: "With its year, like IS 17634:2022" },
        { k: "product", label: "Product", type: "text", required: true },
        { k: "licence", label: "Licence number", type: "text", hint: "Starts with CM/L" },
        { k: "valid_till", label: "Valid till", type: "date", required: true },
      ],
    },
  },
  {
    id: "certs", label: "Certificates", icon: "star", about: "ISO and any other certificate a buyer may ask for.",
    records: {
      key: "certifications", one: "certificate", empty: "Add ISO 9001 and others you hold.",
      fields: [
        { k: "name", label: "Certificate", type: "text", required: true, hint: "With its year, like ISO 9001:2015" },
        { k: "scope", label: "Scope", type: "text" },
        { k: "valid_till", label: "Valid till", type: "date", required: true },
      ],
    },
  },
  {
    id: "orders", label: "Past orders", icon: "layers", about: "Proof for “similar work” and past-performance clauses.",
    records: {
      key: "past_orders", one: "order", empty: "Add government orders you have delivered.",
      fields: [
        { k: "fy", label: "Financial year", type: "text", tidy: "fy", max: 9, required: true, hint: "Written like 2025-26", check: year },
        { k: "buyer", label: "Buyer", type: "text", required: true },
        { k: "items", label: "Items", type: "text", required: true },
        { k: "segment", label: "Segment", type: "select", options: SEGMENTS },
        { k: "quantity", label: "Quantity", type: "number", decimal: true },
        { k: "value_inr", label: "Order value", type: "rupees", required: true },
        { k: "portal", label: "Portal", type: "text" },
        { k: "status", label: "Status", type: "select", options: ["Completed", "In delivery", "Awarded"] },
      ],
    },
  },
  {
    id: "plant", label: "Plant", icon: "package", about: "Decides whether a quantity is realistic for us.",
    fields: [
      { k: "plant.location", label: "Plant location", type: "text", required: true },
      { k: "plant.area_sqft", label: "Floor area", type: "number", half: true, unit: "sq ft" },
      { k: "plant.workforce", label: "People", type: "number", half: true },
      { k: "plant.shifts", label: "Shifts", type: "number", half: true },
      { k: "plant.monthly_capacity_units", label: "Capacity", type: "number", required: true, half: true, unit: "units a month" },
      { k: "plant.max_concurrent_orders", label: "Orders at once", type: "number", half: true },
      { k: "plant.equipment", label: "Equipment", type: "tags", hint: "Press Enter after each one" },
    ],
  },
  {
    id: "terms", label: "Delivery and terms", icon: "clock", about: "Compared with a tender's delivery period and order size.",
    fields: [
      { k: "typical_delivery_days", label: "Usual delivery", type: "number", required: true, half: true, unit: "days" },
      { k: "delivery.fastest_days", label: "Fastest delivery", type: "number", half: true, unit: "days" },
      { k: "min_order_inr", label: "Smallest order we take", type: "rupees", required: true, half: true },
      { k: "max_order_inr", label: "Largest order we take", type: "rupees", required: true, half: true },
      { k: "delivery.warranty_years", label: "Warranty", type: "number", decimal: true, half: true, unit: "years" },
      { k: "commercial.quote_validity_days", label: "Quote stays valid", type: "number", half: true, unit: "days" },
      { k: "commercial.payment_terms", label: "Payment terms", type: "text" },
      { k: "delivery.installation_cities", label: "Installation teams in", type: "tags" },
    ],
  },
  {
    id: "scope", label: "What we take on", icon: "globe", about: "Tenders outside this are flagged or set aside.",
    fields: [
      { k: "states_served", label: "States we deliver to", type: "choices", required: true, options: STATES },
      { k: "segments", label: "Segments", type: "choices", required: true, options: SEGMENTS },
      { k: "does_not_make", label: "We never make", type: "tags", hint: "Tenders for these are set aside" },
    ],
  },
];

export const PRODUCT: Field[] = [
  { k: "name", label: "Product name", type: "text", required: true },
  { k: "category", label: "What it is", type: "text", required: true, hint: "In a few words, as a buyer would search for it" },
  { k: "segment", label: "Segment", type: "select", required: true, half: true, options: SEGMENTS },
  { k: "monthly_capacity", label: "Capacity", type: "number", required: true, half: true, unit: "a month" },
  { k: "price_low", label: "Lowest unit price", type: "rupees", required: true, half: true },
  { k: "price_high", label: "Highest unit price", type: "rupees", required: true, half: true, hint: "Bids are priced between these two" },
  { k: "width", label: "Width", type: "number", required: true, half: true, unit: "mm" },
  { k: "depth", label: "Depth", type: "number", required: true, half: true, unit: "mm" },
  { k: "height", label: "Height", type: "number", required: true, half: true, unit: "mm" },
  { k: "standards", label: "Standards", type: "tags", hint: "Type one and press Enter" },
  { k: "materials", label: "Materials", type: "tags" },
  { k: "specs", label: "Specifications", type: "tags" },
  { k: "keywords", label: "Other names", type: "tags", hint: "Words tenders use for it. More names, better matching" },
];

/** What a person can correct on a tender. Their value wins over the document's until they clear it. */
export const TENDER: Field[] = [
  { k: "title", label: "Title", type: "textarea", required: true },
  { k: "buyer", label: "Buyer", type: "text" },
  { k: "refNo", label: "Bid number", type: "text", required: true, half: true },
  { k: "totalQuantity", label: "Quantity", type: "number", decimal: true, half: true },
  { k: "bidEndAt", label: "Closes (IST)", type: "datetime", half: true },
  { k: "prebidAt", label: "Pre-bid meeting (IST)", type: "datetime", half: true },
  { k: "estimatedValueInr", label: "Estimated value", type: "rupees", half: true },
  { k: "emdAmountInr", label: "EMD", type: "rupees", half: true, hint: "0 when none is asked" },
  { k: "minTurnoverInr", label: "Minimum turnover", type: "rupees", half: true },
  { k: "pastExperienceYears", label: "Past experience", type: "number", half: true, unit: "years" },
  { k: "deliveryLocation", label: "Delivery location", type: "text", half: true },
  { k: "deliveryDays", label: "Delivery period", type: "number", half: true, unit: "days" },
];

type Rec = Record<string, unknown>;
export const getPath = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Rec)[k] : undefined), o);
export function setPath<T extends object>(obj: T, path: string, value: unknown): T {
  const next = structuredClone(obj);
  const keys = path.split(".");
  let o = next as Rec;
  for (const k of keys.slice(0, -1)) o = (o[k] = typeof o[k] === "object" && o[k] !== null ? o[k] : {}) as Rec;
  o[keys.at(-1)!] = value;
  return next;
}
export const isEmpty = (f: Field, v: unknown) =>
  f.type === "switch" ? false : v === null || v === undefined || v === "" || placeholder(v) || (Array.isArray(v) && !v.length) || (v === 0 && !!f.required);

/** What a section still needs, by label. */
export function missing(s: Section, company: unknown): string[] {
  const out = (s.fields ?? []).filter((f) => f.required && isEmpty(f, getPath(company, f.k))).map((f) => f.label);
  if (s.records && !((getPath(company, s.records.key) as unknown[]) ?? []).length) out.push(`a ${s.records.one}`);
  return out;
}
