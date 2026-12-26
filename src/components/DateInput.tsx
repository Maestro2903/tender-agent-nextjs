"use client";
/**
 * A day, a day with its time, or a time. Type it any usual way ("27/8/26", "27 Aug", "tomorrow", "9.30 pm") or choose
 * it below. The value is YYYY-MM-DD, YYYY-MM-DDTHH:MM or HH:MM; what cannot be read is handed on as typed, so the
 * form can say so. With a `name` it also works in a form the browser sends itself.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { addDays, addMonths, days, longDay, monthName, monthOf } from "@/lib/month";
import { DAY, MOMENT, readDay, readTime, showDay, todayIst } from "@/lib/typed";
import { usePhone } from "@/lib/phone";
import { Icon } from "./Icon";

interface Common {
  id?: string;
  name?: string;
  value?: string;
  start?: string; // the first value, when the form keeps it
  change?: (v: string) => void;
  required?: boolean;
  invalid?: boolean;
  describedBy?: string;
  first?: boolean;
  label?: string;
  onBlur?: () => void;
}

/** Keeps the value for a plain form: a hidden field that says when it changed and follows Cancel. */
function useKept({ value, start = "", change, name }: Common) {
  const [own, setOwn] = useState(start), hidden = useRef<HTMLInputElement>(null), said = useRef(own);
  useEffect(() => {
    if (said.current === own) return;
    said.current = own;
    hidden.current?.dispatchEvent(new Event("input", { bubbles: true }));
  }, [own]);
  useEffect(() => {
    const form = hidden.current?.form, back = () => setOwn(start); // the effect above then tells the form
    form?.addEventListener("reset", back);
    return () => form?.removeEventListener("reset", back);
  }, [start]);
  return { now: value ?? own, put: (v: string) => { setOwn(v); change?.(v); }, field: name ? <input ref={hidden} type="hidden" name={name} value={own} readOnly /> : null };
}

/** The panel under a field: opened by a click or the down arrow, closed by Escape or a click elsewhere. */
function Panel({ id, box, anchor, label, onOpen, children }: { id: string; box: RefObject<HTMLDivElement | null>; anchor: RefObject<HTMLElement | null>; label: string; onOpen: (open: boolean) => void; children: ReactNode }) {
  return (
    <div ref={box} id={id} popover="auto" role="dialog" aria-label={label} className="datepop"
      onBeforeToggle={(e) => {
        if (e.newState !== "open") return;
        const a = anchor.current!.getBoundingClientRect(), s = box.current!.style;
        s.minWidth = "";
        s.left = `${Math.max(8, Math.min(a.left, innerWidth - 300))}px`;
        s.top = `${a.bottom + 6}px`;
      }}
      onToggle={(e) => {
        const open = e.newState === "open";
        onOpen(open);
        if (!open) return;
        const a = anchor.current!.getBoundingClientRect(), h = box.current!.offsetHeight; // above, when there is no room below
        if (a.bottom + 6 + h > innerHeight - 8) box.current!.style.top = `${Math.max(8, a.top - 6 - h)}px`;
      }}>{children}</div>
  );
}

const split = (v: string): [string, string] => { const [d = "", t = ""] = v.split("T"); return [d, t.slice(0, 5)]; };

