"use client";
/**
 * The sidebar. 240 px open, 56 px folded; 32 px rows, 16 px icons, 8 px radius, one 8 px gutter all round, so
 * an icon stays on the same line whether it is open or folded. On phones it is a drawer.
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useLayoutEffect, useOptimistic, useRef, useState } from "react";
import { typing } from "@/lib/keys";
import { toast } from "@/lib/toast";
import type { Shell } from "@/lib/views";
import { AccountMenu, Shortcuts } from "./AccountMenu";
import { AgentStatus } from "./AgentStatus";
import { CommandMenu } from "./CommandMenu";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { RUN_NOW, type RunNow } from "./RunLive";
import { alertHref } from "@/lib/orders";
import { isActive, navFor, type NavItem } from "./nav";

function fold() {
  const root = document.documentElement;
  const folded = root.dataset.side !== "collapsed";
  if (folded) root.dataset.side = "collapsed";
  else delete root.dataset.side;
  if (matchMedia("(max-width: 1100px)").matches) return; // on a tablet it is only for now
  document.cookie = `td_side=${folded ? "collapsed" : ""}; path=/; max-age=${folded ? 31_536_000 : 0}; samesite=lax`;
}

/** The sidebar's numbers, kept fresh: every 4 s while a run is going, otherwise every 30 s. */
function useShell(initial: Shell) {
  const [shell, setShell] = useState(initial);
  const latest = useRef(initial);
  const router = useRouter();
  const refresh = useCallback(async () => {
    const r = await fetch("/api/shell").catch(() => null);
    if (!r?.ok) return;
    const now = (await r.json()) as Shell;
    const before = latest.current;
    latest.current = now;
    setShell(now);
    if (before.run && !now.run && document.querySelector("[data-refresh-on-run-end]")) router.refresh();
    if (now.lastNote <= before.lastNote) return;
    const n = await fetch(`/api/notifications?after=${before.lastNote}`).catch(() => null);
    if (!n?.ok) return;
    type Note = { key: string | null; kind: string; title: string; body: string; tender_id: string | null };
    // the page someone is on already shows its own news
    const fresh = ((await n.json()) as { items: Note[] }).items.filter((x) => !x.tender_id || location.pathname !== alertHref(x.key ?? "", x.tender_id));
    // several at once are one message: a corner full of cards is read by nobody
    if (fresh.length > 1) {
      const first = fresh.slice(0, 2).map((x) => x.title.split(":")[0]).join(", "), more = fresh.length - 2;
      return toast(`${fresh.length} new notifications`, { text: more > 0 ? `${first} and ${more} more` : first, tone: fresh.some((x) => x.kind === "alert" || x.kind === "deadline") ? "warn" : "info", action: { label: "See all", href: "/notifications" }, ms: 8000 });
    }
    for (const x of fresh) {
      toast(x.title, {
        text: x.body ? x.body.slice(0, 140) : undefined,
        tone: x.kind === "alert" || x.kind === "deadline" ? "warn" : "info",
        action: x.tender_id ? { label: "Open", href: alertHref(x.key ?? "", x.tender_id) } : { label: "View", href: "/notifications" },
        ms: 8000,
      });
    }
  }, [router]);
  const running = !!shell.run;
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && void refresh(), running ? 4000 : 30_000);
    return () => clearInterval(t);
  }, [running, refresh]);
  // While a run goes, its stage, time and spending are asked every second and told to the page (LiveCost); the run's own page asks for itself.
  const runId = shell.run?.runId, sees = (shell.can ?? []).includes("activity.see");
  useEffect(() => {
    if (!runId || !sees) return;
    let heard = 0, mine = false;
    const on = (e: Event) => {
      const run = (e as CustomEvent<RunNow>).detail.run;
      if (!mine) heard = Date.now();
      if (run?.runId === runId) setShell((s) => (s.run ? { ...s, run } : s));
    };
    addEventListener(RUN_NOW, on);
    const t = setInterval(async () => {
      if (document.hidden || Date.now() - heard < 3000) return;
      const r = await fetch("/api/run/status").catch(() => null), d = r?.ok ? ((await r.json()) as { run: RunNow["run"] }) : null;
      if (!d?.run) return;
      mine = true;
      dispatchEvent(new CustomEvent(RUN_NOW, { detail: { run: d.run, online: true } satisfies RunNow }));
      mine = false;
    }, 1000);
    return () => {
      removeEventListener(RUN_NOW, on);
      clearInterval(t);
    };
  }, [runId, sees]);
  return { shell, refresh };
}

