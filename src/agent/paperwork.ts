/**
 * The papers that go with a bid, as one PDF: filled in from the company record and the tender, nothing made up.
 * What the record does not hold stays a blank line to fill by hand, and every declaration waits for a signature.
 */
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { fmtIst, tidyTitle } from "../lib/format";
import { placeholder } from "../lib/company-schema";
import type { ClientProfile, Product } from "./kb";
import type { Tender } from "./types";

export type PartId = "cover" | "bidder" | "compliance" | "declarations" | "products" | "orders";
export interface Part { id: PartId; label: string; about: string; missing: { label: string; href: string }[] }
const LINE = "______________________";

const given = (v: unknown): string => (v === null || v === undefined || v === "" || v === 0 || placeholder(v) ? "" : String(v));
const rs = (n: number | null | undefined) => (n ? `Rs. ${new Intl.NumberFormat("en-IN").format(n)}` : "");

/** Which papers can be made, and what each still lacks. */
export function parts(c: ClientProfile, products: Product[]): Part[] {
  const p = c.profile, ids = p?.ids ?? {};
  const need = (list: [string, unknown, string][]) => list.filter(([, v]) => !given(v)).map(([label, , at]) => ({ label, href: `/company#${at}` }));
  const signer: [string, unknown, string][] = [["Who signs", p?.signatory_name, "contact"], ["Their post", p?.signatory_title, "contact"]];
  return [
    { id: "cover", label: "Covering letter", about: "To the buyer, with the bid number and a list of what is attached", missing: need([["Address", p?.address, "contact"], ...signer]) },
    { id: "bidder", label: "Bidder's details", about: "Registrations, turnover, net worth, plant and contact", missing: need([["GSTIN", ids.gstin, "registrations"], ["PAN", ids.pan, "registrations"], ["Address", p?.address, "contact"], ["Phone", p?.phone, "contact"], ["Email", p?.email, "contact"]]) },
    { id: "compliance", label: "Compliance sheet", about: "What the tender asks beside what we have, line by line", missing: [] },
    { id: "declarations", label: "Declarations", about: c.blacklisted ? "The company record says it was blacklisted, so that declaration is left out" : "Not blacklisted, local content, land border and acceptance of terms", missing: need(signer) },
    { id: "products", label: "Product sheets", about: products.length ? `Picture, sizes, materials and standards of ${products.length} product${products.length === 1 ? "" : "s"}` : "No product of ours matches this tender yet", missing: products.length ? [] : [{ label: "A matching product", href: "/products" }] },
    { id: "orders", label: "Past orders", about: "Similar supplies, newest first", missing: c.past_orders?.length ? [] : [{ label: "Past orders", href: "/company#orders" }] },
  ];
}

