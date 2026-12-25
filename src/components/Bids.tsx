"use client";
/** Every bid, from choosing who submits it to why it was lost. */
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { bidHref, bidState, GROUPS, type Group, LOST, type Lost, winRate } from "@/lib/bids";
import { buyerLine, deadline, fmtIst, inr, tidyTitle, titleLine } from "@/lib/format";
import { FORWARD } from "@/lib/motion";
import { orderHref } from "@/lib/orders";
import type { BidsView } from "@/lib/views";
import { saveCsv } from "@/lib/csv";
import { BidMenu, LostSheet } from "./BidSheets";
import { Icon } from "./Icon";
import { ListPager, usePages } from "./ListPager";
import { full } from "./OrderParts";
import { BulkBar, useTicks } from "./Ticks";

export type BidTab = Group | "all";
type Row = { t: BidsView["undecided"][number]; bid: BidsView["bids"][number] | null; s: ReturnType<typeof bidState> };
interface Col { name: string; width: number; num?: boolean; cell: (r: Row) => ReactNode }
const money = (n: number | null | undefined) => (n ? full(Number(n)) : null);
const STATUS: Col = { name: "Status", width: 190, cell: ({ bid, s }) => <><span className={`pill ${s.tone}`}>{s.text}</span>{s.group === "lost" && <small>{bid?.lost_reason ? LOST[bid.lost_reason] : "No reason yet"}</small>}</> };
const CLOSES: Col = { name: "Closes", width: 150, cell: ({ t }) => { const d = deadline(t.bid_end_at); return d ? <>{d.text === "closed" ? fmtIst(t.bid_end_at!, { time: false, year: true }) : d.text}<small>{d.text === "closed" ? "Closed" : d.date.replace(" IST", "")}</small></> : "Not stated"; } };
const OURS: Col = { name: "Our price", width: 140, num: true, cell: ({ bid }) => money(bid?.amount) };
const POSITION: Col = { name: "Position", width: 120, cell: ({ bid }) => bid?.rank ? <>{`L${bid.rank}`}<small>{bid.rank === 1 ? "Lowest price" : `${bid.rank - 1} lower`}</small></> : <span className="faint">Not known</span> };
/** Each tab shows what matters there, so that no column is mostly empty. */
const COLS: Record<BidTab, Col[]> = {
  all: [STATUS, CLOSES, OURS, { name: "Result", width: 160, num: true, cell: ({ bid }) => bid?.outcome === "won" ? <>{money(bid.amount)}<small>Our price won</small></> : bid?.winning_amount ? <>{money(bid.winning_amount)}<small>{bid.rank ? `Won it, we were L${bid.rank}` : "Won it"}</small></> : bid?.rank && !bid.outcome ? <>{`L${bid.rank}`}<small>So far</small></> : null }],
  you: [STATUS, { name: "What to do", width: 300, cell: ({ s }) => <span className="wrap2">{s.next}</span> }, CLOSES, OURS],
  ongoing: [{ ...STATUS, name: "Stage" }, POSITION, CLOSES, OURS],
  won: [{ name: "Closed", width: 150, cell: ({ t }) => t.bid_end_at && fmtIst(t.bid_end_at, { time: false, year: true }) }, { ...OURS, name: "Won at" }, { name: "Order", width: 140, cell: ({ t }) => <Link className="link" transitionTypes={FORWARD} href={orderHref(t.tender_id)}>Open order</Link> }],
  lost: [{ name: "Why", width: 250, cell: ({ bid }) => bid?.lost_reason ? <span className="wrap2">{LOST[bid.lost_reason]}</span> : <span className="pill warn">Add the reason</span> }, POSITION, OURS, { name: "Winning price", width: 160, num: true, cell: ({ bid }) => bid?.winning_amount ? <>{money(bid.winning_amount)}{bid.amount && <small>{gap(Number(bid.amount), Number(bid.winning_amount))}</small>}</> : <span className="faint">Not known</span> }],
  closed: [STATUS, { name: "What happened", width: 320, cell: ({ bid, s }) => <span className="wrap2">{bid?.outcome ? bid.result_note || s.next : s.next}</span> }, { ...CLOSES, name: "Closing date" }],
};
const gap = (ours: number, theirs: number) => { const p = Math.round(((ours - theirs) / theirs) * 1000) / 10; return p === 0 ? "Same as ours" : `We were ${Math.abs(p)}% ${p > 0 ? "above" : "below"}`; };
const EMPTY: Record<BidTab, string> = { all: "", you: "Nothing waits for you.", ongoing: "No bid is with a buyer now.", won: "Mark a submitted bid as won and it shows up here.", lost: "No lost bids. Good.", closed: "Withdrawn, missed and cancelled bids are kept here." };
export function Bids({ bids, undecided, viewer, now, tab: first }: BidsView & { tab: BidTab }) {
  const [tab, setTab] = useState(first), [q, setQ] = useState(""), [losing, setLosing] = useState(false);
  const rows: Row[] = [...undecided.map((t) => ({ t, bid: null, s: bidState(null, 0, t.bid_end_at, now) })), ...bids.map((b) => ({ t: b, bid: b, s: bidState(b, b.version, b.bid_end_at, now) }))];
  const go = (t: BidTab) => { setTab(t); reset(); ticks.clear(); history.replaceState(history.state, "", t === "all" ? "/bids" : `/bids?tab=${t}`); };
  const n = (g: BidTab) => (g === "all" ? rows : rows.filter((r) => r.s.group === g)).length;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = rows.filter((r) => (tab === "all" || r.s.group === tab) && words.every((w) => [r.t.title, r.t.ref_no, r.t.buyer, r.s.text, r.bid?.winner, r.bid?.lost_reason && LOST[r.bid.lost_reason]].join(" ").toLowerCase().includes(w)));
  const cols = COLS[tab], { rows: inView, reset, pager } = usePages(list), ticks = useTicks(inView.map((r) => r.t.tender_id));
  const chosen = rows.filter((r) => ticks.picked.has(r.t.tender_id)), undecidedYet = chosen.length > 0 && chosen.every((r) => r.bid?.status === "submitted" && !r.bid.outcome);
  const out = rows.filter((r) => r.s.group === "ongoing"), value = out.reduce((x, r) => x + Number(r.bid?.amount ?? 0), 0), rate = winRate(rows.map((r) => r.s.group));
  const reasons = new Map<Lost, number>();
  for (const r of rows) if (r.s.group === "lost" && r.bid?.lost_reason) reasons.set(r.bid.lost_reason, (reasons.get(r.bid.lost_reason) ?? 0) + 1);
  const why = [...reasons].sort((a, b) => b[1] - a[1])[0];
  return (
    <>
      <div className="head"><div><h1>Bids</h1><p>From the price to the result. Nothing is submitted until someone approves the exact amount.</p></div></div>
      {rows.length === 0 ? (
        <div className="card empty dotted"><span className="glyph"><Icon name="gavel" size={20} /></span><h2>No bids yet</h2><p>Open a tender, press Decide and choose Bid. It shows up here for its price.</p><div className="actions"><Link className="btn primary" href="/">Go to tenders</Link></div></div>
      ) : <>
        <section className="statstrip" aria-label="Bids so far">
          <div className="stat"><span className="label">Needs you</span><span className="value">{n("you")}</span><span className="sub">A choice, a price or a submission</span></div>
          <div className="stat"><span className="label">Ongoing</span><span className="value">{out.length}</span><span className="sub">{value ? `${inr(value)} in all` : "None now"}</span></div>
          <div className="stat"><span className="label">Win rate</span><span className="value">{rate.pct === null ? "–" : `${rate.pct}%`}</span><span className="sub">{rate.all ? `${rate.won} won of ${rate.all} decided` : "No results yet"}</span></div>
          <div className="stat"><span className="label">Main reason for losing</span><span className="value small-value">{why ? LOST[why[0]] : "–"}</span><span className="sub">{why ? `${why[1]} of ${n("lost")} lost` : "Add a reason to each lost bid"}</span></div>
        </section>
        <div className="boardbar">
          <div className="tabs" role="tablist" aria-label="Show">{[{ id: "all" as const, label: "All" }, ...GROUPS].map((g) => <button key={g.id} type="button" role="tab" aria-selected={tab === g.id} onClick={() => go(g.id)}>{g.label}<span className="count">{n(g.id)}</span></button>)}</div>
          <div className="toolbar"><label className="inputicon"><span className="visually-hidden">Search bids</span><Icon name="search" size={15} /><input type="search" value={q} onChange={(e) => { setQ(e.target.value); reset(); }} placeholder="Search title, buyer, winner, reason" autoComplete="off" /></label><a className="btn exportbtn" href="/api/export/bids"><Icon name="download" size={14} />Export</a></div>
        </div>
        {!list.length ? <div className="card empty dotted"><span className="glyph"><Icon name={q ? "search" : "gavel"} size={20} /></span><h2>{q ? "Nothing matches" : "Nothing here"}</h2><p>{q ? "Try fewer words." : EMPTY[tab]}</p></div> : (
          <div className="card table-card scrollcard">
            <div className="table-wrap flush scrollbody"><table className="cards rowtable">
              <colgroup><col style={{ width: 44 }} /><col />{cols.map((c) => <col key={c.name} style={{ width: c.width }} />)}{!viewer && <col style={{ width: 56 }} />}</colgroup>
              <thead><tr>{ticks.head}<th>Tender</th>{cols.map((c) => <th key={c.name} className={c.num ? "num" : undefined}>{c.name}</th>)}{!viewer && <th aria-label="Actions" />}</tr></thead>
              <tbody>{inView.map((r, i) => (
                <tr key={r.t.tender_id} className={ticks.picked.has(r.t.tender_id) ? "on" : undefined} data-href={bidHref(r.t.tender_id)}>
                  {ticks.cell(i, tidyTitle(r.t.title))}
                  <td><Link className="link strong" transitionTypes={FORWARD} href={bidHref(r.t.tender_id)} title={tidyTitle(r.t.title)}>{titleLine(r.t.title)}</Link><small>{buyerLine(r.t.buyer)}</small></td>
                  {cols.map((c) => <td key={c.name} className={c.num ? "num" : undefined} data-label={c.name}>{c.cell(r)}</td>)}
                  {!viewer && <td className="rowmenu"><BidMenu bid={r.bid} tenderId={r.t.tender_id} /></td>}
                </tr>
              ))}</tbody>
            </table></div>
            <ListPager {...pager} noun={tab === "all" ? "bids" : `${GROUPS.find((g) => g.id === tab)!.label.toLowerCase()} bids`} />
          </div>
        )}
        <BulkBar ticks={ticks} count={chosen.length}>
          {!viewer && undecidedYet && <button type="button" onClick={() => setLosing(true)}><Icon name="x" size={14} />Mark as lost</button>}
          <button type="button" onClick={() => { saveCsv("bids", ["Bid number", "Title", "Buyer", "Status", "Our price (INR)", "Our position", "Won by", "Winning price (INR)", "Why lost"], chosen.map((r) => [r.t.ref_no, tidyTitle(r.t.title), buyerLine(r.t.buyer), r.s.text, r.bid?.amount ? Number(r.bid.amount) : "", r.bid?.rank ? `L${r.bid.rank}` : "", r.bid?.winner, r.bid?.winning_amount ? Number(r.bid.winning_amount) : "", r.bid?.lost_reason ? LOST[r.bid.lost_reason] : ""])); }}><Icon name="download" size={14} />Export</button>
        </BulkBar>
        {losing && <LostSheet ids={chosen.map((r) => r.bid!.id)} close={() => setLosing(false)} done={ticks.clear} />}
      </>}
    </>
  );
}
