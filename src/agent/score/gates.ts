/**
 * Eligibility gates, evaluated in code: numbers, dates, MSE exemptions and locations are compared
 * here, never by a model (Jev's own docs say it is weak at math, counting and dates).
 * A missing field or an unverified supporting claim always resolves to UNKNOWN, which means REVIEW.
 */
import type { ClientProfile } from "../kb";
import { fmtIstGem, istDate } from "../time";
import type { Claim, Gate, GateStatus, TenderFields } from "../types";
import { isVerified } from "../types";

const IS_CODE = /\b(?:IS|BIS)\s*[:\-]?\s*(\d{3,5})\b/gi;

const CITY_TO_STATE: Record<string, string> = {
  mumbai: "maharashtra", pune: "maharashtra", nagpur: "maharashtra", amravati: "maharashtra", nashik: "maharashtra",
  thane: "maharashtra", aurangabad: "maharashtra", chennai: "tamil nadu", coimbatore: "tamil nadu", madurai: "tamil nadu",
  trichy: "tamil nadu", salem: "tamil nadu", bengaluru: "karnataka", bangalore: "karnataka", mysuru: "karnataka",
  mysore: "karnataka", hubballi: "karnataka", mangaluru: "karnataka", kochi: "kerala", ernakulam: "kerala",
  thiruvananthapuram: "kerala", kozhikode: "kerala", hyderabad: "telangana", warangal: "telangana",
  visakhapatnam: "andhra pradesh", vijayawada: "andhra pradesh", tirupati: "andhra pradesh", guntur: "andhra pradesh",
  puducherry: "puducherry", pondicherry: "puducherry", "new delhi": "delhi", delhi: "delhi", safdarjung: "delhi",
  kolkata: "west bengal", lucknow: "uttar pradesh", kanpur: "uttar pradesh", noida: "uttar pradesh", jaipur: "rajasthan",
  ahmedabad: "gujarat", surat: "gujarat", bhopal: "madhya pradesh", indore: "madhya pradesh", patna: "bihar",
  chandigarh: "chandigarh", guwahati: "assam", bhubaneswar: "odisha", ranchi: "jharkhand", raipur: "chhattisgarh",
  dehradun: "uttarakhand", shimla: "himachal pradesh", srinagar: "jammu and kashmir", jammu: "jammu and kashmir",
  panaji: "goa",
};

