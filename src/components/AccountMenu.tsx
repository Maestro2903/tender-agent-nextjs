"use client";
/** Who is signed in, and what belongs to them: theme, settings, trash, sign out. */
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { initials } from "@/lib/format";
import { Icon } from "./Icon";

type Theme = "system" | "light" | "dark";
const THEMES: { id: Theme; label: string; icon: "monitor" | "sun" | "moon" }[] = [{ id: "system", label: "System", icon: "monitor" }, { id: "light", label: "Light", icon: "sun" }, { id: "dark", label: "Dark", icon: "moon" }];

function setTheme(t: Theme) {
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  try {
    if (t === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", t);
  } catch {} // private window: it lasts until the page is closed
}

export function AccountMenu({ user, role: may, own, shortcuts }: { user: string; role: "admin" | "member" | "viewer"; own?: boolean; shortcuts: () => void }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [theme, show] = useState<Theme>("system");
  const role = { admin: "Admin", member: "Member", viewer: "Can view" }[may];
  const close = () => box.current?.hidePopover();
  return (
    <>
      <button ref={button} type="button" className="account" popoverTarget={id} aria-haspopup="menu" data-tip={user}>
        <span className="avatar">{initials(user)}</span>
        <span className="nav-label"><b>{user}</b><small>{role}</small></span>
        <Icon name="chevronsUpDown" size={14} className="account-chev" />
      </button>
      <div ref={box} id={id} popover="auto" role="menu" aria-label="Account" className="acct"
        onBeforeToggle={(e) => {
          if (e.newState !== "open") return;
          show((document.documentElement.dataset.theme as Theme) ?? "system");
          const b = button.current!.getBoundingClientRect();
          box.current!.style.left = `${b.left}px`;
          box.current!.style.bottom = `${innerHeight - b.top + 6}px`;
        }}
        onKeyDown={(e) => {
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const f = [...box.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
          f[(f.indexOf(document.activeElement as HTMLElement) + step + f.length) % f.length]?.focus();
        }}>
        <div className="acct-who"><span className="avatar">{initials(user)}</span><span><b>{user}</b><small>{role}</small></span></div>
        <hr />
        <Link role="menuitem" href="/settings" onClick={close}><Icon name="settings" />Settings</Link>
        <Link role="menuitem" href="/trash" onClick={close}><Icon name="trash" />Trash</Link>
        {own && <Link role="menuitem" href="/password" onClick={close}><Icon name="shield" />Change password</Link>}
        <button role="menuitem" type="button" onClick={() => { close(); shortcuts(); }}><Icon name="keyboard" />Keyboard shortcuts</button>
        <hr />
        <div className="acct-theme"><span id={`${id}t`}>Theme</span>
          <div role="radiogroup" aria-labelledby={`${id}t`}>{THEMES.map((t) => <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} aria-label={t.label} title={t.label} onClick={() => { setTheme(t.id); show(t.id); }}><Icon name={t.icon} size={14} /></button>)}</div>
        </div>
        <hr />
        <form method="post" action="/api/logout"><button role="menuitem" type="submit"><Icon name="logout" />Log out</button></form>
      </div>
    </>
  );
}

const KEYS: [string, string[]][] = [["Search or go to", ["⌘", "K"]], ["Search", ["/"]], ["Previous and next record, or page of a list", ["[", "]"]], ["Fold the sidebar", ["⌘", "B"]], ["Inbox: move up and down", ["K", "J"]], ["Inbox: select", ["X"]], ["Inbox: snooze until tomorrow", ["H"]], ["Close a panel", ["Esc"]]];
export function Shortcuts({ close }: { close: () => void }) {
  return (
    <dialog className="keys" aria-labelledby="keys-h" ref={(d) => { if (d && !d.open) d.showModal(); }} onClose={close} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <header><h2 id="keys-h">Keyboard shortcuts</h2><button type="button" className="iconbtn" aria-label="Close" onClick={(e) => e.currentTarget.closest("dialog")!.close()}><Icon name="x" size={16} /></button></header>
      <dl>{KEYS.map(([what, keys]) => <div key={what}><dt>{what}</dt><dd>{keys.map((k) => <kbd key={k}>{k}</kbd>)}</dd></div>)}</dl>
    </dialog>
  );
}
