"use client";
/** A tender marked Bid: who submits it, at what price, and what has happened since. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Pricing } from "@/agent/bids/pricing";
import type { Bid, BidEvent } from "@/agent/bids/store";
import { BID_STATUS } from "@/lib/bids";
import { inr, since } from "@/lib/format";
import { confirmDialog } from "@/lib/confirm";
import { toast } from "@/lib/toast";
import { Icon } from "./Icon";

const full = (n: number) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n)}`;

interface Props {
  tenderId: string;
  version: number;
  gem: boolean;
  viewer: boolean;
  admin: boolean; // may approve a price
  needsTwoStep?: boolean; // before approving
  pricing: Pricing;
  current: { bid: Bid; events: BidEvent[] } | null;
  log?: boolean; // what happened, under the panel
}

export function BidPanel({ tenderId, version, gem, viewer, admin: mayApprove, needsTwoStep, pricing, current, log = true }: Props) {
  const router = useRouter();
  const admin = mayApprove && !needsTwoStep;
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const amount = Number(text.replace(/[,\s₹]/g, ""));
  const valid = text.trim() !== "" && Number.isFinite(amount) && amount > 0;
  const bid = current?.bid;

  // "Use for the bid" on the Costs tab
  useEffect(() => {
    const take = (e: Event) => {
      setText(new Intl.NumberFormat("en-IN").format((e as CustomEvent<number>).detail));
      setEditing(true);
    };
    addEventListener("bid:amount", take);
    return () => removeEventListener("bid:amount", take);
  }, []);

  const post = async (path: string, body: unknown, done: string) => {
    setBusy(true);
    try {
      const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
      toast(done);
      setEditing(false);
      router.refresh();
    } catch (e) {
      toast("That did not work", { text: (e as Error).message, tone: "bad" });
    } finally {
      setBusy(false);
    }
  };
  const approve = async () => {
    const who = bid?.mode === "agent" ? "The agent will submit this amount on GeM. A submitted bid is binding." : "You will submit this amount on the portal.";
    if (await confirmDialog({ title: `Approve ${full(amount)}?`, text: who, action: `Approve ${full(amount)}` })) void post(`/api/bids/${bid!.id}/approve`, { amount }, `Approved ${full(amount)}`);
  };

  if (!bid) {
    return (
      <section className="card bid" id="bid">
        <div className="card-head"><div><h2>Who submits this bid?</h2><p>Either way, you set the price and nothing goes out without your approval.</p></div></div>
        <div className="bid-modes">
          <button type="button" disabled={busy || viewer || !gem} onClick={() => post(`/api/tenders/${encodeURIComponent(tenderId)}/bid`, { mode: "agent" }, "The agent will submit it")}>
            <Icon name="sparkle" size={18} /><b>The agent bids</b><span>{gem ? "It fills in and submits your price on GeM, in a Chrome window you signed in to." : "Only for GeM bids for now."}</span>
          </button>
          <button type="button" disabled={busy || viewer} onClick={() => post(`/api/tenders/${encodeURIComponent(tenderId)}/bid`, { mode: "self" }, "You will submit it")}>
            <Icon name="user" size={18} /><b>I will bid myself</b><span>Record the price here, then submit it on the portal.</span>
          </button>
        </div>
      </section>
    );
  }

  const st = BID_STATUS[bid.status];
  const pricingOpen = !viewer && (bid.status === "price" || (editing && ["approved", "needs_person"].includes(bid.status)));
  const changed = bid.status === "approved" && bid.tender_version !== version;
  const open = bid.status === "approved" || bid.status === "needs_person";
  return (
    <section className="card bid" id="bid">
      <div className="card-head">
        <div><h2>{bid.mode === "agent" ? "The agent submits this bid" : "You submit this bid"}</h2><p>{pricingOpen ? "Pick a price or type your own." : `Approved by ${bid.approved_by}, ${since(bid.approved_at)}`}</p></div>
        <span className={`pill ${changed ? "warn" : st.pill}`}>{changed ? "Approve again" : st.text}</span>
      </div>
      <div className="card-body">
        {changed && <div className="notice warn"><Icon name="alert" /><span>The tender changed after you approved this price. Check what changed, then approve it again.</span></div>}
        {bid.status === "needs_person" && bid.note && <div className="notice warn"><Icon name="alert" /><span>{bid.note}</span></div>}
        {pricingOpen ? (
          <>
            {pricing.options.length > 0 && (
              <div className="bid-prices" role="group" aria-label="Price options">
                {pricing.options.map((o) => (
                  <button key={o.id} type="button" aria-pressed={amount === o.amount} onClick={() => setText(new Intl.NumberFormat("en-IN").format(o.amount))}>
                    <span>{o.label}</span><b>{inr(o.amount)}</b><small>{o.note}</small>
                  </button>
                ))}
              </div>
            )}
            <p className="small muted bid-basis">
              {pricing.options.length
                ? `From your product prices for ${pricing.lines.map((l) => `${new Intl.NumberFormat("en-IN").format(l.quantity)} × ${l.product}`).slice(0, 3).join(", ")}${pricing.lines.length > 3 ? ` and ${pricing.lines.length - 3} more` : ""}. GST, freight and installation are not included.`
                : `No price options: ${pricing.unpriced.length ? `${pricing.unpriced.slice(0, 2).join(", ").slice(0, 140)} has no match in your products or no quantity` : "the quantity is not known"}. Type your own amount.`}
              {pricing.estimate ? ` The buyer estimates ${inr(pricing.estimate)}.` : ""}
            </p>
            <form className="bid-amount" onSubmit={(e) => { e.preventDefault(); if (valid) void approve(); }}>
              <label htmlFor="amount">Total bid amount, as the portal asks for it</label>
              <div>
                <span className="bid-field"><span aria-hidden="true">₹</span><input id="amount" inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} placeholder="0" /></span>
                <button className="btn primary" type="submit" disabled={!valid || busy || !admin}>{valid ? `Approve ${full(amount)}` : "Approve"}</button>
                {editing && <button className="btn ghost" type="button" onClick={() => setEditing(false)}>Keep the old price</button>}
              </div>
              {mayApprove && needsTwoStep && <p className="small muted">A price is binding once approved, so this needs two-step sign-in. <Link className="link" href="/settings/signin">Set it up</Link>, it takes a minute.</p>}
              {!mayApprove && <p className="small muted">Only an admin can approve a price. Work it out here and ask one.</p>}
              {valid && pricing.options.length > 0 && (amount < pricing.options[0].amount * 0.7 || amount > pricing.options.at(-1)!.amount * 2) && <p className="small st-bad">This is far outside your usual price range. Check the zeros.</p>}
            </form>
          </>
        ) : (
          <div className="bid-now">
            <b className="bid-total">{bid.amount ? full(bid.amount) : "No price yet"}</b>
            {bid.status === "approved" && !changed && <p className="small muted">{bid.mode === "agent" ? <>Waiting for the helper. On your computer, run <code>npm run bid</code> and sign in to GeM.</> : "Submit it on the portal, then mark it here."}</p>}
          </div>
        )}
        {!viewer && (
          <div className="bid-actions">
            {open && !editing && <button className="btn" type="button" disabled={busy} onClick={() => { setText(bid.amount ? new Intl.NumberFormat("en-IN").format(bid.amount) : ""); setEditing(true); }}>{changed || bid.status === "needs_person" ? "Approve again" : "Change the price"}</button>}
            {open && !changed && <button className="btn" type="button" disabled={busy} onClick={async () => (await confirmDialog({ title: "Did the portal confirm this bid?", text: "Mark it only when GeM or the portal shows it as submitted.", action: "Yes, it is submitted" })) && post(`/api/bids/${bid.id}/submitted`, {}, "Marked as submitted")}><Icon name="check" size={14} />I submitted it</button>}
            {(open || bid.status === "price") && <button className="btn ghost" type="button" disabled={busy} onClick={async () => (await confirmDialog({ title: "Withdraw this bid?", text: "Nothing will be submitted. You can start a new bid for this tender later.", action: "Withdraw", danger: true })) && post(`/api/bids/${bid.id}/withdraw`, {}, "Bid withdrawn")}>Withdraw</button>}
          </div>
        )}
        {log && <ol className="bid-log">{current.events.map((e, i) => <li key={i}><span>{e.message}</span><small>{e.by}, {since(e.at)}</small></li>)}</ol>}
      </div>
    </section>
  );
}
