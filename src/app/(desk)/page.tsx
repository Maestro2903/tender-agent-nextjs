import Form from "next/form";
import Link from "next/link";
import { ViewTransition } from "react";
import { Page } from "@/components/Page";
import { BoardSelect } from "@/components/BoardSelect";
import { GateBar } from "@/components/GateBar";
import { Icon } from "@/components/Icon";
import { Pager } from "@/components/Pager";
import { ScoreRing } from "@/components/ScoreRing";
import { Remember } from "@/components/PageBehaviour";
import { cookies } from "next/headers";
import { deadline, DECISION_LABEL, gateSummary, hasScore, HUMAN_LABEL, inr, PORTAL_NAME, since, tidyTitle } from "@/lib/format";
import { LANES, PAGE_SIZE, PAGE_SIZES, pageSize } from "@/lib/lanes";
import type { BoardView } from "@/lib/views";
import { load } from "@/web/backend";
import { css, query, type PageProps } from "@/web/page";
import { FORWARD } from "@/lib/motion";

const toneToPill: Record<string, string> = { ok: "", warn: "warn", severe: "hot", bad: "bad", quiet: "" };

export default async function Route(props: PageProps) {
  const sp = await query(props);
  const v = await load<BoardView>(`/board?${sp}`);
  const { lane, counts, portals, items, matching, last, lastSearch, page, urgent, viewer } = v;
  const q = sp.get("q") ?? "";
  const portal = sp.get("portal") ?? "";
  const sortParam = sp.get("sort");
  const sort = sortParam === "deadline" || sortParam === "newest" ? sortParam : "score";
  const size = pageSize(sp.get("size"));
  // Comfortable rows (title, facts, reason) or compact single-line rows; the choice is remembered.
  const asked = sp.get("density");
  const density = (asked ?? (await cookies()).get("td_density")?.value) === "compact" ? "compact" : "comfortable";
  const total = counts.all ?? 0;
  const laneMeta = LANES.find((l) => l.id === lane)!;
  const portalsOk = lastSearch ? lastSearch.portals.filter((p) => p.status === "ok" || p.status === "empty").length : 0;
  const portalsOn = lastSearch ? lastSearch.portals.filter((p) => p.status !== "skipped").length : 0;
  const nextDl = deadline(v.closing.next);

  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ lane, ...(q ? { q } : {}), ...(portal ? { portal } : {}), ...(sort !== "score" ? { sort } : {}), ...(size !== PAGE_SIZE ? { size: String(size) } : {}), ...(page > 1 ? { page: String(page) } : {}), ...patch });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return `/?${p}`;
  };
  return (
    <Page title="Tenders" reloadOnRunEnd fill>
      {asked && <Remember name="td_density" value={density} />}
      <div className="head">
        <div>
          <h1>Tenders</h1>
          <p>{total ? `${total} open tender${total === 1 ? "" : "s"}. Nothing is bid on until someone decides.` : "Nothing collected yet. The agent searches the portals every morning."}</p>
        </div>
        <div className="actions">
          <Link transitionTypes={FORWARD} className="btn" href="/add"><Icon name="plus" size={15} />Add a tender</Link>
        </div>
      </div>

      <section className="statstrip" aria-label="Today">
        <Link className="stat" href="/?lane=all&sort=deadline">
          <span className="label">Closing this week</span>
          <span className={`value${urgent ? " hot" : ""}`}>{v.closing.n}</span>
          <span className="sub">{urgent ? `${urgent} within 72 hours` : nextDl ? `Next one ${nextDl.text}` : "None in the next 7 days"}</span>
        </Link>
        <Link className="stat" href="/?lane=shortlist">
          <span className="label">Shortlisted</span>
          <span className="value">{counts.shortlist ?? 0}</span>
          <span className="sub">{counts.review ?? 0} more to review</span>
        </Link>
        <Link className="stat" href="/?lane=review">
          <span className="label">Waiting for a decision</span>
          <span className="value">{v.waiting.n}</span>
          <span className="sub">{v.waiting.unopened ? `${v.waiting.unopened} not opened yet` : "All opened"}{v.decidedBid ? `, ${v.decidedBid} marked Bid` : ""}</span>
        </Link>
        <Link className="stat" href={lastSearch ? `/runs/${lastSearch.runId}` : "/runs"}>
          <span className="label">Portals</span>
          <span className="value">{lastSearch ? <>{portalsOk}<small>of {portalsOn} working</small></> : "–"}</span>
          <span className="sub">{last ? `Last run ${since(last.finishedAt ?? last.startedAt)}${last.alerts.length ? `, ${last.alerts.length} alert${last.alerts.length === 1 ? "" : "s"}` : ""}` : "No run yet"}</span>
        </Link>
      </section>

      <div className="boardbar">
      <nav className="tabs" aria-label="Lanes">
        {
          LANES.map((l, ki) => (
            <Link key={ki} href={href({ lane: l.id, page: "" })} aria-current={l.id === lane ? "page" : undefined} title={l.note}>
              {l.label}
              <span className={`count${l.id === "expiring" && (counts.expiring ?? 0) > 0 ? " hot" : ""}`}>{counts[l.id] ?? 0}</span>
            </Link>
          ))
        }
      </nav>

      <Form key={`${lane}|${q}|${portal}|${sort}`} className="toolbar" action="/" data-autosubmit>
        <input type="hidden" name="lane" value={lane} />
        {size !== PAGE_SIZE && <input type="hidden" name="size" value={size} />}
        <label className="inputicon">
          <span className="visually-hidden">Search</span>
          <Icon name="search" size={15} />
          <input id="q" type="search" name="q" defaultValue={q} placeholder="Search title, buyer, ref no, place" autoComplete="off" />
        </label>
        <label className="visually-hidden" htmlFor="portal">Portal</label>
        <select defaultValue={portal} id="portal" name="portal">
          <option value="">All portals</option>
          {portals.map((p, ki) => <option key={ki} value={p}>{PORTAL_NAME[p] ?? p}</option>)}
        </select>
        <label className="visually-hidden" htmlFor="sort">Sort</label>
        <select defaultValue={sort} id="sort" name="sort">
          <option value="score">Highest score</option>
          <option value="deadline">Closing soonest</option>
          <option value="newest">Newest</option>
        </select>
        <a className="btn exportbtn" href={`/api/export/tenders?${new URLSearchParams({ lane, q, portal, sort })}`}><Icon name="download" size={14} />Export</a>
        </Form>
      </div>
      {!viewer && <BoardSelect key={`${lane}${page}${q}${portal}`} decided={lane === "decided"} />}

      {/* another lane, filter or page: the frame stays and only the list changes */}
      <ViewTransition key={`${lane}|${q}|${portal}|${sort}|${page}`} name="tender-list" default="none" share="swap">
      {
        items.length === 0 ? (
          <div className="card empty dotted">
            <span className="glyph"><Icon name={total ? "search" : "inbox"} size={20} /></span>
            {total === 0 ? (
              <>
                <h2>No tenders yet</h2>
                <p>Run the agent to search GeM and the state portals, or add a tender someone sent you.</p>
                <div className="actions">
                  <form method="post" action="/api/run">
                    <button className="btn primary" type="submit"><span className="spin" aria-hidden="true" /><Icon name="play" size={14} />Run now</button>
                  </form>
                  <Link transitionTypes={FORWARD} className="btn" href="/add"><Icon name="plus" size={15} />Add a tender</Link>
                </div>
              </>
            ) : (
              <>
                <h2>Nothing in {laneMeta.label.toLowerCase()}{q ? ` for “${q}”` : ""}</h2>
                <p>{q || portal ? <Link className="link" href={`/?lane=${lane}`}>Clear the filters</Link> : <Link className="link" href="/?lane=all">See every open tender</Link>}</p>
              </>
            )}
          </div>
        ) : (
          <div className={`card tlist scrollcard ${density}`}>
            <div className="scrollbody" role="list" aria-label="Tenders">
            <div className="headwrap">
            {!viewer && <input type="checkbox" className="pickall" aria-label="Select every tender on this page" />}
            <div className="trow thead" aria-hidden="true">
              <span className="rownum">#</span>
              <span>Score</span>
              <span>Tender</span>
              <span>Closes</span>
              <span>Value</span>
              <span>Eligibility</span>
              <span />
            </div>
            </div>
            {items.map(({ tender: t, humanDecision, humanBy }, i) => {
              const s = t.scorecard;
              const dl = deadline(t.fields.bidEndAt ?? t.listing.bidEndAt);
              const gs = gateSummary(t);
              const emdGate = s?.gates.find((g) => g.gateId === "emd");
              const value = t.fields.estimatedValueInr;
              const emd = t.fields.emdAmountInr;
              const reason = t.explanation && !t.explanation.hidden && t.explanation.summary ? t.explanation.summary : s?.reasons[0];
              const place = t.fields.deliveryLocation || t.listing.location;
              const buyer = t.listing.buyerOffice || t.listing.buyerOrg;
              return (
                <div key={t.tenderId} className="rowwrap" role="listitem">{!viewer && <input type="checkbox" className="rowpick" value={t.tenderId} aria-label={`Select ${tidyTitle(t.listing.title)}`} />}
                <Link transitionTypes={FORWARD} className="trow" href={`/tenders/${encodeURIComponent(t.tenderId)}`}>
                  <span className="rownum">{(page - 1) * size + i + 1}</span>
                  <ScoreRing score={hasScore(s) ? s!.score : null} size={density === "compact" ? 26 : 38} />
                  <div className="t-main">
                    <div className="title" title={tidyTitle(t.listing.title)}>{tidyTitle(t.listing.title) || t.listing.refNo || t.tenderId}</div>
                    <div className="meta">
                      <span className="tag portal">{PORTAL_NAME[t.listing.portal] ?? t.listing.portal}</span>
                      <span className="mono ref">{t.listing.refNo || t.tenderId}</span>
                      {buyer && <span className="m-buyer" title={buyer}><Icon name="building" size={13} />{buyer}</span>}
                      {place && place !== buyer && <span className="m-place" title={place}><Icon name="pin" size={13} />{place}</span>}
                      {humanDecision && <span className={`pill ${humanDecision === "bid" ? "ok" : humanDecision === "hold" ? "warn" : ""}`}>{HUMAN_LABEL[humanDecision]}{humanBy ? `, ${humanBy}` : ""}</span>}
                      {t.status === "updated" && <span className="pill warn">Updated</span>}
                      {t.listing.isReverseAuction && <span className="tag">Reverse auction</span>}
                      {s && (lane === "all" || lane === "decided") && <span className="tag">{DECISION_LABEL[s.decision]}</span>}
                      {s?.stage === "listing" && <span className="tag" title="System 1 scored this from the portal listing; the documents are not read yet">From listing</span>}
                    </div>
                    {reason && <div className="reason">{reason}</div>}
                  </div>
                  <div className="c-close">
                    <span className="cell-label">Closes</span>
                    {dl ? (
                      <>
                        <span className={`pill ${toneToPill[dl.tone]}`}>{dl.text}</span>
                        <span className="cell-sub">{dl.date}</span>
                      </>
                    ) : (
                      <span className="faint small">Not stated</span>
                    )}
                  </div>
                  <div className={`c-money${value || emd !== null ? "" : " none"}`}>
                    <span className="cell-label">Value</span>
                    <span className="money">{value ? inr(value) : <span className="faint small">–</span>}</span>
                    <span className="cell-sub">{emdGate?.status === "pass_exempt" ? "EMD exempt" : emd !== null ? `EMD ${emd === 0 ? "nil" : inr(emd)}` : ""}</span>
                  </div>
                  <div className="c-gates">
                    <span className="cell-label">Gates</span>
                    {s?.gates.length ? <GateBar gates={s.gates} /> : <span className="faint small">Not checked</span>}
                    {s?.gates.length ? <span className={`cell-sub st-${gs.tone === "ok" ? "ok" : gs.tone === "bad" ? "bad" : "warn"}`} style={css("font-weight:500")}>{gs.text}</span> : null}
                  </div>
                  <Icon name="chevronRight" className="chev" size={16} />
                </Link></div>
              );
            })}
            </div>
            <Pager
              page={page}
              size={size}
              total={matching}
              sizes={PAGE_SIZES}
              noun="tenders"
              href={href}
              keep={{ lane, q, portal, sort: sort !== "score" ? sort : "" }}>
              <nav className="density" aria-label="Row density">
                <Link href={href({ density: "comfortable" })} aria-current={density === "comfortable" ? "true" : undefined} title="Title, facts and reason">Comfortable</Link>
                <Link href={href({ density: "compact" })} aria-current={density === "compact" ? "true" : undefined} title="One line a tender">Compact</Link>
              </nav>
            </Pager>
          </div>
        )
      }
      </ViewTransition>
      </Page>
  );
}
