"use client";
/** Settings, People: who can sign in and what they may do. A new password is shown once, here, and kept nowhere. */
import { useRef, useState } from "react";
import type { Person } from "@/agent/people";
import { covers } from "@/lib/access";
import { useAct } from "@/lib/act";
import { confirmDialog } from "@/lib/confirm";
import { since } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { PeopleView } from "@/lib/views";
import { FieldForm } from "./FieldForm";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { Sheet } from "./Sheet";

const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

/** A login from a name: "Asha Kumar" gives asha.kumar. */
const loginOf = (name: string) => name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9\s.-]/g, "").trim().replace(/\s+/g, ".").slice(0, 40);

export function People({ me, main, people, roles, mine, main_two_step }: PeopleView) {
  const { act, busy } = useAct();
  const [giving, setGiving] = useState<Person | null>(null);
  const roleOf = (id: string) => roles.find((r) => r.id === id);
  const mayManage = (p: Person) => p.id !== me && covers(mine, roleOf(p.role)?.perms ?? []);
  const offer = roles.filter((r) => covers(mine, r.perms));
  const [adding, setAdding] = useState(false);
  const named = useRef("");
  const [fresh, setFresh] = useState<{ name: string; login: string; password: string } | null>(null);
  const patch = (p: Person, body: object) => act<{ password?: string }>("PATCH", `/api/people/${p.id}`, body);
  return (
    <>
      <div className="scard">
        <div className="srow person"><span className="avatar">{initials(main)}</span><div className="srow-l"><span className="slabel">{main}</span><span className="shint">The main login. It can always do everything{main_two_step ? ", two-step on" : ""}</span></div><span className="pill">Owner</span></div>
        {people.map((p) => (
          <div key={p.id} className={`srow person${p.disabled_at ? " off" : ""}`}>
            <span className="avatar">{initials(p.name)}</span>
            <div className="srow-l"><span className="slabel">{p.name}{p.id === me && " (you)"}</span><span className="shint" suppressHydrationWarning>{p.login}{p.disabled_at ? ", switched off" : p.must_change ? ", has not signed in yet" : p.last_seen ? `, signed in ${since(p.last_seen)}` : ""}{p.two_step ? ", two-step on" : ""}</span></div>
            <span className="pill">{roleOf(p.role)?.name ?? "No role"}</span>
            {mayManage(p) && <Menu label={`Actions for ${p.name}`} items={[
              !p.disabled_at && { label: "Change role", icon: "shield", run: () => setGiving(p) },
              !p.disabled_at && { label: "New password", icon: "key", run: async () => {
                if (!(await confirmDialog({ title: `Give ${p.name} a new password?`, text: "The old one stops working at once.", action: "New password" }))) return;
                const d = await patch(p, { reset: true });
                if (d?.password) setFresh({ name: p.name, login: p.login, password: d.password });
              } },
              !p.disabled_at && !!p.two_step && { label: "Turn off two-step", icon: "phone", run: async () => {
                if ((await confirmDialog({ title: `Turn off two-step sign-in for ${p.name}?`, text: "Only when they lost their phone and their recovery codes. Make sure it is really them who asks.", action: "Turn off", danger: true })) && (await patch(p, { stepOff: true }))) toast(`${p.name} signs in with the password alone`);
              } },
              p.disabled_at
                ? { label: "Switch on again", icon: "undo", run: async () => void ((await patch(p, { off: false })) && toast(`${p.name} can sign in again`)) }
                : { label: "Switch off", icon: "x", danger: true, run: async () => {
                  if ((await confirmDialog({ title: `Switch off ${p.name}'s login?`, text: "They are signed out at once. What they did stays on record, and their tenders have no owner.", action: "Switch off", danger: true })) && (await patch(p, { off: true }))) toast(`${p.name} can no longer sign in`);
                } },
            ]} />}
          </div>
        ))}
        <div className="srow"><div className="srow-l"><span className="shint">Each person signs in with their own login, so every decision carries their name.</span></div><div className="srow-r end"><button className="btn" type="button" onClick={() => { named.current = ""; setAdding(true); }}><Icon name="plus" size={14} />Add person</button></div></div>
      </div>
      {adding && (
        <Sheet title="Add person" about="You get a one-time password to pass on. They choose their own when they first sign in." close={() => setAdding(false)}>
          <FieldForm label="Add" busy={busy} cancel={() => setAdding(false)} values={{ role: "member" }}
            derive={(k, v, all) => {
              // the login follows the name until someone types their own
              const was = loginOf(named.current);
              if (k !== "name") return {};
              named.current = String(v ?? "");
              return !all.login || all.login === was ? { login: loginOf(named.current) } : {};
            }}
            fields={[{ k: "name", label: "Name", type: "text", required: true }, { k: "login", label: "Login ID", type: "text", required: true, hint: "Small letters, numbers, dots or dashes" }, { k: "role", label: "Role", type: "select", required: true, options: offer.map((r) => ({ value: r.id, label: r.name })), hint: "What each role allows is under Roles" }]}
            save={async (_, v) => {
              const d = await act<{ password: string }>("POST", "/api/people", v);
              if (!d) return false;
              setAdding(false);
              setFresh({ name: String(v.name), login: String(v.login).trim().toLowerCase(), password: d.password });
              return true;
            }} />
        </Sheet>
      )}
      {giving && (
        <Sheet title={`${giving.name}'s role`} about="It applies at once. They sign in again to start using it." close={() => setGiving(null)}>
          <form className="fform" onSubmit={async (e) => {
            e.preventDefault();
            const role = String(new FormData(e.currentTarget).get("role"));
            if (role !== giving.role && !(await patch(giving, { role }))) return;
            toast(`${giving.name} is now ${roleOf(role)?.name}`);
            setGiving(null);
          }}>
            <div className="fform-body rolepick" role="radiogroup" aria-label="Role">{offer.map((r) => <label key={r.id}><input type="radio" name="role" value={r.id} defaultChecked={r.id === giving.role} /><span><b>{r.name}</b><small>{r.about || "Made by you"}</small></span></label>)}</div>
            <footer className="fform-foot"><button type="button" className="btn" onClick={() => setGiving(null)}>Cancel</button><button type="submit" className="btn primary" disabled={busy}>Give this role</button></footer>
          </form>
        </Sheet>
      )}
      {fresh && (
        <Sheet once title={`${fresh.name}'s password`} about="Shown only now. Pass it on in person or by phone." close={() => setFresh(null)}>
          <div className="fform"><div className="fform-body"><dl className="onetime"><div><dt>Login ID</dt><dd className="mono">{fresh.login}</dd></div><div><dt>One-time password</dt><dd className="mono">{fresh.password}</dd></div></dl></div>
            <footer className="fform-foot"><button className="btn" type="button" data-copy={fresh.password} data-copy-note="Paste it to the person it is for"><Icon name="copy" size={14} />Copy password</button><button className="btn primary" type="button" onClick={() => setFresh(null)}>Done</button></footer></div>
        </Sheet>
      )}
    </>
  );
}
