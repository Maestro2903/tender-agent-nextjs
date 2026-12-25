"use client";
/** One order: where it stands and the next step on top, then its items, money and deposits, with the buyer and tender beside them. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAct } from "@/lib/act";
import { confirmDialog } from "@/lib/confirm";
import { docViewUrl, fmtIst, int, tidyTitle } from "@/lib/format";
import { FORWARD } from "@/lib/motion";
import { daysTo, depositState, FORM, KIND, nextStep, orderHref, orderState, owed, type Order, type Step } from "@/lib/orders";
import { toast } from "@/lib/toast";
import type { AfterView, OrderView } from "@/lib/views";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { ASK, day, DepositMenu, full, OrderSheet, Steps, sum, useSheets } from "./OrderParts";

const away = (d: string, today: string) => { const n = daysTo(d, today); return n === 0 ? "Today" : n > 0 ? `In ${n} day${n === 1 ? "" : "s"}` : `${-n} day${n === -1 ? "" : "s"} ago`; };
const plain = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? day(v) : v);
/** One line on what happens next, in words. */
const NEXT: Record<Step, string> = {
  ordered_on: "Waiting for the buyer's order. Add its number and dates when it comes.", delivered_on: "Deliver the goods, then mark them delivered.",
  inspected_on: "The buyer inspects the goods, and gives the CRAC on GeM.", invoiced_on: "Accepted. Send the invoice and write down its number.", paid_on: "Waiting for the buyer's payment.",
};
const FIRST = 8;

