import Link from "next/link";
import { istDate } from "@/agent/time";
import { Icon, type IconName } from "@/components/Icon";
import { ClearRead, NoteMenu } from "@/components/ListActions";
import { Page } from "@/components/Page";
import { since } from "@/lib/format";
import { alertHref } from "@/lib/orders";
import type { NotificationsView } from "@/lib/views";
import { load } from "@/web/backend";
import { query, type PageProps } from "@/web/page";

const ICON: Record<string, { icon: IconName; label: string }> = {
  alert: { icon: "alert", label: "Problem" },
  reminder: { icon: "clock", label: "Reminder" },
  deadline: { icon: "hourglass", label: "Closing date" },
  run: { icon: "activity", label: "From the agent" },
};
function dayName(day: string): string {
  if (day === istDate()) return "Today";
  if (day === istDate(new Date(Date.now() - 86_400_000))) return "Yesterday";
  return new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
}
const target = (n: NotificationsView["notes"][number]) =>
  n.tender_id ? alertHref(n.key ?? "", n.tender_id) : /expire/i.test(n.title) ? "/company#licences" : /\brun\b/i.test(n.title) ? "/runs" : null;

export default async function Route(props: PageProps) {
  const { notes, viewer } = await load<NotificationsView>("/notifications");
  const only = (await query(props)).get("show") === "unread";
  const unread = notes.filter((n) => !n.read_at).length;
  const days = new Map<string, typeof notes>();
  for (const n of notes) {
    if (only && n.read_at) continue;
    const day = istDate(new Date(n.created_at));
    days.set(day, [...(days.get(day) ?? []), n]);
  }
  return (
    <Page title="Notifications" fill>
      <div className="head">
        <div><h1>Notifications</h1><p>What happened, newest first. Work that waits for you is in the <Link className="inline" href="/inbox">Inbox</Link>.</p></div>
        {!viewer && <div className="actions">
          <Link className="btn" href="/settings/schedule"><Icon name="settings" size={14} />Reminder settings</Link>
          {notes.length > unread && <ClearRead n={notes.length - unread} />}
          {unread > 0 && <form method="post" action="/api/notifications"><button className="btn" type="submit"><Icon name="checks" size={14} />Mark all as read</button></form>}
        </div>}
      </div>
      <nav className="tabs" aria-label="Show">
        <Link href="/notifications" aria-current={only ? undefined : "page"}>All<span className="count">{notes.length}</span></Link>
        <Link href="/notifications?show=unread" aria-current={only ? "page" : undefined}>Unread<span className="count">{unread}</span></Link>
      </nav>
      {!days.size ? (
        <div className="card empty dotted"><span className="glyph"><Icon name="bell" size={20} /></span><h2>{only ? "You're all caught up" : "Nothing yet"}</h2><p>{only ? "Everything here has been read." : "Finished runs, reminders and problems are listed here."}</p></div>
      ) : <div className="newslist scrollbody">{[...days].map(([day, list]) => (
        <section className="news" key={day}>
          <h2>{dayName(day)}</h2>
          <ul className="card">{list.map((n) => {
            const k = ICON[n.kind] ?? ICON.run;
            const href = target(n);
            const body = <><span className={`ni ${n.kind}`} title={k.label}><Icon name={k.icon} size={16} /></span><span className="news-text"><b>{n.title}</b>{n.body && <small>{n.body}</small>}</span><time dateTime={n.created_at}>{since(n.created_at)}</time></>;
            return <li key={n.id} className={n.read_at ? undefined : "fresh"}>{href ? <Link href={href}>{body}</Link> : <div>{body}</div>}{!viewer && <NoteMenu id={n.id} read={!!n.read_at} />}</li>;
          })}</ul>
        </section>
      ))}</div>}
    </Page>
  );
}
