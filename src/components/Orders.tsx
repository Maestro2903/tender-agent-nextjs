"use client";
/** Orders we won and deposits with buyers: the page with all of them, and the cards on one tender. */
import Link from "next/link";
import { useState } from "react";
import type { DepositRow, OrderRow } from "@/agent/orders";
import { useAct } from "@/lib/act";
import type { Field } from "@/lib/company-schema";
import { confirmDialog } from "@/lib/confirm";
import { fmtIst, inr, tidyTitle } from "@/lib/format";
import { FORWARD } from "@/lib/motion";
import { depositState, FORM, KIND, nextStep, orderState, owed, STEPS, type Order, type Step } from "@/lib/orders";
import { toast } from "@/lib/toast";
import type { AfterView, OrdersView } from "@/lib/views";
import { FieldForm, type Values } from "./FieldForm";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { Sheet } from "./Sheet";

const day = (d: string | null) => (d ? fmtIst(`${d}T12:00:00+05:30`, { time: false, year: true }) : "–");
const full = (n: number | null) => (n === null ? "–" : `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n)}`);
const sum = (n: number) => (n ? inr(n) : "₹0");

const ORDER: Field[] = [
  { k: "order_no", label: "Order number", type: "text", half: true, placeholder: "GEMC-5116877…" }, { k: "ordered_on", label: "Order date", type: "date", half: true },
  { k: "amount", label: "Order amount", type: "rupees", half: true, hint: "With GST" }, { k: "deliver_by", label: "Deliver by", type: "date", half: true, hint: "You are reminded 7, 3 and 1 days before" },
  { k: "delivered_on", label: "Delivered on", type: "date", half: true }, { k: "inspected_on", label: "Accepted on", type: "date", half: true, hint: "Inspection passed, or CRAC given on GeM" },
  { k: "invoice_no", label: "Invoice number", type: "text", half: true }, { k: "invoiced_on", label: "Invoice date", type: "date", half: true },
  { k: "pay_by", label: "Payment due", type: "date", half: true }, { k: "paid_on", label: "Paid on", type: "date", half: true },
  { k: "paid_amount", label: "Amount received", type: "rupees", hint: "All of it so far, after any cuts. Leave it empty if it was paid in full" },
  { k: "contact", label: "Buyer's contact", type: "text", placeholder: "Name and phone of the person who receives it" }, { k: "note", label: "Note", type: "textarea" },
];
/** What one press on "next step" asks for. */
const ASK: Record<Step, { button: string; keys: string[] }> = {
  ordered_on: { button: "Add the order", keys: ["order_no", "ordered_on", "amount", "deliver_by", "contact"] },
  delivered_on: { button: "Mark delivered", keys: ["delivered_on", "note"] },
  inspected_on: { button: "Mark accepted", keys: ["inspected_on", "note"] },
  invoiced_on: { button: "Add the invoice", keys: ["invoice_no", "invoiced_on", "pay_by"] },
  paid_on: { button: "Add the payment", keys: ["paid_on", "paid_amount", "note"] },
};
const cleaned = (v: Values) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === "" || x === undefined ? null : x]));

function OrderSheet({ order, tenderId, title, step, today, close }: { order: Order | null; tenderId: string; title: string; step: Step | null; today: string; close: () => void }) {
  const { act, busy } = useAct();
  const [dirty, setDirty] = useState(false);
  const fields = step ? ASK[step].keys.map((k) => ({ ...ORDER.find((f) => f.k === k)!, ...(k === step ? { required: true } : {}) })) : ORDER;
  const had: Values = { ...order };
  return (
    <Sheet title={step ? ASK[step].button : "Order"} about={tidyTitle(title).slice(0, 120)} close={close} dirty={() => dirty} wide={!step}>
      <FieldForm fields={fields} values={step && !had[step] ? { ...had, [step]: today } : had} busy={busy} cancel={close} onDirty={setDirty} save={async (changed, all) => {
        const body = cleaned(step ? Object.fromEntries(fields.map((f) => [f.k, all[f.k]])) : changed);
        if (Object.keys(body).length && !(await act("PUT", `/api/tenders/${encodeURIComponent(tenderId)}/order`, body))) return false;
        toast("Order saved");
        close();
        return true;
      }} />
    </Sheet>
  );
}

