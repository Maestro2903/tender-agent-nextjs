import Form from "next/form";
import Link from "next/link";
import { Fragment } from "react";
import { App } from "../../../components/App";
import { Behaviour } from "../../../components/Behaviour";
import { Flash } from "../../../components/Flash";
import { GateBar } from "../../../components/GateBar";
import { Icon } from "../../../components/Icon";
import { ProductStage } from "../../../components/ProductStage";
import { ScoreRing } from "../../../components/ScoreRing";
import { getKb } from "../../../agent/kb";
import { FIELD_LABELS, SECTIONS } from "../../../agent/labels";
import { RUBRIC } from "../../../agent/score/rubric";
import type { Claim } from "../../../agent/types";
import { isSoftNote, isVerified } from "../../../agent/types";
import { since, deadline, DECISION_LABEL, DECISION_TONE, fmtIst, gateSummary, hasScore, HUMAN_LABEL, inr, int, joinUnique, pct, PORTAL_NAME, portalLink, tidyTitle, VERIFY_LABEL, docViewUrl, DOC_LABEL, fileSize, modelLabel } from "../../../lib/format";
import { LANES } from "../../../lib/lanes";
import type { TenderView } from "../../../lib/views";
import { load } from "../../../web/backend";
import { css, query, type PageProps } from "../../../web/page";

type FieldKey = keyof typeof FIELD_LABELS;
const FIELD_ORDER: FieldKey[] = ["bidEndAt", "bidOpenAt", "prebidAt", "estimatedValueInr", "emdAmountInr", "emdExemptMse", "minTurnoverInr", "oemTurnoverInr", "pastExperienceYears", "mseRelaxation", "startupRelaxation", "bisIsiRequired", "oemAuthorisationRequired", "deliveryLocation", "deliveryDays", "totalQuantity", "itemsSummary"];
function showValue(k: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (k.endsWith("At")) return fmtIst(String(v), { year: true });
  if (k.endsWith("Inr")) return inr(Number(v));
  if (k === "pastExperienceYears") return `${v} year${Number(v) === 1 ? "" : "s"}`;
  if (k === "deliveryDays") return `${v} days`;
  if (k === "totalQuantity") return int(Number(v));
  if (k === "itemsSummary") return tidyTitle(String(v));
  return String(v);
}

const toneToPill: Record<string, string> = { ok: "", warn: "warn", severe: "hot", bad: "bad", quiet: "" };
const decisionPill: Record<string, string> = { ok: "ok", warn: "warn", severe: "hot", bad: "bad", quiet: "", info: "info" };
const gateTone = (st: string) => (st === "pass" || st === "pass_exempt" ? "ok" : st === "fail" ? "bad" : "warn");
const gateIcon = (st: string) => (st === "pass" || st === "pass_exempt" ? "check" : st === "fail" ? "x" : "help");
const verifyIcon = (st: string) => (st === "verified" || st === "moved" ? "check" : st === "fuzzy" ? "alert" : "x");
const reasonTone = (r: string) => (/^(Strong fit|Exemptions)/.test(r) ? "ok" : /^Ineligible/.test(r) ? "bad" : /Needs a person|Not stated|could not|did not|Close call|queued|Low-confidence/.test(r) ? "warn" : "");

