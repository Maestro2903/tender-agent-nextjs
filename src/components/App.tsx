/** The frame round every page: the sidebar (or the bar on phones), the run card and the page itself. */
import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { initials } from "../lib/auth";
import { since, usd } from "../lib/format";
import type { Shell } from "../lib/views";
import { css } from "../web/page";
import { DeskClient } from "./DeskClient";
import { Icon } from "./Icon";
import { Logo } from "./Logo";

interface Props {
  shell: Shell;
  title: string;
  nav?: "board" | "runs" | "ask" | "catalogue" | "company" | "settings" | "add" | "notifications" | "";
  reloadOnRunEnd?: boolean;
  /** Table pages: the page fits the window and only the table scrolls (header and filters stay put). */
  fill?: boolean;
  children: ReactNode;
}

export async function App({ shell, title, nav = "", reloadOnRunEnd = false, fill = false, children }: Props) {
  const { user, run, lastRun } = shell;
  const viewer = shell.role === "viewer";
  const folded = (await cookies()).get("td_side")?.value === "collapsed";
  const pct = run?.progress.total ? Math.round((run.progress.done / run.progress.total) * 100) : 4;
  const links = [
    { id: "board", href: "/", label: "Board", icon: "board", badge: shell.waiting },
    { id: "runs", href: "/runs", label: "Runs", icon: "activity", badge: 0 },
    { id: "ask", href: "/ask", label: "Ask the agent", icon: "message", badge: 0 },
    { id: "catalogue", href: "/catalogue", label: "Catalogue", icon: "package", badge: 0 },
  ] as const;
  const manage = [
    { id: "add", href: "/add", label: "Add a tender", icon: "plus" },
    { id: "company", href: "/company", label: "Company", icon: "building" },
    { id: "notifications", href: "/notifications", label: "Notifications", icon: "bell" },
    { id: "settings", href: "/settings", label: "Settings", icon: "settings" },
  ] as const;
  return (
    <>
      <title>{`${title} · Tender desk`}</title>
      <DeskClient lastNote={shell.lastNote} runId={run?.runId ?? null} reloadOnRunEnd={reloadOnRunEnd} />
  <div className="shell">
        <aside className="sidebar">
          <div className="brandrow">
            <Link className="brand" href="/" title="Tender desk">
              <Logo size={30} />
              <span className="brand-text"><b>Tender desk</b><small>Demo Furniture Works</small></span>
            </Link>
            <button className="iconbtn side-toggle" type="button" data-side-toggle aria-label={folded ? "Expand the sidebar" : "Collapse the sidebar"} title="Collapse or expand (Ctrl/⌘ B)">
              <Icon name="panelLeft" size={16} />
            </button>
          </div>
          <Link className="searchbtn" href="/?lane=all#q" data-search-open data-tip="Search tenders">
            <Icon name="search" size={15} />
            <span className="nl">Search tenders</span>
            <kbd>/</kbd>
          </Link>
          <div className="navgroup">
            <span className="navtitle">Workspace</span>
            {
              links.map((l, ki) => (
                <Link key={ki} className="navlink" href={l.href} aria-current={nav === l.id ? "page" : undefined} data-tip={l.label}>
                  <Icon name={l.icon} size={16} />
                  <span className="nl">{l.label}</span>
                  {l.badge > 0 && <span className="badge" title="Waiting for a decision">{l.badge}</span>}
                </Link>
              ))
            }
          </div>
          <div className="navgroup">
            <span className="navtitle">Manage</span>
            {
              manage.map((l, ki) => (
                <Link key={ki} className="navlink" href={l.href} aria-current={nav === l.id ? "page" : undefined} data-tip={l.label}>
                  <Icon name={l.icon} size={16} />
                  <span className="nl">{l.label}</span>
                  {l.id === "notifications" && <span className="badge hot" data-unread hidden={shell.unread === 0}>{shell.unread > 99 ? "99+" : shell.unread}</span>}
                </Link>
              ))
            }
          </div>
          <div className="sidebar-foot">
            <div className="runcard">
              {
                run ? (
                  <>
                    <Link className="row" href={`/runs/${run.runId}`} data-run-live>
                      <span className="livedot running" />
                      <b style={css("font-weight:500")}>Agent is running</b>
                      <span className="faint" data-run-text>{run.progress.total ? `${run.progress.done}/${run.progress.total}` : run.stage} · {usd(run.costUsd)}</span>
                    </Link>
                    <div className="progress"><i data-run-bar style={css(`width:${pct}%`)} /></div>
                  </>
                ) : (
                  <>
                    <Link className="row" href={lastRun ? `/runs/${lastRun.runId}` : "/runs"}>
                      <span className={`livedot ${!lastRun ? "idle" : lastRun.status === "failed" || lastRun.alerts.length ? "bad" : ""}`} />
                      <b style={css("font-weight:500")}>{lastRun ? (lastRun.alerts.length ? `${lastRun.alerts.length} alert${lastRun.alerts.length === 1 ? "" : "s"}` : "Agent idle") : "No runs yet"}</b>
                      <span className="faint" title="Model cost of the last run">{lastRun ? `${since(lastRun.finishedAt ?? lastRun.startedAt)} · ${usd(lastRun.costUsd)}` : ""}</span>
                    </Link>
                    {!viewer && (
                      <form method="post" action="/api/run">
                        <button className="btn primary sm block runbtn" type="submit" data-tip="Run now" aria-label="Run now">
                          <span className="spin" aria-hidden="true" />
                          <Icon name="play" size={13} />
                          <span className="nl">Run now</span>
                        </button>
                      </form>
                    )}
                  </>
                )
              }
            </div>
            <div className="me">
              <span className="avatar" title={user}>{initials(user)}</span>
              <span className="name" title={viewer ? `${user}: read-only demo login` : user}>{user}{viewer && <small className="role">Read-only demo</small>}</span>
              <button className="iconbtn" type="button" data-theme-toggle aria-label="Switch light or dark">
                <Icon name="moon" size={16} />
              </button>
              <form method="post" action="/api/logout">
                <button className="iconbtn" type="submit" aria-label="Sign out"><Icon name="logout" size={16} /></button>
              </form>
            </div>
          </div>
        </aside>

        <div style={css("min-width:0")}>
          <header className="mobilebar">
            <div className="top">
              <Link className="brand" href="/">
                <Logo size={26} />
                <span><b>Tender desk</b></span>
              </Link>
              <Link className="iconbtn" href="/notifications" aria-label="Notifications"><Icon name="bell" size={17} />{shell.unread > 0 && <span className="dot" />}</Link>
              {
                run ? (
                  <Link className="btn sm" href={`/runs/${run.runId}`}><span className="livedot running" />Running</Link>
                ) : (
                  !viewer && (
                    <form method="post" action="/api/run">
                      <button className="btn primary sm" type="submit"><span className="spin" aria-hidden="true" /><Icon name="play" size={13} />Run</button>
                    </form>
                  )
                )
              }
            </div>
            <nav aria-label="Main">
              {[...links, ...manage].map((l, ki) => (
                <Link key={ki} href={l.href} aria-current={nav === l.id ? "page" : undefined}>
                  <Icon name={l.icon} size={15} />
                  {l.label}
                </Link>
              ))}
            </nav>
          </header>
          <main key={title} className={`main${fill ? " fill" : ""}`}>
            <div className="content">
              {children}
            </div>
          </main>
        </div>
      </div>
    </>
  );
}
