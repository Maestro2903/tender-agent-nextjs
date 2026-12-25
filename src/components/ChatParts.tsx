"use client";
/** The parts of an answer besides its words: what was looked up, cards that wait for a click, what to ask next. */
import Link from "next/link";
import { useState } from "react";
import type { Proposal, Step } from "@/agent/tools";
import { useAct } from "@/lib/act";
import { toast } from "@/lib/toast";
import { Icon, type IconName } from "./Icon";

const MARK: Record<Step["state"], IconName | null> = { run: null, done: "check", fail: "x" };
const Line = ({ s }: { s: Step }) => <li className={s.state}><i>{MARK[s.state] && <Icon name={MARK[s.state]!} size={11} />}</i><span>{s.label}</span>{s.result && <small>{s.result}</small>}</li>;

/** Open while it happens, one line afterwards. Readers sit under the step that sent them. */
export function Steps({ steps, live, writing, elapsed }: { steps: Step[]; live?: boolean; writing?: boolean; elapsed?: number }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const top = steps.filter((s) => !s.under), readers = steps.filter((s) => s.under).length, shown = open ?? (!!live && !writing);
  if (!live && !steps.length) return null;
  const now = steps.findLast((s) => s.state === "run");
  const title = live ? (writing ? "Writing the answer" : now ? (now.under ? steps.find((s) => s.id === now.under)?.label ?? now.label : now.label) : steps.length ? "Putting it together" : "Thinking") : `${top.length} look-up${top.length === 1 ? "" : "s"}${readers ? `, ${readers} reader${readers === 1 ? "" : "s"}` : ""}`;
  return (
    <div className={`asteps${live ? " live" : ""}`}>
      <button type="button" aria-expanded={shown} disabled={!steps.length} onClick={() => setOpen(!shown)}>
        {live ? <span className="spin on" aria-hidden="true" /> : <Icon name="list" size={14} />}<span className={live ? "shimmer" : undefined}>{title}</span>{live && elapsed !== undefined && <span className="elapsed">{elapsed}s</span>}{steps.length > 0 && <Icon name="chevronDown" size={13} className="chev" />}
      </button>
      {shown && steps.length > 0 && <ol>{top.map((s) => { const under = steps.filter((x) => x.under === s.id); return <div key={s.id} className="astep"><Line s={s} />{under.length > 0 && <ol>{under.map((x) => <Line key={x.id} s={x} />)}</ol>}</div>; })}</ol>}
    </div>
  );
}

const KIND: Record<Proposal["kind"], { icon: IconName; go: string; done: string }> = {
  reminder: { icon: "bell", go: "Set reminder", done: "Reminder set" }, note: { icon: "pencil", go: "Add note", done: "Note added" },
  checklist: { icon: "list", go: "Add to checklist", done: "Added to the checklist" }, read: { icon: "file", go: "Start reading", done: "Reading started" },
};
export function Card({ ask, p: first }: { ask: string; p: Proposal }) {
  const { act, busy } = useAct();
  const [p, setP] = useState(first);
  const k = KIND[p.kind], claim = (state: Proposal["state"] | null) => act("POST", `/api/ask/${ask}/cards/${p.id}`, { state });
  const go = async () => {
    if (!(await claim("done"))) return;
    if (!(await act("POST", p.path, p.body))) return void claim(null);
    setP({ ...p, state: "done" });
    toast(k.done);
  };
  return (
    <div className={`acard ${p.state ?? ""}`}>
      <Icon name={p.state === "done" ? "check" : k.icon} size={16} />
      <div><b>{p.title}</b><p>{p.detail}</p></div>
      {p.state ? <small>{p.state === "done" ? <>{k.done}{" "}<Link className="link" href={`/tenders/${encodeURIComponent(p.tenderId)}`}>Open</Link></> : "Put away"}</small>
        : <span><button className="btn sm ghost" type="button" disabled={busy} onClick={async () => (await claim("dismissed")) && setP({ ...p, state: "dismissed" })}>No thanks</button><button className="btn sm primary" type="button" disabled={busy} onClick={() => void go()}>{k.go}</button></span>}
    </div>
  );
}