const ALL_STATES = [
  "andhra pradesh", "arunachal pradesh", "assam", "bihar", "chhattisgarh", "delhi", "goa", "gujarat", "haryana",
  "himachal pradesh", "jammu and kashmir", "jharkhand", "karnataka", "kerala", "ladakh", "madhya pradesh",
  "maharashtra", "manipur", "meghalaya", "mizoram", "nagaland", "odisha", "puducherry", "punjab", "rajasthan",
  "sikkim", "tamil nadu", "telangana", "tripura", "uttar pradesh", "uttarakhand", "west bengal",
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasWord = (hay: string, word: string) => new RegExp(`\\b${escapeRe(word)}\\b`).test(hay);

export function fmtInr(amount: number): string {
  if (amount >= 10_000_000) return `₹${(amount / 10_000_000).toFixed(2)} Cr`;
  if (amount >= 100_000) return `₹${(amount / 100_000).toFixed(2)} L`;
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

function findClaim(field: string, fields: TenderFields, claims: Claim[]): Claim | null {
  const id = fields.claimIds[field];
  const byId = id ? claims.find((c) => c.claimId === id) : undefined;
  if (byId) return byId;
  const matches = claims.filter((c) => c.field === field);
  return matches.find(isVerified) ?? matches[0] ?? null;
}

function verifiedClaim(field: string, fields: TenderFields, claims: Claim[]): Claim | null {
  const c = findClaim(field, fields, claims);
  return c && isVerified(c) ? c : null;
}

const isNumbers = (text: string) => new Set([...(text ?? "").matchAll(IS_CODE)].map((m) => m[1].replace(/^0+/, "") || "0"));

/** The IS numbers we hold a licence for. With dates on file, one that has run out goes in `over` instead. */
function clientBisNumbers(client: ClientProfile, now: Date): { held: Set<string>; over: Map<string, string> } {
  const held = new Set<string>(), over = new Map<string, string>(), today = istDate(now);
  if (client.bis?.length) {
    for (const b of client.bis) for (const n of numbersOf([b.standard])) if (b.valid_till && b.valid_till < today) over.set(n, b.valid_till); else held.add(n);
    for (const n of held) over.delete(n); // renewed under a second licence
    return { held, over };
  }
  return { held: numbersOf(client.bis_licences), over };
}
function numbersOf(licences: string[]): Set<string> {
  const nums = new Set<string>();
  for (const item of licences) {
    const found = isNumbers(item);
    if (found.size) found.forEach((n) => nums.add(n));
    else for (const d of item.match(/\d{3,5}/g) ?? []) nums.add(d.replace(/^0+/, "") || "0");
  }
  return nums;
}

function exemption(fields: TenderFields, claims: Claim[], client: ClientProfile): { exempt: boolean; label: string; ids: string[] } {
  const mse = verifiedClaim("mseRelaxation", fields, claims);
  if (fields.mseRelaxation === true && mse && client.mse_udyam) {
    return { exempt: true, label: `MSE exempt (${client.udyam_no || "Udyam"})`, ids: [mse.claimId] };
  }
  const st = verifiedClaim("startupRelaxation", fields, claims);
  if (fields.startupRelaxation === true && st && client.startup_dpiit) {
    return { exempt: true, label: "Startup (DPIIT) exempt", ids: [st.claimId] };
  }
  return { exempt: false, label: "", ids: [] };
}

const gate = (gateId: string, status: GateStatus, label: string, required: string, ours: string, claimIds: string[] = []): Gate => ({
  gateId, status, label, required, ours, claimIds,
});

export function evaluateGates(fields: TenderFields, claims: Claim[], client: ClientProfile, now: Date): Gate[] {
  const gates: Gate[] = [];
  const ex = exemption(fields, claims, client);
  const turnover = client.avg_turnover_inr;

  // 1. Turnover
  const turnClaim = verifiedClaim("minTurnoverInr", fields, claims);
  if (fields.minTurnoverInr === null || !turnClaim) {
    gates.push(ex.exempt
      ? gate("turnover", "pass_exempt", "Annual turnover", "Not specified / relaxed", ex.label, ex.ids)
      : gate("turnover", "unknown", "Annual turnover", "Missing or unverified", fmtInr(turnover)));
  } else {
    const req = fields.minTurnoverInr;
    if (turnover >= req) gates.push(gate("turnover", "pass", "Annual turnover", fmtInr(req), fmtInr(turnover), [turnClaim.claimId]));
    else if (ex.exempt) gates.push(gate("turnover", "pass_exempt", "Annual turnover", fmtInr(req), `${fmtInr(turnover)} (${ex.label})`, [turnClaim.claimId, ...ex.ids]));
    else gates.push(gate("turnover", "fail", "Annual turnover", fmtInr(req), fmtInr(turnover), [turnClaim.claimId]));
  }

  // 2. Past experience
  const expClaim = verifiedClaim("pastExperienceYears", fields, claims);
  const years = client.years_in_business;
  if (fields.pastExperienceYears === null || !expClaim) {
    gates.push(ex.exempt
      ? gate("past_experience", "pass_exempt", "Past experience", "Not specified / relaxed", ex.label, ex.ids)
      : gate("past_experience", "unknown", "Past experience", "Missing or unverified", `${years} yrs`));
  } else {
    const req = fields.pastExperienceYears;
    if (years >= req) gates.push(gate("past_experience", "pass", "Past experience", `${req} yrs`, `${years} yrs`, [expClaim.claimId]));
    else if (ex.exempt) gates.push(gate("past_experience", "pass_exempt", "Past experience", `${req} yrs`, `${years} yrs (${ex.label})`, [expClaim.claimId, ...ex.ids]));
    else gates.push(gate("past_experience", "fail", "Past experience", `${req} yrs`, `${years} yrs`, [expClaim.claimId]));
  }

  // 3. OEM authorisation
  const oemClaim = verifiedClaim("oemAuthorisationRequired", fields, claims);
  const isOem = client.is_manufacturer;
  if (fields.oemAuthorisationRequired === null || !oemClaim) {
    gates.push(gate("oem_authorisation", "unknown", "OEM authorisation", "Missing or unverified", isOem ? "Manufacturer (OEM)" : "Reseller / non-OEM"));
  } else if (fields.oemAuthorisationRequired === false) {
    gates.push(gate("oem_authorisation", "pass", "OEM authorisation", "Not required", isOem ? "Manufacturer (OEM)" : "Reseller", [oemClaim.claimId]));
  } else {
    gates.push(gate("oem_authorisation", isOem ? "pass" : "fail", "OEM authorisation", "OEM / authorisation required", isOem ? "Manufacturer (self-OEM)" : "Not a manufacturer", [oemClaim.claimId]));
  }

  // 4. BIS / ISI licence
  const bisClaim = verifiedClaim("bisIsiRequired", fields, claims);
  const licences = client.bis_licences.join(", ") || "None";
  if (fields.bisIsiRequired === null || !bisClaim) {
    gates.push(gate("bis_isi", "unknown", "BIS / ISI certification", "Missing or unverified", licences));
  } else if (fields.bisIsiRequired === false) {
    gates.push(gate("bis_isi", "pass", "BIS / ISI certification", "Not required", licences, [bisClaim.claimId]));
  } else {
    const req = new Set([...isNumbers(bisClaim.quote), ...isNumbers(bisClaim.value)]);
    const { held, over } = clientBisNumbers(client, now);
    const missing = [...req].filter((n) => !held.has(n)), lapsed = req.size ? missing.filter((n) => over.has(n)) : held.size ? [] : [...over.keys()];
    // some but not all of the standards, or one whose licence ran out: a person decides, it may not apply to us or be renewed in time
    let status: GateStatus = "pass";
    if (req.size ? missing.length === req.size && !lapsed.length : !held.size && !over.size) status = "fail";
    else if (missing.length || lapsed.length) status = "unknown";
    const gap = [lapsed.length ? `IS ${lapsed.join(", ")} has run out` : "", missing.some((n) => !over.has(n)) ? `no licence for IS ${missing.filter((n) => !over.has(n)).join(", ")}` : ""].filter(Boolean).join("; ");
    gates.push(gate("bis_isi", status, "BIS / ISI certification", req.size ? `IS ${[...req].sort().join(", ")}` : "BIS/ISI required", status === "unknown" ? gap : client.bis_licences.join(", ") || "No BIS licence", [bisClaim.claimId]));
  }

  // 5. EMD (MSE exemption -> PASS_EXEMPT only with a Udyam registration)
  const emdClaim = verifiedClaim("emdAmountInr", fields, claims);
  const emdExemptClaim = verifiedClaim("emdExemptMse", fields, claims);
  const maxOrder = client.max_order_inr;
  const maxEmd = maxOrder > 0 && turnover > 0 ? Math.min(maxOrder, turnover * 0.1) : maxOrder || turnover * 0.1;
  if (fields.emdExemptMse === true && emdExemptClaim && client.mse_udyam) {
    gates.push(gate("emd", "pass_exempt", "EMD", fields.emdAmountInr !== null ? fmtInr(fields.emdAmountInr) : "EMD exempt for MSE", `MSE exempt (${client.udyam_no || "Udyam"})`, [emdExemptClaim.claimId, ...(emdClaim ? [emdClaim.claimId] : [])]));
  } else if (fields.emdAmountInr === null || !emdClaim) {
    gates.push(gate("emd", "unknown", "EMD", "Missing or unverified", `MSE Udyam: ${client.mse_udyam ? "Yes" : "No"}`));
  } else if (fields.emdAmountInr <= 0) {
    gates.push(gate("emd", "pass", "EMD", "₹0", "No EMD required", [emdClaim.claimId]));
  } else {
    const ok = maxEmd <= 0 || fields.emdAmountInr <= maxEmd;
    // A large EMD is refundable money the client can still choose to put up: a person decides.
    gates.push(gate("emd", ok ? "pass" : "unknown", "EMD", fmtInr(fields.emdAmountInr), ok ? `Affordable (cap ${fmtInr(maxEmd)})` : `Exceeds cap ${fmtInr(maxEmd)}`, [emdClaim.claimId]));
  }

  // 6. Bid deadline in the future
  const endClaim = verifiedClaim("bidEndAt", fields, claims);
  if (!fields.bidEndAt || !endClaim) {
    gates.push(gate("bid_end_in_future", "unknown", "Bid deadline", "Missing or unverified", fmtIstGem(now)));
  } else {
    const end = new Date(fields.bidEndAt);
    gates.push(gate("bid_end_in_future", end > now ? "pass" : "fail", "Bid deadline", fmtIstGem(end), fmtIstGem(now), [endClaim.claimId]));
  }

  // 7. Delivery location vs states served
  const locClaim = verifiedClaim("deliveryLocation", fields, claims);
  const served = client.states_served.map((s) => s.trim()).filter(Boolean);
  const servedLow = served.map((s) => s.toLowerCase());
  if (!fields.deliveryLocation || !locClaim) {
    gates.push(gate("location", "unknown", "Delivery location", "Missing or unverified", served.join(", ") || "Unspecified"));
  } else if (!servedLow.length || servedLow.includes("all india") || servedLow.includes("pan india")) {
    gates.push(gate("location", "pass", "Delivery location", fields.deliveryLocation, served.join(", ") || "All India", [locClaim.claimId]));
  } else {
    const loc = fields.deliveryLocation.toLowerCase();
    let matched: string | null = servedLow.find((s) => hasWord(loc, s)) ?? null;
    if (!matched) {
      for (const [city, state] of Object.entries(CITY_TO_STATE)) {
        if (hasWord(loc, city)) {
          matched = servedLow.includes(state) ? state : `UNSERVED:${state}`;
          break;
        }
      }
    }
    // Delivering outside the usual states is a freight and service call, not eligibility: REVIEW, never INELIGIBLE.
    const inServed = !!matched && !matched.startsWith("UNSERVED:");
    const outside = (!!matched && matched.startsWith("UNSERVED:")) || (!matched && ALL_STATES.some((s) => hasWord(loc, s)));
    const status: GateStatus = inServed ? "pass" : "unknown";
    const ours = outside ? `Outside the states we serve (${served.join(", ")})` : served.join(", ");
    gates.push(gate("location", status, "Delivery location", fields.deliveryLocation, ours, [locClaim.claimId]));
  }

  // 8. Order value band (outside the band is a business call: REVIEW, never INELIGIBLE)
  const valClaim = verifiedClaim("estimatedValueInr", fields, claims);
  const minOrder = client.min_order_inr;
  const band = maxOrder > 0 ? `${fmtInr(minOrder)} – ${fmtInr(maxOrder)}` : `≥ ${fmtInr(minOrder)}`;
  if (fields.estimatedValueInr === null || !valClaim) {
    gates.push(gate("value_band", "unknown", "Order value band", "Missing or unverified", band));
  } else {
    const est = fields.estimatedValueInr;
    const inBand = est >= minOrder && (maxOrder <= 0 || est <= maxOrder);
    gates.push(gate("value_band", inBand ? "pass" : "unknown", "Order value band", fmtInr(est), band, [valClaim.claimId]));
  }
  return gates;
}
