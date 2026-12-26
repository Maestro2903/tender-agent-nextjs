"use client";
/**
 * The month: a few entries a day and "+N more", with the chosen day written out in full beside it, because
 * half of a month's tenders can close on one day. On a phone the days shrink to dots and the day comes below.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAct } from "@/lib/act";
import { addDays, addMonths, longDay, monthName } from "@/lib/month";
import { FORWARD } from "@/lib/motion";
import { toast } from "@/lib/toast";
import { DAY } from "@/lib/typed";
import type { CalendarItem, CalendarView } from "@/lib/views";
import { DateInput, TimeInput } from "./DateInput";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

const KIND: Record<CalendarItem["kind"], { group: string; short: string; rank: number }> = {
  reminder: { group: "Reminders", short: "", rank: 1 },
  renew: { group: "Runs out", short: "", rank: 2 },
  prebid: { group: "Pre-bid meetings", short: "Meeting", rank: 3 },
  closes: { group: "Closing", short: "Closes", rank: 4 },
  opens: { group: "Bids opened", short: "Opens", rank: 5 },
  deliver: { group: "Deliveries", short: "Deliver", rank: 0 },
  pay: { group: "Payments due", short: "Payment", rank: 1 },
  deposit: { group: "Deposits", short: "", rank: 2 },
};
const SHOW: { id: string; label: string; dot?: string; has: (i: CalendarItem) => boolean }[] = [
  { id: "", label: "All", has: () => true },
  { id: "bids", label: "My bids", dot: "bid", has: (i) => !!i.bid },
  { id: "closing", label: "Closing", dot: "closes", has: (i) => i.kind === "closes" },
  { id: "opening", label: "Opening", dot: "opens", has: (i) => i.kind === "opens" || i.kind === "prebid" },
  { id: "orders", label: "Orders", dot: "deliver", has: (i) => ["deliver", "pay", "deposit"].includes(i.kind) },
  { id: "reminders", label: "Reminders", dot: "reminder", has: (i) => i.kind === "reminder" || i.kind === "renew" },
];
const VISIBLE = 3;
const time = (at: string) => (at.length === 10 ? "" : new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }));
const rank = (i: CalendarItem) => (i.bid ? 0 : KIND[i.kind].rank);
const best = (a: CalendarItem, b: CalendarItem) => rank(a) - rank(b) || (b.score ?? -1) - (a.score ?? -1);

export function Calendar({ month, grid, view, first, show: firstShow }: { month: string; grid: string[]; view: CalendarView; first: string; show: string }) {
  const { act, busy } = useAct();
  const [day, setDay] = useState(first);
  const [show, setShow] = useState(SHOW.some((s) => s.id === firstShow) ? firstShow : "");
  const [adding, setAdding] = useState(false);
  const board = useRef<HTMLDivElement>(null);
  const has = SHOW.find((s) => s.id === show)!.has;
  const byDay = new Map<string, CalendarItem[]>();
  for (const i of view.items) if (has(i)) byDay.set(i.day, [...(byDay.get(i.day) ?? []), i]);
  const chosen = byDay.get(day) ?? [];

  // The address keeps the day and filter, so the back button returns to them.
  useEffect(() => {
    const p = new URLSearchParams({ month, day, ...(show ? { show } : {}) });
    history.replaceState(history.state, "", `/calendar?${p}`);
  }, [month, day, show]);

  const href = (m: string) => `/calendar?${new URLSearchParams({ month: m, ...(show ? { show } : {}) })}`;
  const move = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const to = addDays(day, step);
    if (!grid.includes(to)) return;
    setDay(to);
    board.current?.querySelector<HTMLElement>(`[data-day="${to}"]`)?.focus();
  };
  const groups = Object.entries(KIND).sort((a, b) => a[1].rank - b[1].rank).map(([kind, k]) => ({ ...k, kind, items: chosen.filter((i) => i.kind === kind).sort(best) })).filter((g) => g.items.length);
  // with a filter on, what comes up of that kind: from the first few dates ahead, then from this month
  const ahead = show ? [...new Map([...view.next, ...view.items.filter((i) => i.day >= view.today)].filter(has).map((i) => [i.id, i])).values()].sort((a, b) => a.day.localeCompare(b.day)).slice(0, 6) : view.next;
  const drop = async (i: CalendarItem) => {
    if (!(await act("DELETE", `/api/reminders/${i.id.slice("reminder:".length)}`))) return;
    const back = { title: i.title, at: new Date(i.at).toISOString(), tenderId: i.href?.startsWith("/tenders/") ? decodeURIComponent(i.href.slice("/tenders/".length)) : undefined };
    toast("Reminder removed", Date.parse(i.at) > Date.now() ? { action: { label: "Undo", run: () => void act("POST", "/api/reminders", back) } } : undefined);
  };

  return (
    <>
      <div className="head"><div><h1>Calendar</h1><p>Closing and opening dates of the tenders worth a look, with your reminders.</p></div>
        <div className="actions">
          <Link className="btn" href="/settings/alerts" title="Show these dates in Google, Apple or Outlook"><Icon name="external" size={14} />Add to my calendar</Link>
          {!view.viewer && <button className="btn primary" type="button" onClick={() => setAdding(true)}><Icon name="plus" size={14} />Add reminder</button>}
        </div>
      </div>
      <div className="calbar">
        {view.today.startsWith(month) ? <button className="btn" type="button" onClick={() => setDay(view.today)}>Today</button> : <Link className="btn" href={href(view.today.slice(0, 7))}>Today</Link>}
        <div className="recnav" data-pager data-prev={href(addMonths(month, -1))} data-next={href(addMonths(month, 1))}><div>
          <Link href={href(addMonths(month, -1))} aria-label="Previous month" title="Previous month ([)"><Icon name="chevronLeft" size={15} /></Link>
          <Link href={href(addMonths(month, 1))} aria-label="Next month" title="Next month (])"><Icon name="chevronRight" size={15} /></Link>
        </div></div>
        <h2 aria-live="polite">{monthName(month)}</h2>
        <div className="tabs intool" role="group" aria-label="Show">
          {SHOW.map((s) => <button key={s.id} type="button" aria-pressed={show === s.id} onClick={() => setShow(s.id)}>{s.dot && <i className={`k-${s.dot}`} />}{s.label}<span className="count">{view.items.filter((i) => i.day.startsWith(month) && s.has(i)).length}</span></button>)}
        </div>
      </div>
      <div className="cal card">
        <div className="cal-month">
          <div className="cal-week" aria-hidden="true">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d}>{d}</span>)}</div>
          <div className="cal-grid" ref={board} role="group" aria-label={monthName(month)} style={{ gridTemplateRows: `repeat(${grid.length / 7}, minmax(0, 1fr))` }}>
            {grid.map((d) => {
              const all = [...(byDay.get(d) ?? [])].sort(best);
              return (
                <div key={d} className={`cal-day${d.startsWith(month) ? "" : " out"}${d < view.today ? " past" : ""}${d === view.today ? " today" : ""}${d === day ? " on" : ""}`} onClick={(e) => !(e.target as HTMLElement).closest("a") && setDay(d)}>
                  <button type="button" data-day={d} aria-pressed={d === day} aria-current={d === view.today ? "date" : undefined} tabIndex={d === day ? 0 : -1} aria-label={`${longDay(d)}, ${all.length ? `${all.length} entr${all.length === 1 ? "y" : "ies"}` : "nothing"}`} onKeyDown={move}><span>{Number(d.slice(8))}</span></button>
                  <div className="cal-items">
                    {all.slice(0, all.length > VISIBLE ? VISIBLE - 1 : VISIBLE).map((i) => {
                      const inside = <><i />{time(i.at) && <time>{time(i.at)}</time>}<span>{i.title}</span></>;
                      const cls = `cal-item k-${i.bid ? "bid" : i.kind}`, tip = `${[KIND[i.kind].short, time(i.at)].filter(Boolean).join(" ")}${KIND[i.kind].short || time(i.at) ? ": " : ""}${i.title}`;
                      return i.href ? <Link key={i.id} className={cls} href={i.href} transitionTypes={FORWARD} tabIndex={-1} title={tip}>{inside}</Link> : <span key={i.id} className={cls} title={tip}>{inside}</span>;
                    })}
                    {all.length > VISIBLE && <span className="cal-more">+{all.length - VISIBLE + 1} more</span>}
                  </div>
                  <span className="cal-dots" aria-hidden="true">{[...new Set(all.map((i) => (i.bid ? "bid" : i.kind)))].slice(0, 4).map((k) => <i key={k} className={`k-${k}`} />)}</span>
                </div>
              );
            })}
          </div>
        </div>
        <aside className="cal-side" aria-label="The chosen day">
          <header><h3>{longDay(day)}</h3><span>{day === view.today ? "Today" : day === addDays(view.today, 1) ? "Tomorrow" : chosen.length ? `${chosen.length} entr${chosen.length === 1 ? "y" : "ies"}` : ""}</span></header>
          <div className="cal-list">
            {!chosen.length && <p className="cal-none">Nothing on this day.</p>}
            {(chosen.length ? groups : ahead.length ? [{ kind: "next", group: "Coming up", short: "", rank: 0, items: ahead }] : []).map((g) => (
              <section key={g.kind}>
                <h4>{g.kind === "opens" && day >= view.today ? "Bids open" : g.group}<span>{g.kind === "next" ? "" : g.items.length}</span></h4>
                <ul>{g.items.map((i) => {
                  const when = g.kind === "next" ? longDay(i.day).replace(/^(\w{3})\w*/, "$1") : time(i.at);
                  const inside = <><i className={`k-${i.bid ? "bid" : i.kind}`} /><span><b>{i.title}</b><small>{[g.kind === "next" ? KIND[i.kind].short : "", i.bid ? "Your bid" : i.score !== null && i.score !== undefined ? `Score ${Math.round(i.score)}` : "", i.buyer || (i.by ? `Added by ${i.by}` : "")].filter(Boolean).join(", ")}</small></span><time>{when}</time></>;
                  return (
                    <li key={i.id}>
                      {i.href ? <Link href={i.href} transitionTypes={FORWARD}>{inside}</Link> : <div>{inside}</div>}
                      {i.kind === "reminder" && !view.viewer && <button className="iconbtn" type="button" disabled={busy} aria-label={`Remove ${i.title}`} title="Remove" onClick={() => void drop(i)}><Icon name="x" size={14} /></button>}
                    </li>
                  );
                })}</ul>
              </section>
            ))}
          </div>
        </aside>
      </div>
      {adding && <ReminderSheet day={day < view.today ? view.today : day} close={() => setAdding(false)} />}
    </>
  );
}

