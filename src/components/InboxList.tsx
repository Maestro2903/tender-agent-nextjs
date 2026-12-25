"use client";
/**
 * One page of the inbox: pick rows, snooze them, decide them. J and K move, X picks, H snoozes till tomorrow,
 * Enter opens; the same keys as Linear's inbox.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAct } from "@/lib/act";
import { deadline, fmtIst, tidyTitle } from "@/lib/format";
import { typing } from "@/lib/keys";
import { toast } from "@/lib/toast";
import type { InboxItem } from "@/lib/views";
import { useCan } from "./Can";
import { DecideSheet } from "./DecideSheet";
import { Icon, type IconName } from "./Icon";
import { Menu } from "./Menu";
import { FORWARD } from "@/lib/motion";

const KIND: Record<InboxItem["kind"], { icon: IconName; tone: string }> = { fix: { icon: "alert", tone: "bad" }, bid: { icon: "gavel", tone: "" }, decide: { icon: "file", tone: "" }, renew: { icon: "shield", tone: "warn" } };
/** 09:00 IST, some days from now. */
const morning = (days: number) => {
  const day = new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return `${day}T09:00:00+05:30`;
};
const SNOOZE = [{ label: "Until tomorrow", days: 1 }, { label: "For 3 days", days: 3 }, { label: "For a week", days: 7 }];
/** Something about to close cannot be put away: it has to come back a full day before. */
const tooSoon = (i: InboxItem) => !!i.due && i.kind !== "renew" && new Date(i.due).getTime() - Date.now() < 2 * 86_400_000;

