"use client";
/** Who is signed in, and what is theirs alone: sign-in, phone alerts, theme, log out. */
import { useEffect, useId, useState } from "react";
import { initials } from "@/lib/format";
import { Icon } from "./Icon";
import { SideLink, SideMenu } from "./SideMenu";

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

/** System, light or dark. Drawn after the page is up, because only the browser knows which is on. */
export function ThemePicker({ labelledBy }: { labelledBy?: string }) {
  const [theme, show] = useState<Theme>("system");
  useEffect(() => show((document.documentElement.dataset.theme as Theme) ?? "system"), []);
  return <div className="themes" role="radiogroup" aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : "Theme"}>{THEMES.map((t) => <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} aria-label={t.label} title={t.label} onClick={() => { setTheme(t.id); show(t.id); }}><Icon name={t.icon} size={14} /></button>)}</div>;
}

export function AccountMenu({ user, role, shortcuts }: { user: string; role: string; shortcuts: () => void }) {
  const id = useId();
  return (
    <SideMenu label="Your account" mark={<span className="avatar">{initials(user)}</span>} name={user} note={role} up>
      {(close) => <>
        <SideLink href="/settings/signin" icon="lock" close={close}>Sign-in and security</SideLink>
        <SideLink href="/settings/phone" icon="phone" close={close}>Phone alerts</SideLink>
        <button role="menuitem" type="button" onClick={() => { close(); shortcuts(); }}><Icon name="keyboard" />Keyboard shortcuts</button>
        <hr />
        <div className="acct-theme"><span id={id}>Theme</span>
          <ThemePicker labelledBy={id} />
        </div>
        <hr />
        <form method="post" action="/api/logout"><button role="menuitem" type="submit"><Icon name="logout" />Log out</button></form>
      </>}
    </SideMenu>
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