/** The highlight glides from the item that was open to the one that is; it lives inside the open item, so it is always in place. */
function useGlide(open: string | undefined) {
  const nav = useRef<HTMLElement>(null);
  const before = useRef(open);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = open;
    if (!open || was === open || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const at = (href?: string) => nav.current?.querySelector<HTMLElement>(`.nav-item[href="${href}"]`);
    const from = at(was), to = at(open), pill = to?.querySelector<HTMLElement>(".nav-pill");
    if (!to || !pill) return;
    const start = from ? { transform: `translateY(${from.offsetTop - to.offsetTop}px)` } : { opacity: 0 };
    pill.animate([start, from ? { transform: "none" } : { opacity: 1 }], { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  }, [open]);
  return nav;
}

export function Sidebar({ initial }: { initial: Shell }) {
  const { shell, refresh } = useShell(initial);
  const path = usePathname();
  // The item lights up at the click; if the page takes a moment, or the move is given up, `path` has the last word.
  const [at, go] = useOptimistic(path);
  const can = shell.can ?? [], viewer = !can.includes("tenders.edit"), menu = navFor(can);
  const nav = useGlide(menu.flatMap((g) => g.items).find((l) => isActive(l, at))?.href);
  const head = (href: string) => startTransition(() => go(href));
  const [search, setSearch] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [warm, setWarm] = useState(false);
  const [keys, setKeys] = useState(false);

  // Once the first page has settled, fetch the others, so a click shows them at once.
  useEffect(() => {
    const t = setTimeout(() => setWarm(true), 1200);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    setDrawer(false);
    void refresh();
  }, [path, refresh]);
  useEffect(() => {
    const ac = new AbortController();
    document.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch((s) => !s);
      } else if (mod && e.key.toLowerCase() === "b" && !typing(e.target)) {
        e.preventDefault();
        fold();
      } else if (e.key === "/" && !mod && !typing(e.target)) {
        e.preventDefault();
        setSearch(true);
      } else if (e.key === "Escape") {
        setDrawer(false);
          }
    }, { signal: ac.signal });
    return () => ac.abort();
  }, []);

  const item = (l: NavItem) => {
    const n = l.count?.(shell) ?? 0;
    const open = isActive(l, at);
    return (
      <Link key={l.href} className="nav-item" href={l.href} prefetch={warm ? true : null} onNavigate={() => head(l.href)} aria-current={open ? "page" : undefined} data-tip={l.label}>
        {open && <i className="nav-pill" />}
        <Icon name={l.icon} />
        <span className="nav-label">{l.label}</span>
        {n > 0 && <span className={`nav-count${l.fresh ? " fresh" : ""}`}>{n > 99 ? "99+" : n}</span>}
      </Link>
    );
  };
  return (
    <>
      <header className="phonebar">
        <Link className="side-brand" href="/"><Logo size={22} /><b>Tender desk</b></Link>
        <span className="phonebar-end">{!viewer && <Link className="iconbtn" href="/add" aria-label="Add a tender"><Icon name="plus" size={18} /></Link>}<button className="iconbtn" type="button" aria-label="Search" onClick={() => setSearch(true)}><Icon name="search" size={17} /></button></span>
      </header>
      <nav className="tabbar" aria-label="Main, short">
        {menu[0].items.filter((l) => !l.more).map((l) => {
          const n = l.count?.(shell) ?? 0;
          return (
            <Link key={l.href} href={l.href} prefetch={warm ? true : null} onNavigate={() => head(l.href)} aria-current={isActive(l, at) ? "page" : undefined}>
              <span><Icon name={l.icon} size={20} />{n > 0 && l.fresh && <b>{n > 99 ? "99+" : n}</b>}</span>{l.label}
            </Link>
          );
        })}
        <button type="button" aria-expanded={drawer} aria-current={menu.some((g, i) => g.items.some((l) => (i > 0 || l.more) && isActive(l, at))) ? "page" : undefined} onClick={() => setDrawer(true)}>
          <span><Icon name="menu" size={20} />{shell.unread > 0 && <i aria-label="Unread notifications" />}</span>More
        </button>
      </nav>
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
      <aside className={`side${drawer ? " open" : ""}`}>
        <div className="side-top">
          <Link className="side-brand" href="/" aria-label="Tender desk, all tenders">
            <Logo size={24} />
            <span className="nav-label"><b>Tender desk</b><small>Demo Furniture Works</small></span>
          </Link>
          <button className="iconbtn side-fold" type="button" onClick={fold} aria-label="Fold or open the sidebar" title="Fold or open (⌘ B)"><Icon name="panelLeft" /></button>
        </div>
        <div className="side-actions">
          <button className="side-search" type="button" onClick={() => setSearch(true)} data-tip="Search">
            <Icon name="search" />
            <span className="nav-label">Search</span>
            <kbd>⌘K</kbd>
          </button>
          {!viewer && <Link className="side-add" href="/add" aria-label="Add a tender" data-tip="Add a tender"><Icon name="plus" /></Link>}
        </div>
        <nav className="side-nav" aria-label="Main" ref={nav}>
          {menu.map((g, i) => (
            <div className="nav-group" key={g.title ?? i} role="group" aria-label={g.title}>
              {g.title && <span className="nav-title">{g.title}</span>}
              {g.items.map(item)}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <AgentStatus shell={shell} refresh={refresh} />
          <AccountMenu user={shell.user} role={shell.roleName} own={shell.own} shortcuts={() => setKeys(true)} />
        </div>
      </aside>
      {keys && <Shortcuts close={() => setKeys(false)} />}
      {search && <CommandMenu can={can} close={() => setSearch(false)} />}
    </>
  );
}