export default async function Page(props: PageProps<{ id: string }>) {
  const { id } = await props.params.then((p) => ({ id: decodeURIComponent(p.id) }));
  const sp = await query(props);
  const { shell, row, tender: t, changes, decisions, others } = await load<TenderView>(`/tenders/${encodeURIComponent(id)}`);
  const kb = getKb();
  const s = t.scorecard;
  const l = t.listing;
  const e = t.explanation;
  const claims = new Map(t.claims.map((c) => [c.claimId, c]));
  const dl = deadline(t.fields.bidEndAt ?? l.bidEndAt);
  const lane = row.human_decision ? "decided" : s?.decision ?? "all";
  const laneLabel = LANES.find((x) => x.id === lane)?.label ?? "All open";
  // Citations open the site's PDF viewer at the cited page.
  const citeUrl = (c: Pick<Claim, "fileId" | "page">) => docViewUrl(t.tenderId, c.fileId, c.page);
  const matched = (s?.matchedProducts ?? []).slice(0, 6).map((pid) => kb.product(pid)).filter((p) => !!p);
  // Not scored yet (or System 1 was down): show the closest catalogue products by the tender's own words.
  const products = matched.length ? matched : kb.search([l.title, t.fields.itemsSummary, ...t.fields.boq.slice(0, 40).map((b) => b.item)].join(", "), 4).map((m) => m.product);
  const saved = sp.get("saved");
  const queued = sp.get("queued");
  const title = tidyTitle(l.title) || l.refNo || t.tenderId;
  const problems = t.errors.filter((x) => !isSoftNote(x));
  const softNote = t.errors.find((x) => isSoftNote(x));
  const explainFailed = t.errors.some((x) => x.startsWith("explain:"));
  const gs = gateSummary(t);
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
    <App shell={shell} title={title} nav="board">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Board</Link><Icon name="chevronRight" size={13} /><Link href={`/?lane=${lane}`}>{laneLabel}</Link><Icon name="chevronRight" size={13} /><span className="mono">{l.refNo || t.tenderId}</span>
      </nav>

      <section className="card hero">
        <div style={css("min-width:0")}>
          <div className="top">
            <span className="tag portal">{PORTAL_NAME[l.portal] ?? l.portal}</span>
            <span className="tag mono">{l.refNo || t.tenderId}</span>
            {s && <span className={`pill ${decisionPill[DECISION_TONE[s.decision]]}`}>{DECISION_LABEL[s.decision]}</span>}
            {row.human_decision && <span className="pill ok">Decided: {HUMAN_LABEL[row.human_decision]}</span>}
            {t.status === "updated" && <span className="pill warn">Updated, review again</span>}
            {l.isReverseAuction && <span className="tag">Reverse auction</span>}
            {t.version > 1 && <span className="tag">Version {t.version}</span>}
          </div>
          <h1>{title}</h1>
          <div className="facts">
            {joinUnique([l.buyerOffice, l.buyerDept, l.buyerOrg]) && <span><Icon name="building" size={14} />{joinUnique([l.buyerOffice, l.buyerOrg])}</span>}
            <span><Icon name="calendar" size={14} />{dl ? <>Closes {dl.day}, {dl.date.split(", ")[1]} <span className={`pill ${toneToPill[dl.tone]}`} style={css("margin-left:4px")}>{dl.text}</span></> : "Closing date not found"}</span>
            {t.fields.estimatedValueInr && <span><Icon name="rupee" size={14} />{inr(t.fields.estimatedValueInr)} estimated</span>}
            {(t.fields.deliveryLocation || l.location) && <span><Icon name="pin" size={14} />{t.fields.deliveryLocation || l.location}</span>}
          </div>
          <div className="actionbar">
            <details className="pop" open={saved === "error" ? true : undefined}>
              <summary className="btn primary"><Icon name="check" size={15} />{row.human_decision ? "Change decision" : "Decide"}</summary>
              <div className="pop-body">
                <form className="decide" method="post" action={`/api/tenders/${encodeURIComponent(id)}/decide`}>
                  <div>
                    <h2>Your decision</h2>
                    <p className="small faint" style={css("margin-top:2px")}>Only people decide. The agent never bids and never changes this.</p>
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
            </details>
            <Link className="btn" href={`/ask?t=${encodeURIComponent(id)}`}><Icon name="message" size={15} />Ask about this tender</Link>
            {
              others.length > 0 && (
                <details className="pop">
                  <summary className="btn"><Icon name="compare" size={15} />Compare</summary>
                  <div className="pop-body">
                    <Form className="decide" action="/compare">
                      <input type="hidden" name="a" value={id} />
                      <label htmlFor="cmp">Compare with</label>
                      <select id="cmp" name="b" required>
                        {others.map((o, ki) => <option key={ki} value={o.tender_id}>{o.score ?? "–"}  {tidyTitle(o.title).slice(0, 70)}</option>)}
                      </select>
                      <button className="btn primary" type="submit">Compare</button>
                    </Form>
                  </div>
                </details>
              )
            }
            {mainDoc && <Link className="btn" href={docViewUrl(t.tenderId, mainDoc.fileId)} title="Read the bid document here, beside what the agent took from it"><Icon name="file" size={15} />Open PDF</Link>}
            {onPortal && <a className="btn ghost" href={onPortal.href} target="_blank" rel="noopener" data-copy={onPortal.copy} data-copy-note={onPortal.note} title={`Opens ${PORTAL_NAME[l.portal] ?? "the portal"} and copies ${onPortal.copy} to search there`}><Icon name="external" size={15} />Open on {PORTAL_NAME[l.portal] ?? "the portal"}</a>}
            <form className="push" method="post" action={`/api/tenders/${encodeURIComponent(id)}/rerun`} data-confirm="Read and score this tender again with the current settings and models?">
              <button className="btn ghost" type="submit"><span className="spin" aria-hidden="true"></span><Icon name="refresh" size={15} />Score again</button>
            </form>
          </div>
        </div>
        <div className="scorecol">
          <ScoreRing score={hasScore(s) ? s!.score : null} size={96} stroke={6} />
          <small>{!s ? "Not scored yet" : !hasScore(s) ? "No System 1 answer yet" : s.scoreMin !== s.scoreMax ? `Score out of 100, range ${s.scoreMin}–${s.scoreMax}` : "Score out of 100"}</small>
          {s?.gates.length ? <><GateBar gates={s.gates} /><small className={`st-${gs.tone === "ok" ? "ok" : gs.tone === "bad" ? "bad" : "warn"}`} style={css("font-weight:500")}>{gs.text}</small></> : null}
        </div>
      </section>

      {saved === "1" && <Flash title="Decision saved" text={row.human_decision === "bid" ? "You will get a reminder before the bid closes." : undefined} />}
      {queued && <Flash title="Added to the next run" text="A run is already going, so this tender is processed in the next one." tone="info" />}
      {row.human_decision && <div className="notice"><Icon name="user" /><span><b>{HUMAN_LABEL[row.human_decision]}</b>, decided by {row.human_by} on {fmtIst(row.human_at)}. {row.human_reason}</span></div>}
      {t.status === "updated" && <div className="notice warn"><Icon name="alert" /><span>This tender changed after it was first scored: {changes[0]?.summary ?? "new version"}. Check the reasons again.</span></div>}
      {problems.length > 0 && <div className="notice bad"><Icon name="alert" /><span>{problems.join("; ")}</span></div>}

      <div className="detail">
        <div className="stack">
          <section className="card" id="why">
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
          </section>

          <section className="card table-card" id="fields">
            <div className="card-head">
              <div>
                <h2>Fields</h2>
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
                            {r.claim ? (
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
          </section>

          <section className="card" id="gates">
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
                        {g.claimIds.map((cid) => claims.get(cid)).filter((c) => !!c).slice(0, 1).map((c, ki) => <Link key={ki} className="cite" href={citeUrl(c!)}>p.{c!.page}</Link>)}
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
          </section>

          <section className="card table-card" id="system1">
            <div className="card-head">
              <div>
                <h2>System 1</h2>
                <p>{s ? (s.answers.length ? `Answered by ${modelLabel(s.answers[0].model)}` : "No scorer was available, so this tender goes to a person") : "Not scored yet"}</p>
              </div>
            </div>
            {
              s?.answers.length ? (
                <div className="table-wrap">
                  <table>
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
          </section>

          <section className="card" id="products">
            <div className="card-head">
              <div>
                <h2>What we would supply</h2>
                <p>{matched.length ? "Our catalogue products that match the items in this tender" : "Closest catalogue products by the tender's wording; scoring confirms the match"}</p>
              </div>
              <Link className="btn sm ghost" href="/catalogue">Catalogue</Link>
            </div>
            <div className="card-body">
              {
                products.length ? (
                  <div className="products">
                    {products.map((p) => (
                      <div key={p.id} className="card product">
                        <ProductStage product={p} />
                        <div className="body">
                          <b>{p.name}</b>
                          <span className="faint">{p.category}</span>
                          <div className="tiny muted" style={css("margin-top:8px")}>{p.dimensions_mm.width} × {p.dimensions_mm.depth} × {p.dimensions_mm.height} mm</div>
                          <div className="tiny muted">{inr(p.unit_price_inr[0])}–{inr(p.unit_price_inr[1])} a unit, {int(p.monthly_capacity)} a month</div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted">No catalogue product matches the items in this tender.</p>
                )
              }
            </div>
          </section>
        </div>

        <aside className="rail">
          <section className="card">
            <div className="card-head"><div><h2>Key facts</h2><p>Verified values only</p></div></div>
            <div className="card-body" style={css("padding-top:8px")}>
              <dl className="kv">
                <div><dt><Icon name="calendar" size={14} />Bid closes</dt><dd>{t.fields.bidEndAt ? fmtIst(t.fields.bidEndAt) : <span className="faint">–</span>}</dd></div>
                <div><dt><Icon name="clock" size={14} />Bid opens</dt><dd>{t.fields.bidOpenAt ? fmtIst(t.fields.bidOpenAt) : <span className="faint">–</span>}</dd></div>
                <div><dt><Icon name="rupee" size={14} />Estimated value</dt><dd className="mono">{inr(t.fields.estimatedValueInr) || <span className="faint">–</span>}</dd></div>
                <div><dt><Icon name="shield" size={14} />EMD</dt><dd className="mono">{t.fields.emdAmountInr !== null ? inr(t.fields.emdAmountInr) || "Nil" : <span className="faint">–</span>}</dd></div>
                <div><dt><Icon name="activity" size={14} />Min. turnover</dt><dd className="mono">{inr(t.fields.minTurnoverInr) || <span className="faint">–</span>}</dd></div>
                <div><dt><Icon name="layers" size={14} />Quantity</dt><dd className="mono">{int(t.fields.totalQuantity ?? l.quantity) || <span className="faint">–</span>}</dd></div>
              </dl>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><div><h2>Documents</h2><p>{t.documents.length ? `${t.documents.length} saved, ${t.documents.reduce((n, d) => n + (d.pages ?? 0), 0)} pages` : "None downloaded"}</p></div></div>
            {t.documents.map((d, ki) => (
              <Link key={ki} className="doc" href={docViewUrl(t.tenderId, d.fileId)}>
                <span className="fileglyph">PDF</span>
                <span className="doc-main">
                  <b>{DOC_LABEL[d.kind] ?? d.kind}</b>
                  <span className="tiny faint">{d.pages ?? "?"} pages, {fileSize(d.bytes)}, <span className="mono" title={d.sha256}>{d.sha256.slice(0, 8)}</span></span>
                </span>
                <Icon name="external" size={14} className="faint" />
              </Link>
            ))}
            {t.skippedLinks.length > 0 && (
              <div className="card-body" style={css("border-top:1px solid var(--line)")}>
                <h3 style={css("margin-bottom:8px")}>Left for a person</h3>
                {t.skippedLinks.map((sl, ki) => (
                  <p key={ki} className="tiny" style={css("margin-bottom:8px")}>
                    <a className="link" href={sl.url} target="_blank" rel="noopener" style={css("word-break:break-all")}>{sl.url.replace(/^https?:\/\//, "").slice(0, 60)}…</a>
                    <span className="faint" style={css("display:block")}>{sl.reason}</span>
                  </p>
                ))}
              </div>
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
          </section>
        </aside>
      </div>
        <Behaviour name="viewer3d" />
    </App>
  );
}
