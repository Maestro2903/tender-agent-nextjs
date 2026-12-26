"use client";
/**
 * Pick a tender: a searchable popover, because many tenders share a title. Each row carries what tells them
 * apart (score, buyer, number, closing date). It opens in the browser's top layer, so nothing can clip it.
 */
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { deadline, tidyTitle } from "@/lib/format";
import type { TenderOption } from "@/lib/views";
import { byTouch } from "@/lib/phone";
import { Icon, type IconName } from "./Icon";
import { ScoreRing } from "./ScoreRing";

interface Props {
  label: string;
  icon: IconName;
  className: string;
  options: TenderOption[];
  /** The page to open; the chosen tender's id goes on the end. */
  href: string;
}

export function TenderPicker({ label, icon, className, options, href }: Props) {
  const router = useRouter();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = open ? options.filter((o) => words.every((w) => `${o.title} ${o.ref_no} ${o.buyer_org}`.toLowerCase().includes(w))) : [];

  /** Under the button when there is room, above it when not; on a phone it is a sheet (see surface.css). */
  const place = () => {
    const b = button.current!.getBoundingClientRect();
    const s = box.current!.style;
    const below = innerHeight - b.bottom - 16;
    const up = below < 380 && b.top > below;
    s.setProperty("--x", `${Math.max(12, Math.min(b.left, innerWidth - 460 - 12))}px`);
    s.setProperty("--top", up ? "auto" : `${b.bottom + 6}px`);
    s.setProperty("--bottom", up ? `${innerHeight - b.top + 6}px` : "auto");
    s.setProperty("--room", `${Math.min(420, up ? b.top - 16 : below)}px`);
  };
  const move = (to: number) => {
    const n = Math.max(0, Math.min(rows.length - 1, to));
    setAt(n);
    list.current?.children[n]?.scrollIntoView({ block: "nearest" });
  };
  const choose = (o: TenderOption | undefined) => {
    if (!o) return;
    box.current?.hidePopover();
    router.push(`${href}${encodeURIComponent(o.tender_id)}`);
  };

  return (
    <>
      <button ref={button} type="button" className={className} popoverTarget={id} aria-haspopup="listbox" aria-expanded={open}><Icon name={icon} size={14} />{label}</button>
      <div
        ref={box}
        id={id}
        popover="auto"
        className="picker"
        onBeforeToggle={(e) => e.newState === "open" && place()}
        onToggle={(e) => {
          const now = e.newState === "open";
          setOpen(now);
          setQ("");
          setAt(0);
          if (now && !byTouch()) input.current?.focus();
        }}
      >
        <div className="picker-search">
          <Icon name="search" size={15} />
          <input
            ref={input}
            role="combobox"
            aria-label="Search tenders"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-activedescendant={rows.length ? `${id}-${at}` : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="Title, buyer or bid number"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
              list.current?.scrollTo(0, 0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "ArrowDown") move(at + 1);
              else if (e.key === "ArrowUp") move(at - 1);
              else if (e.key === "Enter") choose(rows[at]);
              else return;
              e.preventDefault();
            }}
          />
          <small>{rows.length}</small>
        </div>
        <div className="picker-list" ref={list} role="listbox" id={`${id}-list`} aria-label="Tenders">
          {rows.map((o, i) => {
            const d = deadline(o.bid_end_at);
            return (
              <div key={o.tender_id} id={`${id}-${i}`} role="option" aria-selected={i === at} className="picker-row" onPointerMove={() => i !== at && setAt(i)} onClick={() => choose(o)}>
                <ScoreRing score={o.score} size={30} />
                <span>
                  <b>{tidyTitle(o.title) || o.ref_no}</b>
                  <small>{[o.ref_no, o.buyer_org].filter(Boolean).join(" · ")}</small>
                </span>
                {d && <time>{d.text}</time>}
              </div>
            );
          })}
        </div>
        {open && !rows.length && <p className="picker-none">No open tender matches “{q}”.</p>}
      </div>
    </>
  );
}
