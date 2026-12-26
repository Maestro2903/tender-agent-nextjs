"use client";
/** ⌘K: go to a page or a tender from anywhere. Arrow keys move, Enter opens, Esc closes. */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { tidyTitle } from "@/lib/format";
import { Icon, type IconName } from "./Icon";
import { navFor } from "./nav";

type Hit = { tender_id: string; title: string; ref_no: string; score: number | null };
interface Row {
  href: string;
  label: string;
  icon: IconName;
  note?: string;
  group: string;
}

export function CommandMenu({ can, close }: { can: string[]; close: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [at, setAt] = useState(0);
  const term = q.trim().toLowerCase();

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    setAt(0);
    if (term.length < 2) return setHits([]);
    const ac = new AbortController();
    const t = setTimeout(async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ac.signal }).catch(() => null);
      if (r?.ok) setHits(((await r.json()) as { tenders: Hit[] }).tenders);
    }, 150);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [term]);

  const pages: Row[] = [
    ...navFor(can).flatMap((g) => g.items.map((i) => ({ href: i.href, label: i.label, icon: i.icon, group: "Go to" }))),
    { href: "/settings", label: "Settings", icon: "settings", group: "Go to" },
    { href: "/trash", label: "Trash", icon: "trash", group: "Go to" },
    ...(!can.includes("tenders.edit") ? [] : [{ href: "/add", label: "Add a tender", icon: "plus" as const, group: "Go to" }]),
  ];
  const rows: Row[] = [
    ...hits.map((h) => ({ href: `/tenders/${encodeURIComponent(h.tender_id)}`, label: tidyTitle(h.title) || h.ref_no, icon: "file" as const, note: h.score === null ? h.ref_no : `${h.ref_no} · ${h.score}`, group: "Tenders" })),
    ...pages.filter((p) => !term || p.label.toLowerCase().includes(term)),
    ...(term ? [{ href: `/?lane=all&q=${encodeURIComponent(q.trim())}`, label: `Search tenders for “${q.trim()}”`, icon: "search" as const, group: "Tenders" }] : []),
  ];
  const go = (r: Row | undefined) => {
    if (!r) return;
    close();
    router.push(r.href);
  };

  return (
    <dialog ref={dialog} className="cmd" aria-label="Search" onClose={close} onClick={(e) => e.target === dialog.current && close()}>
      <div className="cmd-box">
        <label className="cmd-input">
          <Icon name="search" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search tenders, or jump to a page"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmd-list"
            aria-activedescendant={rows.length ? `cmd-${at}` : undefined}
            aria-label="Search tenders, or jump to a page"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const next = (at + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % Math.max(1, rows.length);
                setAt(next);
                document.getElementById(`cmd-${next}`)?.scrollIntoView({ block: "nearest" });
              } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                go(rows[at]);
              }
            }}
          />
          <kbd>Esc</kbd><button type="button" className="cmd-cancel" onClick={() => dialog.current?.close()}>Cancel</button>
        </label>
        <div className="cmd-list" id="cmd-list" role="listbox" aria-label="Results">
          {rows.map((r, i) => (
            <div key={r.href + r.label}>
              {r.group !== rows[i - 1]?.group && <span className="nav-title">{r.group}</span>}
              <button type="button" id={`cmd-${i}`} role="option" aria-selected={i === at} tabIndex={-1} onMouseMove={() => setAt(i)} onClick={() => go(r)}>
                <Icon name={r.icon} /><span>{r.label}</span>{r.note && <small className="mono">{r.note}</small>}
              </button>
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
}
