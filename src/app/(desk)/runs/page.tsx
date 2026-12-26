import Link from "next/link";
import { Page } from "@/components/Page";
import { Icon } from "@/components/Icon";
import { LiveCost, LiveTotals } from "@/components/LiveCost";
import { Pager } from "@/components/Pager";
import { RunStatus } from "@/components/RunStatus";
import { duration, fmtIst, int, modelLabel, PORTAL_NAME, PORTAL_STATUS, usd } from "@/lib/format";
import type { PortalResult } from "@/agent/types";
import type { RunsView } from "@/lib/views";
import { load } from "@/web/backend";
import { css, query, type PageProps } from "@/web/page";
import { FORWARD } from "@/lib/motion";

const SIZES = [20, 50, 100] as const;
const portalPill = (tone: string) => ({ ok: "ok", quiet: "", bad: "bad", severe: "hot", warn: "warn" })[tone] ?? "";

/** The model that cost the most; hovering the cell lists them all. */
const mainModel = (m: { model: string; usd: number }[]) => {
  const paid = m.filter((x) => x.usd > 0).sort((a, b) => b.usd - a.usd);
  return paid.length ? `${modelLabel(paid[0].model)}${paid.length > 1 ? ` + ${paid.length - 1} more` : ""}` : "Free models only";
};

