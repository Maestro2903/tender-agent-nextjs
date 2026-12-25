import Link from "next/link";
import { Page } from "@/components/Page";
import { Chat } from "@/components/Chat";
import { Icon } from "@/components/Icon";
import { TenderPicker } from "@/components/TenderPicker";
import { answerSources, docViewUrl, modelLabel, renderAnswer, since, tidyTitle, usd } from "@/lib/format";
import type { AskView } from "@/lib/views";
import { load } from "@/web/backend";
import { query, type PageProps } from "@/web/page";
import { FORWARD } from "@/lib/motion";

const qs = (list: string[]) => list.map((x) => `t=${encodeURIComponent(x)}`).join("&");

const EVERYTHING = [
  { title: "What to bid on this week", sub: "Best fits that close soon", q: "Which tenders closing this week fit us best, and what could stop us from bidding on each?" },
  { title: "What needs a person", sub: "Unknown checks on our best tenders", q: "For our three best-scored tenders, what still needs a person to check?" },
  { title: "Bids and prices", sub: "What is waiting for approval", q: "Which bids are waiting for us, and what are our price options for each?" },
  { title: "Compare our best three", sub: "A reader goes through each one", q: "Compare our three best-scored open tenders side by side: quantity, EMD, delivery period, the hardest eligibility condition and closing date" },
  { title: "Money to chase", sub: "Late payments and deposits to get back", q: "Which payments are late and which deposits should we ask to get back?" },
  { title: "Licences we are missing", sub: "BIS standards tenders ask for", q: "Which BIS standards do our best-scored tenders ask for that we do not hold a licence for?" },
];

export default async function Route(props: PageProps) {
  const sp = await query(props);
  const { thread, fresh, tenders, chats, about, history, pick } = await load<AskView>(`/ask?${sp}`);
  const ids = tenders.map((t) => t.tenderId);
  const multi = tenders.length > 1;
  const turns = history.map(({ id, question, answer: a, by, created_at }) => ({
    id,
    question,
    asked: `${by}, ${since(created_at)}`,
    html: renderAnswer(a.answer, a.claims, tenders.length !== 1),
    answer: a.answer,
    sources: answerSources(a.answer, a.claims).map((s) => ({ ...s, href: docViewUrl(s.tenderId, s.fileId, s.page) })),
    meta: `${modelLabel(a.model)}${a.costUsd ? `, ${usd(a.costUsd)}` : ""}`,
steps: a.steps ?? [], proposals: a.proposals ?? [], next: a.next ?? [],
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
    <div className="ctxbar">
            {tenders.map((t, ki) => (
              <span key={ki} className="ctxpill" title={tidyTitle(t.listing.title)}>
                <Link transitionTypes={FORWARD} href={`/tenders/${encodeURIComponent(t.tenderId)}`}>
                  <Icon name="file" size={13} />
                  <span className="mono">{t.listing.refNo || t.tenderId}</span>
                </Link>
                <Link className="ctxpill-x" href={`/ask?${qs(ids.filter((x) => x !== t.tenderId))}`} aria-label={`Remove ${t.listing.refNo || t.tenderId}`}><Icon name="x" size={12} /></Link>
              </span>
            ))}
            {ids.length < 3 && pick.length > 0 && (
              <TenderPicker label={ids.length ? "Compare with" : "Choose a tender"} icon="plus" className="ctxadd" options={pick} href={`/ask?${ids.map((x) => `t=${encodeURIComponent(x)}&`).join("")}t=`} />
            )}
          </div>
  );
  return (
    <Page title="Assistant" fill>
      <Chat
        key={thread}
        thread={thread}
        fresh={fresh}
        chats={chats}
        about={about}
        ids={ids}
        bar={bar}
        initial={turns}
        preset={sp.get("q") ?? ""}
        suggestions={tenders.length ? suggestions : EVERYTHING}
        subtitle={multi ? `${tenders.length} tenders, read together` : tenders.length ? tidyTitle(tenders[0].listing.title).slice(0, 120) : "Across every tender, your products and your documents"}
      />
    </Page>
  );
}
