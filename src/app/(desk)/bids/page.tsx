import Link from "next/link";
import { Icon } from "@/components/Icon";
import { BidMenu } from "@/components/ListActions";
import { Page } from "@/components/Page";
import { BID_STATUS } from "@/lib/bids";
import { deadline, tidyTitle } from "@/lib/format";
import type { BidsView } from "@/lib/views";
import { load } from "@/web/backend";
import { FORWARD } from "@/lib/motion";

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });

export default async function Route() {
  const { bids, undecided, viewer } = await load<BidsView>("/bids");
  const sent = bids.filter((b) => b.status === "submitted");
  const won = sent.filter((b) => b.outcome === "won").length;
  const lost = sent.filter((b) => b.outcome === "lost").length;
  const rows = [
    ...undecided.map((t) => ({ ...t, status: "Choose who bids", pill: "warn", who: "–", amount: null as number | null, id: "", outcome: null as string | null, submitted: false })),
    ...bids.map((b) => {
      const changed = b.status === "approved" && b.version !== b.tender_version;
      return { ...b, status: changed ? "Approve again" : b.outcome === "won" ? "Won" : b.outcome === "lost" ? "Lost" : BID_STATUS[b.status].text, pill: changed ? "warn" : b.outcome === "lost" ? "" : BID_STATUS[b.status].pill, submitted: b.status === "submitted", who: b.mode === "agent" ? "Agent" : "Us" };
    }),
  ];
  return (
    <Page title="Bids">
      <div className="head"><div><h1>Bids</h1><p>Tenders you decided to bid on. Nothing is submitted until someone approves the exact amount.</p></div>{bids.length > 0 && <div className="actions"><a className="btn" href="/api/export/bids"><Icon name="download" size={14} />Export</a></div>}</div>
      {bids.length > 0 && (
        <section className="statstrip" aria-label="Bids so far">
          <div className="stat"><span className="label">Waiting for you</span><span className="value">{undecided.length + bids.filter((b) => b.status === "price" || b.status === "needs_person").length}</span><span className="sub">Need a choice or a price</span></div>
          <div className="stat"><span className="label">Approved</span><span className="value">{bids.filter((b) => b.status === "approved" || b.status === "working").length}</span><span className="sub">Not submitted yet</span></div>
          <div className="stat"><span className="label">Submitted</span><span className="value">{sent.length}</span><span className="sub">{rupees.format(sent.reduce((n, b) => n + Number(b.amount ?? 0), 0))} in all</span></div>
          <div className="stat"><span className="label">Won</span><span className="value">{won}{won + lost > 0 && <small>of {won + lost} decided</small>}</span><span className="sub">{won + lost ? `${Math.round((won / (won + lost)) * 100)}% win rate` : "Mark a submitted bid won or lost"}</span></div>
        </section>
      )}
      {rows.length ? (
        <div className="card table-card">
          <div className="table-wrap flush">
            <table className="cards">
              <thead><tr><th>Tender</th><th>Status</th><th>Closes</th><th>Submitted by</th><th className="num">Amount</th>{!viewer && <th aria-label="Actions" />}</tr></thead>
              <tbody>
                {rows.map((r) => {
                  const d = deadline(r.bid_end_at);
                  return (
                    <tr key={r.tender_id} data-href={`/tenders/${encodeURIComponent(r.tender_id)}#bid`}>
                      <td><Link transitionTypes={FORWARD} className="link strong" href={`/tenders/${encodeURIComponent(r.tender_id)}#bid`}>{tidyTitle(r.title).slice(0, 90)}</Link><div className="tiny faint mono">{r.ref_no}</div></td>
                      <td data-label="Status"><span className={`pill ${r.pill}`}>{r.status}</span></td>
                      <td data-label="Closes">{d ? <span>{d.text}<span className="tiny faint cell-sub2">{d.date}</span></span> : <span className="faint">Not stated</span>}</td>
                      <td data-label="Submitted by">{r.who}</td>
                      <td className="num mono" data-label="Amount">{r.amount ? rupees.format(r.amount) : "–"}</td>
                      {!viewer && <td className="rowmenu"><BidMenu id={r.id} tenderId={r.tender_id} outcome={r.outcome} submitted={r.submitted} /></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card empty dotted"><span className="glyph"><Icon name="gavel" size={20} /></span><h2>No bids yet</h2><p>Open a tender, press Decide and choose Bid. It shows up here for its price.</p><div className="actions"><Link className="btn primary" href="/">Go to tenders</Link></div></div>
      )}
    </Page>
  );
}
