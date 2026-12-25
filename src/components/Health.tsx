"use client";
/** Settings, Health: a line for each thing that has to work, then the faults, newest first. */
import Link from "next/link";
import { useAct } from "@/lib/act";
import { fmtIst, since } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { HealthView } from "@/lib/views";
import { Icon } from "./Icon";

const SOURCE = { server: "Server", browser: "In a browser", schedule: "Schedule" };

export function Health({ checks, problems, mayFix }: HealthView) {
  const { act, busy } = useAct();
  const open = problems.filter((p) => !p.fixed_at), fixed = problems.filter((p) => p.fixed_at);
  const fix = async (ids: string[]) => void ((await act("POST", "/api/problems/fixed", { ids })) && toast(ids.length === 1 ? "Marked as fixed" : `${ids.length} marked as fixed`, { text: "If it happens again, you are told again." }));
  const row = (p: HealthView["problems"][number]) => (
    <details key={p.id} className="fault">
      <summary><Icon name="chevronRight" size={14} /><span><b>{p.message}</b><small suppressHydrationWarning>{SOURCE[p.source]}, {p.place}. {p.fixed_at ? `Marked as fixed by ${p.fixed_by}` : `${p.times === 1 ? "Once" : `${p.times} times`}, last ${since(p.last_at)}`}</small></span>
        {!p.fixed_at && mayFix && <button className="btn sm" type="button" disabled={busy} onClick={(e) => { e.preventDefault(); void fix([p.id]); }}>Mark as fixed</button>}</summary>
      <div><p>First seen {fmtIst(p.first_at)}</p>{p.detail && <pre>{p.detail}</pre>}</div>
    </details>
  );
  return (
    <>
      <section className="sp-card">
        <header><h3>Checks</h3><p>GitHub also checks the site from outside every hour in the day, and emails the owner of the repository if it is down.</p></header>
        {checks.map((x) => <div className="sp-row checkrow" key={x.id}><div><b>{x.label}</b><p>{x.text}</p></div><div className="sp-control"><span className={`pill ${x.word ? "" : x.ok ? "ok" : "warn"}`}>{x.word ?? (x.ok ? "Working" : "Needs you")}</span>{!x.ok && x.href && <Link className="btn sm" href={x.href}>Open</Link>}</div></div>)}
      </section>
      <section className="sp-card">
        <header className="withact"><div><h3>Problems</h3><p>The same fault is counted, not listed twice. Passwords, keys and email addresses are taken out.</p></div>{open.length > 1 && mayFix && <button className="btn" type="button" disabled={busy} onClick={() => void fix(open.map((p) => p.id))}>Mark all as fixed</button>}</header>
        {open.length ? open.map(row) : <p className="rolenone">Nothing has gone wrong{fixed.length ? " since the last fix" : ""}.</p>}
      </section>
      {fixed.length > 0 && <section className="sp-card"><header><h3>Fixed</h3></header>{fixed.slice(0, 20).map(row)}</section>}
    </>
  );
}
