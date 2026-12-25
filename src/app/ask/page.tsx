import Form from "next/form";
import Link from "next/link";
import { App } from "../../components/App";
import { Chat } from "../../components/Chat";
import { Icon } from "../../components/Icon";
import { ScoreRing } from "../../components/ScoreRing";
import { answerSources, deadline, docViewUrl, modelLabel, PORTAL_NAME, renderAnswer, since, tidyTitle, usd } from "../../lib/format";
import type { AskView } from "../../lib/views";
import { load } from "../../web/backend";
import { query, type PageProps } from "../../web/page";

const qs = (list: string[]) => list.map((x) => `t=${encodeURIComponent(x)}`).join("&");

export default async function Page(props: PageProps) {
  const sp = await query(props);
  const { shell, tenders, history, pick } = await load<AskView>(`/ask?${sp}`);
  const ids = tenders.map((t) => t.tenderId);
  const multi = tenders.length > 1;
  const turns = history.map(({ id, question, answer: a, by, created_at }) => ({
    id,
    question,
    asked: `${by}, ${since(created_at)}`,
    html: renderAnswer(a.answer, a.claims, multi),
    answer: a.answer,
    sources: answerSources(a.answer, a.claims).map((s) => ({ ...s, href: docViewUrl(s.tenderId, s.fileId, s.page) })),
    meta: `${modelLabel(a.model)}${a.costUsd ? `, ${usd(a.costUsd)}` : ""}`,
    metaTitle: `Read ${a.chunksRead.length} part${a.chunksRead.length === 1 ? "" : "s"} of the documents`,
  }));
  const suggestions = multi
    ? [
        { title: "Compare them", sub: "Scope, eligibility, EMD and deadlines", q: "Compare these tenders: scope, eligibility, EMD, deadlines and which suits us better" },
        { title: "Stricter eligibility", sub: "Which is harder for us to qualify for", q: "Which of these has the stricter eligibility, and why?" },
        { title: "Delivery side by side", sub: "Places, periods and penalties", q: "List the delivery terms side by side: places, periods, installation and penalties" },
        { title: "Money", sub: "EMD, security and payment terms", q: "Compare the EMD, performance security and payment terms" },
      ]
    : [
        { title: "Every detail", sub: "Scope, quantities, EMD, deadlines", q: "Dig out every detail: scope, quantities, eligibility, EMD, deadlines, delivery and penalties" },
        { title: "What could rule us out", sub: "Eligibility and mandatory documents", q: "What could disqualify us? List every eligibility condition and mandatory document" },
        { title: "Delivery and installation", sub: "Where, by when, penalty for delay", q: "What are the delivery and installation terms, and the penalty for delay?" },
        { title: "Samples and pre-bid", sub: "Sample, demo or pre-bid meeting", q: "Is a sample, demo or pre-bid meeting required? Give dates and places" },
      ];
  const bar = (
    <header className="chatbar">
          <div className="ctxbar">
            {tenders.map((t, ki) => (
              <span key={ki} className="ctxpill" title={tidyTitle(t.listing.title)}>
                <Link href={`/tenders/${encodeURIComponent(t.tenderId)}`}>
                  <Icon name="file" size={13} />
                  <span className="mono">{t.listing.refNo || t.tenderId}</span>
                </Link>
                <Link className="ctxpill-x" href={`/ask?${qs(ids.filter((x) => x !== t.tenderId))}`} aria-label={`Remove ${t.listing.refNo || t.tenderId}`}><Icon name="x" size={12} /></Link>
              </span>
            ))}
            {ids.length < 3 && pick.length > 0 && (
              <Form action="/ask" className="ctxadd">
                {ids.map((x, ki) => <input key={ki} type="hidden" name="t" value={x} />)}
                <label htmlFor="add" className="visually-hidden">{ids.length ? "Add a tender to compare" : "Choose a tender"}</label>
                <Icon name="plus" size={13} />
                <select id="add" name="t" data-autosubmit>
                  <option value="">{ids.length ? "Compare with…" : "Choose a tender…"}</option>
                  {pick.map((p, ki) => <option key={ki} value={p.tender_id}>{tidyTitle(p.title).slice(0, 64)}</option>)}
                </select>
                </Form>
            )}
          </div>
        </header>
  );
  return (
    <App shell={shell} title="Ask the agent" nav="ask">
      {tenders.length ? (
        <Chat key={ids.join()} ids={ids} bar={bar} initial={turns} preset={sp.get("q") ?? ""} suggestions={suggestions} subtitle={multi ? `${tenders.length} tenders, read together` : tidyTitle(tenders[0].listing.title).slice(0, 120)} />
      ) : (
        <div className="chatpage no-tender">
          {bar}
      <div className="chatscroll">
                <div className="chatinner">
                  <div className="greeting">
                    <span className="greet-mark"><Icon name="sparkle" size={18} /></span>
                    <h1>Which tender is it about?</h1>
                    <p>Pick one, or press “Ask about this tender” on a tender. Add up to three to compare them.</p>
                  </div>
                  <div className="pickgrid">
                    {pick.slice(0, 8).map((p, ki) => {
                      const dl = deadline(p.bid_end_at);
                      return (
                        <Link key={ki} className="pickcard" href={`/ask?t=${encodeURIComponent(p.tender_id)}`}>
                          <ScoreRing score={p.score} size={32} stroke={3} />
                          <span className="pc-main">
                            <b>{tidyTitle(p.title).slice(0, 90) || p.tender_id}</b>
                            <span className="faint tiny">{PORTAL_NAME[p.portal] ?? p.portal}{dl ? `, closes ${dl.text}` : ""}</span>
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>
        </div>
      )}
    </App>
  );
}
