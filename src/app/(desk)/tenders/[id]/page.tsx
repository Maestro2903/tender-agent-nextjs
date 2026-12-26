import Link from "next/link";
import { Fragment } from "react";
import { Page } from "@/components/Page";
import { Behaviour } from "@/components/Behaviour";
import { Flash } from "@/components/Flash";
import { GateBar } from "@/components/GateBar";
import { BackLink } from "@/components/BackLink";
import { Icon } from "@/components/Icon";
import { Costs } from "@/components/Costs";
import { BidLink } from "@/components/BidPage";
import { OrderLink } from "@/components/OrderPage";
import { Watched } from "@/components/Watched";
import { Owner } from "@/components/Owner";
import { Papers } from "@/components/Papers";
import { ProductCard } from "@/components/ProductCard";
import { RecordNav } from "@/components/RecordNav";
import { Checklist, Notes, RemoveFile, TenderMenu } from "@/components/TenderTools";
import { Design, Terms } from "@/components/TenderBrief";
import { ActivityWatch, ScoreAgain } from "@/components/TenderActivity";
import { Tabs } from "@/components/Tabs";
import { ScoreRing } from "@/components/ScoreRing";
import { TenderPicker } from "@/components/TenderPicker";
import { BidPanel } from "@/components/BidPanel";
import { FIELD_LABELS, SECTIONS } from "@/agent/labels";
import { RUBRIC } from "@/agent/score/rubric";
import type { Claim } from "@/agent/types";
import { docsKey, isSoftNote, isVerified } from "@/agent/types";
import { claimValue, since, deadline, DECISION_LABEL, DECISION_TONE, fmtIst, gateSummary, hasScore, HUMAN_LABEL, inr, int, joinUnique, pct, PORTAL_NAME, portalLink, tidyTitle, VERIFY_LABEL, docViewUrl, DOC_LABEL, fileSize, modelLabel } from "@/lib/format";
import { LANES } from "@/lib/lanes";
import type { TenderView } from "@/lib/views";
import { load } from "@/web/backend";
import { css, query, type PageProps } from "@/web/page";
import { BACK, FORWARD } from "@/lib/motion";

type FieldKey = keyof typeof FIELD_LABELS;
const FIELD_ORDER: FieldKey[] = ["bidEndAt", "bidOpenAt", "prebidAt", "estimatedValueInr", "emdAmountInr", "emdExemptMse", "minTurnoverInr", "oemTurnoverInr", "pastExperienceYears", "mseRelaxation", "startupRelaxation", "bisIsiRequired", "oemAuthorisationRequired", "deliveryLocation", "deliveryDays", "totalQuantity", "itemsSummary"];
function showValue(k: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (k === "itemsSummary") return claimValue(k, String(v));
  if (k.endsWith("At")) return fmtIst(String(v), { year: true });
  if (k.endsWith("Inr")) return inr(Number(v));
  if (k === "pastExperienceYears") return `${v} year${Number(v) === 1 ? "" : "s"}`;
  if (k === "deliveryDays") return `${v} days`;
  if (k === "totalQuantity") return int(Number(v));
  if (k === "itemsSummary") return tidyTitle(String(v));
  return String(v);
}

/** A time as the date field wants it, in India. */
const toIstInput = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(0, 16) : "");

const decisionPill: Record<string, string> = { ok: "ok", warn: "warn", severe: "hot", bad: "bad", quiet: "", info: "info" };
const gateTone = (st: string) => (st === "pass" || st === "pass_exempt" ? "ok" : st === "fail" ? "bad" : "warn");
const gateIcon = (st: string) => (st === "pass" || st === "pass_exempt" ? "check" : st === "fail" ? "x" : "help");
const verifyIcon = (st: string) => (st === "verified" || st === "moved" ? "check" : st === "fuzzy" ? "alert" : "x");
const reasonTone = (r: string) => (/^(Strong fit|Exemptions)/.test(r) ? "ok" : /^Ineligible/.test(r) ? "bad" : /Needs a person|Not stated|could not|did not|Close call|queued|Low-confidence/.test(r) ? "warn" : "");

