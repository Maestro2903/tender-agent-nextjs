"use client";
/** Settings, People: who can sign in and what they may do. A new password is shown once, here, and kept nowhere. */
import { useState } from "react";
import type { Person } from "@/agent/people";
import { useAct } from "@/lib/act";
import { confirmDialog } from "@/lib/confirm";
import { since } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { PeopleView } from "@/lib/views";
import { FieldForm } from "./FieldForm";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { Sheet } from "./Sheet";

const ROLES = [
  { value: "member", label: "Member", about: "Works on tenders and bids, but does not approve prices" },
  { value: "admin", label: "Admin", about: "Everything: prices, settings, people and backups" },
  { value: "viewer", label: "Viewer", about: "Looks, and changes nothing" },
] as const;
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

export function People({ me, main, people }: PeopleView) {
  const { act, busy } = useAct();
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<{ name: string; login: string; password: string } | null>(null);
  const patch = (p: Person, body: object) => act<{ password?: string }>("PATCH", `/api/people/${p.id}`, body);
  return (
    <>
      <div className="scard">
        <div className="srow person"><span className="avatar">{initials(main)}</span><div className="srow-l"><span className="slabel">{main}</span><span className="shint">The main login, set on the server</span></div><span className="pill">Admin</span></div>
        {people.map((p) => (
          <div key={p.id} className={`srow person${p.disabled_at ? " off" : ""}`}>
            <span className="avatar">{initials(p.name)}</span>
            <div className="srow-l"><span className="slabel">{p.name}{p.id === me && " (you)"}</span><span className="shint" suppressHydrationWarning>{p.login}{p.disabled_at ? ", switched off" : p.must_change ? ", has not signed in yet" : p.last_seen ? `, signed in ${since(p.last_seen)}` : ""}</span></div>
            <span className={`pill ${p.disabled_at ? "" : p.role === "admin" ? "ok" : ""}`}>{ROLES.find((r) => r.value === p.role)?.label}</span>
            {p.id !== me && <Menu label={`Actions for ${p.name}`} items={[
              ...ROLES.filter((r) => r.value !== p.role && !p.disabled_at).map((r) => ({ label: `Make ${r.label.toLowerCase()}`, icon: "user" as const, run: async () => void ((await patch(p, { role: r.value })) && toast(`${p.name} is now ${r.label.toLowerCase()}`, { text: "They sign in again to start using it." })) })),
              !p.disabled_at && { label: "New password", icon: "shield", run: async () => {
                if (!(await confirmDialog({ title: `Give ${p.name} a new password?`, text: "The old one stops working at once.", action: "New password" }))) return;
                const d = await patch(p, { reset: true });
                if (d?.password) setFresh({ name: p.name, login: p.login, password: d.password });
              } },
              p.disabled_at
                ? { label: "Switch on again", icon: "undo", run: async () => void ((await patch(p, { off: false })) && toast(`${p.name} can sign in again`)) }
                : { label: "Switch off", icon: "x", danger: true, run: async () => {
                  if ((await confirmDialog({ title: `Switch off ${p.name}'s login?`, text: "They are signed out at once. What they did stays on record, and their tenders have no owner.", action: "Switch off", danger: true })) && (await patch(p, { off: true }))) toast(`${p.name} can no longer sign in`);
                } },
            ]} />}
          </div>
        ))}
        <div className="srow"><div className="srow-l"><span className="shint">Each person signs in with their own login, so every decision carries their name.</span></div><div className="srow-r end"><button className="btn" type="button" onClick={() => setAdding(true)}><Icon name="plus" size={14} />Add person</button></div></div>
      </div>
      {adding && (
        <Sheet title="Add person" about="You get a one-time password to pass on. They choose their own when they first sign in." close={() => setAdding(false)}>
          <FieldForm label="Add" busy={busy} cancel={() => setAdding(false)} values={{ role: "member" }}
            fields={[{ k: "name", label: "Name", type: "text", required: true, placeholder: "Asha Kumar" }, { k: "login", label: "Login ID", type: "text", required: true, placeholder: "asha", hint: "Small letters, numbers, dots or dashes" }, { k: "role", label: "What they may do", type: "select", required: true, options: ROLES.map((r) => ({ value: r.value, label: `${r.label}: ${r.about}` })) }]}
            save={async (_, v) => {
              const d = await act<{ password: string }>("POST", "/api/people", v);
              if (!d) return false;
              setAdding(false);
              setFresh({ name: String(v.name), login: String(v.login).trim().toLowerCase(), password: d.password });
              return true;
            }} />
        </Sheet>
      )}
      {fresh && (
        <Sheet title={`${fresh.name}'s password`} about="Shown only now. Pass it on in person or by phone." close={() => setFresh(null)}>
          <div className="fform"><div className="fform-body"><dl className="onetime"><div><dt>Login ID</dt><dd className="mono">{fresh.login}</dd></div><div><dt>One-time password</dt><dd className="mono">{fresh.password}</dd></div></dl></div>
            <footer className="fform-foot"><button className="btn" type="button" data-copy={fresh.password} data-copy-note="Paste it to the person it is for"><Icon name="copy" size={14} />Copy password</button><button className="btn primary" type="button" onClick={() => setFresh(null)}>Done</button></footer></div>
        </Sheet>
      )}
    </>
  );
}
