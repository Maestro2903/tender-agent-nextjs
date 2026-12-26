"use client";
/** The "…" button beside a record and its menu. In the top layer, so a table or card cannot clip it. */
import { Fragment, useId, useRef } from "react";
import { Icon, type IconName } from "./Icon";

export interface MenuItem {
  label: string;
  icon: IconName;
  run?: () => void;
  href?: string;
  danger?: boolean;
  off?: string; // why it cannot be used now
}

export function Menu({ label, items, className = "iconbtn", children }: { label: string; items: (MenuItem | false)[]; className?: string; children?: React.ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const list = items.filter((x): x is MenuItem => !!x);
  const focusables = () => [...box.current!.querySelectorAll<HTMLElement>("[role=menuitem]:not([aria-disabled])")];
  const place = () => {
    if (CSS.supports("position-area: bottom")) return; // the stylesheet does it, even before this script has loaded
    const b = button.current!.getBoundingClientRect();
    const s = box.current!.style;
    const h = list.length * 32 + 24;
    s.left = `${Math.max(8, Math.min(b.right - 208, innerWidth - 216))}px`;
    s.top = b.bottom + h > innerHeight ? `${Math.max(8, b.top - h)}px` : `${b.bottom + 4}px`;
  };
  return (
    <>
      <button ref={button} type="button" className={className} aria-label={children ? undefined : label} title={children ? undefined : label} aria-haspopup="menu" popoverTarget={id} onClick={(e) => e.stopPropagation()}>{children ?? <Icon name="more" size={16} />}</button>
      <div
        ref={box}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className="menu"
        onBeforeToggle={(e) => e.newState === "open" && place()}
        onToggle={(e) => e.newState === "open" && focusables()[0]?.focus({ preventScroll: true })}
        onKeyDown={(e) => {
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const f = focusables();
          f[(f.indexOf(document.activeElement as HTMLElement) + step + f.length) % f.length]?.focus();
        }}
      >
        {list.map((x) => (
          <Fragment key={x.label}>
            {x.danger && <hr />}
            {x.href ? (
              <a role="menuitem" href={x.href} onClick={() => box.current?.hidePopover()}><Icon name={x.icon} size={15} />{x.label}</a>
            ) : (
              <button type="button" role="menuitem" className={x.danger ? "danger" : undefined} aria-disabled={x.off ? true : undefined} title={x.off} onClick={() => {
                if (x.off) return;
                box.current?.hidePopover();
                x.run?.();
              }}><Icon name={x.icon} size={15} />{x.label}</button>
            )}
          </Fragment>
        ))}
      </div>
    </>
  );
}