export function ReminderSheet({ day, tender, close }: { day: string; tender?: { id: string; title: string }; close: () => void }) {
  const { act, busy } = useAct();
  const [title, setTitle] = useState("");
  const [on, setOn] = useState(day);
  const [at, setAt] = useState("10:00");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!DAY.test(on) || !/^\d{2}:\d{2}$/.test(at)) return void toast("Check the day and the time", { text: "Like 27/08/2026 and 10:30", tone: "warn" });
    if (!(await act("POST", "/api/reminders", { title, at: `${on}T${at}:00+05:30`, tenderId: tender?.id }))) return;
    toast("Reminder set", { text: `${longDay(on)}, ${at} IST` });
    close();
  };
  return (
    <Sheet title="Add reminder" about={tender ? `About ${tender.title}` : "It shows in the calendar, and comes to your notifications and email at that time."} close={close} dirty={() => !!title}>
      <form className="fform" onSubmit={(e) => void save(e)}>
        <div className="fform-body">
          <div className="field"><label htmlFor="r-title">Remind me to</label><input id="r-title" data-first required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" /></div>
          <div className="field half"><label htmlFor="r-day">Day</label><DateInput id="r-day" label="Day" required value={on} change={setOn} /></div>
          <div className="field half"><label htmlFor="r-time">Time, IST</label><TimeInput id="r-time" label="Time, IST" required value={at} change={setAt} /></div>
        </div>
        <footer className="fform-foot"><button className="btn" type="button" onClick={close}>Cancel</button><button className="btn primary" type="submit" disabled={busy}>Add reminder</button></footer>
      </form>
    </Sheet>
  );
}
