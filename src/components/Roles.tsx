"use client";
/** Settings, Roles: the ready-made ones, and roles made here by choosing what each area allows. */
import { useMemo, useState } from "react";
import { AREAS, covers, levelOf, POWERS, tidy, withLevel, type RoleDef } from "@/lib/access";
import { useAct } from "@/lib/act";
import { confirmDialog } from "@/lib/confirm";
import { toast } from "@/lib/toast";
import type { PeopleView } from "@/lib/views";
import { Icon } from "./Icon";
import { Menu } from "./Menu";

const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
type Draft = { id?: string; name: string; about: string; perms: string[]; fixed?: boolean };
const same = (a: string[], b: string[]) => a.length === b.length && covers(a, b);

export function Roles({ roles, people, mine }: PeopleView) {
  const { act, busy } = useAct();
  const [open, setOpen] = useState<Draft | null>(null);
  const copy = (r: RoleDef) => setOpen({ name: `${r.name} copy`, about: "", perms: r.perms.filter((p) => mine.includes(p)) });
  if (open) return <Editor key={open.id ?? "new"} first={open} mine={mine} has={people.filter((p) => p.role === open.id && !p.disabled_at).map((p) => p.name)} busy={busy} close={() => setOpen(null)} copy={() => copy(open as RoleDef)} save={async (d) => {
    const body = { name: d.name, about: d.about, perms: d.perms };
    if (!(d.id ? await act("PATCH", `/api/roles/${d.id}`, body) : await act("POST", "/api/roles", body))) return;
    toast(d.id ? `${d.name} saved` : `${d.name} added`, { text: d.id ? "It applies to everyone with this role now." : "Give it to someone under People." });
    setOpen(null);
  }} />;
  const remove = async (r: RoleDef) => {
    if ((await confirmDialog({ title: `Delete the role ${r.name}?`, text: "Nobody has it, so nobody loses access.", action: "Delete", danger: true })) && (await act("DELETE", `/api/roles/${r.id}`))) toast(`${r.name} deleted`);
  };
  const list = (title: string, about: string, rows: RoleDef[]) => (
    <section className="sp-card">
      <header className="withact"><div><h3>{title}</h3><p>{about}</p></div>{title === "Your roles" && <button className="btn" type="button" onClick={() => setOpen({ name: "", about: "", perms: tidy([]) })}><Icon name="plus" size={14} />New role</button>}</header>
      {rows.map((r) => {
        const names = people.filter((p) => p.role === r.id && !p.disabled_at).map((p) => p.name);
        return (
          <div className="rolerow" key={r.id}>
            <button type="button" className="rolemain" onClick={() => setOpen(r)}>
              <span className="roleicon"><Icon name={r.fixed ? "lock" : "shield"} size={15} /></span>
              <span><b>{r.name}</b><small>{r.about || `${r.perms.filter((p) => p.endsWith(".edit")).length} areas to edit`}</small></span>
              <span className="rolewho">{names.slice(0, 3).map((n) => <i key={n} className="avatar" title={n}>{initials(n)}</i>)}<small>{names.length ? `${names.length} ${names.length === 1 ? "person" : "people"}` : "Nobody yet"}</small></span>
              <Icon name="chevronRight" size={15} className="faint" />
            </button>
            <Menu label={`Actions for ${r.name}`} items={[
              { label: r.fixed ? "See what it allows" : "Edit", icon: r.fixed ? "file" : "pencil", run: () => setOpen(r) },
              { label: "Make a copy", icon: "copy", run: () => copy(r) },
              !r.fixed && !names.length && { label: "Delete", icon: "trash", danger: true, run: () => void remove(r) },
            ]} />
          </div>
        );
      })}
      {!rows.length && <p className="rolenone">None yet. Start a new one, or copy a ready-made role and change it.</p>}
    </section>
  );
  return <>{list("Ready-made roles", "They never change. Copy one to adjust it.", roles.filter((r) => r.fixed))}{list("Your roles", "You choose what each one can see and do.", roles.filter((r) => !r.fixed))}</>;
}

const LEVEL = { none: "No access", see: "See", edit: "See and edit" };

/** What a role that cannot be edited here allows, as a value and not a switched-off control. */
const Has = ({ on, children }: { on: boolean; children: string }) => <span className={`rolehas${on ? "" : " off"}`}><Icon name={on ? "check" : "x"} size={14} />{children}</span>;

