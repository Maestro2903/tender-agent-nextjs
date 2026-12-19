import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { z } from "zod";
import type { ClientProfile } from "../../../agent/kb";
import { DEFAULT_COMPANY, loadCompany, saveCompany } from "../../../agent/kb/company";

const num = z.coerce.number().finite().nonnegative();
const str = z.string().trim().max(2000);
const list = z.array(z.string().trim().min(1).max(200)).max(200);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dates look like 2027-03-31");

/** What a person can save for the company. Unknown fields are kept, so nothing is lost by an older form. */
const Company = z
  .object({
    name: str.min(1),
    years_in_business: num,
    is_manufacturer: z.boolean(),
    mse_udyam: z.boolean(),
    udyam_no: str,
    startup_dpiit: z.boolean(),
    blacklisted: z.boolean(),
    iso: list,
    states_served: list.min(1, "Add at least one state served"),
    min_order_inr: num,
    max_order_inr: num,
    typical_delivery_days: num,
    segments: list,
    does_not_make: list,
    avg_turnover_inr: num,
    profile: z.object({ legal_name: str, constitution: str, incorporated: num, headquarters: str, ids: z.record(z.string(), str) }).partial().passthrough(),
    financials: z.array(z.object({ fy: str.min(1), turnover_inr: num, net_profit_inr: num })).max(10),
    net_worth_inr: num,
    bank_solvency_inr: num,
    mse_category: str,
    make_in_india: z.object({ class: str, local_content_pct: num.max(100) }),
    gem: z.object({ seller_rating: num.max(5), vendor_assessment: str, orders_completed: num }),
    certifications: z.array(z.object({ name: str.min(1), scope: str, valid_till: date })).max(50),
    bis: z.array(z.object({ standard: str.min(1), product: str, licence: str, valid_till: date })).max(80),
    past_orders: z.array(z.object({ fy: str.min(1), buyer: str.min(1), items: str, segment: str, quantity: num, value_inr: num, portal: str, status: str })).max(200),
    plant: z.object({ location: str, area_sqft: num, workforce: num, shifts: num, monthly_capacity_units: num, max_concurrent_orders: num, equipment: list }).partial(),
    delivery: z.object({ typical_days: num, fastest_days: num, installation_cities: list, warranty_years: num }).partial(),
    commercial: z.object({ quote_validity_days: num, payment_terms: str, price_basis: str }).partial(),
  })
  .partial()
  .passthrough();

export const POST: APIRoute = async ({ request, locals }) => {
  const body = await request.json().catch(() => null);
  const parsed = Company.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return Response.json({ error: `${first.path.join(".") || "Profile"}: ${first.message}` }, { status: 400 });
  }
  const current = await loadCompany(env);
  const next = { ...DEFAULT_COMPANY, ...current, ...parsed.data } as ClientProfile;
  // the gates read these two simple fields; keep them in step with the detailed records
  if (next.bis?.length) next.bis_licences = next.bis.map((b) => `${b.standard} — ${b.product}`);
  if (next.financials?.length) next.avg_turnover_inr = Math.round(next.financials.slice(-3).reduce((s, f) => s + f.turnover_inr, 0) / Math.min(3, next.financials.length));
  if (next.min_order_inr > next.max_order_inr) return Response.json({ error: "The smallest order is larger than the largest" }, { status: 400 });
  await saveCompany(env, next, locals.user ?? "");
  return Response.json({ ok: true, avg_turnover_inr: next.avg_turnover_inr, bis: next.bis_licences.length });
};