export default async function Route(props: PageProps) {
  const sp = await query(props);
  const size = SIZES.find((n) => n === Number(sp.get("size"))) ?? 20;
  const page = Math.max(1, Math.floor(Number(sp.get("page"))) || 1);
  const { runs, totals, check } = await load<RunsView>(`/runs?size=${size}&page=${page}`);
  const spent = runs.reduce((s, r) => s + (r.costUsd || 0), 0);
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ ...(size !== 20 ? { size: String(size) } : {}), ...(page > 1 ? { page: String(page) } : {}), ...patch });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return `/runs${p.size ? `?${p}` : ""}`;
  };
  // Spend per run, oldest on the left, for the chart above the table (the table is its data view).
  const series = runs.slice(0, 24).reverse();
  const maxCost = Math.max(0.01, ...series.map((r) => r.costUsd || 0));
  const finished = runs.filter((r) => r.status !== "running");
  const avg = finished.length ? finished.reduce((s, r) => s + (r.costUsd || 0), 0) / finished.length : 0;
  const troubled = runs.filter((r) => r.status === "failed" || r.status === "partial").length;
  return (
    <Page title="Activity" reloadOnRunEnd fill>
      <LiveTotals />
      <div className="head"><div><h1>Activity</h1><p>Every run of the agent: what it searched, what it read and what it cost.{check && ` Last daytime check ${fmtIst(check.at)}: ${check.seen} newest tenders seen, ${check.found} new or changed${check.failed.length ? `, no answer from ${check.failed.join(" and ")}` : ""}.`}</p></div></div>
      {runs.length > 0 && (
        <section className="card spendcard" aria-label="Model spend per run">
          <div className="spend-num"><span>Model spend</span><b>{usd(spent)}</b><small>{page > 1 ? "These" : "Last"} {runs.length} run{runs.length === 1 ? "" : "s"}</small></div>
          <div className="spend-num"><span>Average run</span><b>{usd(avg)}</b><small>{finished.length} finished</small></div>
          <div className="spend-num"><span>Need a look</span><b className={troubled ? "st-warn" : undefined}>{troubled}</b><small>{troubled ? "Failed, or done with problems" : "No problems"}</small></div>
          <div className="spend-chart">
            <span className="spend-max mono">{usd(maxCost)}</span>
            <div className="spend-bars" role="list">
              {series.map((r, ki) => (
                <Link key={ki}
                  role="listitem"
                  href={`/runs/${r.runId}`}
                  className={`sbar${r.status === "running" ? " live" : ""}`}
                  title={`${fmtIst(r.startedAt)}: ${usd(r.costUsd)}${r.processed ? `, ${r.processed} tender${r.processed === 1 ? "" : "s"} processed` : ""}`}
                  aria-label={`${fmtIst(r.startedAt)}, ${usd(r.costUsd)}`}>
                  <i style={css(`height:${Math.max(2, Math.round(((r.costUsd || 0) / maxCost) * 100))}%`)} />
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}
      {
        runs.length === 0 ? (
          <div className="card empty dotted">
            <span className="glyph"><Icon name="activity" size={20} /></span>
            <h2>No runs yet</h2>
            <p>The agent runs every morning at the time set in Settings. You can also start one now.</p>
            <div className="actions">
              <form method="post" action="/api/run">
                <button className="btn primary" type="submit"><span className="spin" aria-hidden="true" /><Icon name="play" size={14} />Run now</button>
              </form>
            </div>
          </div>
        ) : (
          <div className="card table-card scrollcard runtable">
            <div className="table-wrap scrollbody" style={css("margin-top:0;border-top:0")}>
              <table>
                <thead>
                  <tr>
                    <th className="num rownum-h">#</th>
                    <th>Started</th>
                    <th>Status</th>
                    <th>Portals</th>
                    <th className="num">New</th>
                    <th className="num">Processed</th>
                    <th className="num">Shortlist</th>
                    <th className="num">Review</th>
                    <th className="num">Model cost</th>
                    <th className="num">Took</th>
                    <th><span className="visually-hidden">Open the log</span></th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r, i) => (
                    <tr key={r.runId} data-href={`/runs/${r.runId}`}>
                      <td className="num rowcell"><span className="rownum">{(page - 1) * size + i + 1}</span></td>
                      <td>
                        <Link transitionTypes={FORWARD} className="link nowrap" href={`/runs/${r.runId}`} style={css("font-weight:500")}>{fmtIst(r.startedAt)}</Link>
                        <div className="tiny faint">{r.trigger === "schedule" ? "Scheduled" : r.trigger === "check" ? "Daytime check" : "By hand"}<span className="phone-only">{r.processed ? `, ${r.processed} processed` : ""}</span></div>
                      </td>
                      <td>
                        <RunStatus status={r.status} pause={r.pause} />
                        {r.status === "running" && <div className="tiny faint" style={css("margin-top:4px")}>{r.progress.total ? `${r.stage === "scoring" ? "Scoring listings" : "Reading"}: ${r.progress.done} of ${r.progress.total}` : r.stage}</div>}
                        {r.alerts.length > 0 && <div className="tiny st-bad" style={css("margin-top:4px")}>{r.alerts.length} alert{r.alerts.length === 1 ? "" : "s"}</div>}
                      </td>
                      <td>
                        <Searched portals={r.portals.filter((p) => p.status !== "skipped")} />
                      </td>
                      <td className="num mono">{r.tendersNew + r.tendersUpdated}</td>
                      <td className="num mono">{r.processed}</td>
                      <td className="num mono">{r.shortlisted}</td>
                      <td className="num mono">{r.review}</td>
                      <td className="num" title={(r.costByModel ?? []).map((m) => `${modelLabel(m.model)}: ${usd(m.usd)} (${m.calls} calls)`).join("\n")}>
                        <span className="mono" style={css("font-weight:500")}><LiveCost runId={r.runId} cost={r.costUsd} /></span>
                        {r.costByModel?.length ? <div className="costline">{mainModel(r.costByModel)}</div> : null}
                      </td>
                      <td className="num faint nowrap">{duration(r.startedAt, r.finishedAt)}</td>
                      <td className="rowgo"><Icon name="chevronRight" size={14} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} size={size} total={totals.n} sizes={SIZES} noun="runs" href={href} keep={{}} extra={`${usd(totals.usd)} on models in all`} />
          </div>
        )
      }
    </Page>
  );
}

const FEW = 4; // more sources than this are added up, and only the ones in trouble are named
function Searched({ portals }: { portals: PortalResult[] }) {
  if (!portals.length) return <div className="portalline"><span className="faint">No search</span></div>;
  const bad = portals.filter((p) => portalPill(PORTAL_STATUS[p.status].tone) === "bad" || PORTAL_STATUS[p.status].tone === "severe"), name = (p: PortalResult) => PORTAL_NAME[p.portal] ?? p.portal;
  const why = (p: PortalResult) => `${name(p)}: ${PORTAL_STATUS[p.status].text}${p.message ? `, ${p.message}` : ""}`;
  if (portals.length > FEW) {
    return (
      <div className="portalsum" title={portals.map((p) => `${name(p)}: ${p.seen}`).join("\n")}>
        <span><b>{int(portals.reduce((n, p) => n + p.seen, 0))}</b> tenders on {portals.length - bad.length} source{portals.length - bad.length === 1 ? "" : "s"}</span>
        {bad.length > 0 && <small className="st-bad" title={bad.map(why).join("\n")}>Not read: {bad.slice(0, 2).map(name).join(", ")}{bad.length > 2 ? ` and ${bad.length - 2} more` : ""}</small>}
      </div>
    );
  }
  return <div className="portalline">{portals.map((p) => <span key={p.portal} className={bad.includes(p) ? "st-bad" : undefined} title={why(p)}>{name(p)} <b>{int(p.seen)}</b></span>)}</div>;
}