export function DateInput({ time, ...p }: Common & { time?: boolean }) {
  const { now, put, field } = useKept(p), uid = useId(), pid = `${uid}p`;
  const box = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), grid = useRef<HTMLDivElement>(null);
  const phone = usePhone();
  const [open, setOpen] = useState(false), [typing, setTyping] = useState<string | null>(null), [view, setView] = useState("2026-01"), [pick, setPick] = useState(false), [at, setAt] = useState("");
  const today = todayIst(), [day, clock] = split(now), chosen = DAY.test(day) ? day : "";
  const written = time ? (chosen ? `${showDay(chosen)}${clock ? `, ${clock}` : ""}` : now) : showDay(now);
  const good = !now || (time ? MOMENT.test(now) : DAY.test(now));

  useEffect(() => { input.current?.setCustomValidity(p.name && now && !good ? (chosen ? "Add the time, like 18:00" : "Write a date, like 27/08/2026") : ""); }, [p.name, now, good, chosen]);
  const read = (text: string): string => {
    const s = text.trim();
    if (!s || !time) return s && (readDay(s, today) ?? s);
    const m = /^(.*?)[,\s]+(?:at )?(\d{1,2}[:.]\d{2}(?: ?[ap]\.?m\.?)?|\d{1,2} ?[ap]\.?m\.?|noon)(?: ist)?$/i.exec(s), d = readDay(m ? m[1] : s, today);
    return d ? `${d}T${m ? readTime(m[2]) ?? "" : clock}` : s;
  };
  const settle = () => { if (typing !== null) { put(read(typing)); setTyping(null); } };
  const show = () => box.current?.matches(":popover-open") || box.current?.showPopover();
  const shut = () => { box.current?.hidePopover(); input.current?.focus(); };
  const go = (d: string) => { setAt(d); setView(monthOf(d)); setTimeout(() => grid.current?.querySelector<HTMLElement>(`[data-day="${d}"]`)?.focus()); };
  const choose = (d: string) => { setTyping(null); setAt(d); setView(monthOf(d)); if (time) put(`${d}T${clock}`); else { put(d); shut(); } };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -((new Date(at).getUTCDay() + 6) % 7), End: 6 - ((new Date(at).getUTCDay() + 6) % 7) }[e.key];
    const month = e.key === "PageUp" ? -1 : e.key === "PageDown" ? 1 : 0;
    if (step === undefined && !month) return;
    e.preventDefault();
    if (!month) return go(addDays(at, step!));
    const m = addMonths(monthOf(at), e.shiftKey ? month * 12 : month), last = addDays(`${addMonths(m, 1)}-01`, -1);
    go(`${m}-${at.slice(8)}` > last ? last : `${m}-${at.slice(8)}`);
  };
  const weeks = days(view), shown = [...weeks, ...Array.from({ length: 42 - weeks.length }, (_, i) => addDays(weeks.at(-1)!, i + 1))]; // always six rows, so the panel keeps its height
  const move = (n: number) => { const m = addMonths(view, pick ? n * 12 : n); setView(m); setAt(at.startsWith(m) ? at : `${m}-01`); };
  return (
    <div className="datebox" ref={wrap}>
      <input ref={input} id={p.id} type="text" inputMode={phone ? "none" : undefined} autoComplete="off" spellCheck={false} role="combobox" aria-haspopup="dialog" aria-expanded={open} aria-controls={pid} aria-label={p.label} aria-invalid={p.invalid || undefined} aria-describedby={p.describedBy} data-first={p.first ? "" : undefined} required={p.required}
        placeholder={time ? "dd/mm/yyyy, hh:mm" : "dd/mm/yyyy"} value={typing ?? written}
        onChange={(e) => { setTyping(e.target.value); const v = read(e.target.value); if (DAY.test(split(v)[0])) { setView(monthOf(split(v)[0])); setAt(split(v)[0]); } if (!p.name) put(v); }}
        onClick={show}
        onBlur={() => { settle(); p.onBlur?.(); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); show(); go(at || chosen || today); }
          if (e.key === "Enter" && typing !== null) { settle(); box.current?.hidePopover(); }
          if (e.key === "Tab") box.current?.hidePopover();
        }} />
      <button type="button" className="dateicon" tabIndex={-1} popoverTarget={pid} aria-label="Choose from a calendar"><Icon name="calendar" size={15} /></button>
      {field}
      <Panel id={pid} box={box} anchor={wrap} label={p.label ?? "Choose a date"} onOpen={(o) => { setOpen(o); setPick(false); if (o) { const d = chosen || today; setAt(d); setView(monthOf(d)); } }}>
        <header>
          <button type="button" className="datecap" aria-expanded={pick} aria-label={`${pick ? view.slice(0, 4) : monthName(view)}, choose a month`} onClick={() => setPick(!pick)}>{pick ? view.slice(0, 4) : monthName(view)}<Icon name="chevronDown" size={13} /></button>
          <button type="button" className="iconbtn" aria-label={pick ? "Previous year" : "Previous month"} onClick={() => move(-1)}><Icon name="chevronLeft" size={16} /></button>
          <button type="button" className="iconbtn" aria-label={pick ? "Next year" : "Next month"} onClick={() => move(1)}><Icon name="chevronRight" size={16} /></button>
        </header>
        {pick ? (
          <div className="datemonths">{Array.from({ length: 12 }, (_, i) => `${view.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`).map((m) => <button key={m} type="button" aria-pressed={chosen.startsWith(m)} data-now={today.startsWith(m) || undefined} onClick={() => { setView(m); setAt(`${m}-01`); setPick(false); }}>{monthName(m).slice(0, 3)}</button>)}</div>
        ) : (
          <>
            <div className="dateweek" aria-hidden="true">{["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <span key={d}>{d}</span>)}</div>
            <div className="dategrid" ref={grid} role="group" aria-label={monthName(view)} onKeyDown={keys}>
              {shown.map((d) => <button key={d} type="button" data-day={d} data-out={!d.startsWith(view) || undefined} aria-pressed={d === chosen} aria-current={d === today ? "date" : undefined} aria-label={longDay(d, true)} tabIndex={d === at ? 0 : -1} onClick={() => choose(d)}>{Number(d.slice(8))}</button>)}
            </div>
          </>
        )}
        <footer>
          {time ? <><span>Time, IST</span><TimeInput label="Time, IST" value={clock} change={(t) => put(`${chosen || today}T${t}`)} /><button type="button" className="btn sm primary" onClick={shut}>Done</button></>
            : <><button type="button" className="btn sm ghost" onClick={() => choose(today)}>Today</button>{!p.required && now && <button type="button" className="btn sm ghost" onClick={() => { setTyping(null); put(""); shut(); }}>Clear</button>}</>}
        </footer>
      </Panel>
    </div>
  );
}

