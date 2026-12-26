"use client";
/**
 * Where one thing is added or changed. A small task is a dialog in the middle, as tall as what is in it. A long record
 * (`side`) is a panel from the right, with the page still in view beside it. On a phone both come from the bottom.
 * What is shown only once (`once`: a password, recovery codes) closes with its own button and in no other way.
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { confirmDialog } from "@/lib/confirm";
import { leaving } from "@/lib/leaving";
import { byTouch } from "@/lib/phone";
import { Icon } from "./Icon";

export function Sheet({ title, about, close, dirty, wide, side, once, children }: { title: string; about?: string; close: () => void; dirty?: () => boolean; wide?: boolean; side?: boolean; once?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    if (byTouch()) d.focus(); // the form first, the keyboard when a field is tapped
    else d.querySelector<HTMLElement>("[data-first], .fform input, .fform textarea, .fform select")?.focus();
    return () => {
      leaving(d);
      d.close();
    };
  }, []);
  const leave = async () => {
    if (once) return;
    if (dirty?.() && !(await confirmDialog({ title: "Leave without saving?", text: "What you typed here will be lost.", action: "Leave", danger: true }))) return;
    close();
  };
  // placed in the page itself, so it takes nothing from the table or list its button is in
  return createPortal(
    <dialog
      ref={ref}
      tabIndex={-1}
      {...(once ? { closedby: "none" } : {})}
      className={`sheet${side ? "" : " box"}${wide ? " wide" : ""}`}
      aria-label={title}
      onCancel={(e) => {
        if (e.target !== ref.current) return; // a menu or file picker inside closed, not the sheet
        e.preventDefault();
        void leave();
      }}
      onMouseDown={(e) => e.target === ref.current && void leave()}
    >
      <div className="sheet-in">
        <header><div><h2>{title}</h2>{about && <p>{about}</p>}</div>{!once && <button type="button" className="iconbtn" aria-label="Close" onClick={() => void leave()}><Icon name="x" size={16} /></button>}</header>
        {children}
      </div>
    </dialog>,
    document.querySelector(".main") ?? document.body,
  );
}
