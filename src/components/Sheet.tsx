"use client";
/** A panel from the right for adding or changing one record, with the page still in view behind it. */
import { useEffect, useRef, type ReactNode } from "react";
import { confirmDialog } from "@/lib/confirm";
import { Icon } from "./Icon";

export function Sheet({ title, about, close, dirty, wide, children }: { title: string; about?: string; close: () => void; dirty?: () => boolean; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    d.querySelector<HTMLElement>("[data-first], .fform input, .fform textarea, .fform select")?.focus();
    return () => d.close();
  }, []);
  const leave = async () => {
    if (dirty?.() && !(await confirmDialog({ title: "Leave without saving?", text: "What you typed here will be lost.", action: "Leave", danger: true }))) return;
    close();
  };
  return (
    <dialog
      ref={ref}
      className={`sheet${wide ? " wide" : ""}`}
      aria-label={title}
      onCancel={(e) => {
        if (e.target !== ref.current) return; // a menu or file picker inside closed, not the sheet
        e.preventDefault();
        void leave();
      }}
      onMouseDown={(e) => e.target === ref.current && void leave()}
    >
      <div className="sheet-in">
        <header><div><h2>{title}</h2>{about && <p>{about}</p>}</div><button type="button" className="iconbtn" aria-label="Close" onClick={() => void leave()}><Icon name="x" size={16} /></button></header>
        {children}
      </div>
    </dialog>
  );
}