const HALVES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const two = (n: number) => String(n).padStart(2, "0");
/** On a phone: the hour and the minutes side by side, because a finger cannot type and see the list at once. */
function Wheels({ now, put, done }: { now: string; put: (t: string) => void; done: () => void }) {
  const [h, m] = now ? now.split(":") : ["10", "00"], minutes = [...new Set([...Array.from({ length: 12 }, (_, i) => two(i * 5)), m])].sort();
  const column = (label: string, all: string[], on: string, take: (v: string) => string) => (
    <div role="listbox" aria-label={label}>{all.map((v) => <button key={v} type="button" role="option" aria-selected={v === on} data-on={v === on ? "" : undefined} onClick={() => put(take(v))}>{v}</button>)}</div>
  );
  return (
    <>
      <div className="wheelhead" aria-hidden="true"><span>Hour</span><span>Minutes</span></div>
      <div className="wheelrow">{column("Hour", Array.from({ length: 24 }, (_, i) => two(i)), h, (v) => `${v}:${m}`)}{column("Minutes", minutes, m, (v) => `${h}:${v}`)}</div>
      <button type="button" className="btn primary" onClick={done}>Done</button>
    </>
  );
}

export function TimeInput(p: Common) {
  const { now, put, field } = useKept(p), pid = `${useId()}p`;
  const box = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const phone = usePhone(), [open, setOpen] = useState(false), [typing, setTyping] = useState<string | null>(null);
  const good = !now || /^\d{2}:\d{2}$/.test(now), near = good && now ? `${now.slice(0, 3)}${now.slice(3) < "30" ? "00" : "30"}` : "10:00";
  useEffect(() => { input.current?.setCustomValidity(p.name && !good ? "Write a time, like 10:30" : ""); }, [p.name, good]);
  const focus = (t: string) => box.current?.querySelector<HTMLElement>(`[data-t="${t}"]`)?.focus();
  const show = () => box.current?.matches(":popover-open") || box.current?.showPopover();
  const settle = () => { if (typing !== null) { put(readTime(typing) ?? typing.trim()); setTyping(null); } };
  return (
    <div className="datebox timebox" ref={wrap}>
      <input ref={input} id={p.id} type="text" inputMode={phone ? "none" : undefined} autoComplete="off" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={pid} aria-label={p.label} aria-invalid={p.invalid || undefined} required={p.required} placeholder="hh:mm" value={typing ?? now}
        onChange={(e) => { setTyping(e.target.value); if (!p.name) { const t = readTime(e.target.value); if (t || !e.target.value) put(t ?? ""); } }}
        onClick={show} onBlur={() => { settle(); p.onBlur?.(); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); show(); setTimeout(() => focus(near)); }
          if (e.key === "Enter" && typing !== null) { settle(); box.current?.hidePopover(); }
          if (e.key === "Tab") box.current?.hidePopover();
        }} />
      <button type="button" className="dateicon" tabIndex={-1} popoverTarget={pid} aria-label="Choose from a list"><Icon name="clock" size={15} /></button>
      {field}
      <div ref={box} id={pid} popover="auto" role={phone ? "dialog" : "listbox"} aria-label="Time" className={`datepop timepop${phone ? " wheels" : ""}`}
        onBeforeToggle={(e) => { if (e.newState !== "open") return; const a = wrap.current!.getBoundingClientRect(), s = box.current!.style; s.left = `${a.left}px`; s.width = `${Math.max(104, a.width)}px`; s.top = `${a.bottom + 236 > innerHeight ? Math.max(8, a.top - 230) : a.bottom + 6}px`; }}
        onToggle={(e) => { const o = e.newState === "open"; setOpen(o); if (o) box.current?.querySelectorAll(`[data-t="${near}"], [data-on]`).forEach((b) => b.scrollIntoView({ block: "center" })); }}
        onKeyDown={(e) => {
          const i = HALVES.indexOf((document.activeElement as HTMLElement).dataset.t ?? ""), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: 47 }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          focus(HALVES[Math.max(0, Math.min(47, to))]);
        }}>
        {phone ? <Wheels now={good ? now : ""} put={(t) => { setTyping(null); put(t); }} done={() => { if (!now) put(near); box.current?.hidePopover(); }} /> : HALVES.map((t) => <button key={t} type="button" role="option" data-t={t} aria-selected={t === now} tabIndex={-1} onClick={() => { setTyping(null); put(t); box.current?.hidePopover(); input.current?.focus(); }}>{t}</button>)}
      </div>
    </div>
  );
}
