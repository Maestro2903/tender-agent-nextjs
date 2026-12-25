/** Working a bid: who has it, what it costs, what others paid, its papers. And the logins of the people who do it. */
import { isOurs, plain } from "../src/lib/prices";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Hono, type Context } from "hono";
import { differences } from "../src/agent/audit";
import { Devices } from "../src/agent/push";
import { TwoStep } from "../src/agent/two-step";
import { z } from "zod";
import { priceOptions } from "../src/agent/bids/pricing";
import { getDb } from "../src/agent/db";
import { files } from "../src/agent/files";
import { getKb, type Product } from "../src/agent/kb";
import { listCompanyDocs, loadCompany } from "../src/agent/kb/company";
import { makePack, packName, parts } from "../src/agent/paperwork";
import { People, Roles } from "../src/agent/people";
import { covers, READY, tidy } from "../src/lib/access";
import { TenderStore } from "../src/agent/store";
import { nowIso } from "../src/agent/time";
import { itemLine } from "../src/lib/format";
import type { Tender } from "../src/agent/types";
import { COOKIE, makeSession, MAX_AGE_S, secret } from "../src/lib/auth";
import type { CostSheet } from "../src/lib/cost";
import type { Award, OfficeView, PeopleView, PriceWanted } from "../src/lib/views";
import { can, COOKIE_FLAGS, env, publicUrl, read, Refused, type App } from "./context";

export const office = new Hono<App>();
export const people = new People(env);
export const roles = new Roles(env);

const tenderOr404 = async (id: string): Promise<Tender> => {
  const t = await new TenderStore(env).get(id);
  if (!t) throw new Refused("That tender does not exist", 404);
  return t;
};

// ------------------------------------------------------------------ who has it

