"use client";
/** One bid: its state and next step on top, then the price, how far the buyer is, and how it ended. */
import Link from "next/link";
import type { Bid } from "@/agent/bids/store";
import { bidHref, bidState, LOST, STAGES } from "@/lib/bids";
import { deadline, docViewUrl, fmtIst, inr, int } from "@/lib/format";
import { FORWARD } from "@/lib/motion";
import { orderHref } from "@/lib/orders";
import type { BidView } from "@/lib/views";
import { BidPanel } from "./BidPanel";
import { useBidResult } from "./BidSheets";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { full } from "./OrderParts";

const gap = (ours: number, theirs: number) => { const d = ours - theirs, pct = Math.round((Math.abs(d) / theirs) * 1000) / 10; return d === 0 ? "The same price" : `${inr(Math.abs(d))} ${d > 0 ? "above" : "below"} (${pct}%)`; };

export function BidPage({ viewer, admin, needsTwoStep, now, bid: b, events, pricing, order, tender: t }: BidView) {
  const s = bidState(b, t.version, t.ends, now), r = useBidResult(b), d = deadline(t.ends);
  const sent = b?.status === "submitted", ours = b?.amount ? Number(b.amount) : null, theirs = b?.outcome === "won" ? ours : b?.winning_amount ? Number(b.winning_amount) : null;
  const again = b?.status === "withdrawn" && !!t.ends && Date.parse(t.ends) > now; // a new bid can still be started
  const active = again || (!sent && s.group !== "closed"), lost = b?.outcome === "lost";
  return (
    <>
      <header className="rec-head">
        <div className="rec-title">
          <h1>{t.title}</h1>
          <div className="rec-meta"><span className={`pill ${s.tone}`}>{s.text}</span><span className="rec-fact mono">{t.ref}</span><span className="rec-fact"><Icon name="building" size={14} />{t.buyer}</span></div>
        </div>
        {(sent || order) && <div className="rec-actions">
          {!viewer && sent && !b.outcome && <><button className="btn" type="button" onClick={r.progress}>Update progress</button><button className="btn" type="button" onClick={r.lost}>Mark as lost</button><button className="btn primary" type="button" disabled={r.busy} onClick={() => void r.won()}>Mark as won</button></>}
          {!viewer && lost && <button className="btn primary" type="button" onClick={r.lost}>{b.lost_reason ? "Change the reason" : "Add the reason"}</button>}
          {order && <Link className="btn primary" transitionTypes={FORWARD} href={orderHref(t.id)}>Open order</Link>}
          {!viewer && b?.outcome && <Menu label="More actions" className="btn icononly" items={[{ label: "Clear the result", icon: "undo", run: () => void r.clear() }]} />}
        </div>}
      </header>

      <section className="factstrip ostrip" aria-label="At a glance">
        <div><span>Our price</span><b>{full(ours)}</b><small>{b?.approved_by && ours ? `Approved by ${b.approved_by}` : "Not approved yet"}</small></div>
        <div><span>Buyer&apos;s estimate</span><b>{t.estimate ? full(t.estimate) : "Not stated"}</b><small>{t.estimate && ours ? gap(ours, t.estimate) : t.quantity ? `${int(t.quantity)} pieces` : ""}</small></div>
        <div><span>{d?.text === "closed" ? "Closed" : "Closes"}</span><b>{d ? (d.text === "closed" ? fmtIst(t.ends!, { time: false }) : d.text) : "Not stated"}</b><small>{d ? (d.text === "closed" ? fmtIst(t.ends!).split(", ").at(-1) : d.date) : ""}</small></div>
        <div><span>Our position</span><b>{b?.rank ? `L${b.rank}` : "–"}</b><small>{b?.rank ? (b.rank === 1 ? "The lowest price" : `${b.rank - 1} lower price${b.rank === 2 ? "" : "s"}`) : "Shown after the price opening"}</small></div>
        <div><span>Winning price</span><b>{full(theirs)}</b><small>{b?.outcome === "won" ? "Ours" : theirs && ours ? `We were ${gap(ours, theirs)}` : lost ? "Not written down" : "No result yet"}</small></div>
      </section>

      <div className="detail">
        <div className="rec-main ostack">
          {active && pricing && <BidPanel key={b?.updated_at ?? "new"} tenderId={t.id} version={t.version} gem={t.gem} viewer={viewer} admin={admin} needsTwoStep={needsTwoStep} pricing={pricing} current={b && !again ? { bid: b, events } : null} log={false} />}
          {lost && <section className="card">
            <div className="card-head"><div><h2>{s.group === "closed" ? "What happened" : "Why it was lost"}</h2></div></div>
            <div className="bwhy"><b>{b.lost_reason ? LOST[b.lost_reason] : "No reason written down yet"}</b><p>{b.result_note || (b.lost_reason ? "No note." : "A reason on every lost bid shows what to fix. Add it while you remember.")}</p></div>
            {s.group === "lost" && <dl className="olines">
              <div><dt>Won by</dt><dd>{b.winner || "Not known"}</dd></div>
              <div><dt>Their price</dt><dd>{full(theirs)}</dd></div>
              <div><dt>Our price</dt><dd>{full(ours)}</dd></div>
              {theirs && ours && <div className="total"><dt>Difference</dt><dd>{gap(ours, theirs)}</dd></div>}
            </dl>}
          </section>}
          {(sent || s.group === "closed") && <section className="card">
            <div className="card-head"><div><h2>Progress</h2>{!lost && <p>{s.next}</p>}</div></div>
            <div className="card-body"><Track b={b} missed={!sent} auction={b?.stage === "auction"} /></div>
            {!b?.outcome && b?.result_note && <p className="onone bnote">{b.result_note}</p>}
          </section>}
        </div>
        <aside className="rail">
          <section className="card">
            <div className="card-head"><div><h2>Tender</h2></div></div>
            <dl className="oside"><div><dt>Buyer</dt><dd>{t.buyer}{t.dept && <small>{t.dept}</small>}</dd></div>{t.place && <div><dt>Deliver to</dt><dd>{t.place}</dd></div>}<div><dt>EMD</dt><dd>{t.emd ? full(t.emd) : t.emd === 0 ? "Nil" : "Not stated"}</dd></div>{t.score !== null && <div><dt>Score</dt><dd>{Math.round(t.score)} of 100</dd></div>}{b && <div><dt>Submitted by</dt><dd>{b.mode === "agent" ? "The agent" : "Us"}</dd></div>}</dl>
            <ul className="olinks blinks">
              <li><Link transitionTypes={FORWARD} href={`/tenders/${encodeURIComponent(t.id)}`}><Icon name="file" size={15} />Open the tender<Icon name="chevronRight" size={14} /></Link></li>
              {t.docs.map((x) => <li key={x.id}><Link transitionTypes={FORWARD} href={docViewUrl(t.id, x.id)}><Icon name="file" size={15} />{x.label}<Icon name="chevronRight" size={14} /></Link></li>)}
            </ul>
          </section>
          {events.length > 0 && <section className="card">
            <div className="card-head"><div><h2>History</h2></div></div>
            <ul className="timeline ohist">{[...events].reverse().map((e, i) => <li key={i} className={i ? "" : "info"}><b>{e.message}</b><small>{e.by}, {fmtIst(e.at)}</small></li>)}</ul>
          </section>}
        </aside>
      </div>
      {r.sheets}
    </>
  );
}