/** "Catalogue 9l5dpRLJjnk" says more in a narrow column than a cut-off address. */
function linkName(url: string): string {
  const parts = new URL(url, "https://gem.gov.in").pathname.split("/").filter(Boolean);
  const last = decodeURIComponent(parts.at(-1) ?? url);
  return parts.includes("showCatalogue") ? `Catalogue ${last.slice(0, 12)}` : last.slice(0, 40);
}

export default async function Route(props: PageProps<{ id: string }>) {
  const { id } = await props.params.then((p) => ({ id: decodeURIComponent(p.id) }));
  const sp = await query(props);
  const { row, tender: t, changes, decisions, others, bid, pricing, viewer, me, edits, notes, tasks, products, matched, fits, activity, office, after, needsTwoStep, can = [] } = await load<TenderView>(`/tenders/${encodeURIComponent(id)}`);
  const may = (x: string) => can.includes(x);
  const s = t.scorecard;
  const l = t.listing;
  const e = t.explanation;
  const claims = new Map(t.claims.map((c) => [c.claimId, c]));
  const dl = deadline(t.fields.bidEndAt ?? l.bidEndAt);
  const lane = row.human_decision ? "decided" : s?.decision ?? "all";
  const laneLabel = LANES.find((x) => x.id === lane)?.label ?? "All open";
  // Citations open the site's PDF viewer at the cited page.
  const citeUrl = (c: Pick<Claim, "fileId" | "page">) => docViewUrl(t.tenderId, c.fileId, c.page);
  const saved = sp.get("saved");
  const title = tidyTitle(l.title) || l.refNo || t.tenderId;
  const problems = t.errors.filter((x) => !isSoftNote(x));
  const softNote = t.errors.find((x) => isSoftNote(x));
  const explainFailed = t.errors.some((x) => x.startsWith("explain:"));
  const gs = gateSummary(t);
  const buyer = joinUnique([l.buyerOffice, l.buyerOrg]);
  const place = t.fields.deliveryLocation || l.location;
  const mainDoc = t.documents.find((d) => d.kind === "bid") ?? t.documents[0];
  const onPortal = portalLink(l);

  const fields = t.fields as unknown as Record<string, unknown>;
  const fieldRows = FIELD_ORDER.map((k) => {
    const cid = t.fields.claimIds[k];
    const claim = cid ? claims.get(cid) : t.claims.find((c) => c.field === k);
    return { k, label: FIELD_LABELS[k], value: showValue(k, fields[k]), claim };
  }).filter((r) => r.value || r.claim);
  const verifiedFields = fieldRows.filter((r) => r.claim && isVerified(r.claim)).length;

  const sentenceClaims = (ids: string[]) => ids.map((cid) => claims.get(cid)).filter((c): c is Claim => !!c);
  const dropped = t.claims.filter((c) => c.source === "system2" && !isVerified(c)).length;
  const history = [
    ...decisions.map((d) => ({ at: d.at, cls: "ok", what: <><b>{HUMAN_LABEL[d.decision]}</b> by {d.by}: {d.reason}</> })),
    ...changes.map((c) => ({ at: c.at, cls: "info", what: <>{c.summary} <span className="faint">v{c.version}</span></> })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));
  return (
    <Page title={title}>
      <ActivityWatch id={t.tenderId} first={activity} />
      <div className="crumbrow">
        <BackLink href="/" label="the list" record={{ base: "/tenders", id: t.tenderId }} />
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link transitionTypes={BACK} href="/">Tenders</Link><Icon name="chevronRight" size={13} /><Link transitionTypes={BACK} href={`/?lane=${lane}`}>{laneLabel}</Link><Icon name="chevronRight" size={13} /><span className="mono">{l.refNo || t.tenderId}</span>
      </nav>
        <RecordNav base="/tenders" id={t.tenderId} ids={[{ tender_id: t.tenderId, score: s?.score ?? null }, ...others].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).map((x) => x.tender_id)} noun="tender" />
      </div>

      <header className="rec-head">
        <div className="rec-title">
          <h1>{title}</h1>
          <div className="rec-meta">
            <span className="tag portal">{PORTAL_NAME[l.portal] ?? l.portal}</span>
            {s && <span className={`pill ${decisionPill[DECISION_TONE[s.decision]]}`}>{DECISION_LABEL[s.decision]}</span>}
            {row.human_decision && <span className="pill ok">Decided: {HUMAN_LABEL[row.human_decision]}</span>}
            {t.status === "updated" && <span className="pill warn">Updated, review again</span>}
            {l.isReverseAuction && <span className="tag">Reverse auction</span>}
            {t.version > 1 && <span className="tag">Version {t.version}</span>}
            {buyer && <span className="rec-fact"><Icon name="building" size={14} />{buyer}</span>}
            {place && <span className="rec-fact"><Icon name="pin" size={14} />{place}</span>}
            {office && <Owner tenderId={t.tenderId} owner={row.assigned_to ?? null} people={office.people} me={me} viewer={viewer} />}
          </div>
        </div>
        <div className="rec-actions">
          {may("assistant.edit") && <Link className="btn" href={`/ask?t=${encodeURIComponent(id)}`}><Icon name="message" size={14} />Ask</Link>}
          {others.length > 0 && <TenderPicker label="Compare" icon="compare" className="btn" options={others} href={`/compare?a=${encodeURIComponent(id)}&b=`} />}
          {mainDoc && <Link transitionTypes={FORWARD} className="btn" href={docViewUrl(t.tenderId, mainDoc.fileId)} title="Read the bid document here, beside what the agent took from it"><Icon name="file" size={14} />Open PDF</Link>}
          {onPortal && <a className="btn" href={onPortal.href} target="_blank" rel="noopener" data-copy={onPortal.copy} data-copy-note={onPortal.note} title={`Opens ${onPortal.name} and copies ${onPortal.copy} to search there`}><Icon name="external" size={14} />Open on {onPortal.name}</a>}
            {may("decide") && <details className="pop" open={saved === "error" ? true : undefined}>
              <summary className="btn primary"><Icon name="check" size={15} />{row.human_decision ? "Change decision" : "Decide"}</summary>
              <div className="pop-body">
                <form className="decide" method="post" action={`/api/tenders/${encodeURIComponent(id)}/decide`}>
                  <div>
                    <h2>Your decision</h2>
                    <p className="small faint" style={css("margin-top:2px")}>Only people decide. Choosing Bid submits nothing: next you choose who bids and approve the price.</p>
                  </div>
                  <div className="choices" role="radiogroup" aria-label="Decision">
                    <label><input type="radio" name="decision" value="bid" required defaultChecked={row.human_decision === "bid"} />Bid</label>
                    <label><input type="radio" name="decision" value="no_bid" defaultChecked={row.human_decision === "no_bid"} />No bid</label>
                    <label><input type="radio" name="decision" value="hold" defaultChecked={row.human_decision === "hold"} />Hold</label>
                  </div>
                  <div className="field">
                    <label htmlFor="reason">Reason</label>
                    <textarea id="reason" name="reason" rows={3} required placeholder="What decided it, for the team and for next time" defaultValue={row.human_reason ?? ""} />
                  </div>
                  <button className="btn primary" type="submit"><span className="spin" aria-hidden="true"></span>Save decision</button>
                </form>
              </div>
            </details>}
          <TenderMenu tender={{ ...t, claims: [], brief: null, chunksRead: [] }} edits={edits} decided={!!row.human_decision} viewer={viewer} />
        </div>
      </header>

      <section className="factstrip" aria-label="Key facts">
        <div className="fact-score">
          <ScoreRing score={hasScore(s) ? s!.score : null} size={48} stroke={4} />
          <div><span>Score</span><b>{!s ? "Not scored yet" : !hasScore(s) ? "No answer yet" : s.scoreMin !== s.scoreMax ? `${s.scoreMin}–${s.scoreMax} of 100` : "Out of 100"}</b></div>
        </div>
        <div><span>Closes</span><b className={dl && (dl.tone === "bad" || dl.tone === "severe") ? "st-bad" : undefined}>{dl ? dl.text : "Not found"}</b>{dl && <small>{dl.day}, {!t.fields.bidEndAt && l.bidEndAt?.includes("T23:59:00") ? "hour not given, check the site" : dl.date.split(", ")[1]}</small>}</div>
        <div><span>Estimated value</span><b>{inr(t.fields.estimatedValueInr) || "Not stated"}</b></div>
        <div><span>EMD</span><b>{t.fields.emdAmountInr !== null ? inr(t.fields.emdAmountInr) || "Nil" : "Not stated"}</b></div>
        <div><span>Quantity</span><b>{int(t.fields.totalQuantity ?? l.quantity) || "Not stated"}</b></div>
        <div><span>Eligibility</span>{s?.gates.length ? <><GateBar gates={s.gates} /><small>{gs.text}</small></> : <b>Not checked</b>}</div>
      </section>

      {row.deleted_at && <div className="notice warn"><Icon name="trash" /><span>This tender is deleted. <Link className="link" href="/trash">Restore it from Trash</Link>.</span></div>}
      {saved === "1" && <Flash title="Decision saved" text={row.human_decision === "bid" ? "You will get a reminder before the bid closes." : undefined} />}
      {row.human_decision && <div className="notice"><Icon name="user" /><span><b>{HUMAN_LABEL[row.human_decision]}</b>, decided by {row.human_by} on {fmtIst(row.human_at)}. {row.human_reason}</span></div>}
      {t.status === "updated" && <div className="notice warn"><Icon name="alert" /><span>This tender changed after it was first scored: {changes[0]?.summary ?? "new version"}. Check the reasons again.</span></div>}
      {problems.length > 0 && <div className="notice bad"><Icon name="alert" /><span>{problems.join("; ")}</span></div>}

      {bid && (bid.bid.status === "submitted" || (l.bidEndAt && dl?.text === "closed")) ? <BidLink tenderId={t.tenderId} bid={bid.bid} version={row.version} ends={row.bid_end_at} />
        : pricing && dl?.text !== "closed" && <BidPanel key={bid?.bid.updated_at ?? "new"} tenderId={t.tenderId} version={row.version} gem={/^GEM\//.test(l.refNo)} viewer={!may("bids.edit")} admin={may("approve")} needsTwoStep={needsTwoStep} pricing={pricing} current={bid} />}

      {after && row.human_decision && row.human_decision !== "no_bid" && !row.deleted_at && dl && dl.text !== "closed" && <Watched tenderId={t.tenderId} portal={PORTAL_NAME[l.portal] ?? "The portal"} open={onPortal} closes={toIstInput(t.fields.bidEndAt ?? l.bidEndAt)} after={after} mayEdit={may("tenders.edit")} />}
      {after && (bid?.bid.status === "submitted" || after.order || after.deposits.length > 0) && <OrderLink tenderId={t.tenderId} won={bid?.bid.outcome === "won"} after={after} />}

      <div className="detail">
        <div className="rec-main">
          <Tabs
            label="Tender"
            tabs={[
              { id: "overview", label: "Overview", body: <><section className="card">
            <div className="card-head">
              <div>
                <h2>Why</h2>
                <p>{e && !e.hidden ? `${pct(e.verifiedRatio)} of the write-up is verified against the PDF` : "The decision, computed in code from the gates and System 1"}</p>
              </div>
            </div>
            <div className="card-body">
              {
                s ? (
                  <ul className="why-list">
                    {s.reasons.map((r, ki) => {
                      const tone = reasonTone(r);
                      return (
                        <li key={ki}>
                          <span className={`bullet ${tone}`}><Icon name={tone === "ok" ? "check" : tone === "bad" ? "x" : tone === "warn" ? "alert" : "chevronRight"} size={13} /></span>
                          <span>{r}</span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="muted">Not scored yet. It is scored in the next run.</p>
                )
              }
              {
                e && !e.hidden && (
                  <div className="writeup">
                    {SECTIONS.map((h) => {
                      const list = sentenceClaims(e.sections.find((x) => x.heading === h)?.claimIds ?? []);
                      return list.length ? (
    <Fragment key={h}>
                          <h3>{h}</h3>
                          {list.map((c, ki) => (
                            <p key={ki}>
                              {c.text}
                              <Link className="cite" href={citeUrl(c)} title={`“${c.quote}”`}>p.{c.page} {c.fileId}</Link>
                            </p>
                          ))}
                        </Fragment>
    ) : null;
                    })}
                    {dropped > 0 && <p className="tiny faint" style={css("margin-top:12px")}>{dropped} sentence{dropped === 1 ? " was" : "s were"} dropped because the quote was not found in the PDF.</p>}
                  </div>
                )
              }
              {e?.hidden && <div className="notice warn" style={css("margin:16px 0 0")}><Icon name="alert" /><span>The write-up is hidden: only {pct(e.verifiedRatio)} of its sentences could be checked against the PDF. Fields and gates are still checked one by one.</span></div>}
              {!e && s?.escalate && !explainFailed && <p className="small faint" style={css("margin-top:14px")}>The System 2 write-up is queued for the next run.</p>}
              {!e && explainFailed && <p className="small faint" style={css("margin-top:14px")}>The System 2 write-up could not be written. Use “Score again” once a model is available.</p>}
            </div>
          </section><section className="card">
            <div className="card-head">
              <div>
                <h2>Eligibility</h2>
                <p>Numbers and dates compared in code against our company profile, never by a model</p>
              </div>
            </div>
            {
              s?.gates.length ? (
                <div style={css("margin-top:14px")}>
                  <div className="gate thead" style={css("margin-top:0")}><span /><span>Gate</span><span>Tender asks</span><span>We have</span></div>
                  {s.gates.map((g, ki) => (
                    <div key={ki} className="gate">
                      <span className={`gicon ${gateTone(g.status)}`}><Icon name={gateIcon(g.status)} size={13} /></span>
                      <span>
                        <span className="glabel">{g.label}</span>
                        {g.claimIds.map((cid) => claims.get(cid)).filter((c) => !!c && c.source !== "person").slice(0, 1).map((c, ki) => <Link key={ki} className="cite" href={citeUrl(c!)}>p.{c!.page}</Link>)}
                      </span>
                      <span>{g.required}</span>
                      <span className="muted gours" title={g.ours.length > 120 ? g.ours : undefined}>{g.ours}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="card-body"><p className="muted">Not checked yet.</p></div>
              )
            }
          </section></> },
              { id: "design", label: "Design", count: t.brief?.items.length, body: <Design tenderId={t.tenderId} brief={t.brief ?? null} problem={t.briefProblem} activity={activity} documents={t.documents.length} stale={!!t.brief && !!t.briefKey && t.briefKey !== docsKey(t)} fits={fits} viewer={!may("read")} /> },
              { id: "terms", label: "Terms", count: t.brief?.terms.length, body: <Terms tenderId={t.tenderId} brief={t.brief ?? null} problem={t.briefProblem} activity={activity} documents={t.documents.length} stale={!!t.brief && !!t.briefKey && t.briefKey !== docsKey(t)} viewer={!may("read")} /> },
              { id: "details", label: "Details", count: fieldRows.length + t.fields.boq.length, body: <section className="card table-card">
            <div className="card-head">
              <div>
                <h2>Read from the documents</h2>
                <p>{fieldRows.length ? `${verifiedFields} of ${fieldRows.length} verified word for word in the documents` : "Pulled from the documents, each with its quote"}</p>
              </div>
            </div>
            {softNote && <div className="notice warn" style={css("margin:14px 20px 0")}><Icon name="alert" /><span>{softNote}</span></div>}
            {
              fieldRows.length ? (
                <div className="table-wrap">
                  <table>
                    <colgroup><col style={css("width:190px")} /><col /><col style={css("width:240px")} /></colgroup>
                    <thead><tr><th>Field</th><th>Value</th><th>Source</th></tr></thead>
                    <tbody>
                      {fieldRows.map((r, ki) => (
                        <tr key={ki}>
                          <td className="muted">{r.label}</td>
                          <td style={css("font-weight:500")}>{r.value || <span className="faint" style={css("font-weight:400")}>Not verified</span>}</td>
                          <td>
                            {r.claim?.source === "person" ? <span className="byhand"><Icon name="pencil" size={12} />Entered by {r.claim.model}</span> : r.claim ? (
                              <>
                                <span className={`verify st-${VERIFY_LABEL[r.claim.status].tone === "ok" ? "ok" : VERIFY_LABEL[r.claim.status].tone === "warn" ? "warn" : "bad"}`} title={r.claim.source === "header_regex" ? "Read by code from the GeM header" : `Extracted by ${modelLabel(r.claim.model)}`}>
                                  <Icon name={verifyIcon(r.claim.status)} size={13} />{VERIFY_LABEL[r.claim.status].text}
                                </span>
                                <Link className="cite" href={citeUrl(r.claim)} title={`“${r.claim.quote}”`}>p.{r.claim.page} {r.claim.fileId}</Link>
                              </>
                            ) : (
                              <span className="faint">–</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="card-body"><p className="muted">No fields yet{t.documents.length ? "" : ": no documents were downloaded for this tender"}.</p></div>
              )
            }
            {
              t.fields.boq.length > 0 && (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Bill of quantities</th><th className="num">Quantity</th><th>Source</th></tr></thead>
                    <tbody>
                      {t.fields.boq.map((b, ki) => {
                        const c = claims.get(b.claimId);
                        return (
                          <tr key={ki}>
                            <td>{b.item}{b.description && <div className="tiny faint">{b.description.slice(0, 160)}</div>}</td>
                            <td className="num mono">{b.quantity !== null ? `${int(b.quantity)} ${b.unit}` : ""}</td>
                            <td>{c && <Link className="cite" href={citeUrl(c)}>p.{c.page} {c.fileId}</Link>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            }
          </section> },
              { id: "checklist", label: "Checklist", count: tasks.filter((x) => !x.done_at).length, body: <Checklist tenderId={t.tenderId} tasks={tasks} viewer={viewer} /> },
              { id: "notes", label: "Notes", count: notes.length, body: <Notes tenderId={t.tenderId} notes={notes} me={me} viewer={viewer} /> },
              { id: "scoring", label: "Scoring", body: <section className="card table-card">
            <div className="card-head">
              <div>
                <h2>How it was scored</h2>
                <p>{s ? (s.answers.length ? `Answered by ${modelLabel(s.answers[0].model)}` : "No scorer was available, so this tender goes to a person") : "Not scored yet"}</p>
              </div>
            </div>
            {
              s?.answers.length ? (
                <div className="table-wrap">
                  <table className="scoretable">
                    <thead><tr><th>Question</th><th>Answer</th><th>Probability we act on</th><th className="num">Weight</th></tr></thead>
                    <tbody>
                      {s.answers.map((a, ki) => {
                        const r = RUBRIC.find((x) => x.id === a.questionId);
                        const answer = a.primitive === "noul" ? (a.value === "true" ? "Yes" : "No") : a.primitive === "score" ? `${a.score !== null ? a.score.toFixed(1) : a.value} of 3` : a.value;
                        return (
                          <tr key={ki}>
                            <td>{r?.label ?? a.questionId}{r?.decisive && <span className="tag" style={css("margin-left:6px;height:18px")}>decisive</span>}</td>
                            <td style={css("font-weight:500")}>{answer}{a.reasonCode && <div className="tiny faint">{a.reasonCode.replace(/_/g, " ")}</div>}</td>
                            <td>
                              <div style={css("display:flex;align-items:center;gap:10px")}>
                                <div className="bar" style={css("flex:1;max-width:180px")}><i style={css(`width:${Math.round(a.pAct * 100)}%`)} /></div>
                                <span className="mono">{pct(a.pAct)}</span>
                              </div>
                            </td>
                            <td className="num mono faint">{r ? `${Math.round(r.weight * 100)}%` : ""}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="card-body" />
              )
            }
          </section> },
              ...(office ? [
                ...(may("costs.see") ? [{ id: "costs", label: "Costs", body: <Costs tenderId={t.tenderId} office={office} viewer={!may("costs.edit")} bidding={!!pricing && may("bids.edit")} prices={may("prices.see")} /> }] : []),
                ...(may("bids.see") && may("company.see") ? [{ id: "papers", label: "Papers", body: <Papers tenderId={t.tenderId} office={office} /> }] : []),
              ] : []),
              ...(may("products.see") ? [{ id: "products", label: "Products", count: products.length, body: <section className="card">
            <div className="card-head">
              <div>
                <h2>What we would supply</h2>
                <p>{matched ? "Our products that match the items in this tender" : "Closest products by the tender's wording; scoring confirms the match"}</p>
              </div>
              <Link className="btn sm ghost" href="/products">All products</Link>
            </div>
            <div className="card-body">
              {
                products.length ? (
                  <div className="products">
                    {products.map((p) => <ProductCard key={p.id} product={p} />)}
                  </div>
                ) : (
                  <p className="muted">None of our products matches the items in this tender.</p>
                )
              }
            </div>
          </section> }] : []),
            ]}
          />
        </div>

        <aside className="rail">
          <section className="card">
            <div className="card-head"><div><h2>Documents</h2><p>{t.documents.length ? `${t.documents.length} saved, ${t.documents.reduce((n, d) => n + (d.pages ?? 0), 0)} pages` : "None downloaded"}</p></div></div>
            {t.documents.map((d, ki) => (
              <div key={ki} className="docrow"><Link transitionTypes={FORWARD} className="doc" href={docViewUrl(t.tenderId, d.fileId)}>
                <span className="fileglyph">PDF</span>
                <span className="doc-main">
                  <b>{d.sourceUrl.startsWith("upload:") ? d.sourceUrl.slice(7) : DOC_LABEL[d.kind] ?? d.kind}</b>
                  <span className="tiny faint">{d.pages ?? "?"} pages, {fileSize(d.bytes)}, <span className="mono" title={d.sha256}>{d.sha256.slice(0, 8)}</span></span>
                </span>
                <Icon name="external" size={14} className="faint" />
              </Link>{!viewer && d.sourceUrl.startsWith("upload:") && t.documents.length > 1 && <RemoveFile tenderId={t.tenderId} fileId={d.fileId} name={d.sourceUrl.slice(7)} />}</div>
            ))}
            {t.skippedLinks.length > 0 && (
              <details className="leftover">
                <summary><Icon name="chevronRight" size={13} />{t.skippedLinks.length} link{t.skippedLinks.length === 1 ? "" : "s"} to open on the portal</summary>
                <ul>
                  {t.skippedLinks.map((sl, ki) => <li key={ki}><a href={sl.url} target="_blank" rel="noopener" title={sl.url}>{linkName(sl.url)}<Icon name="external" size={12} /></a><small>{sl.reason}</small></li>)}
                </ul>
              </details>
            )}
            {!t.documents.length && !t.skippedLinks.length && <div className="card-body" />}
          </section>

          <section className="card">
            <div className="card-head"><div><h2>History</h2></div></div>
            <ul className="timeline tl2">
              {history.map((h, ki) => (
                <li key={ki} className={h.cls}>
                  <span className="tl-ic" aria-hidden="true"><Icon name={h.cls === "ok" ? "check" : "refresh"} size={13} /></span>
                  <div className="tl-body">
                    <div>{h.what}</div>
                    <time className="tiny faint" dateTime={h.at} title={fmtIst(h.at)}>{since(h.at)}</time>
                  </div>
                </li>
              ))}
            </ul>
            {may("read") && <ScoreAgain id={t.tenderId} first={activity} />}
          </section>
        </aside>
      </div>
        <Behaviour name="viewer3d" />
    </Page>
  );
}