export function InboxList({ groups, viewer, snoozed }: { groups: { label: string; items: InboxItem[] }[]; viewer: boolean; snoozed: boolean }) {
  const { act, busy } = useAct();
  const can = useCan();
  const router = useRouter();
  const items = groups.flatMap((g) => g.items);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [at, setAt] = useState(-1);
  const [asking, setAsking] = useState<{ ids: string[]; decision: "no_bid" | "hold" } | null>(null);
  const last = useRef(-1);
  const chosen = items.filter((i) => picked.has(i.id));
  const clear = () => setPicked(new Set());
  const snooze = async (list: InboxItem[], until: string | null) => {
    const ok = list.filter((i) => until === null || !tooSoon(i));
    if (!ok.length) return toast("It closes too soon to snooze", { text: "Tenders closing within two days stay in the inbox.", tone: "warn" });
    const ids = ok.map((i) => i.id);
    if (!(await act("POST", "/api/inbox/snooze", { ids, until }))) return;
    clear();
    const what = ids.length === 1 ? "1 item" : `${ids.length} items`;
    if (until === null) return toast(`${what} back in the inbox`);
    toast(`${what} snoozed`, { text: `${list.length > ok.length ? `${list.length - ok.length} stayed, closing too soon. ` : ""}Back ${fmtIst(until)}, or a day before closing.`, ms: 8000, action: { label: "Undo", run: () => void act("POST", "/api/inbox/snooze", { ids, until: null }) } });
  };
  const pick = (n: number, shift: boolean) => {
    const from = last.current;
    last.current = n;
    setPicked((was) => {
      const next = new Set(was);
      const on = !was.has(items[n].id);
      const [a, b] = shift && from >= 0 ? [Math.min(from, n), Math.max(from, n)] : [n, n];
      for (let i = a; i <= b; i++) if (on) next.add(items[i].id); else next.delete(items[i].id);
      return next;
    });
  };
  const latest = useRef({ items, at, pick, snooze, clear });
  latest.current = { items, at, pick, snooze, clear };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const s = latest.current;
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open], .menu:popover-open")) return;
      if (e.key === "Escape") return s.clear();
      const to = e.key === "j" ? Math.min(s.items.length - 1, s.at + 1) : e.key === "k" ? Math.max(0, s.at - 1) : null;
      if (to !== null) {
        setAt(to);
        document.querySelectorAll<HTMLElement>("[data-inrow]")[to]?.focus();
        return e.preventDefault();
      }
      const now = s.items[s.at];
      if (!now || viewer) return;
      if (e.key === "x") s.pick(s.at, false);
      else if (e.key === "h") void s.snooze([now], snoozed ? null : morning(1));
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [viewer, snoozed]);

  const menu = (i: InboxItem) => {
    const soon = tooSoon(i) ? "It closes too soon to snooze" : undefined;
    return <Menu label={`Actions for ${tidyTitle(i.title)}`} items={[
      ...(snoozed ? [{ label: "Move back to inbox", icon: "undo" as const, run: () => void snooze([i], null) }] : SNOOZE.map((s) => ({ label: s.days === 1 ? "Snooze until tomorrow" : `Snooze ${s.label.toLowerCase()}`, icon: "clock" as const, off: soon, run: () => void snooze([i], morning(s.days)) }))),
      i.kind === "decide" && can("decide") && { label: "No bid", icon: "x", run: () => setAsking({ ids: [i.ref_id!], decision: "no_bid" }) },
      i.kind === "decide" && can("decide") && { label: "Hold", icon: "hourglass", run: () => setAsking({ ids: [i.ref_id!], decision: "hold" }) },
    ]} />;
  };
  const deciding = chosen.length > 0 && chosen.every((i) => i.kind === "decide");
  const every = items.length > 0 && chosen.length === items.length;
  let n = -1;
  return (
    <>
      <div className={`headwrap${chosen.length ? " picking" : ""}`}>
        <div className="irow ihead">
          {!viewer ? <input type="checkbox" aria-label="Select everything on this page" checked={every} ref={(b) => { if (b) b.indeterminate = chosen.length > 0 && !every; }} onChange={() => setPicked(every ? new Set() : new Set(items.map((i) => i.id)))} /> : <span />}
          <span /><span>What to do</span><span>Buyer</span><span>{snoozed ? "Back on" : "Due"}</span><span />
        </div>
      </div>
      <div className={`scrollbody ilist${chosen.length ? " picking" : ""}`}>
        {groups.map((g) => (
          <section key={g.label} aria-label={g.label}>
            <h2 className="iday">{g.label}<span>{g.items.length}</span></h2>
            <ul>{g.items.map((i) => {
              const me = ++n;
              const d = i.due ? deadline(i.due) : null;
              const k = KIND[i.kind];
              const urgent = d && (d.tone === "bad" || d.tone === "severe");
              return (
                <li key={i.id} className={`irow${picked.has(i.id) ? " on" : ""}`} onClick={(e) => { if (!(e.target as HTMLElement).closest("a, button, input, [popover]")) router.push(i.href, { transitionTypes: FORWARD }); }}>
                  {!viewer ? <input type="checkbox" aria-label={`Select ${tidyTitle(i.title)}`} checked={picked.has(i.id)} onChange={() => undefined} onClick={(e) => pick(me, e.shiftKey)} /> : <span />}
                  <span className={`iic ${k.tone}`}>{i.score !== undefined && i.score !== null ? <b title="Score out of 100">{i.score}</b> : <Icon name={k.icon} size={16} />}</span>
                  <Link transitionTypes={FORWARD} href={i.href} data-inrow onFocus={() => setAt(me)} className="imain"><b>{tidyTitle(i.title) || i.ref}</b><small><span>{i.note}</span>{i.ref && <span className="mono">{i.ref}</span>}</small></Link>
                  <span className="ibuyer" title={i.buyer}>{i.owner ? `${i.owner}: ` : ""}{i.buyer}</span>
                  <span className="idue">{snoozed && i.snoozed ? <><b>{fmtIst(i.snoozed)}</b>{d && <small>Closes {d.date.split(",")[0]}</small>}</> : d ? <><b className={urgent ? "st-bad" : undefined}>{d.text}</b><small>{d.date}</small></> : <b>Now</b>}</span>
                  <span className="iact">{!viewer && menu(i)}</span>
                </li>
              );
            })}</ul>
          </section>
        ))}
      </div>
      {chosen.length > 0 && (
        <div className="bulkbar" role="toolbar" aria-label="Selected items">
          <span><b>{chosen.length}</b> selected</span>
          <button type="button" onClick={() => setPicked(every ? new Set() : new Set(items.map((i) => i.id)))}>{every ? "None" : "All on this page"}</button>
          <i />
          {snoozed ? <button type="button" disabled={busy} onClick={() => snooze(chosen, null)}><Icon name="undo" size={14} />Move back</button>
            : <>
                <button type="button" disabled={busy} onClick={() => snooze(chosen, morning(1))}><Icon name="clock" size={14} />Snooze until tomorrow</button>
                {deciding && can("decide") && <button type="button" onClick={() => setAsking({ ids: chosen.map((i) => i.ref_id!), decision: "no_bid" })}><Icon name="x" size={14} />No bid</button>}
                {deciding && can("decide") && <button type="button" onClick={() => setAsking({ ids: chosen.map((i) => i.ref_id!), decision: "hold" })}><Icon name="hourglass" size={14} />Hold</button>}
              </>}
          <button type="button" aria-label="Clear the selection" onClick={clear}><Icon name="x" size={14} /></button>
        </div>
      )}
      {asking && <DecideSheet {...asking} close={() => setAsking(null)} done={clear} />}
    </>
  );
}
