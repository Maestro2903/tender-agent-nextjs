import Link from "next/link";
import { App } from "../../../components/App";
import { Behaviour } from "../../../components/Behaviour";
import { Icon } from "../../../components/Icon";
import { RunStatus } from "../../../components/RunStatus";
import { duration, fmtIst, int, modelLabel, PORTAL_NAME, PORTAL_STATUS, usd } from "../../../lib/format";
import type { RunView } from "../../../lib/views";
import { load } from "../../../web/backend";
import { css, query, type PageProps } from "../../../web/page";

const time = (iso: string) => fmtIst(iso).split(", ")[1]?.replace(" IST", "") ?? "";
const portalPill = (tone: string) => ({ ok: "ok", quiet: "", bad: "bad", severe: "hot", warn: "warn" })[tone] ?? "";

export default async function Page(props: PageProps<{ id: string }>) {
  const { id } = await props.params;
  const { shell, run, events } = await load<RunView>(`/runs/${encodeURIComponent(id)}`);
  const maxSeen = Math.max(1, ...run.portals.map((p) => p.seen));
  const tenderParam = (await query(props)).get("tender");
  const running = run.status === "running";
  const pctDone = run.progress.total ? Math.round((run.progress.done / run.progress.total) * 100) : 4;
  const costs = run.costByModel ?? [];
  const calls = costs.reduce((n, m) => n + m.calls, 0);
  const maxCost = Math.max(...costs.map((m) => m.usd), 0.0001);
  return (
    <App shell={shell} title={`Run ${fmtIst(run.startedAt)}`} nav="runs">
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/runs">Runs</Link><Icon name="chevronRight" size={13} /><span>{fmtIst(run.startedAt)}</span></nav>
      <div className="head">
        <div>
          <h1>Run of {fmtIst(run.startedAt, { time: false })}</h1>
          <p>
            <RunStatus status={run.status} /><span className="dotsep" aria-hidden="true"></span>
            {run.trigger === "schedule" ? "Scheduled" : "Started by hand"} at {time(run.startedAt)} IST{run.finishedAt ? `, took ${duration(run.startedAt, run.finishedAt)}` : ""}. Model cost {usd(run.costUsd)}.
          </p>
        </div>
        {running && (
          <div className="actions">
            <form method="post" action="/api/run/cancel" data-confirm="Stop this run after the step it is on? Finished tenders keep their results.">
              <button className="btn danger" type="submit"><Icon name="stop" size={14} />Stop run</button>
            </form>
          </div>
        )}
      </div>

      {running && (
        <div className="card card-body" style={css("margin-bottom:16px")} id="live">
          <div style={css("display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px")}>
            <span style={css("display:flex;align-items:center;gap:10px")}><span className="livedot running" /><b data-stage style={css("font-weight:500")}>{run.progress.total ? `${run.stage === "scoring" ? "Scoring listings" : "Reading tenders"}: ${run.progress.done} of ${run.progress.total}` : run.stage === "collecting" ? "Searching the portals" : "Starting"}</b></span>
            <span className="faint small">Updates by itself</span>
          </div>
          <div className="progress"><i data-bar style={css(`width:${pctDone}%`)} /></div>
        </div>
      )}
      {!running && tenderParam && <div className="notice ok"><Icon name="check" /><span>Done. <Link className="link" href={`/tenders/${encodeURIComponent(tenderParam)}`}>Open the tender</Link></span></div>}
      {run.alerts.length > 0 && (
        <div className="notice bad">
          <Icon name="alert" />
          <div>
            <b>Needs a person</b>
            <ul style={css("margin:4px 0 0;padding-left:18px")}>{run.alerts.map((a, ki) => <li key={ki}>{a}</li>)}</ul>
          </div>
        </div>
      )}

      <div className="stats" style={css("grid-template-columns:repeat(4,minmax(0,1fr))")}>
        <div className="card stat"><div className="label"><Icon name="inbox" />New or changed</div><div className="value">{run.tendersNew + run.tendersUpdated}</div><div className="sub">{run.tendersNew} new, {run.tendersUpdated} updated</div></div>
        <div className="card stat"><div className="label"><Icon name="layers" />Processed</div><div className="value">{run.processed}</div><div className="sub">{run.progress.total ? `of ${run.progress.total} planned` : "tenders read and scored"}</div></div>
        <div className="card stat"><div className="label"><Icon name="star" />Shortlisted</div><div className="value">{run.shortlisted}</div><div className="sub">{run.review} to review, {run.escalated} write-ups</div></div>
        <div className="card stat"><div className="label"><Icon name="rupee" />Model cost</div><div className="value" data-cost>{usd(run.costUsd)}</div><div className="sub">{costs.length ? `${int(calls)} call${calls === 1 ? "" : "s"} across ${costs.length} model${costs.length === 1 ? "" : "s"}` : "across all model calls"}</div></div>
      </div>

      {run.portals.length > 0 && (
        <section className="card table-card" style={css("margin-bottom:16px")}>
          <div className="card-head"><div><h2>Portals</h2><p>Seen on the portal, then new or changed, then documents saved</p></div></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Portal</th><th>Status</th><th>Seen</th><th className="num">New or changed</th><th className="num">Documents saved</th></tr></thead>
              <tbody>
                {run.portals.map((p, ki) => (
                  <tr key={ki}>
                    <td style={css("font-weight:500")}>{PORTAL_NAME[p.portal] ?? p.portal}</td>
                    <td>
                      <span className={`pill ${portalPill(PORTAL_STATUS[p.status].tone)}`}>{PORTAL_STATUS[p.status].text}</span>
                      {p.message && <div className="tiny faint" style={css("max-width:360px;margin-top:4px")}>{p.message}</div>}
                    </td>
                    <td><div className="fbar"><span style={css(`width:${Math.max(2, Math.round((p.seen / maxSeen) * 100))}%`)} /><b>{p.seen}</b></div></td>
                    <td className="num mono">{p.candidates}</td>
                    <td className="num mono">{p.downloaded}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {costs.length > 0 && (
      <section className="card table-card" style={css("margin-bottom:16px")}>
        <div className="card-head"><div><h2>Model cost</h2><p>What each model was paid for this run, most expensive first</p></div><b className="mono costtotal">{usd(run.costUsd)}</b></div>
        <div className="table-wrap">
            <table className="costtable">
              <thead><tr><th>Model</th><th className="num">Calls</th><th className="num">Tokens in</th><th className="num" title="Input tokens served from the prompt cache, billed at a tenth">From cache</th><th className="num">Tokens out</th><th>Share</th><th className="num">Cost</th></tr></thead>
              <tbody>
                {costs.map((m, ki) => (
                  <tr key={ki}>
                    <td><b style={css("font-weight:500")}>{modelLabel(m.model)}</b><div className="tiny faint mono">{m.model}</div></td>
                    <td className="num mono">{int(m.calls)}</td>
                    <td className="num mono">{int(m.inputTokens)}</td>
                    <td className="num mono">{m.cachedTokens ? `${int(m.cachedTokens)} (${Math.round((m.cachedTokens / Math.max(1, m.inputTokens)) * 100)}%)` : "–"}</td>
                    <td className="num mono">{int(m.outputTokens)}</td>
                    <td><div className="fbar"><span style={css(`width:${Math.max(2, Math.round((m.usd / maxCost) * 100))}%`)} /><b>{run.costUsd > 0 ? `${Math.round((m.usd / run.costUsd) * 100)}%` : "–"}</b></div></td>
                    <td className="num mono">{m.usd === 0 ? <span className="pill ok">free</span> : usd(m.usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
      </section>
      )}

      <section className="card">
        <div className="card-head"><div><h2>What the agent did</h2><p>{events.length} steps, newest at the bottom</p></div></div>
        <ul className="log" data-log data-after={events.at(-1)?.n ?? 0} data-run={run.runId} data-running={running ? "1" : ""}>
          {events.map((e, ki) => (
            <li key={ki}>
              <span className="time">{time(e.ts)}</span>
              <span className={`lvl lvl-${e.level}`} />
              <span className="stage">{e.stage}</span>
              <span>{e.tenderId && <Link href={`/tenders/${encodeURIComponent(e.tenderId)}`} className="mono" style={css("margin-right:6px")}>{e.tenderId}</Link>}{e.message}</span>
            </li>
          ))}
        </ul>
      </section>

        {running && <Behaviour name="runLog" />}
    </App>
  );
}
