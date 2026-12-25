"use client";
/** What this bid costs us, what it would leave, and what others won similar ones with. */
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAct } from "@/lib/act";
import { type CostSheet, leaves, middle, work } from "@/lib/cost";
import { fmtIst, inr, since } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { OfficeView } from "@/lib/views";
import { Icon } from "./Icon";

const full = (n: number) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n)}`;
const num = (s: string): number | null => {
  const n = Number(s.replace(/[,\s₹%]/g, ""));
  return s.trim() === "" || !Number.isFinite(n) || n < 0 ? null : n;
};

/** Keeps what is being typed, so "12." or an empty box does not jump. */
function Num({ value, set, label, unit, disabled }: { value: number | null; set: (n: number | null) => void; label: string; unit?: "₹" | "%"; disabled?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <span className={`numbox${unit === "%" ? " pc" : ""}`}>{unit === "₹" && <i aria-hidden="true">₹</i>}
      <input inputMode="decimal" autoComplete="off" aria-label={label} disabled={disabled} value={text ?? (value === null ? "" : new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value))} placeholder="0"
        onChange={(e) => { setText(e.target.value); set(num(e.target.value)); }} onBlur={() => setText(null)} />
      {unit === "%" && <i aria-hidden="true">%</i>}</span>
  );
}

export function Costs({ tenderId, office, viewer, bidding, prices }: { prices: boolean; tenderId: string; office: OfficeView; viewer: boolean; bidding: boolean }) {
  const { act, busy } = useAct();
  const start = office.costs?.sheet ?? office.blank;
  const [s, setS] = useState<CostSheet>(start);
  const [saved, setSaved] = useState(JSON.stringify(start));
  const [price, setPrice] = useState<number | null>(null);
  const r = useMemo(() => work(s), [s]);
  const at = price ? leaves(price, s) : null;
  const dirty = JSON.stringify(s) !== saved;
  const put = (p: Partial<CostSheet>) => setS((x) => ({ ...x, ...p }));
  const line = (i: number, p: Partial<CostSheet["lines"][number]>) => setS((x) => ({ ...x, lines: x.lines.map((l, k) => (k === i ? { ...l, ...p } : l)) }));
  const range = (id: string | null) => office.ranges.find((x) => x.id === id);
  const ready = r.missing === 0 && r.cost > 0;
  const use = (amount: number) => {
    dispatchEvent(new CustomEvent("bid:amount", { detail: Math.round(amount) }));
    document.getElementById("bid")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  return (
    <>
      <section className="card costs">
        <div className="card-head"><div><h2>What it costs us</h2><p>{office.costs ? `Saved by ${office.costs.by}, ${since(office.costs.at)}` : "Type what one unit costs you to make. It is remembered for the next tender"}</p></div>
          {!viewer && <button className="btn primary" type="button" disabled={!dirty || busy} onClick={async () => { if (await act("PUT", `/api/tenders/${encodeURIComponent(tenderId)}/costs`, s)) { setSaved(JSON.stringify(s)); toast("Costs saved"); } }}>Save</button>}
        </div>
        <div className="costgrid">
          <div className="table-wrap">
            <table className="costlines">
              <thead><tr><th>Item</th><th className="num">Quantity</th><th className="num">Cost of one</th><th className="num">Total</th></tr></thead>
              <tbody>{s.lines.map((l, i) => (
                <tr key={i}>
                  <td><b title={l.item}>{l.item}</b><small>{range(l.productId) ? `${range(l.productId)!.name}, sells at ${inr(range(l.productId)!.price[0])} to ${inr(range(l.productId)!.price[1])}` : "No product of ours matches"}</small></td>
                  <td className="num"><Num label={`Quantity of ${l.item}`} value={l.quantity} set={(n) => line(i, { quantity: n ?? 0 })} disabled={viewer} /></td>
                  <td className="num"><Num label={`Cost of one ${l.item}`} unit="₹" value={l.unitCost} set={(n) => line(i, { unitCost: n })} disabled={viewer} /></td>
                  <td className="num mono">{l.unitCost === null ? <span className="faint">–</span> : full(l.quantity * l.unitCost)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <dl className="costsum">
            <div><dt>Goods</dt><dd>{full(r.goods)}</dd></div>
            <div><dt>Overheads<Num label="Overheads" unit="%" value={s.overheadPct} set={(n) => put({ overheadPct: n ?? 0 })} disabled={viewer} /></dt><dd>{full(r.overhead)}</dd></div>
            <div><dt>Transport</dt><dd><Num label="Transport" unit="₹" value={s.freight} set={(n) => put({ freight: n ?? 0 })} disabled={viewer} /></dd></div>
            <div><dt>Installation</dt><dd><Num label="Installation" unit="₹" value={s.installation} set={(n) => put({ installation: n ?? 0 })} disabled={viewer} /></dd></div>
            <div><dt>Samples, tests, bank</dt><dd><Num label="Other costs" unit="₹" value={s.other} set={(n) => put({ other: n ?? 0 })} disabled={viewer} /></dd></div>
            <div><dt>Profit<Num label="Profit" unit="%" value={s.profitPct} set={(n) => put({ profitPct: n ?? 0 })} disabled={viewer} /></dt><dd>{full(r.profit)}</dd></div>
            <div><dt>GST<Num label="GST" unit="%" value={s.gstPct} set={(n) => put({ gstPct: n ?? 0 })} disabled={viewer} /></dt><dd>{full(r.gst)}</dd></div>
          </dl>
        </div>
        <div className="costout">
          <div><span>Lowest safe price</span><b>{ready ? full(r.floor) : "–"}</b><small>{ready ? "GST included, no profit. Below this you lose money" : r.missing ? `${r.missing} item${r.missing === 1 ? " has" : "s have"} no cost yet` : "Fill in the costs"}</small></div>
          <div><span>Price to quote</span><b>{ready ? full(r.total) : "–"}</b><small>{ready ? `Leaves ${full(r.profit)}` : "With your profit and GST"}</small></div>
          <div><span>Try a price</span><Num label="A price to try, GST included" unit="₹" value={price} set={setPrice} /><small className={at && at.profit < 0 ? "st-bad" : undefined}>{ready && at ? (at.profit < 0 ? `You lose ${full(-at.profit)}` : `Leaves ${full(at.profit)}, ${at.pct.toFixed(1)}% of the price before GST`) : "GST included"}</small></div>
          {bidding && !viewer && <button className="btn" type="button" disabled={!ready} onClick={() => use(price ?? r.total)}>Use {ready ? full(price ?? r.total) : "it"} for the bid</button>}
        </div>
        {office.estimate ? <p className="costnote">The buyer estimates {full(office.estimate)}{ready ? (r.floor > office.estimate ? ", which is below your lowest safe price." : `, ${full(office.estimate - r.floor)} above your lowest safe price.`) : "."}</p> : null}
      </section>
      {prices && <Similar office={office} />}
    </>
  );
}

function Similar({ office }: { office: OfficeView }) {
  const groups = office.ranges.map((p) => ({ p, rows: office.similar.filter((a) => a.product_id === p.id) })).filter((g) => g.rows.length);
  return (
    <section className="card">
      <div className="card-head"><div><h2>Past winning prices</h2><p>For the same kind of item, per unit, as the portals showed them</p></div><Link className="btn sm ghost" href="/prices">All prices</Link></div>
      {!groups.length ? <p className="card-body muted">None recorded for these items yet. After a tender is decided, add its winning price under <Link className="link" href="/prices">Past prices</Link>.</p> : groups.map(({ p, rows }) => {
        const each = rows.map((a) => a.amount / a.quantity), lo = Math.min(...each), hi = Math.max(...each);
        return (
          <div className="simgroup" key={p.id}>
            <div className="simhead"><b>{p.name}</b><span>Usually <b>{full(middle(each)!)}</b>{rows.length > 1 && <>, from {full(lo)} to {full(hi)}</>}</span><small>You sell it at {inr(p.price[0])} to {inr(p.price[1])}, before GST</small></div>
            <ul>{rows.slice(0, 5).map((a) => <li key={a.id}><span><b>{a.item}</b><small>{[a.winner && `Won by ${a.winner}`, a.buyer, a.awarded_on && fmtIst(`${a.awarded_on}T12:00:00+05:30`, { time: false, year: true })].filter(Boolean).join(", ")}</small></span><span>{new Intl.NumberFormat("en-IN").format(a.quantity)} units</span><b>{full(a.amount / a.quantity)}</b></li>)}</ul>
          </div>
        );
      })}
    </section>
  );
}
