import Form from "next/form";
import Link from "next/link";
import { istDate } from "@/agent/time";
import { Icon } from "@/components/Icon";
import { InboxList } from "@/components/InboxList";
import { Page } from "@/components/Page";
import { Pager } from "@/components/Pager";
import type { InboxItem, InboxView } from "@/lib/views";
import { load } from "@/web/backend";
import { query, type PageProps } from "@/web/page";

const TABS: { id: string; label: string; has: (i: InboxItem) => boolean; none: string }[] = [
  { id: "", label: "All", has: (i) => !i.snoozed, none: "Bids to finish, tenders about to close and licences to renew show up here." },
  { id: "bid", label: "Finish bids", has: (i) => !i.snoozed && i.kind === "bid", none: "When you choose Bid on a tender, its price waits for you here." },
  { id: "decide", label: "To decide", has: (i) => !i.snoozed && i.kind === "decide", none: "No undecided tender closes within 7 days." },
  { id: "renew", label: "Renewals", has: (i) => !i.snoozed && i.kind === "renew", none: "No licence or certificate runs out in the next 60 days." },
  { id: "fix", label: "Problems", has: (i) => !i.snoozed && i.kind === "fix", none: "The agent is working normally." },
  { id: "snoozed", label: "Snoozed", has: (i) => !!i.snoozed, none: "Snooze something to put it away until you need it." },
];
const SIZES = [25, 50, 100] as const;

function bucket(due: string | null): string {
  if (!due) return "Now";
  const days = Math.round((Date.parse(istDate(new Date(due))) - Date.parse(istDate())) / 86_400_000);
  if (days < 0) return "Overdue";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return new Date(due).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
}

export default async function Route(props: PageProps) {
  const [{ items, viewer, me }, sp] = await Promise.all([load<InboxView>("/inbox"), query(props)]);
  const mine = { id: "mine", label: "Mine", has: (i: InboxItem) => !i.snoozed && !!me && i.owner === me, none: "Nobody has given you a tender. Open one and press Give to someone." };
  const tabs = items.some((i) => i.owner) ? [TABS[0], mine, ...TABS.slice(1)] : TABS;
  const tab = tabs.find((t) => t.id === (sp.get("show") ?? "")) ?? TABS[0];
  const q = (sp.get("q") ?? "").trim();
  const sort = sp.get("sort") === "score" ? "score" : "due";
  const size = SIZES.find((n) => n === Number(sp.get("size"))) ?? SIZES[0];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const inTab = items.filter(tab.has);
  const found = inTab.filter((i) => words.every((w) => `${i.title} ${i.ref ?? ""} ${i.buyer ?? ""}`.toLowerCase().includes(w)));
  if (sort === "score") found.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  else found.sort((a, b) => (a.due ?? "").localeCompare(b.due ?? "") || (b.score ?? -1) - (a.score ?? -1));
  const pages = Math.max(1, Math.ceil(found.length / size));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.get("page"))) || 1)); // the last page can empty while someone works
  const shown = found.slice((page - 1) * size, page * size);
  const groups: { label: string; items: InboxItem[] }[] = [];
  for (const i of shown) {
    const label = sort === "score" ? "Highest score first" : bucket(i.due);
    const g = groups.find((x) => x.label === label);
    if (g) g.items.push(i);
    else groups.push({ label, items: [i] });
  }
  const keep = { show: tab.id, q, sort: sort === "score" ? sort : "" };
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries({ ...keep, size: size === SIZES[0] ? "" : String(size), ...patch }).filter(([, v]) => v));
    return `/inbox${p.size ? `?${p}` : ""}`;
  };
  return (
    <Page title="Inbox" reloadOnRunEnd fill>
      <div className="head"><div><h1>Inbox</h1><p>Work that waits for you. Each item leaves when it is done.</p></div></div>
      <div className="boardbar">
        <nav className="tabs" aria-label="Show">
          {tabs.filter((t) => t.id !== "fix" || items.some(t.has) || tab.id === "fix").map((t) => <Link key={t.id} href={`/inbox${t.id ? `?show=${t.id}` : ""}`} aria-current={t === tab ? "page" : undefined}>{t.label}<span className="count">{items.filter(t.has).length}</span></Link>)}
        </nav>
        <Form key={`${tab.id}|${q}|${sort}`} className="toolbar" action="/inbox" data-autosubmit>
          {tab.id && <input type="hidden" name="show" value={tab.id} />}
          {size !== SIZES[0] && <input type="hidden" name="size" value={size} />}
          <label className="inputicon"><span className="visually-hidden">Search the inbox</span><Icon name="search" size={15} /><input type="search" name="q" defaultValue={q} placeholder="Search title, buyer, ref no" autoComplete="off" /></label>
          <label className="visually-hidden" htmlFor="isort">Sort</label>
          <select defaultValue={sort} id="isort" name="sort"><option value="due">Due soonest</option><option value="score">Highest score</option></select>
        </Form>
      </div>
      {!found.length ? (
        <div className="card empty dotted">
          <span className="glyph"><Icon name={q ? "search" : tab.id === "snoozed" ? "clock" : "check"} size={20} /></span>
          <h2>{q ? `Nothing matches “${q}”` : tab.id === "snoozed" ? "Nothing is snoozed" : "All done"}</h2>
          <p>{q ? <Link className="link" href={href({ q: "" })}>Clear the search</Link> : tab.none}</p>
        </div>
      ) : (
        <div className="card scrollcard icard">
          <InboxList key={`${tab.id}|${q}|${sort}|${page}|${size}`} groups={groups} viewer={viewer} snoozed={tab.id === "snoozed"} />
          <Pager page={page} size={size} total={found.length} sizes={SIZES} noun={found.length === 1 ? "item" : "items"} href={href} keep={keep} />
        </div>
      )}
    </Page>
  );
}