/** Everyone a tender can be given to. The main login counts too. */
export async function names(): Promise<string[]> {
  const main = secret(env, "DASHBOARD_USER")?.trim();
  const working = new Set((await roles.list()).filter((r) => r.perms.includes("tenders.edit")).map((r) => r.id));
  return [...(main ? [main] : []), ...(await people.list()).filter((p) => !p.disabled_at && working.has(p.role)).map((p) => p.name)];
}
office.post("/api/tenders/assign", async (c) => {
  const { ids, to } = await read(c, z.object({ ids: z.array(z.string().max(120)).min(1).max(200), to: z.string().max(80).nullable() }));
  if (to && to !== c.get("user") && !(await names()).includes(to)) throw new Refused("There is no such person");
  const r = await (await getDb(env)).prepare("UPDATE tenders SET assigned_to = ?2 WHERE tender_id = ANY(string_to_array(?1, chr(10)))").bind(ids.join("\n"), to).run();
  if (!r.meta.changes) throw new Refused("That tender does not exist", 404);
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ costs and past prices

const money = z.number().finite().min(0, "An amount cannot be below zero").max(1e10, "That amount is too large");
const pct = z.number().finite().min(0, "A percentage cannot be below zero").max(200, "That percentage is too large");
const Sheet = z.object({
  lines: z.array(z.object({ item: z.string().max(500), productId: z.string().max(120).nullable(), quantity: z.number().finite().min(0).max(1e7), unitCost: money.nullable() })).max(300),
  freight: money, installation: money, other: money, overheadPct: pct, profitPct: pct, gstPct: pct,
});
office.put("/api/tenders/:id/costs", async (c) => {
  const sheet = await read(c, Sheet);
  await tenderOr404(c.req.param("id"));
  const had = await (await getDb(env)).prepare("SELECT json FROM costs WHERE tender_id = ?1").bind(c.req.param("id")).first<{ json: string }>();
  const flat = (s: CostSheet | null) => (s ? { Freight: s.freight, Installation: s.installation, Other: s.other, "Overheads %": s.overheadPct, "Profit %": s.profitPct, "GST %": s.gstPct, ...Object.fromEntries(s.lines.map((l, i) => [`${i + 1}. ${l.item.slice(0, 60)}`, l.unitCost === null ? "no cost" : `${l.quantity} at ₹${l.unitCost}`])) } : {});
  c.set("audit", { area: "Bids", what: had ? "Changed the costs" : "Worked out the costs", tenderId: c.req.param("id"), diff: differences(flat(had && (JSON.parse(had.json) as CostSheet)), flat(sheet)) });
  await (await getDb(env)).prepare("INSERT INTO costs (tender_id, json, updated_at, by) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (tender_id) DO UPDATE SET json = ?2, updated_at = ?3, by = ?4").bind(c.req.param("id"), JSON.stringify(sheet), nowIso(), c.get("user")).run();
  return c.json({ ok: true });
});

const AWARD = "id, item, product_id, quantity, amount, winner, buyer, ref_no, awarded_on, by, created_at, EXISTS (SELECT 1 FROM bids b WHERE 'bid-' || b.id = awards.id AND b.outcome = 'won') AS own";
const NewAward = z.object({
  item: z.string({ error: "Write what was bought" }).trim().min(1, "Write what was bought").max(300), quantity: z.number({ error: "Write the quantity" }).finite().positive("Write the quantity").max(1e7),
  amount: z.number({ error: "Write the winning amount" }).finite().positive("Write the winning amount").max(1e10), winner: z.string().trim().max(200).nullish(), buyer: z.string().trim().max(300).nullish(),
  ref_no: z.string().trim().max(120).nullish(), awarded_on: z.iso.date("Write the date as 2026-12-31").nullish(), product_id: z.string().max(120).nullish(),
});
const shape = ({ own, ...a }: Award & { own: boolean }, us: string[]): Award => ({ ...a, ours: isOurs(own, a.winner, us), product: a.product_id ? getKb().product(a.product_id)?.name ?? null : null });
export async function awards(where = "", ...args: unknown[]): Promise<Award[]> {
  const c = await loadCompany(env), us = [plain(c.name), plain(c.profile?.legal_name)].filter(Boolean);
  return (await (await getDb(env)).prepare(`SELECT ${AWARD} FROM awards WHERE deleted_at IS NULL ${where} ORDER BY COALESCE(awarded_on, created_at) DESC LIMIT 2000`).bind(...args).all<Award & { own: boolean }>()).results.map((a) => shape(a, us));
}
office.get("/data/prices", async (c) => {
  await loadCompany(env);
  const wanted = (await (await getDb(env)).prepare(`SELECT t.tender_id, t.title AS item, t.ref_no, t.buyer_org AS buyer, b.outcome, b.amount, t.data FROM bids b JOIN tenders t ON t.tender_id = b.tender_id
    WHERE b.outcome IS NOT NULL AND COALESCE(b.lost_reason, '') <> 'cancelled' AND t.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM awards a WHERE a.deleted_at IS NULL AND (a.id = 'bid-' || b.id OR (a.ref_no <> '' AND a.ref_no = t.ref_no))) ORDER BY b.updated_at DESC LIMIT 50`).all<PriceWanted & { data: string }>()).results
    .map(({ data, ...w }) => {
      const t = JSON.parse(data) as Tender, won = w.outcome === "won";
      return { ...w, item: itemLine(t.fields.itemsSummary, w.item).slice(0, 300), quantity: t.fields.totalQuantity ?? t.listing.quantity, amount: won ? w.amount : null, winner: won ? (getKb().client.profile?.legal_name ?? getKb().client.name) : null };
    });
  return c.json({ viewer: !can(c, "prices.edit"), wanted: can(c, "bids.see") ? wanted : [], awards: await awards(), products: (can(c, "products.see") ? getKb().products : []).map((p) => ({ id: p.id, name: p.name, price: p.unit_price_inr })) });
});
office.post("/api/awards", async (c) => {
  const { rows } = await read(c, z.object({ rows: z.array(NewAward).min(1, "Add at least one").max(500) }));
  await loadCompany(env);
  const kb = getKb(), db = await getDb(env), at = nowIso();
  const ids = rows.map(() => crypto.randomUUID());
  await db.batch(rows.map((a, i) => db.prepare(`INSERT INTO awards (id, item, product_id, quantity, amount, winner, buyer, ref_no, awarded_on, by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`)
    .bind(ids[i], a.item, a.product_id && kb.product(a.product_id) ? a.product_id : kb.search(a.item, 1)[0]?.product.id ?? null, a.quantity, a.amount, a.winner || null, a.buyer || null, a.ref_no || null, a.awarded_on || null, c.get("user"), at)));
  return c.json({ ids });
});
office.patch("/api/awards/:id", async (c) => {
  const a = await read(c, NewAward);
  await loadCompany(env);
  const product = a.product_id && getKb().product(a.product_id) ? a.product_id : null;
  const r = await (await getDb(env)).prepare("UPDATE awards SET item = ?2, product_id = ?3, quantity = ?4, amount = ?5, winner = ?6, buyer = ?7, ref_no = ?8, awarded_on = ?9 WHERE id = ?1 AND deleted_at IS NULL").bind(c.req.param("id"), a.item, product, a.quantity, a.amount, a.winner || null, a.buyer || null, a.ref_no || null, a.awarded_on || null).run();
  if (!r.meta.changes) throw new Refused("That price does not exist", 404);
  return c.json({ ok: true });
});

/** The price a bid was decided at is a past price: ours when we won, the winner's when it is known. Taken away when the result is undone. */
export async function keepOwnPrice(bidId: string, outcome: "won" | "lost" | null, by: string): Promise<boolean> {
  const db = await getDb(env), id = `bid-${bidId}`;
  await db.prepare("DELETE FROM awards WHERE id = ?1").bind(id).run();
  if (!outcome) return false;
  const b = await db.prepare("SELECT b.amount, b.winner, b.winning_amount, t.data FROM bids b JOIN tenders t ON t.tender_id = b.tender_id WHERE b.id = ?1").bind(bidId).first<{ amount: number | null; winner: string; winning_amount: number | null; data: string }>();
  const price = outcome === "won" ? b?.amount : b?.winning_amount;
  if (!b || !price) return false;
  const t = JSON.parse(b.data) as Tender, quantity = t.fields.totalQuantity ?? t.listing.quantity;
  if (!quantity) return false; // asked for on the Past prices page instead
  const company = await loadCompany(env), item = itemLine(t.fields.itemsSummary, t.listing.title).slice(0, 300);
  // the price of one unit means something only when one kind of thing was bought
  const product = Math.max(t.fields.boq.length, t.brief?.items.length ?? 0) > 1 ? null : getKb().search(item, 1)[0]?.product.id ?? null;
  await db.prepare("INSERT INTO awards (id, item, product_id, quantity, amount, winner, buyer, ref_no, awarded_on, by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)")
    .bind(id, item, product, quantity, Number(price), outcome === "won" ? company.profile?.legal_name ?? company.name : b.winner || null, t.listing.buyerOrg || null, t.listing.refNo || null, new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), by, nowIso()).run();
  return true;
}

// ------------------------------------------------------------------ the papers

const matchedProducts = (t: Tender): Product[] => {
  const kb = getKb();
  const mine = (t.scorecard?.matchedProducts ?? []).slice(0, 6).map((p) => kb.product(p)).filter((p) => !!p);
  return mine.length ? mine : kb.search([t.listing.title, t.fields.itemsSummary].join(", "), 3).map((m) => m.product);
};

/** The parts of a tender's page this file looks after. */
export async function officeView(t: Tender, perms: string[]): Promise<OfficeView> {
  const see = (p: string) => perms.includes(p);
  const company = await loadCompany(env), kb = getKb(), db = await getDb(env);
  const [saved, sheets, docs, who] = await Promise.all([
    db.prepare("SELECT json, updated_at, by FROM costs WHERE tender_id = ?1").bind(t.tenderId).first<{ json: string; updated_at: string; by: string }>(),
    db.prepare("SELECT json FROM costs WHERE tender_id != ?1 ORDER BY updated_at DESC LIMIT 40").bind(t.tenderId).all<{ json: string }>(),
    listCompanyDocs(env), names(),
  ]);
  const pricing = priceOptions(t, kb);
  // what each product cost the last time someone worked it out
  const known: Record<string, number> = {};
  for (const s of sheets.results) for (const l of (JSON.parse(s.json) as CostSheet).lines) if (l.productId && l.unitCost !== null) known[l.productId] ??= l.unitCost;
  // the items read from the documents, then the BoQ, then the tender as one line
  const items = t.brief?.total ? t.brief.items : [];
  const wanted = items.length ? items.map((b) => ({ item: b.name, quantity: b.quantity ?? 0 })) : t.fields.boq.length ? t.fields.boq.map((b) => ({ item: b.item, quantity: b.quantity ?? 0 })) : [{ item: itemLine(t.fields.itemsSummary, t.listing.title), quantity: t.fields.totalQuantity ?? t.listing.quantity ?? 0 }];
  const lines = wanted.slice(0, 300).map((w) => {
    const p = kb.search(w.item, 1)[0]?.product;
    return { item: w.item, productId: p?.id ?? null, quantity: w.quantity, unitCost: p ? known[p.id] ?? null : null };
  });
  const products = [...new Set(lines.map((l) => l.productId).filter((x) => x !== null))];
  const similar = products.length ? await awards("AND product_id = ANY(string_to_array(?1, chr(10)))", products.join("\n")) : [];
  return {
    people: who,
    costs: saved && see("costs.see") ? { sheet: JSON.parse(saved.json) as CostSheet, at: saved.updated_at, by: saved.by } : null,
    blank: { lines: see("costs.see") ? lines : [], freight: 0, installation: 0, other: 0, overheadPct: 10, profitPct: 12, gstPct: 18 },
    ranges: (see("products.see") ? products : []).map((id) => kb.product(id)!).map((p) => ({ id: p.id, name: p.name, price: p.unit_price_inr })),
    estimate: pricing.estimate, similar: see("prices.see") ? similar.slice(0, 60) : [],
    papers: see("bids.see") ? parts(company, matchedProducts(t)) : [], attachable: (see("company.see") ? docs : []).map((d) => ({ id: d.id, name: d.name, kind: d.kind, pages: d.pages, pdf: d.mime === "application/pdf" })),
  };
}

office.get("/api/tenders/:id/papers.pdf", async (c) => {
  const t = await tenderOr404(c.req.param("id")), company = await loadCompany(env);
  const want = new Set((c.req.query("parts") ?? "").split(",").filter(Boolean)), ids = (c.req.query("docs") ?? "").split(",").filter(Boolean).slice(0, 40);
  if (!can(c, "company.see")) throw new Refused("The papers are made from the company profile, which your role cannot see", 403);
  const docs = (await listCompanyDocs(env)).filter((d) => ids.includes(d.id));
  if (!want.size && !docs.length) throw new Refused("Choose at least one paper");
  const attach = (await Promise.all(docs.map(async (d) => ({ name: d.name, mime: d.mime, bytes: await files(env).bytes(`company/${d.id}`) })))).filter((d): d is typeof d & { bytes: Uint8Array } => !!d.bytes);
  const { pdf, skipped } = await makePack({
    tender: t, company, products: matchedProducts(t), want, attach,
    picture: async (p) => (/^\/kb\/images\/[\w.-]+$/.test(p.image) ? new Uint8Array(await readFile(join(process.cwd(), "public", p.image)).catch(async () => Buffer.from(await (await fetch(`${publicUrl}${p.image}`, { signal: AbortSignal.timeout(8000) })).arrayBuffer()))) : null),
  });
  return c.body(pdf as Uint8Array<ArrayBuffer>, 200, { "content-type": "application/pdf", "content-disposition": `attachment; filename="${packName(t)}"`, ...(skipped.length ? { "x-skipped": encodeURIComponent(skipped.join(", ")) } : {}) });
});

// ------------------------------------------------------------------ people

const Who = z.object({
  name: z.string({ error: "Write their name" }).trim().min(2, "Write their name").max(80),
  login: z.string({ error: "Write a login ID" }).trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._@-]{2,59}$/, "A login ID has 3 or more letters, numbers, dots or dashes"),
  role: z.string({ error: "Choose a role" }).max(60),
});
/** Nobody hands out, or takes over, more access than they have. */
const within = async (c: Context<App>, id: string) => {
  const r = await roles.get(id);
  if (r && !covers(c.get("perms"), r.perms)) throw new Refused(`${r.name} can do things you cannot, so only someone with that access can manage it`, 403);
  return r;
};
office.get("/data/people", async (c) => {
  const manage = can(c, "people"), all = manage ? await people.list() : [], steps = manage ? await new TwoStep(env).everyone() : new Set<string>();
  return c.json({ me: c.get("person") ?? null, main: secret(env, "DASHBOARD_USER")?.trim() || "Main login", people: all.map((p) => ({ ...p, two_step: steps.has(`p:${p.id}`) })), main_two_step: steps.has("main"), mine: c.get("perms"), roles: manage ? (await roles.list()).map((r) => ({ ...r, people: all.filter((p) => p.role === r.id && !p.disabled_at).length })) : [] } satisfies PeopleView);
});
office.post("/api/people", async (c) => {
  const p = await read(c, Who);
  if (!(await within(c, p.role))) throw new Refused("Choose a role");
  const taken = [secret(env, "DASHBOARD_USER"), secret(env, "DEMO_USER")].some((x) => x && [p.login, p.name.toLowerCase()].includes(x.trim().toLowerCase()));
  if (taken || (await people.list()).some((x) => x.name.toLowerCase() === p.name.toLowerCase())) throw new Refused("Someone already has that name or login ID");
  const made = await people.add(p, c.get("user"));
  if (!made) throw new Refused("Someone already has that login ID");
  c.set("audit", { area: "People", what: `Added ${p.name} as ${(await roles.get(p.role))?.name}` });
  return c.json(made);
});
office.patch("/api/people/:id", async (c) => {
  const { role, off, reset, stepOff } = await read(c, z.object({ role: z.string().max(60).optional(), off: z.boolean().optional(), reset: z.literal(true).optional(), stepOff: z.literal(true).optional() }));
  const id = c.req.param("id"), who = await people.get(id);
  if (id === c.get("person")) throw new Refused("Ask another admin to change your own login");
  if (!who) throw new Refused("That person does not exist", 404);
  await within(c, who.role);
  if (role && !(await within(c, role))) throw new Refused("That role does not exist");
  const say = (what: string) => c.set("audit", { area: "People", what: `${what}: ${who.name}` });
  if (stepOff) {
    if (!(await new TwoStep(env).off(`p:${id}`))) throw new Refused(`${who.name} does not use two-step sign-in`);
    say("Turned off two-step sign-in for a login");
    return c.json({ ok: true });
  }
  if (reset) {
    say("Gave a login a new password");
    return c.json({ password: await people.reset(id) });
  }
  if (role) c.set("audit", { area: "People", what: `Changed ${who.name}'s role`, diff: [{ k: "Role", from: (await roles.get(who.role))?.name ?? "none", to: (await roles.get(role))!.name }] });
  else if (off !== undefined) say(off ? "Switched off a login" : "Switched a login back on");
  if (off) await new Devices(env).removeAll(`p:${id}`);
  if (role) await people.setRole(id, role);
  else if (off !== undefined) await people.setOff(id, off);
  if (off) await (await getDb(env)).prepare("UPDATE tenders SET assigned_to = NULL WHERE assigned_to = ?1").bind(who.name).run();
  return c.json({ ok: true });
});