/** The built-in PDF letters cover Latin text only; anything else would stop the file being made. */
const latin = (s: string) => s.replace(/₹\s?/g, "Rs. ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, "-").replace(/×/g, "x").replace(/…/g, "...").replace(/•/g, "-").replace(/\s+/g, " ").replace(/[^\x20-\x7e\xa0-\xff]/g, "").replace(/ {2,}/g, " ").trim();

class Sheet {
  page!: PDFPage;
  y = 0;
  readonly left = 56;
  readonly width = 595.28 - 112;
  private constructor(readonly doc: PDFDocument, readonly font: PDFFont, readonly bold: PDFFont, readonly head: string) {}
  static async make(doc: PDFDocument, head: string) {
    return new Sheet(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold), latin(head));
  }
  next() {
    this.page = this.doc.addPage([595.28, 841.89]);
    this.page.drawText(this.head, { x: this.left, y: 806, size: 8, font: this.font, color: rgb(0.45, 0.45, 0.45) });
    this.y = 776;
  }
  room(h: number) {
    if (this.y - h < 64) this.next();
  }
  wrap(text: string, width: number, size: number, font = this.font): string[] {
    const out: string[] = [];
    let line = "";
    for (let word of latin(text).split(" ")) {
      while (font.widthOfTextAtSize(word, size) > width) { // a long number or address without spaces
        let n = word.length;
        while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
        if (line) out.push(line);
        out.push(word.slice(0, n));
        word = word.slice(n);
        line = "";
      }
      const longer = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(longer, size) > width) {
        out.push(line);
        line = word;
      } else line = longer;
    }
    return line ? [...out, line] : out;
  }
  text(s: string, o: { size?: number; bold?: boolean; gap?: number; grey?: boolean; indent?: number } = {}) {
    const size = o.size ?? 10, font = o.bold ? this.bold : this.font, step = size * 1.45;
    for (const l of this.wrap(s, this.width - (o.indent ?? 0), size, font)) {
      this.room(step);
      this.page.drawText(l, { x: this.left + (o.indent ?? 0), y: this.y - size, size, font, color: o.grey ? rgb(0.4, 0.4, 0.4) : rgb(0.09, 0.09, 0.09) });
      this.y -= step;
    }
    this.y -= o.gap ?? 6;
  }
  title(s: string) {
    this.next();
    this.text(s, { size: 16, bold: true, gap: 12 });
  }
  table(head: string[], widths: number[], rows: string[][]) {
    const total = widths.reduce((a, b) => a + b, 0), w = widths.map((x) => (x / total) * this.width);
    const draw = (cells: string[], bold: boolean) => {
      const font = bold ? this.bold : this.font, lines = cells.map((c, i) => this.wrap(c, w[i] - 12, 9, font));
      const h = Math.max(1, ...lines.map((l) => l.length)) * 12.5 + 9;
      if (this.y - h < 64) {
        this.next();
        if (!bold) draw(head, true);
      }
      let x = this.left;
      cells.forEach((_, i) => {
        this.page.drawRectangle({ x, y: this.y - h, width: w[i], height: h, borderWidth: 0.5, borderColor: rgb(0.75, 0.75, 0.75), color: bold ? rgb(0.95, 0.95, 0.96) : undefined });
        lines[i].forEach((l, k) => this.page.drawText(l, { x: x + 6, y: this.y - 14 - k * 12.5, size: 9, font }));
        x += w[i];
      });
      this.y -= h;
    };
    if (head.length) draw(head, true);
    for (const r of rows) draw(r, false);
    this.y -= 14;
  }
  sign(c: ClientProfile) {
    this.room(120);
    this.y -= 26;
    for (const [k, v] of [["Signature and seal", ""], ["Name", given(c.profile?.signatory_name)], ["Post", given(c.profile?.signatory_title)], ["For", c.profile?.legal_name ?? c.name], ["Place and date", ""]]) this.text(`${k}: ${v || LINE}`, { gap: 5 });
  }
}

export interface PackInput { tender: Tender; company: ClientProfile; products: Product[]; want: Set<string>; attach: { name: string; bytes: Uint8Array; mime: string }[]; picture: (p: Product) => Promise<Uint8Array | null> }

