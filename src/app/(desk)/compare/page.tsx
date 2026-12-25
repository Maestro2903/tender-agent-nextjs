import Link from "next/link";
import { redirect } from "next/navigation";
import { Page } from "@/components/Page";
import { BackLink } from "@/components/BackLink";
import { Icon } from "@/components/Icon";
import { ScoreRing } from "@/components/ScoreRing";
import type { Tender } from "@/agent/types";
import { deadline, DECISION_LABEL, GATE_LABEL, hasScore, inr, int, PORTAL_NAME, tidyTitle } from "@/lib/format";
import type { CompareView } from "@/lib/views";
import { load } from "@/web/backend";
import { css, query, type PageProps } from "@/web/page";
import { BACK, FORWARD } from "@/lib/motion";

const rows: [string, (t: Tender) => string][] = [
  ["Buyer", (t) => t.listing.buyerOffice || t.listing.buyerOrg || "–"],
  ["Portal", (t) => PORTAL_NAME[t.listing.portal] ?? t.listing.portal],
  ["Closes", (t) => { const d = deadline(t.fields.bidEndAt ?? t.listing.bidEndAt); return d ? `${d.date} (${d.text})` : "Not stated"; }],
  ["Estimated value", (t) => inr(t.fields.estimatedValueInr) || "Not stated"],
  ["EMD", (t) => (t.fields.emdAmountInr !== null ? inr(t.fields.emdAmountInr) || "Nil" : "Not stated")],
  ["Minimum turnover", (t) => inr(t.fields.minTurnoverInr) || "Not stated"],
  ["Past experience", (t) => (t.fields.pastExperienceYears !== null ? `${t.fields.pastExperienceYears} years` : "Not stated")],
  ["Total quantity", (t) => int(t.fields.totalQuantity ?? t.listing.quantity) || "Not stated"],
  ["Delivery", (t) => [t.fields.deliveryLocation, t.fields.deliveryDays ? `${t.fields.deliveryDays} days` : ""].filter(Boolean).join(", ") || "Not stated"],
];
const tone = (st: string) => (st === "pass" || st === "pass_exempt" ? "ok" : st === "fail" ? "bad" : "warn");

export default async function Route(props: PageProps) {
  const sp = await query(props);
  const { a: x, b: y } = await load<CompareView>(`/compare?${sp}`);
  if (!x || !y) redirect(x ? `/tenders/${encodeURIComponent(x.tenderId)}` : "/");
  const gateIds = [...new Set([...(x.scorecard?.gates ?? []), ...(y.scorecard?.gates ?? [])].map((g) => g.gateId))];
  const gate = (t: Tender, id: string) => t.scorecard?.gates.find((g) => g.gateId === id);
  return (
    <Page title="Compare tenders">
      <div className="crumbrow"><BackLink href={`/tenders/${encodeURIComponent(x.tenderId)}`} label="the tender" /><nav className="crumbs" aria-label="Breadcrumb"><Link transitionTypes={BACK} href="/">Tenders</Link><Icon name="chevronRight" size={13} /><span>Compare</span></nav></div>
      <div className="head">
        <div><h1>Compare two tenders</h1></div>
        <div className="actions">
          <Link className="btn primary" href={`/ask?t=${encodeURIComponent(x.tenderId)}&t=${encodeURIComponent(y.tenderId)}&q=${encodeURIComponent("Compare these tenders: scope, eligibility, EMD, deadlines and which suits us better")}`}><Icon name="message" size={15} />Ask the agent to compare</Link>
        </div>
      </div>
      <div className="card table-card">
        <div className="table-wrap" style={css("margin-top:0;border-top:0")}>
          <table className="versus">
            <colgroup><col style={css("width:180px")} /><col /><col /></colgroup>
            <thead>
              <tr>
                <th></th>
                {[x, y].map((t, ki) => (
                  <th key={ki} style={css("white-space:normal;background:var(--surface);padding-top:18px;padding-bottom:14px")}>
                    <div style={css("display:flex;gap:12px;align-items:center")}>
                      <ScoreRing score={hasScore(t.scorecard) ? t.scorecard!.score : null} size={44} />
                      <div>
                        <Link transitionTypes={FORWARD} href={`/tenders/${encodeURIComponent(t.tenderId)}`} style={css("color:var(--ink);font-size:14px;font-weight:600")}>{tidyTitle(t.listing.title).slice(0, 110)}</Link>
                        <div className="tiny faint mono" style={css("margin-top:2px")}>{t.listing.refNo}{t.scorecard ? `, ${DECISION_LABEL[t.scorecard.decision]}` : ""}</div>
                      </div>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, fn], ki) => <tr key={ki}><td className="muted">{label}</td>{[x, y].map((t, ki) => <td key={ki} style={css("font-weight:500")}>{fn(t)}</td>)}</tr>)}
              {gateIds.map((id, ki) => {
                const gx = gate(x, id);
                const gy = gate(y, id);
                return (
                  <tr key={ki}>
                    <td className="muted">{gx?.label ?? gy?.label ?? id}</td>
                    {[gx, gy].map((g, ki) => <td key={ki}>{g ? <><span className={`pill ${tone(g.status)}`}>{GATE_LABEL[g.status].text}</span><div className="tiny faint" style={css("margin-top:4px")}>{g.required}</div></> : <span className="faint">–</span>}</td>)}
                  </tr>
                );
              })}
              <tr><td className="muted">Why</td>{[x, y].map((t, ki) => <td key={ki} className="small">{t.scorecard?.reasons.slice(0, 2).map((r, i) => <div key={i}>{r}</div>)}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </div>
    </Page>
  );
}
