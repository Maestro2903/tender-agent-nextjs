"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

export interface Tab {
  id: string;
  label: string;
  count?: number;
  hot?: boolean;
  body: ReactNode;
}

/** Tabs whose panels stay in the page; the address keeps the open one, so a link or a reload comes back to it. */
export function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  const [at, setAt] = useState(tabs[0].id);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const read = () => {
      const h = location.hash.slice(1);
      if (tabs.some((t) => t.id === h)) setAt(h);
    };
    read();
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
    // the ids are the same for every tender
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // On a narrow screen the row scrolls; keep the open tab in sight.
  useEffect(() => {
    const row = list.current, tab = document.getElementById(`tab-${at}`);
    if (row && tab && row.scrollWidth > row.clientWidth) row.scrollTo({ left: tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2 });
  }, [at]);
  const open = (id: string) => {
    setAt(id);
    history.replaceState(null, "", `#${id}`);
  };
  return (
    <>
      <div className="tabs" role="tablist" aria-label={label} ref={list}>
        {tabs.map((t, i) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={at === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={at === t.id ? 0 : -1}
            onClick={() => open(t.id)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (!step) return;
              const n = (i + step + tabs.length) % tabs.length;
              open(tabs[n].id);
              (list.current!.children[n] as HTMLElement).focus();
            }}
          >
            {t.label}
            {t.count !== undefined && <span className={`count${t.hot ? " hot" : ""}`}>{t.count}</span>}
          </button>
        ))}
      </div>
      {tabs.map((t) => <div key={t.id} role="tabpanel" id={`panel-${t.id}`} aria-labelledby={`tab-${t.id}`} className="stack tabpanel" hidden={at !== t.id}>{t.body}</div>)}
    </>
  );
}