export async function makePack({ tender: t, company: c, products, want, attach, picture }: PackInput): Promise<{ pdf: Uint8Array; skipped: string[] }> {
  const doc = await PDFDocument.create();
  const legal = c.profile?.legal_name ?? c.name, title = tidyTitle(t.listing.title) || t.listing.refNo, buyer = t.listing.buyerOffice || t.listing.buyerOrg;
  doc.setTitle(latin(`${t.listing.refNo} bid papers`));
  doc.setAuthor(latin(legal));
  const s = await Sheet.make(doc, `${legal}   |   ${t.listing.refNo}`);
  const has = (id: PartId) => want.has(id), skipped: string[] = [];
  const names = [has("bidder") && "Bidder's details", has("compliance") && "Compliance sheet", has("declarations") && "Declarations", has("products") && products.length && "Product sheets", has("orders") && c.past_orders?.length && "Past orders", ...attach.map((a) => a.name.replace(/\.pdf$/i, ""))].filter((x) => !!x) as string[];

  if (has("cover")) {
    s.next();
    s.text(legal, { size: 14, bold: true, gap: 2 });
    s.text(given(c.profile?.address) || LINE, { gap: 2 });
    s.text([given(c.profile?.phone), given(c.profile?.email)].filter(Boolean).join(", ") || LINE, { gap: 18 });
    s.text(`Date: ${LINE}`, { gap: 14 });
    s.text("To", { gap: 1 });
    s.text(buyer || LINE, { bold: true, gap: 1 });
    if (t.fields.deliveryLocation || t.listing.location) s.text(t.fields.deliveryLocation || t.listing.location, { gap: 14 });
    s.text(`Subject: Bid for ${title}, bid number ${t.listing.refNo}`, { bold: true, gap: 12 });
    s.text("Sir or Madam,", { gap: 8 });
    s.text(`We submit our bid for the above${t.fields.totalQuantity ? `, for ${new Intl.NumberFormat("en-IN").format(t.fields.totalQuantity)} units` : ""}. ${c.is_manufacturer ? `We manufacture institutional furniture and have been in business for ${c.years_in_business} years.` : `We have been in business for ${c.years_in_business} years.`}`, { gap: 8 });
    s.text("We have read the bid document and its terms. The price is given only where the portal asks for it, and is not in these papers.", { gap: 8 });
    if (names.length) {
      s.text("We attach:", { gap: 2 });
      names.forEach((n, i) => s.text(`${i + 1}. ${n}`, { indent: 12, gap: 1 }));
      s.y -= 8;
    }
    s.sign(c);
  }
  if (has("bidder")) {
    const ids = c.profile?.ids ?? {};
    s.title("Bidder's details");
    s.table([], [36, 64], [
      ["Legal name", legal], ["Type of company", given(c.profile?.constitution)], ["Started in", given(c.profile?.incorporated)], ["Address", given(c.profile?.address)], ["Phone", given(c.profile?.phone)], ["Email", given(c.profile?.email)],
      ["GSTIN", given(ids.gstin)], ["PAN", given(ids.pan)], ["CIN", given(ids.cin)], ["GeM seller ID", given(ids.gem_seller_id)],
      ["MSE (Udyam)", c.mse_udyam ? [c.mse_category, given(c.udyam_no) || LINE].filter(Boolean).join(", ") : "No"], ["DPIIT startup", c.startup_dpiit ? "Yes" : "No"], ["Manufacturer", c.is_manufacturer ? "Yes" : "No"],
      ...(c.plant ? [["Plant", `${c.plant.location}, ${c.plant.workforce} people, ${new Intl.NumberFormat("en-IN").format(c.plant.monthly_capacity_units)} units a month`]] : []),
    ]);
    if (c.financials?.length) {
      s.text("Turnover", { bold: true, size: 11 });
      s.table(["Financial year", "Turnover"], [40, 60], [...c.financials].sort((a, b) => b.fy.localeCompare(a.fy)).map((f) => [f.fy, rs(f.turnover_inr)]));
      s.text(`Average turnover: ${rs(c.avg_turnover_inr)}. Net worth: ${rs(c.net_worth_inr) || LINE}.`, { gap: 10 });
    }
    const held = [...(c.bis ?? []).map((b) => [`${b.standard}, ${b.product}`, given(b.licence), b.valid_till]), ...(c.certifications ?? []).map((x) => [x.name, "", x.valid_till])];
    if (held.length) {
      s.text("Licences and certificates", { bold: true, size: 11 });
      s.table(["Standard", "Number", "Valid till"], [56, 24, 20], held);
    }
    s.sign(c);
  }
  if (has("compliance")) {
    s.title("Compliance sheet");
    const say: Record<string, string> = { pass: "Yes", pass_exempt: "Exempt", fail: "No" };
    // only what a buyer checks and the documents state; our own notes (states we serve, order size) stay here
    const gates = (t.scorecard?.gates ?? []).filter((g) => ["turnover", "past_experience", "oem_authorisation", "bis_isi", "emd"].includes(g.gateId) && g.required !== "Missing or unverified").map((g) => [g.label, g.required, g.ours, say[g.status] ?? ""]);
    s.text(gates.length ? "An empty last column needs a person to check it." : "No condition was found in the documents yet. Read them and fill this in.", { grey: true });
    if (gates.length) s.table(["Point", "Tender asks", "We offer", "Complies"], [22, 32, 32, 14], gates);
    const terms = (t.brief?.terms ?? []).filter((x) => x.ok);
    if (terms.length) {
      s.text("Terms of the bid", { bold: true, size: 11 });
      s.table(["Term", "Page", "Accepted"], [72, 10, 18], terms.map((x) => [x.summary, x.page ? String(x.page) : "-", ""]));
    }
    s.sign(c);
  }
  if (has("declarations")) {
    const about = `for ${title}, bid number ${t.listing.refNo}`;
    const say: [string, string][] = [
      ...(c.blacklisted ? [] : [["Not blacklisted", `We declare that, on the date of this bid, ${legal} is not blacklisted, debarred or under a holiday listing by any central or state government department, public sector undertaking or autonomous body.`] as [string, string]]),
      ...(c.make_in_india ? [["Local content", `Under the Public Procurement (Preference to Make in India) Order, we declare that the items offered ${about} have a local content of ${c.make_in_india.local_content_pct}%, which makes us a ${c.make_in_india.class}. The value is added at ${given(c.plant?.location) || LINE}.`] as [string, string]] : []),
      ["Land border", "We have read the clause on procurement from a bidder of a country that shares a land border with India (Rule 144(xi) of the General Financial Rules). We certify that we are not from such a country or, if we are, that we are registered with the Competent Authority and attach the proof."],
      ["Terms accepted", `We have read and accept the terms of the bid document ${about}, with its corrigenda and the buyer's added terms.`],
      ["True information", "The information and documents given with this bid are true. We understand that a false statement can lead to rejection, forfeiture and debarment."],
    ];
    for (const [head, body] of say) {
      s.title(`Declaration: ${head.toLowerCase()}`);
      s.text(`Bid number ${t.listing.refNo}`, { grey: true, gap: 12 });
      s.text(body, { size: 11, gap: 10 });
      s.sign(c);
    }
  }
  if (has("products")) {
    for (const p of products) {
      s.title(p.name);
      s.text(p.category, { grey: true, gap: 10 });
      const raw = await picture(p).catch(() => null);
      const img = raw && (await doc.embedPng(raw).catch(() => doc.embedJpg(raw)).catch(() => null));
      if (img) {
        const k = Math.min(300 / img.width, 210 / img.height);
        s.page.drawImage(img, { x: s.left, y: s.y - img.height * k, width: img.width * k, height: img.height * k });
        s.y -= img.height * k + 16;
      }
      s.table([], [30, 70], [["Size (W x D x H)", `${p.dimensions_mm.width} x ${p.dimensions_mm.depth} x ${p.dimensions_mm.height} mm`], ["Materials", p.materials.join(", ")], ["Standards", p.standards.join(", ") || "None"], ["Features", p.specs.join("; ")], ["Capacity", `${new Intl.NumberFormat("en-IN").format(p.monthly_capacity)} a month`]]);
    }
  }
  if (has("orders") && c.past_orders?.length) {
    s.title("Past orders");
    s.table(["Year", "Buyer", "Items", "Quantity", "Value"], [12, 30, 30, 12, 18], [...c.past_orders].sort((a, b) => b.fy.localeCompare(a.fy)).map((o) => [o.fy, o.buyer, o.items, new Intl.NumberFormat("en-IN").format(o.quantity), rs(o.value_inr)]));
    s.sign(c);
  }
  for (const a of attach) {
    try {
      if (a.mime !== "application/pdf") throw new Error("not a PDF");
      const from = await PDFDocument.load(a.bytes);
      for (const pg of await doc.copyPages(from, from.getPageIndices())) doc.addPage(pg);
    } catch {
      skipped.push(a.name); // locked or damaged: named on the page so a person adds it
    }
  }
  const all = doc.getPages();
  if (!all.length) throw new Error("Choose at least one paper");
  all.forEach((p, i) => p.drawText(`${i + 1} of ${all.length}`, { x: p.getWidth() / 2 - 14, y: 26, size: 8, font: s.font, color: rgb(0.45, 0.45, 0.45) }));
  return { pdf: await doc.save(), skipped };
}
export const packName = (t: Tender) => `${t.listing.refNo.replace(/[^\w-]+/g, "-") || "bid"}-papers.pdf`;
export const packNote = (t: Tender) => `Made ${fmtIst(new Date().toISOString())} for ${t.listing.refNo}`;