const DEPOSIT = (tenders: OrdersView["tenders"]): Field[] => [
  ...(tenders.length ? [{ k: "tender_id", label: "Tender", type: "select" as const, options: tenders.map((t) => ({ value: t.tender_id, label: `${tidyTitle(t.title).slice(0, 60)} (${t.ref_no})` })) }] : []),
  { k: "kind", label: "What for", type: "select", required: true, half: true, options: Object.entries(KIND).map(([value, label]) => ({ value, label })) },
  { k: "form", label: "How it was given", type: "select", required: true, half: true, options: Object.entries(FORM).map(([value, label]) => ({ value, label })) },
  { k: "amount", label: "Amount", type: "rupees", required: true, half: true }, { k: "reference", label: "Number", type: "text", half: true, hint: "Of the guarantee, draft or payment" },
  { k: "bank", label: "Bank", type: "text", half: true }, { k: "paid_on", label: "Given on", type: "date", half: true },
  { k: "expires_on", label: "Valid until", type: "date", half: true, hint: "You are reminded 30, 7 and 1 days before" }, { k: "back_by", label: "Expected back", type: "date", half: true },
  { k: "note", label: "Note", type: "textarea" },
];
type DepositStart = Partial<DepositRow>;
function DepositSheet({ row, tenders, close }: { row: DepositStart; tenders: OrdersView["tenders"]; close: () => void }) {
  const { act, busy } = useAct();
  const [dirty, setDirty] = useState(false);
  return (
    <Sheet title={row.id ? "Change deposit" : "Add deposit"} about="Money the buyer holds and has to give back." close={close} dirty={() => dirty} wide>
      <FieldForm fields={DEPOSIT(tenders)} values={{ kind: "emd", form: "online", ...row }} busy={busy} cancel={close} onDirty={setDirty} save={async (changed, all) => {
        const keys = ["tender_id", "kind", "form", "amount", "reference", "bank", "paid_on", "expires_on", "back_by", "note"];
        const ok = row.id ? await act("PATCH", `/api/deposits/${row.id}`, cleaned(changed)) : await act("POST", "/api/deposits", cleaned(Object.fromEntries(keys.map((k) => [k, all[k]]))));
        if (ok) { toast(row.id ? "Deposit changed" : "Deposit added"); close(); }
        return !!ok;
      }} />
    </Sheet>
  );
}
function BackSheet({ row, today, close }: { row: DepositRow; today: string; close: () => void }) {
  const { act, busy } = useAct();
  return (
    <Sheet title="It came back" about={`${KIND[row.kind]} of ${full(row.amount)}`} close={close}>
      <FieldForm label="Save" busy={busy} cancel={close} values={{ returned_on: today, returned_amount: row.amount }}
        fields={[{ k: "returned_on", label: "Came back on", type: "date", required: true, half: true }, { k: "returned_amount", label: "Amount", type: "rupees", required: true, half: true, hint: "Less, if the buyer kept a part" }]}
        save={async (_, all) => {
          const ok = await act("PATCH", `/api/deposits/${row.id}`, all);
          if (ok) { toast("Marked as returned"); close(); }
          return !!ok;
        }} />
    </Sheet>
  );
}

function useSheets(tenders: OrdersView["tenders"], today: string) {
  const [dep, setDep] = useState<DepositStart | null>(null), [back, setBack] = useState<DepositRow | null>(null);
  return { setDep, setBack, sheets: <>{dep && <DepositSheet row={dep} tenders={tenders} close={() => setDep(null)} />}{back && <BackSheet row={back} today={today} close={() => setBack(null)} />}</> };
}
function DepositMenu({ d, edit, back }: { d: DepositRow; edit: () => void; back: () => void }) {
  const { act, remove } = useAct();
  return <Menu label="Deposit actions" items={[
    !d.returned_on && { label: "It came back", icon: "check", run: back },
    !!d.returned_on && { label: "Not back yet", icon: "undo", run: async () => void ((await act("PATCH", `/api/deposits/${d.id}`, { returned_on: null, returned_amount: null })) && toast("Marked as not back yet")) },
    { label: "Change", icon: "pencil", run: edit },
    { label: "Delete", icon: "trash", danger: true, run: () => void remove("deposit", [d.id], "Deposit") },
  ]} />;
}

function Steps({ o }: { o: Order }) {
  const next = nextStep(o);
  return <ol className="osteps">{STEPS.map((s) => <li key={s.id} className={o[s.id] ? "done" : s.id === next ? "now" : ""} aria-current={s.id === next ? "step" : undefined}><i>{o[s.id] && <Icon name="check" size={12} />}</i><span><b>{s.label}</b><small>{o[s.id] ? day(o[s.id]) : s.id === "delivered_on" && o.deliver_by ? `By ${day(o.deliver_by)}` : s.id === "paid_on" && o.pay_by ? `Due ${day(o.pay_by)}` : ""}</small></span></li>)}</ol>;
}