/** Price, sent, the buyer's own steps, result. A reverse auction is shown only when there is one. */
function Track({ b, missed, auction }: { b: Bid | null; missed: boolean; auction: boolean }) {
  const mid = (["technical", ...(auction ? ["auction"] : []), "price"] as (keyof typeof STAGES)[]), out = b?.outcome;
  const failedEarly = out === "lost" && ["technical", "papers", "turnover"].includes(b?.lost_reason ?? "");
  const reached = !b || missed ? -1 : out ? (failedEarly ? 0 : mid.length) : mid.indexOf(b.stage ?? "opening");
  const steps = [
    { label: "Price approved", at: b?.amount ? "done" : missed ? "fail" : "" }, { label: "Submitted", at: missed ? "fail" : "done" },
    ...mid.map((m, i) => ({ label: STAGES[m], at: missed ? "" : failedEarly && i === 0 ? "fail" : reached > i ? "done" : reached === i && !out ? "now" : "" })),
    { label: out === "won" ? "Won" : out ? (b?.lost_reason === "cancelled" ? "Cancelled" : "Lost") : "Result", at: out === "won" ? "done" : out ? "fail" : "" },
  ];
  return <ol className="osteps btrack" style={{ "--n": steps.length } as React.CSSProperties}>{steps.map((x) => <li key={x.label} className={x.at} aria-current={x.at === "now" ? "step" : undefined}><i>{(x.at === "done" || x.at === "fail") && <Icon name={x.at === "done" ? "check" : "x"} size={12} />}</i><span><b>{x.label}</b></span></li>)}</ol>;
}

/** On a tender whose bid is out of our hands: one line that leads to it. */
export function BidLink({ tenderId, bid, version, ends }: { tenderId: string; bid: Bid; version: number; ends: string | null }) {
  const s = bidState(bid, version, ends);
  return (
    <section className="watched orderlink" id="bid">
      <Icon name="gavel" size={17} />
      <span><b>Bid</b><small>{[bid.amount ? full(Number(bid.amount)) : "", s.next].filter(Boolean).join(", ")}</small></span>
      <span className={`pill ${s.tone}`}>{s.text}</span>
      <div className="actions"><Link className="btn sm" transitionTypes={FORWARD} href={bidHref(tenderId)}>Open bid</Link></div>
    </section>
  );
}
