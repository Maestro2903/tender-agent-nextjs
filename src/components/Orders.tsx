"use client";
/** Every order we won and every deposit with a buyer. */
import Link from "next/link";
import { useState } from "react";
import type { DepositRow, OrderRow } from "@/agent/orders";
import { useAct } from "@/lib/act";
import { saveCsv } from "@/lib/csv";
import { toast } from "@/lib/toast";
import { buyerLine, tidyTitle, titleLine } from "@/lib/format";
import { FORWARD } from "@/lib/motion";
import { depositState, FORM, KIND, nextStep, orderHref, orderState, owed, type Step } from "@/lib/orders";
import type { OrdersView } from "@/lib/views";
import { Icon } from "./Icon";
import { ListPager, usePages } from "./ListPager";
import { Menu } from "./Menu";
import { ASK, day, DepositMenu, full, OrderSheet, sum, useSheets } from "./OrderParts";
import { BulkBar, useTicks } from "./Ticks";

export function Orders({ viewer, today, orders, deposits, tenders, tab: first }: OrdersView & { tab: "orders" | "deposits" }) {
  const [tab, setTab] = useState(first), [q, setQ] = useState("");
  const [editing, setEditing] = useState<{ o: OrderRow; step: Step | null } | null>(null);
  const { act, remove } = useAct();
  const { setDep, setBack, sheets } = useSheets(tenders, today);
  const go = (t: "orders" | "deposits") => { setTab(t); reset(); ticks.clear(); setQ(""); history.replaceState(history.state, "", t === "orders" ? "/orders" : "/orders?tab=deposits"); };
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), has = (...t: (string | null)[]) => words.every((w) => t.join(" ").toLowerCase().includes(w));
  const os = orders.filter((o) => has(o.title, o.ref_no, o.buyer, o.order_no, o.invoice_no)), ds = deposits.filter((d) => has(d.title, d.ref_no, d.buyer, d.reference, d.bank, KIND[d.kind]));
  const list: (OrderRow | DepositRow)[] = tab === "orders" ? os : ds, { rows: inView, reset, pager } = usePages(list), key = (x: OrderRow | DepositRow) => ("id" in x ? x.id : x.tender_id), ticks = useTicks(inView.map(key));
  const os1 = orders.filter((o) => ticks.picked.has(o.tender_id)), ds1 = deposits.filter((d) => ticks.picked.has(d.id));
  const held = deposits.filter((d) => !d.returned_on), ask = held.filter((d) => depositState(d, d.over, today).ask), late = orders.filter((o) => orderState(o, today).tone === "bad");
  const open = orders.filter((o) => orderState(o, today).text !== "Paid"), due = orders.reduce((n, o) => n + owed(o), 0);
  const total = (x: DepositRow[]) => x.reduce((n, d) => n + d.amount, 0);
  const name = (r: { tender_id: string | null; title: string | null; ref_no: string | null; buyer: string | null }) => r.tender_id && r.title ? <><Link className="link strong" transitionTypes={FORWARD} href={orderHref(r.tender_id)} title={tidyTitle(r.title)}>{titleLine(r.title)}</Link><small>{buyerLine(r.buyer ?? "") || r.ref_no}</small></> : <span className="faint">No tender</span>;
  const date = (d: string | null) => (d ? day(d) : null);
  return (
    <>
      <div className="head"><div><h1>Orders</h1><p>What happens after a win: delivery, inspection, invoice and payment, and the money buyers hold.</p></div>
        {!viewer && <div className="actions"><button className="btn" type="button" onClick={() => setDep({})}><Icon name="plus" size={14} />Add deposit</button></div>}</div>
      <section className="statstrip" aria-label="Orders and deposits">
        <div className="stat"><span className="label">Open orders</span><span className="value">{open.length}</span><span className="sub">{late.length ? `${late.length} late` : "None late"}</span></div>
        <div className="stat"><span className="label">To be paid to you</span><span className="value">{sum(due)}</span><span className="sub">Invoiced, not received</span></div>
        <div className="stat"><span className="label">With buyers</span><span className="value">{sum(total(held))}</span><span className="sub">{held.length} deposit{held.length === 1 ? "" : "s"}</span></div>
        <div className="stat"><span className="label">Ask for it back</span><span className="value">{sum(total(ask))}</span><span className="sub">{ask.length ? "The buyer has no reason to keep it" : "Nothing waiting"}</span></div>
      </section>
      <div className="boardbar">
          <div className="tabs" role="tablist" aria-label="Show">{(["orders", "deposits"] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go(t)}>{t === "orders" ? "Orders" : "Deposits"}<span className="count">{t === "orders" ? orders.length : deposits.length}</span></button>)}</div>
          <div className="toolbar"><label className="inputicon"><span className="visually-hidden">Search</span><Icon name="search" size={15} /><input type="search" value={q} onChange={(e) => { setQ(e.target.value); reset(); }} placeholder={tab === "orders" ? "Search title, buyer, order, invoice" : "Search title, buyer, number, bank"} autoComplete="off" /></label></div>
        </div>
        {!list.length ? (
          <div className="card empty dotted"><span className="glyph"><Icon name={tab === "orders" ? "package" : "banknote"} size={20} /></span><h2>{q ? "Nothing matches" : tab === "orders" ? "No orders yet" : "No deposits yet"}</h2><p>{q ? "Try fewer words." : tab === "orders" ? "Mark a submitted bid as won under Bids, and its order shows up here." : "Add the EMD you paid with a bid, or a bank guarantee, and you are reminded to get it back."}</p>{!q && (tab === "orders" ? <div className="actions"><Link className="btn" href="/bids">Go to bids</Link></div> : !viewer && <div className="actions"><button className="btn primary" type="button" onClick={() => setDep({})}>Add deposit</button></div>)}</div>
        ) : (
          <div className="card table-card scrollcard"><div className="table-wrap flush scrollbody"><table className="cards rowtable">
            {tab === "orders" ? <>
              <colgroup><col style={{ width: 44 }} /><col />{[190, 126, 126, 126, 126].map((w, i) => <col key={i} style={{ width: w }} />)}{!viewer && <col style={{ width: 56 }} />}</colgroup>
              <thead><tr>{ticks.head}<th>Order</th><th>Status</th><th>Deliver by</th><th>Payment due</th><th className="num">Amount</th><th className="num">Still owed</th>{!viewer && <th aria-label="Actions" />}</tr></thead>
              <tbody>{(inView as OrderRow[]).map((o, i) => { const s = orderState(o, today), next = nextStep(o); return (
                <tr key={o.tender_id} className={ticks.picked.has(o.tender_id) ? "on" : undefined} data-href={orderHref(o.tender_id)}>
                  {ticks.cell(i, tidyTitle(o.title))}<td>{name(o)}</td><td data-label="Status"><span className={`pill ${s.tone}`}>{s.text}</span></td>
                  <td data-label="Deliver by">{o.delivered_on ? <>{day(o.delivered_on)}<small>Delivered</small></> : date(o.deliver_by)}</td><td data-label="Payment due">{date(o.pay_by)}</td>
                  <td className="num" data-label="Amount">{o.amount ? full(o.amount) : null}</td><td className="num" data-label="Still owed">{owed(o) ? full(owed(o)) : null}</td>
                  {!viewer && <td className="rowmenu"><Menu label="Order actions" items={[!!next && { label: ASK[next].button, icon: "check", run: () => setEditing({ o, step: next }) }, { label: "Change details", icon: "pencil", run: () => setEditing({ o, step: null }) }, { label: "Open tender", icon: "file", href: `/tenders/${encodeURIComponent(o.tender_id)}` }]} /></td>}
                </tr>); })}</tbody>
            </> : <>
              <colgroup><col style={{ width: 44 }} /><col />{[250, 160, 116, 116, 116].map((w, i) => <col key={i} style={{ width: w }} />)}{!viewer && <col style={{ width: 56 }} />}</colgroup>
              <thead><tr>{ticks.head}<th>Tender</th><th>Deposit</th><th>Status</th><th>Given</th><th>Valid until</th><th className="num">Amount</th>{!viewer && <th aria-label="Actions" />}</tr></thead>
              <tbody>{(inView as DepositRow[]).map((d, i) => { const s = depositState(d, d.over, today); return (
                <tr key={d.id} className={ticks.picked.has(d.id) ? "on" : undefined} data-href={d.tender_id ? orderHref(d.tender_id) : undefined}>
                  {ticks.cell(i, `${KIND[d.kind]} of ${full(d.amount)}`)}<td>{name(d)}</td><td data-label="Deposit">{KIND[d.kind]}<small>{[FORM[d.form], d.reference, d.bank].filter(Boolean).join(", ")}</small></td><td data-label="Status"><span className={`pill ${s.tone}`}>{s.text}</span></td>
                  <td data-label="Given">{date(d.paid_on)}</td><td data-label="Valid until">{date(d.expires_on)}</td><td className="num" data-label="Amount">{full(d.amount)}</td>
                  {!viewer && <td className="rowmenu"><DepositMenu d={d} edit={() => setDep(d)} back={() => setBack(d)} /></td>}
                </tr>); })}</tbody>
            </>}
          </table></div><ListPager {...pager} noun={tab} /></div>
        )}
      <BulkBar ticks={ticks} count={tab === "orders" ? os1.length : ds1.length}>
        {tab === "deposits" && !viewer && ds1.every((d) => !d.returned_on) && <button type="button" onClick={async () => { for (const d of ds1) if (!(await act("PATCH", `/api/deposits/${d.id}`, { returned_on: today, returned_amount: d.amount }))) return; toast(`${ds1.length} marked as returned today`); ticks.clear(); }}><Icon name="check" size={14} />They came back</button>}
        <button type="button" onClick={() => tab === "orders"
          ? saveCsv("orders", ["Order number", "Bid number", "Title", "Buyer", "Status", "Amount (INR)", "Deliver by", "Delivered", "Invoice", "Payment due", "Still owed (INR)"], os1.map((o) => [o.order_no, o.ref_no, tidyTitle(o.title), buyerLine(o.buyer), orderState(o, today).text, o.amount, o.deliver_by, o.delivered_on, o.invoice_no, o.pay_by, owed(o)]))
          : saveCsv("deposits", ["Bid number", "Title", "Buyer", "Deposit", "How", "Number", "Bank", "Status", "Amount (INR)", "Given", "Valid until", "Returned"], ds1.map((d) => [d.ref_no, tidyTitle(d.title ?? ""), buyerLine(d.buyer ?? ""), KIND[d.kind], FORM[d.form], d.reference, d.bank, depositState(d, d.over, today).text, d.amount, d.paid_on, d.expires_on, d.returned_on]))}><Icon name="download" size={14} />Export</button>
        {tab === "deposits" && !viewer && <button type="button" className="danger" onClick={() => void remove("deposit", ds1.map((d) => d.id), ds1.length === 1 ? "Deposit" : `${ds1.length} deposits`, ticks.clear)}><Icon name="trash" size={14} />Delete</button>}
      </BulkBar>
      {editing && <OrderSheet order={editing.o} tenderId={editing.o.tender_id} title={editing.o.title} step={editing.step} today={today} close={() => setEditing(null)} />}
      {sheets}
    </>
  );
}
