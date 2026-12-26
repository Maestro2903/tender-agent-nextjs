"use client";
/**
 * On a phone, what is not in the bar at the bottom. It rises from the bar, near the thumb, and goes away with a pull
 * down, a tap beside it, Escape or the Back button.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { initials } from "@/lib/format";
import { leaving } from "@/lib/leaving";
import type { Shell } from "@/lib/views";
import { ThemePicker } from "./AccountMenu";
import { AgentStatus } from "./AgentStatus";
import { Icon, type IconName } from "./Icon";
import { isActive, navFor } from "./nav";

interface Tile { href: string; label: string; icon: IconName; n?: number; on: boolean }

export function MoreSheet({ shell, at, refresh, close }: { shell: Shell; at: string; refresh: () => Promise<void>; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const can = shell.can ?? [];
  const router = useRouter(), next = useRef(""), pushed = useRef(false);
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    if (!pushed.current) history.pushState(history.state, ""); // Back closes the panel and stays on the page
    pushed.current = true;
    const back = () => {
      close();
      if (next.current) router.push(next.current);
    };
    addEventListener("popstate", back);
    return () => {
      removeEventListener("popstate", back);
      leaving(d);
      d.close();
    };
  }, [close, router]);
  const leave = () => history.back();
  /** A link first closes the panel, so that Back from the new page comes to this one. */
  const follow = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const to = a.getAttribute("href")!;
    next.current = to === location.pathname ? "" : to;
    leave();
  };

  const pages: Tile[] = navFor(can).flatMap((g, i) => g.items.filter((l) => i > 0 || l.more)).map((l) => ({ href: l.href, label: l.label, icon: l.icon, n: l.href === "/notifications" ? shell.unread : 0, on: isActive(l, at) }));
  const rest: (Tile | false)[] = [
    can.includes("people") && { href: "/settings/people", label: "People", icon: "user", on: at.startsWith("/settings/people") },
    { href: can.includes("settings.see") ? "/settings" : "/settings/signin", label: "Settings", icon: "settings", on: at.startsWith("/settings") && !at.startsWith("/settings/people") },
    { href: "/trash", label: "Trash", icon: "trash", on: at === "/trash" },
  ];
  const tile = (l: Tile): ReactNode => (
    <Link key={l.href} href={l.href} aria-current={l.on ? "page" : undefined}>
      <span><Icon name={l.icon} size={20} />{!!l.n && <b>{l.n > 99 ? "99+" : l.n}</b>}</span>{l.label}
    </Link>
  );
  return (
    <dialog ref={ref} className="moresheet" aria-label="More" onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); leave(); }} onClick={(e) => e.target === ref.current && leave()}>
      <div className="more-in" onClickCapture={follow}>
        <header><h2>{shell.company || "Tender desk"}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={leave}><Icon name="x" size={17} /></button></header>
        <nav className="more-grid" aria-label="More pages">{[...pages, ...rest.filter((x): x is Tile => !!x)].map(tile)}</nav>
        <AgentStatus shell={shell} refresh={refresh} />
        <div className="more-me">
          <span className="avatar">{initials(shell.user)}</span>
          <span><b>{shell.user}</b><small>{shell.roleName}</small></span>
          <ThemePicker />
          <form method="post" action="/api/logout"><button type="submit" className="iconbtn" aria-label="Log out" title="Log out"><Icon name="logout" size={17} /></button></form>
        </div>
      </div>
    </dialog>
  );
}