/** On a tender we bid on: the order once it is won, and what the buyer holds. */
export function OrderCard({ tenderId, title, won, emd, after, mayEdit }: { tenderId: string; title: string; won: boolean; emd: number | null; after: AfterView; mayEdit: boolean }) {
  const { act } = useAct();
  const [sheet, setSheet] = useState<Step | "all" | null>(null);
  const { setDep, setBack, sheets } = useSheets([], after.today);
  const { order: o, deposits, today } = after;
  if (!after.seen) return null;
  const next = o ? nextStep(o) : "ordered_on", s = o && orderState(o, today);
  return (
    <section className="card ordercard" id="order">
      {(won || o) && (
        <>
          <div className="card-head">
            <div><h2>Order</h2><p>{o?.order_no ? <>{o.order_no}{o.amount !== null && `, ${full(o.amount)}`}</> : "You won this. Add the order when the buyer places it."}</p></div>
            {s && <span className={`pill ${s.tone}`}>{s.text}</span>}
          </div>
          <div className="card-body">
            {o && <Steps o={o} />}
            {o && (o.invoice_no || o.paid_amount !== null || o.contact || o.note) && <dl className="ofacts">{[["Invoice", o.invoice_no], ["Received", o.paid_amount !== null ? full(o.paid_amount) : ""], ["Still owed", o.paid_amount !== null && owed(o) > 0 ? full(owed(o)) : ""], ["Contact", o.contact], ["Note", o.note]].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
            {mayEdit && <div className="bid-actions">
              {next && <button className="btn primary" type="button" onClick={() => setSheet(next)}>{ASK[next].button}</button>}
              {!next && o && owed(o) > 0 && <button className="btn primary" type="button" onClick={() => setSheet("paid_on")}>Add the rest of the payment</button>}
              {o && <button className="btn" type="button" onClick={() => setSheet("all")}>Change details</button>}
              {o && !won && <button className="btn ghost" type="button" onClick={async () => (await confirmDialog({ title: "Delete this order?", text: "Its dates and payment are removed. The tender stays.", action: "Delete", danger: true })) && (await act("DELETE", `/api/tenders/${encodeURIComponent(tenderId)}/order`)) && toast("Order deleted")}>Delete</button>}
            </div>}
          </div>
        </>
      )}
      <div className="card-head odep-head"><div><h2>Deposits</h2><p>EMD and guarantees the buyer has to give back.</p></div>
        {mayEdit && <button className="btn sm" type="button" onClick={() => setDep({ tender_id: tenderId, ...(deposits.some((d) => d.kind === "emd") ? { kind: "security", form: "bg" } : emd ? { amount: emd } : {}) })}><Icon name="plus" size={13} />Add deposit</button>}</div>
      {deposits.length > 0 && <ul className="odeps">{deposits.map((d) => {
        const st = depositState(d, d.over, today);
        return <li key={d.id}><span><b>{KIND[d.kind]}, {full(d.amount)}</b><small>{[FORM[d.form], d.reference, d.bank, d.returned_on ? `back ${day(d.returned_on)}` : d.expires_on && `valid until ${day(d.expires_on)}`].filter(Boolean).join(", ")}</small></span><span className={`pill ${st.tone}`}>{st.text}</span>{mayEdit && <DepositMenu d={d} edit={() => setDep(d)} back={() => setBack(d)} />}</li>;
      })}</ul>}
      {sheet && <OrderSheet order={o} tenderId={tenderId} title={title} step={sheet === "all" ? null : sheet} today={today} close={() => setSheet(null)} />}
      {sheets}
    </section>
  );
}

const PAGE = 25;
export function Orders({ viewer, today, orders, deposits, tenders, tab: first }: OrdersView & { tab: "orders" | "deposits" }) {
  const [tab, setTab] = useState(first), [q, setQ] = useState(""), [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ o: OrderRow; step: Step | null } | null>(null);
  const { setDep, setBack, sheets } = useSheets(tenders, today);
  const go = (t: "orders" | "deposits") => { setTab(t); setPage(1); setQ(""); history.replaceState(history.state, "", t === "orders" ? "/orders" : "/orders?tab=deposits"); };
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), has = (...t: (string | null)[]) => words.every((w) => t.join(" ").toLowerCase().includes(w));
  const os = orders.filter((o) => has(o.title, o.ref_no, o.buyer, o.order_no, o.invoice_no)), ds = deposits.filter((d) => has(d.title, d.ref_no, d.buyer, d.reference, d.bank, KIND[d.kind]));
  const list = tab === "orders" ? os : ds, pages = Math.max(1, Math.ceil(list.length / PAGE)), at = Math.min(page, pages), cut = <T,>(x: T[]) => x.slice((at - 1) * PAGE, at * PAGE);
  const held = deposits.filter((d) => !d.returned_on), ask = held.filter((d) => depositState(d, d.over, today).ask), late = orders.filter((o) => orderState(o, today).tone === "bad");
  const open = orders.filter((o) => orderState(o, today).text !== "Paid"), due = orders.reduce((n, o) => n + owed(o), 0);
  const total = (x: DepositRow[]) => x.reduce((n, d) => n + d.amount, 0);
  const name = (r: { tender_id: string | null; title: string | null; ref_no: string | null }) => r.tender_id && r.title ? <><Link className="link strong" transitionTypes={FORWARD} href={`/tenders/${encodeURIComponent(r.tender_id)}#order`}>{tidyTitle(r.title).slice(0, 90)}</Link><div className="tiny faint mono">{r.ref_no}</div></> : <span className="faint">No tender</span>;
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
      <div className="card table-card">
        <div className="toolbar otools">
          <div className="ptabs" role="tablist" aria-label="Show">{(["orders", "deposits"] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go(t)}>{t === "orders" ? "Orders" : "Deposits"}<span className="count">{t === "orders" ? orders.length : deposits.length}</span></button>)}</div>
          <label className="osearch"><Icon name="search" size={14} /><input type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={tab === "orders" ? "Search orders" : "Search deposits"} aria-label="Search" /></label>
        </div>
        {!list.length ? (
          <div className="empty"><span className="glyph"><Icon name={tab === "orders" ? "package" : "banknote"} size={20} /></span><h2>{q ? "Nothing matches" : tab === "orders" ? "No orders yet" : "No deposits yet"}</h2><p>{q ? "Try fewer words." : tab === "orders" ? "Mark a submitted bid as won under Bids, and its order shows up here." : "Add the EMD you paid with a bid, or a bank guarantee, and you are reminded to get it back."}</p>{!q && (tab === "orders" ? <div className="actions"><Link className="btn" href="/bids">Go to bids</Link></div> : !viewer && <div className="actions"><button className="btn primary" type="button" onClick={() => setDep({})}>Add deposit</button></div>)}</div>
        ) : (
          <div className="table-wrap flush"><table className="cards">
            {tab === "orders" ? <>
              <thead><tr><th>Order</th><th>Status</th><th>Deliver by</th><th>Payment due</th><th className="num">Amount</th><th className="num">Still owed</th>{!viewer && <th aria-label="Actions" />}</tr></thead>
              <tbody>{cut(os).map((o) => { const s = orderState(o, today), next = nextStep(o); return (
                <tr key={o.tender_id}>
                  <td>{name(o)}</td><td data-label="Status"><span className={`pill ${s.tone}`}>{s.text}</span></td>
                  <td data-label="Deliver by">{o.delivered_on ? <>Done<span className="tiny faint cell-sub2">{day(o.delivered_on)}</span></> : day(o.deliver_by)}</td><td data-label="Payment due">{day(o.pay_by)}</td>
                  <td className="num mono" data-label="Amount">{full(o.amount)}</td><td className="num mono" data-label="Still owed">{owed(o) ? full(owed(o)) : "–"}</td>
                  {!viewer && <td className="rowmenu"><Menu label="Order actions" items={[!!next && { label: ASK[next].button, icon: "check", run: () => setEditing({ o, step: next }) }, { label: "Change details", icon: "pencil", run: () => setEditing({ o, step: null }) }, { label: "Open tender", icon: "file", href: `/tenders/${encodeURIComponent(o.tender_id)}#order` }]} /></td>}
                </tr>); })}</tbody>
            </> : <>
              <thead><tr><th>Tender</th><th>Deposit</th><th>Status</th><th>Given</th><th>Valid until</th><th className="num">Amount</th>{!viewer && <th aria-label="Actions" />}</tr></thead>
              <tbody>{cut(ds).map((d) => { const s = depositState(d, d.over, today); return (
                <tr key={d.id}>
                  <td>{name(d)}</td><td data-label="Deposit">{KIND[d.kind]}<span className="tiny faint cell-sub2">{[FORM[d.form], d.reference, d.bank].filter(Boolean).join(", ")}</span></td><td data-label="Status"><span className={`pill ${s.tone}`}>{s.text}</span></td>
                  <td data-label="Given">{day(d.paid_on)}</td><td data-label="Valid until">{day(d.expires_on)}</td><td className="num mono" data-label="Amount">{full(d.amount)}</td>
                  {!viewer && <td className="rowmenu"><DepositMenu d={d} edit={() => setDep(d)} back={() => setBack(d)} /></td>}
                </tr>); })}</tbody>
            </>}
          </table></div>
        )}
        {pages > 1 && <nav className="pager" aria-label="Pages"><span className="small muted">Page {at} of {pages}</span><span className="actions"><button className="btn sm" type="button" disabled={at === 1} onClick={() => setPage(at - 1)}>Previous</button><button className="btn sm" type="button" disabled={at === pages} onClick={() => setPage(at + 1)}>Next</button></span></nav>}
      </div>
      {editing && <OrderSheet order={editing.o} tenderId={editing.o.tender_id} title={editing.o.title} step={editing.step} today={today} close={() => setEditing(null)} />}
      {sheets}
    </>
  );
}
