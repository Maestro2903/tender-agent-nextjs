/**
 * Realistic sample bids, orders and deposits, to see and try those pages on your own computer.
 *
 *   npm run samples            add them (again: replaces the old ones)
 *   npm run samples -- remove  take them all away
 *
 * They hang on copies of tenders you already have, named gem-sample-01 and so on, so no real tender changes.
 * It goes through the app's own addresses, as a person would, and refuses anything but a local database.
 */
import { Bids } from "../src/agent/bids/store";
import { getDb } from "../src/agent/db";
import { TenderStore } from "../src/agent/store";
import { istDate } from "../src/agent/time";

const host = new URL(process.env.DATABASE_URL ?? "postgres://none").hostname;
if (!["localhost", "127.0.0.1"].includes(host) || process.env.RENDER) throw new Error("Samples are only for a database on this computer");
const env = process.env as Env, db = await getDb(env), API = "http://localhost:8787", ORIGIN = (process.env.PUBLIC_URL ?? "http://localhost:3100").split(",")[0].trim();
const day = (n: number) => istDate(new Date(Date.now() + n * 86_400_000));
const NOTE = "Sample order, made up to try the app.";

async function remove() {
  await db.prepare("DELETE FROM deposits WHERE tender_id LIKE 'gem-sample-%'").run();
  for (const t of ["awards WHERE id IN (SELECT 'bid-' || id FROM bids WHERE tender_id LIKE 'gem-sample-%')", "bid_events WHERE bid_id IN (SELECT id FROM bids WHERE tender_id LIKE 'gem-sample-%')", "bids WHERE tender_id LIKE 'gem-sample-%'", "decisions WHERE tender_id LIKE 'gem-sample-%'", "tender_changes WHERE tender_id LIKE 'gem-sample-%'", "notifications WHERE tender_id LIKE 'gem-sample-%'", "audit WHERE tender_id LIKE 'gem-sample-%'", "tenders WHERE tender_id LIKE 'gem-sample-%'"]) await db.prepare(`DELETE FROM ${t}`).run();
}
const call = async (method: string, path: string, body: unknown) => {
  const form = body instanceof URLSearchParams;
  const r = await fetch(API + path, { method, redirect: "manual", headers: { origin: ORIGIN, ...(form ? {} : { "content-type": "application/json" }) }, body: form ? body : JSON.stringify(body) });
  if (r.status >= 400) throw new Error(`${method} ${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.status === 303 ? null : r.json();
};

type Dates = { ordered_on?: string; deliver_by?: string; delivered_on?: string; inspected_on?: string; invoice_no?: string; invoiced_on?: string; pay_by?: string; paid_on?: string; paid_amount?: number; contact?: string };
type Given = { kind: "emd" | "security"; form: "online" | "dd" | "fdr" | "bg"; amount: number; reference?: string; bank?: string; paid_on: string; expires_on?: string; back_by?: string; returned_on?: string; returned_amount?: number };
type Loss = { reason: "price" | "technical" | "papers" | "turnover" | "delivery" | "cancelled" | "other"; note: string; rank?: number; winner?: string; winning_amount?: number };
/** `at`: how far the bid got. `closed` is the closing day; a day still ahead is an open tender. */
interface Sample {
  like: string; closed: number; bid?: number; result?: "won" | "lost" | null; order?: Dates; deposits?: Given[]; loss?: Loss;
  at?: "choose" | "price" | "approved" | "changed" | "agent" | "stuck" | "withdrawn" | "missed"; stage?: { stage: "opening" | "technical" | "auction" | "price"; rank?: number; note?: string };
}
/** `like` is matched against the titles of real tenders; days are counted from today. */
const SAMPLES: Sample[] = [
  { like: "Desk and Bench Set", closed: -9, bid: 1_613_200, result: "won", deposits: [{ kind: "emd", form: "online", amount: 48_000, reference: "UTR SBIN426348817204", paid_on: day(-14) }] },
  { like: "Steel Almirah", closed: -38, bid: 405_600, result: "won", order: { ordered_on: day(-25), deliver_by: day(5), contact: "Store Officer, Government Medical College" } },
  { like: "Office Table", closed: -52, bid: 987_900, result: "won", order: { ordered_on: day(-34), deliver_by: day(-4), contact: "Assistant Manager (Stores)" }, deposits: [{ kind: "security", form: "bg", amount: 29_637, reference: "0287IGFIN002214", bank: "State Bank of India", paid_on: day(-30), expires_on: day(335) }] },
  { like: "Metal Beds", closed: -30, bid: 6_890_400, result: "won", order: { ordered_on: day(-12), deliver_by: day(33), contact: "Quartermaster, Station HQ" }, deposits: [{ kind: "emd", form: "fdr", amount: 225_000, reference: "FDR 40918277", bank: "Canara Bank", paid_on: day(-41), expires_on: day(140) }, { kind: "security", form: "bg", amount: 344_520, reference: "0287IGFIN002391", bank: "State Bank of India", paid_on: day(-9), expires_on: day(420) }] },
  { like: "Metal Shelving Racks", closed: -66, bid: 1_842_500, result: "won", order: { ordered_on: day(-48), deliver_by: day(-3), delivered_on: day(-6), contact: "Junior Engineer (Procurement)" } },
  { like: "Computer Table (V3),Chair", closed: -74, bid: 1_584_000, result: "won", order: { ordered_on: day(-56), deliver_by: day(-11), delivered_on: day(-13), inspected_on: day(-5), contact: "Block Education Officer" }, deposits: [{ kind: "emd", form: "dd", amount: 51_600, reference: "DD 771204", bank: "Punjab National Bank", paid_on: day(-80), back_by: day(-9) }] },
  { like: "Ergonomic High Back", closed: -88, bid: 246_800, result: "won", order: { ordered_on: day(-70), deliver_by: day(-40), delivered_on: day(-43), inspected_on: day(-37), invoice_no: "DFW/26-27/131", invoiced_on: day(-18), pay_by: day(12) } },
  { like: "Modular Table / Meeting", closed: -118, bid: 874_500, result: "won", order: { ordered_on: day(-99), deliver_by: day(-69), delivered_on: day(-71), inspected_on: day(-64), invoice_no: "DFW/26-27/104", invoiced_on: day(-48), pay_by: day(-18), contact: "Accounts Officer, Zilla Panchayat" }, deposits: [{ kind: "security", form: "bg", amount: 26_235, reference: "0287IGFIN001377", bank: "State Bank of India", paid_on: day(-95), expires_on: day(14) }] },
  { like: "Computer Table (V3),Sofa", closed: -140, bid: 1_109_700, result: "won", order: { ordered_on: day(-121), deliver_by: day(-76), delivered_on: day(-79), inspected_on: day(-70), invoice_no: "DFW/26-27/088", invoiced_on: day(-66), pay_by: day(-36), paid_on: day(-31), paid_amount: 776_790, contact: "Garrison Engineer's office" } },
  { like: "Wooden table for Judges", closed: -172, bid: 1_968_000, result: "won", order: { ordered_on: day(-150), deliver_by: day(-105), delivered_on: day(-108), inspected_on: day(-101), invoice_no: "DFW/26-27/061", invoiced_on: day(-99), pay_by: day(-69), paid_on: day(-72) }, deposits: [{ kind: "emd", form: "online", amount: 59_500, reference: "UTR HDFC426101773390", paid_on: day(-176) }] },
  { like: "TROLLEY, INSTRUMENT", closed: -196, bid: 118_400, result: "won", order: { ordered_on: day(-180), deliver_by: day(-150), delivered_on: day(-154), inspected_on: day(-149), invoice_no: "DFW/26-27/037", invoiced_on: day(-147), pay_by: day(-117), paid_on: day(-121) }, deposits: [{ kind: "security", form: "bg", amount: 3_552, reference: "0287IGFIN000918", bank: "State Bank of India", paid_on: day(-176), expires_on: day(-6) }] },
  // lost, each for its own reason
  { like: "Revolving Chair (V5)", closed: -44, bid: 312_000, result: "lost", loss: { reason: "price", rank: 2, winner: "Northline Steelcraft (made up)", winning_amount: 298_500, note: "Lost by about 4.5%. They quoted without the armrest upgrade that we had included. Ask in the pre-bid meeting whether it is needed." }, deposits: [{ kind: "emd", form: "online", amount: 9_360, reference: "UTR ICIC426287004518", paid_on: day(-49) }] },
  { like: "Fixed Computer Workstation", closed: -61, bid: 428_700, result: "lost", loss: { reason: "technical", note: "The buyer asked for a 25 mm pre-laminated top. Our data sheet said 18 mm, and the clarification went in one day late." }, deposits: [{ kind: "emd", form: "dd", amount: 32_000, reference: "DD 640118", bank: "Canara Bank", paid_on: day(-66), returned_on: day(-21), returned_amount: 31_410 }] },
  { like: "Steel Cloths Lockers", closed: -27, bid: 286_000, result: "lost", loss: { reason: "price", rank: 4, winner: "Kaveri Bend Furniture (made up)", winning_amount: 231_400, note: "Four bidders were lower. The winner is 120 km from the site, so freight decided it." } },
  { like: "Plastic Chairs For General Purposes", closed: -83, bid: 134_300, result: "lost", loss: { reason: "papers", note: "The BIS licence we uploaded had expired eleven days before the bid closed. The renewed one was not in the company documents yet." } },
  { like: "Fire Resisting (Insulating) Filing Cabinets", closed: -112, bid: 7_420_000, result: "lost", loss: { reason: "turnover", note: "Average turnover of ₹9 crore was asked for three years. Ours is ₹4.85 crore, and the MSE relaxation did not apply." } },
  { like: "Bed (Handicraft)", closed: -133, bid: 1_012_800, result: "lost", loss: { reason: "delivery", rank: 1, note: "We were L1, but could not confirm delivery in 15 days. The buyer went to L2." , winner: "Backwater Bedworks (made up)", winning_amount: 1_038_000 } },
  { like: "Heavy Duty Storage Racks", closed: -19, bid: 641_700, result: "lost", loss: { reason: "cancelled", note: "Cancelled after the technical opening. The buyer says a new bid will come in January." } },
  { like: "Chair Or Bench Or Stool (Handicraft) (V2) Isi", closed: -7, bid: 495_600, result: "lost" },
  // with the buyer now
  { like: "Providing and supplying customized steel almirah", closed: -5, bid: 936_000, stage: { stage: "technical", note: "The buyer asked for the GST return of October. Uploaded on GeM." } },
  { like: "Steel Bookcases conforming", closed: -16, bid: 16_240_000, stage: { stage: "price", rank: 1, note: "We are L1. The buyer is checking whether the price is reasonable." }, deposits: [{ kind: "emd", form: "bg", amount: 334_598, reference: "0287IGFIN002402", bank: "State Bank of India", paid_on: day(-20), expires_on: day(24) }] },
  { like: "Bed Mattress Conforming", closed: -12, bid: 3_742_000, stage: { stage: "auction", rank: 3, note: "The reverse auction runs until Monday, 15:00. The lowest price is ₹36.9 L." }, deposits: [{ kind: "emd", form: "online", amount: 77_702, reference: "UTR SBIN426351190027", paid_on: day(-15) }] },
  { like: "Almirah Or Cabinets (Handicraft)", closed: -2, bid: 118_200, stage: { stage: "opening" } },
  { like: "Work Benches", closed: 6, bid: 2_655_000, deposits: [{ kind: "emd", form: "online", amount: 84_960, reference: "UTR HDFC426359008114", paid_on: day(-1) }] },
  // still in our hands
  { like: "Desk and Bench Set", closed: 4, at: "choose" },
  { like: "Chair (Preschool Kit) (V2)", closed: 5, at: "price" },
  { like: "Steel Almirah", closed: 2, bid: 487_500, at: "approved" },
  { like: "Paediatric Patient Bed", closed: 9, bid: 1_365_000, at: "changed" },
  { like: "Waiting Area", closed: 3, bid: 64_900, at: "agent" },
  { like: "WORK BENCHES AS PER", closed: 7, bid: 742_400, at: "stuck" },
  // never sent
  { like: "Stainless Steel Worktable", closed: 8, bid: 96_400, at: "withdrawn" },
  { like: "Wooden Box Size", closed: -3, at: "missed" },
];

await remove();
if (process.argv.includes("remove")) console.log("The samples are gone.");
else {
  const store = new TenderStore(env);
  for (const [i, s] of SAMPLES.entries()) {
    const from = await db.prepare("SELECT tender_id FROM tenders WHERE title LIKE ?1 AND tender_id NOT LIKE 'gem-sample-%' AND deleted_at IS NULL ORDER BY score DESC NULLS LAST LIMIT 1").bind(`${s.like}%`).first<{ tender_id: string }>();
    if (!from) { console.log(`skipped: no tender like “${s.like}”`); continue; }
    const t = (await store.get(from.tender_id))!, n = String(i + 1).padStart(2, "0"), id = `gem-sample-${n}`, path = `/api/tenders/${id}`;
    const soon = `${day(3)}T15:00:00+05:30`, closed = `${day(s.closed)}T15:00:00+05:30`;
    Object.assign(t, { tenderId: id, version: 1, status: "scored", corrigenda: [], duplicateOf: null, seenOn: [], listing: { ...t.listing, portalId: `sample-${n}`, refNo: `GEM/2026/B/SAMPLE-${n}`, bidEndAt: soon, detailUrl: "" }, fields: { ...t.fields, bidEndAt: soon } });
    await store.save(t);
    await call("POST", `${path}/decide`, new URLSearchParams({ decision: "bid", reason: "Fits our range, and the delivery period works for us" }));
    if (s.at !== "choose") {
      await call("POST", `${path}/bid`, { mode: ["agent", "stuck"].includes(s.at ?? "") ? "agent" : "self" });
      const bid = (await db.prepare("SELECT id FROM bids WHERE tender_id = ?1").bind(id).first<{ id: string }>())!.id, api = `/api/bids/${bid}`;
      if (s.bid) await call("POST", `${api}/approve`, { amount: s.bid });
      if (s.at === "agent" || s.at === "stuck") {
        const bids = new Bids(env);
        await db.prepare("UPDATE bids SET status = 'working' WHERE id = ?1").bind(bid).run();
        await bids.log(bid, "Agent", "Picked up the bid on the helper computer");
        await bids.report(bid, "working", "Filled in the item prices");
        if (s.at === "stuck") await bids.report(bid, "needs_person", "GeM asks to confirm the make and model of the work bench. Open the bid on GeM, choose it, then approve again.");
      } else if (s.at === "withdrawn") await call("POST", `${api}/withdraw`, {});
      else if (!s.at) {
        await call("POST", `${api}/submitted`, {});
        if (s.stage) await call("POST", `${api}/progress`, s.stage);
        if (s.result) await call("POST", `${api}/outcome`, { outcome: s.result, ...s.loss });
      }
      if (s.order) await call("PUT", `${path}/order`, { order_no: `GEMC-SAMPLE-${n}`, note: NOTE, ...s.order });
      for (const d of s.deposits ?? []) await call("POST", "/api/deposits", { tender_id: id, note: "Sample", ...d });
      // the days on which it would really have happened
      const at = (d: number) => `${day(Math.min(0, d))}T11:30:00+05:30`, ended = s.stage ? Math.min(-1, s.closed + 3) : s.closed + 8, set = Math.min(s.closed - 2, -1);
      await db.prepare("UPDATE decisions SET at = ?2 WHERE tender_id = ?1").bind(id, at(set - 4)).run();
      await db.prepare("UPDATE bids SET updated_at = ?2, created_at = ?3, approved_at = CASE WHEN amount IS NULL THEN NULL ELSE ?4 END WHERE id = ?1").bind(bid, at(ended), at(set - 1), at(set)).run();
      await db.prepare("UPDATE bid_events SET at = CASE WHEN message LIKE 'Marked as won' OR message LIKE 'Marked as lost%' OR message LIKE ANY(ARRAY['Waiting to open%', 'Technical check%', 'Reverse auction%', 'Price comparison%']) THEN ?2 WHEN message LIKE 'Chose%' THEN ?3 ELSE ?4 END WHERE bid_id = ?1").bind(bid, at(ended), at(set - 1), at(set)).run();
      await db.prepare("UPDATE awards SET awarded_on = ?2 WHERE id = ?1").bind(`bid-${bid}`, day(Math.min(0, ended))).run();
      await db.prepare("UPDATE tenders SET human_at = ?2 WHERE tender_id = ?1").bind(id, at(set - 4)).run();
    }
    t.listing.bidEndAt = t.fields.bidEndAt = closed;
    if (s.at === "changed") t.version = 2;
    await store.save(t);
    if (s.at === "changed") await db.prepare("UPDATE tenders SET version = 2 WHERE tender_id = ?1").bind(id).run();
  }
  console.log(JSON.stringify(await db.prepare("SELECT (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM deposits) AS deposits, (SELECT COUNT(*) FROM bids) AS bids").first()));
}
await db.pool.end();
