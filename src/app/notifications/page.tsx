import Link from "next/link";
import { App } from "../../components/App";
import { Icon } from "../../components/Icon";
import { since } from "../../lib/format";
import type { NotificationsView } from "../../lib/views";
import { load } from "../../web/backend";
import { css } from "../../web/page";

const KIND: Record<string, { text: string; pill: string; icon: "alert" | "clock" | "hourglass" | "activity" }> = {
  alert: { text: "Alert", pill: "bad", icon: "alert" },
  reminder: { text: "Reminder", pill: "warn", icon: "clock" },
  deadline: { text: "Deadline", pill: "hot", icon: "hourglass" },
  run: { text: "Run", pill: "info", icon: "activity" },
};

export default async function Page() {
  const { shell, notes } = await load<NotificationsView>("/notifications");
  const unread = notes.filter((n) => !n.read_at).length;
  return (
    <App shell={shell} title="Notifications" nav="notifications">
      <div className="head">
        <div><h1>Notifications</h1></div>
        {unread > 0 && <div className="actions"><form method="post" action="/api/notifications"><button className="btn" type="submit"><Icon name="check" size={15} />Mark all read</button></form></div>}
      </div>
      {
        notes.length === 0 ? (
          <div className="card empty dotted"><span className="glyph"><Icon name="bell" size={20} /></span><h2>Nothing yet</h2><p>Reminders follow the times set in Settings.</p></div>
        ) : (
          <div className="card" style={css("overflow:hidden")}>
            {notes.map((n, i) => {
              const k = KIND[n.kind] ?? KIND.run;
              return (
                <div key={i} style={css(`display:grid;grid-template-columns:32px minmax(0,1fr) auto;gap:12px;align-items:start;padding:14px 20px;${i ? "border-top:1px solid var(--line);" : ""}${n.read_at ? "" : "background:color-mix(in srgb, var(--accent-soft) 45%, transparent)"}`)}>
                  <span className={`gicon ${k.pill === "bad" ? "bad" : k.pill === "info" ? "" : "warn"}`} style={css("width:30px;height:30px;background:var(--press)")}><Icon name={k.icon} size={15} /></span>
                  <div style={css("min-width:0")}>
                    <div style={css(`font-weight:${n.read_at ? 400 : 500}`)}>{n.tender_id ? <Link className="link" href={`/tenders/${encodeURIComponent(n.tender_id)}`}>{n.title}</Link> : n.title}</div>
                    {n.body && <div className="small muted" style={css("margin-top:2px")}>{n.body}</div>}
                  </div>
                  <div style={css("display:grid;justify-items:end;gap:4px")}>
                    <span className={`pill ${k.pill}`}>{k.text}</span>
                    <span className="tiny faint">{since(n.created_at)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )
      }
    </App>
  );
}
