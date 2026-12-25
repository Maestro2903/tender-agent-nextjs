"use client";
/** What tenders like ours were won with: a searchable list people add to, by hand or pasted from a sheet. */
import { useMemo, useState } from "react";
import { useAct } from "@/lib/act";
import type { Field } from "@/lib/company-schema";
import { fmtIst } from "@/lib/format";
import { parseRows } from "@/lib/paste-rows";
import { byProduct, byWinner, each } from "@/lib/prices";
import { toast } from "@/lib/toast";
import type { Award, PricesView, PriceWanted } from "@/lib/views";
import { FieldForm, type Values } from "./FieldForm";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { PriceChart } from "./PriceChart";
import { Sheet } from "./Sheet";

const full = (n: number) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n)}`;
const ROW: Field[] = [
  { k: "item", label: "Item", type: "text", required: true, placeholder: "Dual desk and bench for classroom" },
  { k: "quantity", label: "Quantity", type: "number", required: true, half: true },
  { k: "amount", label: "Winning amount", type: "rupees", required: true, half: true, hint: "The whole bid, as the portal shows it" },
  { k: "winner", label: "Won by", type: "text", half: true },
  { k: "awarded_on", label: "Decided on", type: "date", half: true },
  { k: "buyer", label: "Buyer", type: "text" },
  { k: "ref_no", label: "Bid number", type: "text" },
];
const clean = (v: Record<string, unknown>) => Object.fromEntries([...ROW.map((f) => f.k), "product_id"].filter((k) => k in v).map((k) => [k, v[k]] as const).map(([k, x]) => [k, x === "" || x === undefined ? null : x]));
const PAGE = 25;

type Tab = "prices" | "products" | "winners";
const day = (d: string | null) => (d ? fmtIst(`${d}T12:00:00+05:30`, { time: false, year: true }) : "–");
const near = (n: number) => `${Math.abs(n).toFixed(Math.abs(n) < 10 ? 1 : 0)}%`;

export function Prices({ awards, products, viewer, wanted, add, of }: PricesView & { add: string | null; of: string | null }) {
  const { act, busy, remove } = useAct();
  const ask = add ? wanted.find((w) => w.tender_id === add) : undefined;
  const [tab, setTab] = useState<Tab>("prices");
  const [q, setQ] = useState("");
  const [product, setProduct] = useState(of ?? "");
  const [page, setPage] = useState(1);
  const [sheet, setSheet] = useState<"add" | "paste" | Award | PriceWanted | null>(ask && !viewer ? ask : null);
  const editing = sheet && typeof sheet === "object" && "id" in sheet ? sheet : null;
  const groups = useMemo(() => byProduct(awards, products), [awards, products]);
  const winners = useMemo(() => byWinner(awards, products), [awards, products]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (...t: (string | null | undefined)[]) => words.every((w) => t.join(" ").toLowerCase().includes(w));
  const found = awards.filter((a) => (!product || a.product_id === product) && has(a.item, a.product, a.winner, a.buyer, a.ref_no));
  const pages = Math.max(1, Math.ceil(found.length / PAGE)), at = Math.min(page, pages);
  const chosen = groups.find((g) => g.product.id === product);
  const high = groups.filter((g) => g.gap > 0), top = winners.find((w) => !w.ours), us = winners.find((w) => w.ours);
  const latest = awards.map((a) => a.awarded_on).filter((x) => !!x).sort().at(-1) ?? null;
  const show = (id: string) => { setProduct(id); setPage(1); setTab("prices"); };
  const save = async (v: Values) => {
    const ok = editing ? await act("PATCH", `/api/awards/${editing.id}`, clean(v)) : await act("POST", "/api/awards", { rows: [clean(v)] });
    if (!ok) return false;
    toast(editing ? "Price changed" : "Price added");
    setSheet(null);
    return true;
  };
  const buttons = !viewer && <><button className="btn" type="button" onClick={() => setSheet("paste")}><Icon name="copy" size={14} />Paste rows</button><button className="btn primary" type="button" onClick={() => setSheet("add")}><Icon name="plus" size={14} />Add price</button></>;
  return (
    <>
      <div className="head"><div><h1>Past prices</h1><p>What tenders like yours were won with, to price the next one.</p></div>
        {awards.length > 0 && <div className="actions"><a className="btn" href="/api/export/prices"><Icon name="download" size={14} />Export</a>{buttons}</div>}
      </div>
      {!viewer && wanted.length > 0 && (
        <section className="card wantlist">
          <div className="card-head"><div><h2>Results without a price</h2><p>These bids are decided. The winning amount is on the bid&apos;s result page on the portal.</p></div></div>
          <ul>{wanted.slice(0, 5).map((w) => <li key={w.tender_id}><span className={`pill ${w.outcome === "won" ? "ok" : ""}`}>{w.outcome === "won" ? "Won" : "Lost"}</span><span><b>{w.item}</b><small>{w.ref_no}</small></span><button className="btn sm" type="button" onClick={() => setSheet(w)}>Add price</button></li>)}</ul>
        </section>
      )}
      {!awards.length ? (
        <div className="card empty dotted"><span className="glyph"><Icon name="banknote" size={20} /></span><h2>No prices yet</h2><p>GeM and the state portals show who won each bid, and for how much. Add them one by one, or paste rows from Excel. Bids you mark as won are added for you.</p><div className="actions">{buttons}</div></div>
      ) : (
        <>
          <section className="statstrip" aria-label="Past prices so far">
            <div className="stat"><span className="label">Prices kept</span><span className="value">{awards.length}</span><span className="sub">For {groups.length} of your products</span></div>
            <div className="stat"><span className="label">You are above the usual price</span><span className="value">{high.length}<small>of {groups.length} products</small></span><span className="sub">Your lowest price, with GST</span></div>
            <div className="stat"><span className="label">Wins most against you</span><span className="value named" title={top?.name}>{top?.name ?? "–"}</span><span className="sub">{top ? `${top.count} of ${awards.length} tenders` : "Add who won to see this"}</span></div>
            <div className="stat"><span className="label">Won by you</span><span className="value">{us?.count ?? 0}<small>of {awards.length}</small></span><span className="sub">Latest result {day(latest)}</span></div>
          </section>
          <div className="tabs ptabs" role="tablist" aria-label="Past prices">
            {([["prices", "Prices", awards.length], ["products", "By product", groups.length], ["winners", "Winners", winners.length]] as const).map(([id, label, n]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setQ(""); }}>{label}<span className="count">{n}</span></button>)}
          </div>
          {tab === "prices" && (
            <section className="card plist">
              <div className="pbar">
                <label className="inputicon"><span className="visually-hidden">Search prices</span><Icon name="search" size={15} /><input type="search" value={q} placeholder="Search item, winner, buyer" onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
                <label className="visually-hidden" htmlFor="p-of">Product</label>
                <select id="p-of" value={product} onChange={(e) => { setProduct(e.target.value); setPage(1); }}><option value="">All products</option>{groups.map((g) => <option key={g.product.id} value={g.product.id}>{g.product.name}</option>)}</select>
              </div>
              {chosen && <div className="pfocus"><p><b>{full(chosen.usual)}</b> is the usual winning price of one, GST included. {chosen.gap > 0 ? `Your lowest is ${full(chosen.ours[0])}, ${near(chosen.gap)} above it.` : `Your lowest is ${full(chosen.ours[0])}, so you can match it.`}</p><PriceChart rows={awards.filter((a) => a.product_id === product)} ours={chosen.ours} /></div>}
              {!found.length ? <div className="empty"><span className="glyph"><Icon name="search" size={20} /></span><h2>No prices match</h2><p><button className="link" type="button" onClick={() => { setQ(""); setProduct(""); }}>Clear the filters</button></p></div> : (
                <div className="pscroll"><table className="ptable pricetable cards">
                  <thead><tr><th>Item</th><th className="num">Quantity</th><th className="num">Winning amount</th><th className="num">Each</th><th>Won by</th><th>Decided</th>{!viewer && <th><span className="visually-hidden">Actions</span></th>}</tr></thead>
                  <tbody>{found.slice((at - 1) * PAGE, at * PAGE).map((a) => (
                    <tr key={a.id}>
                      <td><b title={a.item}>{a.item}</b><small>{[a.product ?? "No product of yours matches", a.ref_no].filter(Boolean).join(", ")}</small></td>
                      <td className="num" data-label="Quantity">{new Intl.NumberFormat("en-IN").format(a.quantity)}</td>
                      <td className="num" data-label="Winning amount">{full(a.amount)}</td>
                      <td className="num" data-label="Each"><b>{full(each(a))}</b></td>
                      <td data-label="Won by">{a.ours ? <span className="pill ok">You</span> : a.winner || <span className="faint">–</span>}</td>
                      <td data-label="Decided">{day(a.awarded_on)}</td>
                      {!viewer && <td className="rowmenu"><Menu label={`Actions for ${a.item}`} items={[{ label: "Edit", icon: "pencil", run: () => setSheet(a) }, { label: "Delete", icon: "trash", danger: true, run: () => void remove("award", [a.id], "Price") }]} /></td>}
                    </tr>
                  ))}</tbody>
                </table></div>
              )}
              {pages > 1 && <nav className="pager pager2" aria-label="Pages"><span className="small muted pager-info">Viewing <b className="mono">{(at - 1) * PAGE + 1}–{Math.min(found.length, at * PAGE)}</b> of <b className="mono">{found.length}</b> prices</span><div className="pager-nav"><span className="small muted pager-of">Page <b className="mono">{at}</b> of <b className="mono">{pages}</b></span><button className="pbtn" type="button" aria-label="Previous page" disabled={at === 1} onClick={() => setPage(at - 1)}><Icon name="chevronLeft" size={14} /></button><button className="pbtn" type="button" aria-label="Next page" disabled={at === pages} onClick={() => setPage(at + 1)}><Icon name="chevronRight" size={14} /></button></div></nav>}
            </section>
          )}
          {tab === "products" && (
            <section className="card plist">{!groups.length ? <div className="empty"><h2>No price matches a product of yours</h2><p>Edit a price and choose your product on it.</p></div> : <div className="pscroll"><table className="ptable pricetable all cards">
              <thead><tr><th>Product</th><th className="num">Tenders</th><th className="num">Usual price</th><th className="num">Lowest to highest</th><th className="num">Yours, with GST</th><th>Against the usual</th></tr></thead>
              <tbody>{groups.map((g) => (
                <tr key={g.product.id}>
                  <td><button type="button" className="rowlink" onClick={() => show(g.product.id)}>{g.product.name}</button></td>
                  <td className="num" data-label="Tenders">{g.count}</td><td className="num" data-label="Usual price"><b>{full(g.usual)}</b></td>
                  <td className="num" data-label="Lowest to highest">{g.count > 1 ? `${full(g.low)} to ${full(g.high)}` : <span className="faint">–</span>}</td>
                  <td className="num" data-label="Yours, with GST">{full(g.ours[0])} to {full(g.ours[1])}</td>
                  <td data-label="Against the usual"><span className={`pill ${g.gap > 0 ? "warn" : "ok"}`}>{g.gap > 0 ? `${near(g.gap)} above` : "Can match"}</span></td>
                </tr>
              ))}</tbody>
            </table></div>}</section>
          )}
          {tab === "winners" && (
            <section className="card plist">{!winners.length ? <div className="empty"><h2>No winners noted</h2><p>Add who won to a price to see who you are up against.</p></div> : <div className="pscroll"><table className="ptable pricetable all cards">
              <thead><tr><th>Company</th><th className="num">Tenders won</th><th className="num">In all</th><th>Price against the usual</th><th>Products</th><th>Last win</th></tr></thead>
              <tbody>{winners.map((w) => (
                <tr key={w.name}>
                  <td>{w.ours ? <b>{w.name} <span className="pill ok">You</span></b> : <button type="button" className="rowlink" onClick={() => { setProduct(""); setPage(1); setTab("prices"); setQ(w.name); }}>{w.name}</button>}</td>
                  <td className="num" data-label="Tenders won">{w.count}</td><td className="num" data-label="In all">{full(w.total)}</td>
                  <td data-label="Price against the usual">{w.against === null ? <span className="faint">–</span> : Math.abs(w.against) < 0.5 ? "The same" : `${near(w.against)} ${w.against < 0 ? "lower" : "higher"}`}</td>
                  <td data-label="Products"><span className="clip" title={w.products.join(", ")}>{w.products.join(", ") || "–"}</span></td><td data-label="Last win">{day(w.last)}</td>
                </tr>
              ))}</tbody>
            </table></div>}</section>
          )}
        </>
      )}
      {sheet && sheet !== "paste" && (
        <Sheet title={editing ? "Edit price" : "Add price"} about="From the bid result on the portal." close={() => setSheet(null)}>
          <FieldForm fields={[...ROW, { k: "product_id", label: "Your product", type: "select", options: [{ value: "", label: editing ? "None" : "Match it for me" }, ...products.map((p) => ({ value: p.id, label: p.name }))] }]} values={sheet === "add" ? {} : { ...sheet }} busy={busy} cancel={() => setSheet(null)} save={async (_, all) => save(all)} />
        </Sheet>
      )}
      {sheet === "paste" && <Paste busy={busy} close={() => setSheet(null)} add={async (rows) => { if (await act("POST", "/api/awards", { rows: rows.map(clean) })) { toast(`${rows.length} price${rows.length === 1 ? "" : "s"} added`); setSheet(null); } }} />}
    </>
  );
}

function Paste({ busy, close, add }: { busy: boolean; close: () => void; add: (rows: Record<string, unknown>[]) => Promise<void> }) {
  const [text, setText] = useState("");
  const got = useMemo(() => parseRows(text, ROW), [text]);
  return (
    <Sheet title="Paste rows" about="Copy the rows from Excel, with or without the heading row." close={close} dirty={() => !!text}>
      <form className="fform" onSubmit={(e) => { e.preventDefault(); if (got.rows.length) void add(got.rows); }}>
        <div className="fform-body"><div className="ffield"><label htmlFor="paste">Rows</label><textarea id="paste" data-first rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={ROW.map((f) => f.label).join("\t")} spellCheck={false} /><p>In this order: {ROW.map((f) => f.label.toLowerCase()).join(", ")}.</p></div>
          {got.bad.length > 0 && <div className="notice warn"><Icon name="alert" /><span>{got.bad.slice(0, 4).map((b) => `Line ${b.line}: ${b.why}`).join(". ")}{got.bad.length > 4 ? `, and ${got.bad.length - 4} more` : ""}</span></div>}</div>
        <footer className="fform-foot"><button className="btn" type="button" onClick={close}>Cancel</button><button className="btn primary" type="submit" disabled={!got.rows.length || busy}>Add {got.rows.length || ""} price{got.rows.length === 1 ? "" : "s"}</button></footer>
      </form>
    </Sheet>
  );
}