const RoleBody = z.object({ name: z.string({ error: "Give the role a name" }).trim().min(2, "Give the role a name").max(40), about: z.string().trim().max(160).default(""), perms: z.array(z.string().max(40)).max(60) });
const roleFrom = async (c: Context<App>, id?: string) => {
  const r = await read(c, RoleBody), perms = tidy(r.perms);
  const over = perms.filter((p) => !c.get("perms").includes(p));
  if (over.length) throw new Refused("You cannot give access you do not have yourself", 403);
  if ((await roles.list()).some((x) => x.id !== id && x.name.toLowerCase() === r.name.toLowerCase())) throw new Refused("There is already a role with that name");
  return { ...r, perms };
};
office.post("/api/roles", async (c) => {
  const r = await roleFrom(c);
  c.set("audit", { area: "People", what: `Made the role ${r.name}`, diff: [{ k: "Access", from: "", to: r.perms.join(", ") }] });
  return c.json({ id: await roles.save(r, c.get("user")) });
});
office.patch("/api/roles/:id", async (c) => {
  const id = c.req.param("id");
  if (READY.some((r) => r.id === id)) throw new Refused("A ready-made role does not change. Make a copy and edit that");
  if (!(await within(c, id))) throw new Refused("That role does not exist", 404);
  const me = c.get("person") ? (await people.get(c.get("person")!))?.role : null;
  if (me === id) throw new Refused("Ask another admin to change your own role");
  const old = (await roles.get(id))!, r = await roleFrom(c, id);
  const gone = old.perms.filter((p) => !r.perms.includes(p)), more = r.perms.filter((p) => !old.perms.includes(p));
  c.set("audit", { area: "People", what: `Changed the role ${r.name}`, diff: [...differences({ Name: old.name, About: old.about }, { Name: r.name, About: r.about }), ...(more.length ? [{ k: "Added", from: "", to: more.join(", ") }] : []), ...(gone.length ? [{ k: "Taken away", from: gone.join(", "), to: "" }] : [])] });
  await roles.save({ ...r, id }, c.get("user"));
  return c.json({ ok: true });
});
office.delete("/api/roles/:id", async (c) => {
  const id = c.req.param("id");
  if (READY.some((r) => r.id === id)) throw new Refused("A ready-made role cannot be deleted");
  if (!(await within(c, id))) throw new Refused("That role does not exist", 404);
  const n = (await people.list()).filter((p) => p.role === id).length;
  if (n) throw new Refused(`${n} ${n === 1 ? "person has" : "people have"} this role. Give them another one first`);
  c.set("audit", { area: "People", what: `Deleted the role ${(await roles.get(id))?.name}` });
  await roles.remove(id);
  return c.json({ ok: true });
});

/** A person picks their own password; every other session of theirs ends. */
office.post("/api/password", async (c) => {
  const id = c.get("person");
  if (!id) throw new Refused("This login's password is set on the server, not here");
  const { current, next } = await read(c, z.object({ current: z.string().max(200), next: z.string().min(10, "Use 10 characters or more").max(200) }));
  if (current === next) throw new Refused("Choose a password you have not used here");
  const p = await people.choose(id, current, next);
  if (!p) throw new Refused("The password you have now is not right");
  c.header("set-cookie", `${COOKIE}=${await makeSession(env, p.name, p.role, { id: p.id, version: p.version })}; Max-Age=${MAX_AGE_S}; ${COOKIE_FLAGS}`);
  return c.json({ ok: true });
});