function Editor({ first, mine, has, busy, close, copy, save }: { first: Draft; mine: string[]; has: string[]; busy: boolean; close: () => void; copy: () => void; save: (d: Draft) => Promise<void> }) {
  const [d, setD] = useState(first);
  const fixed = !!first.fixed;
  const beyond = useMemo(() => !covers(mine, first.perms), [mine, first.perms]);
  const locked = fixed || beyond;
  const dirty = !first.id || d.name !== first.name || d.about !== first.about || !same(d.perms, first.perms);
  const leave = async () => {
    if (!locked && dirty && (d.name || !same(d.perms, first.perms)) && !(await confirmDialog({ title: "Leave without saving?", action: "Leave", danger: true }))) return;
    close();
  };
  const tools = levelOf(d.perms, "assistant") === "edit";
  return (
    <form className="roleedit" onSubmit={(e) => { e.preventDefault(); if (!locked) void save(d); }}>
      <button type="button" className="roleback" onClick={() => void leave()}><Icon name="chevronLeft" size={15} />All roles</button>
      {locked ? (
        <section className="sp-card rolehead">
          <span className="roleicon"><Icon name={fixed ? "lock" : "shield"} size={16} /></span>
          <div><h3>{first.name}{fixed && <span className="tag">Ready-made</span>}</h3><p>{fixed ? `${first.about}. To change something, copy it and edit the copy.` : "This role can do things you cannot, so you can only look."}</p></div>
          {fixed && <button className="btn primary" type="button" onClick={copy}><Icon name="copy" size={14} />Make a copy</button>}
        </section>
      ) : (
      <section className="sp-card">
        <div className="sp-row"><div><label htmlFor="r-name">Name</label></div><div className="sp-control"><input id="r-name" value={d.name} maxLength={40} required placeholder="Estimator" autoFocus={!first.id} onChange={(e) => setD({ ...d, name: e.target.value })} /></div></div>
        <div className="sp-row"><div><label htmlFor="r-about">What it is for</label></div><div className="sp-control"><input id="r-about" value={d.about} maxLength={160} placeholder="Works out prices" onChange={(e) => setD({ ...d, about: e.target.value })} /></div></div>
      </section>
      )}
      <section className="sp-card">
        <header><h3>What they can open</h3><p>An area without access is hidden from the menu, and its address is refused.</p></header>
        {AREAS.map((a) => {
          const now = levelOf(d.perms, a.id) === "see" && a.id === "assistant" ? "none" : levelOf(d.perms, a.id);
          return (
            <div className="sp-row" key={a.id}><div><b>{a.label}</b><p>{a.about}</p></div>
              <div className="sp-control">{locked ? <Has on={now !== "none"}>{now === "edit" ? a.edit ?? LEVEL.edit : LEVEL[now as "none" | "see"]}</Has> : <div className="levels" role="radiogroup" aria-label={a.label}>{a.levels.map((l) => {
                const need = l === "none" ? null : `${a.id}.${l}`, over = need !== null && !mine.includes(need);
                return <label key={l} title={over ? "You do not have this yourself" : undefined}><input type="radio" name={a.id} checked={now === l} disabled={over} onChange={() => setD({ ...d, perms: withLevel(d.perms, a.id, l) })} />{l === "edit" ? a.edit ?? LEVEL.edit : LEVEL[l]}</label>;
              })}</div>}</div></div>
          );
        })}
      </section>
      <section className="sp-card">
        <header><h3>Sensitive actions</h3><p>Each one is given on its own.</p></header>
        {POWERS.map((p) => {
          const on = d.perms.includes(p.id);
          return (
            <div className="sp-row" key={p.id}><div>{locked ? <b>{p.label}</b> : <label htmlFor={`p-${p.id}`}>{p.label}</label>}<p>{p.about}</p></div>
              <div className="sp-control">{locked ? <Has on={on}>{on ? "Yes" : "No"}</Has> : <label className="switch"><input id={`p-${p.id}`} type="checkbox" checked={on} disabled={!mine.includes(p.id)} onChange={() => setD({ ...d, perms: tidy(on ? d.perms.filter((x) => x !== p.id) : [...d.perms, p.id]) })} /></label>}</div></div>
          );
        })}
      </section>
      {has.length > 0 && <p className="rolenote"><b>{has.length === 1 ? has[0] : `${has.length} people`}</b> {has.length === 1 ? "has" : "have"} this role{has.length > 1 ? `: ${has.join(", ")}` : ""}.{!locked && " Changes apply to them at once."}</p>}
      {tools && !locked && <p className="rolenote">With the Assistant on, Bids, Products and Company profile stay visible, because it can read them out.</p>}
      {!locked && <div className="rolebar"><button className="btn" type="button" onClick={() => void leave()}>Cancel</button><button className="btn primary" type="submit" disabled={busy || !dirty || d.name.trim().length < 2}>{first.id ? "Save role" : "Add role"}</button></div>}
    </form>
  );
}
