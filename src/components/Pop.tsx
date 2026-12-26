"use client";
/** A button with a small form under it. In the top layer, so nothing cuts it off; on a phone it comes from the bottom. */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export function Pop({ icon, label, open, children }: { icon: IconName; label: string; open?: boolean; children: ReactNode }) {
  const id = useId(), button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) box.current?.showPopover(); }, [open]);
  return (
    <>
      <button ref={button} type="button" className="btn primary popbtn" popoverTarget={id} aria-haspopup="dialog"><Icon name={icon} size={15} />{label}</button>
      <div ref={box} id={id} popover="auto" role="dialog" aria-label={label} className="popbox" onToggle={(e) => {
        if (e.newState !== "open") return;
        const b = button.current!.getBoundingClientRect(), d = box.current!, left = b.left + d.offsetWidth > innerWidth - 12 ? b.right - d.offsetWidth : b.left;
        d.style.left = `${Math.max(12, left)}px`;
        d.style.top = `${Math.max(8, Math.min(b.bottom + 8, innerHeight - d.offsetHeight - 8))}px`;
      }}>{children}</div>
    </>
  );
}
