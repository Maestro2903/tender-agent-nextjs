"use client";
/** The two menus of the sidebar: the company's at the top, the person's at the bottom. One shape, one behaviour. */
import Link from "next/link";
import { useId, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

interface SideMenuProps {
  label: string; // what the menu is, for a screen reader
  mark: ReactNode;
  name: string;
  note: string;
  up?: boolean; // opens above its button
  onOpen?: () => void;
  children: (close: () => void) => ReactNode;
}
export function SideMenu({ label, mark, name, note, up, onOpen, children }: SideMenuProps) {
  const id = useId(), button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const items = () => [...box.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
  const who = <><span className="sidemark">{mark}</span><span className="nav-label"><b>{name}</b><small>{note}</small></span></>;
  return (
    <>
      <button ref={button} type="button" className={`sidemenu${up ? "" : " top"}`} popoverTarget={id} aria-haspopup="menu" aria-label={`${label}: ${name}, ${note}`} data-tip={name}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          box.current!.showPopover();
          items().at(e.key === "ArrowDown" ? 0 : -1)?.focus();
        }}>
        {who}
        <Icon name="chevronsUpDown" size={14} className="account-chev" />
      </button>
      <div ref={box} id={id} popover="auto" role="menu" aria-label={label} className="acct"
        onBeforeToggle={(e) => {
          if (e.newState !== "open") return;
          onOpen?.();
          const b = button.current!.getBoundingClientRect(), s = box.current!.style;
          s.left = `${b.left}px`;
          if (up) s.bottom = `${innerHeight - b.top + 6}px`;
          else s.top = `${b.bottom + 6}px`;
        }}
        onKeyDown={(e) => {
          const all = items(), at = all.indexOf(document.activeElement as HTMLElement);
          const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          all.at(to % all.length)?.focus();
        }}>
        <div className="acct-who">{who}</div>
        {children(() => box.current?.hidePopover())}
      </div>
    </>
  );
}

export const SideLink = ({ href, icon, children, close }: { href: string; icon: IconName; children: ReactNode; close: () => void }) =>
  <Link role="menuitem" href={href} onClick={close}><Icon name={icon} />{children}</Link>;