export function OrderPage({ viewer, today, order: o, won, deposits, tender: t, items, history }: OrderView) {
  const { act } = useAct(), router = useRouter();
  const [sheet, setSheet] = useState<Step | "all" | null>(null), [all, setAll] = useState(false);
  const { setDep, setBack, sheets } = useSheets([], today);
  const isOrder = !!o || won, step = o ? nextStep(o) : "ordered_on", rest = o ? owed(o) : 0, s = o && orderState(o, today);
  const next: Step | null = isOrder ? step ?? (rest > 0 ? "paid_on" : null) : null, label = next && (step ? ASK[next].button : "Add the rest of the payment");
  const held = deposits.filter((d) => !d.returned_on), got = o?.paid_on ? o.paid_amount ?? o.amount : null;
  const remove = async () => {
    if (!(await confirmDialog({ title: "Delete this order?", text: "Its dates and payment are removed. The tender stays.", action: "Delete", danger: true }))) return;
    if (await act("DELETE", `/api/tenders/${encodeURIComponent(t.id)}/order`)) { toast("Order deleted"); router.push("/orders"); }
  };
  return (
    <>
      <header className="rec-head">
        <div className="rec-title">
          <h1>{t.title}</h1>
          <div className="rec-meta">{s ? <span className={`pill ${s.tone}`}>{s.text}</span> : <span className="pill">{won ? "Waiting for the order" : "No order"}</span>}<span className="rec-fact mono">{o?.order_no || t.ref}</span><span className="rec-fact"><Icon name="building" size={14} />{t.buyer}</span></div>
        </div>
        {!viewer && <div className="rec-actions">
          {o && <button className="btn" type="button" onClick={() => setSheet("all")}><Icon name="pencil" size={14} />Change details</button>}
          {next && <button className="btn primary" type="button" onClick={() => setSheet(next)}>{label}</button>}
          {o && !won && <Menu label="More actions" className="btn icononly" items={[{ label: "Delete", icon: "trash", danger: true, run: () => void remove() }]} />}
        </div>}
      </header>

      {isOrder && <section className="factstrip ostrip" aria-label="At a glance">
        <div><span>Order amount</span><b>{full(o?.amount ?? null)}</b><small>With GST</small></div>
        <div><span>{o?.delivered_on ? "Delivered" : "Deliver by"}</span><b className={o && !o.delivered_on && o.deliver_by && o.deliver_by < today ? "st-bad" : undefined}>{day(o?.delivered_on ?? o?.deliver_by ?? null)}</b><small>{o?.delivered_on ? onTime(o) : o?.deliver_by ? away(o.deliver_by, today) : "No date yet"}</small></div>
        <div><span>Payment due</span><b className={rest > 0 && o?.pay_by && o.pay_by < today ? "st-bad" : undefined}>{day(o?.pay_by ?? null)}</b><small>{!o?.invoiced_on ? "After the invoice" : rest <= 0 ? "Paid" : o.pay_by ? away(o.pay_by, today) : "No date yet"}</small></div>
        <div><span>Still owed</span><b>{rest > 0 ? full(rest) : o?.paid_on ? "Nothing" : "–"}</b><small>{o?.paid_on ? `${full(got)} received` : o?.invoiced_on ? "Nothing received yet" : "Not invoiced yet"}</small></div>
        <div><span>With the buyer</span><b>{sum(held.reduce((n, d) => n + d.amount, 0))}</b><small>{held.length ? `${held.length} deposit${held.length === 1 ? "" : "s"}` : "No deposits"}</small></div>
      </section>}

      <div className="detail">
        <div className="rec-main ostack">
          {isOrder && <section className="card">
            <div className="card-head"><div><h2>Progress</h2><p>{next ? (step ? NEXT[next] : "A part is paid. Add the rest when it comes.") : "Delivered, invoiced and paid."}</p></div></div>
            <div className="card-body"><Steps o={o ?? ({} as Order)} /></div>
          </section>}

          {items.length > 0 && <section className="card">
            <div className="card-head"><div><h2>Items</h2><p>{items.length} in the tender&apos;s documents</p></div></div>
            <ul className="oitems">{(all ? items : items.slice(0, FIRST)).map((x, i) => <li key={i}><span><b>{tidyTitle(x.item)}</b>{x.description && x.description.toLowerCase() !== x.item.toLowerCase() && <small>{x.description}</small>}</span><span>{x.quantity === null ? "–" : int(x.quantity)} <small>{x.unit}</small></span></li>)}</ul>
            {items.length > FIRST && <button className="omore" type="button" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${items.length - FIRST} more`}</button>}
          </section>}

          {isOrder && <section className="card">
            <div className="card-head"><div><h2>Invoice and payment</h2>{!o?.invoiced_on && <p>The invoice goes in once the buyer has accepted the goods.</p>}</div></div>
            {o?.invoiced_on ? <dl className="olines">
              <div><dt>Invoice</dt><dd><span className="mono">{o.invoice_no || "No number"}</span><small>{day(o.invoiced_on)}</small></dd></div>
              <div><dt>Amount</dt><dd>{full(o.amount)}</dd></div>
              <div><dt>Received</dt><dd>{got !== null ? full(got) : "Nothing yet"}{o.paid_on && <small>{day(o.paid_on)}</small>}</dd></div>
              <div className="total"><dt>Still owed</dt><dd>{rest > 0 ? full(rest) : "₹0"}</dd></div>
            </dl> : <div className="opad" />}
          </section>}

          <section className="card">
            <div className="card-head"><div><h2>Deposits</h2><p>EMD and guarantees the buyer has to give back.</p></div>
              {!viewer && <button className="btn sm" type="button" onClick={() => setDep({ tender_id: t.id, ...(deposits.some((d) => d.kind === "emd") ? { kind: "security", form: "bg" } : t.emd ? { amount: t.emd } : {}) })}><Icon name="plus" size={13} />Add deposit</button>}</div>
            {deposits.length ? <ul className="odeps">{deposits.map((d) => {
              const st = depositState(d, d.over, today);
              return <li key={d.id}><span><b>{KIND[d.kind]}, {full(d.amount)}</b><small>{[FORM[d.form], d.reference, d.bank, d.returned_on ? `back ${day(d.returned_on)}` : d.expires_on && `valid until ${day(d.expires_on)}`].filter(Boolean).join(", ")}</small></span><span className={`pill ${st.tone}`}>{st.text}</span>{!viewer && <DepositMenu d={d} edit={() => setDep(d)} back={() => setBack(d)} />}</li>;
            })}</ul> : <p className="onone">None added yet.</p>}
          </section>
        </div>

        <aside className="rail">
          <section className="card">
            <div className="card-head"><div><h2>Buyer</h2></div></div>
            <dl className="oside"><div><dt>Organisation</dt><dd>{t.buyer}{t.dept && <small>{t.dept}</small>}</dd></div>{t.place && <div><dt>Deliver to</dt><dd>{t.place}</dd></div>}<div><dt>Contact</dt><dd>{o?.contact || <span className="faint">Not added</span>}</dd></div>{o?.note && <div><dt>Note</dt><dd>{o.note}</dd></div>}</dl>
          </section>
          <section className="card">
            <div className="card-head"><div><h2>Tender</h2><p className="mono">{t.ref}</p></div></div>
            <ul className="olinks">
              <li><Link transitionTypes={FORWARD} href={`/tenders/${encodeURIComponent(t.id)}`}><Icon name="file" size={15} />Open the tender<Icon name="chevronRight" size={14} /></Link></li>
              {t.docs.map((d) => <li key={d.id}><Link transitionTypes={FORWARD} href={docViewUrl(t.id, d.id)}><Icon name="file" size={15} />{d.label}<Icon name="chevronRight" size={14} /></Link></li>)}
            </ul>
          </section>
          {history.length > 0 && <section className="card">
            <div className="card-head"><div><h2>History</h2></div></div>
            <ul className="timeline ohist">{history.map((h, i) => <li key={i} className={i ? "" : "info"}><b>{h.what}</b><small>{h.by}, {fmtIst(h.at, { year: false })}</small>{h.diff.length > 0 && <details><summary>{h.diff.length} change{h.diff.length === 1 ? "" : "s"}</summary><dl>{h.diff.map((d) => <div key={d.k}><dt>{d.k}</dt><dd>{plain(d.to)}</dd></div>)}</dl></details>}</li>)}</ul>
          </section>}
        </aside>
      </div>
      {sheet && <OrderSheet order={o} tenderId={t.id} title={t.title} step={sheet === "all" ? null : sheet} today={today} close={() => setSheet(null)} />}
      {sheets}
    </>
  );
}
const onTime = (o: Order) => { const n = o.deliver_by && o.delivered_on ? daysTo(o.delivered_on, o.deliver_by) : null; return n === null ? "" : n > 0 ? `${n} day${n === 1 ? "" : "s"} late` : n < 0 ? `${-n} day${n === -1 ? "" : "s"} early` : "On time"; };

/** On a tender: one line that leads to its order, or to the deposits of a bid that has none. */
export function OrderLink({ tenderId, won, after: { order: o, deposits, today, seen } }: { tenderId: string; won: boolean; after: AfterView }) {
  if (!seen) return null;
  const s = o && orderState(o, today), held = deposits.filter((d) => !d.returned_on), money = held.length ? `${sum(held.reduce((n, d) => n + d.amount, 0))} in deposits with the buyer` : "No deposits with the buyer";
  return (
    <section className="watched orderlink" id="order">
      <Icon name={o || won ? "truck" : "banknote"} size={17} />
      <span><b>{o || won ? `Order${o?.order_no ? ` ${o.order_no}` : ""}` : "Deposits"}</b><small>{[o?.amount ? full(o.amount) : "", money].filter(Boolean).join(", ")}</small></span>
      {s && <span className={`pill ${s.tone}`}>{s.text}</span>}
      <div className="actions"><Link className="btn sm" transitionTypes={FORWARD} href={orderHref(tenderId)}>{o || won ? "Open order" : "Open deposits"}</Link></div>
    </section>
  );
}
