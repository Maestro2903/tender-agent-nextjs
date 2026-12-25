"use client";
/** Settings, You: two-step sign-in, alerts on this device, language. */
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAct } from "@/lib/act";
import { confirmDialog } from "@/lib/confirm";
import { fmtIst, since } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { MeView } from "@/lib/views";
import { FieldForm } from "./FieldForm";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

const NONE = { local: "There is no login on this computer, so there is nothing to protect here.", demo: "The shared demo login cannot use this, because everyone who has it would be affected." };

export function SignIn({ kind, twoStep: t, approves, rule, mayRule }: MeView) {
  const { act, busy } = useAct();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null), [codes, setCodes] = useState<string[] | null>(null), [ending, setEnding] = useState(false);
  const can = kind === "person" || kind === "main";
  return (
    <>
      <section className="sp-card">
        <header><h3>Two-step sign-in</h3><p>After your password, a 6-digit code from an app on your phone. A stolen password alone then opens nothing.</p></header>
        <div className="sp-row"><div><b>Authenticator app</b><p>{can ? (t.on ? `On since ${fmtIst(t.since, { time: false, year: true })}. ${t.left} recovery code${t.left === 1 ? "" : "s"} left` : approves && rule ? "Needed before you can approve a price" : "Google Authenticator, Microsoft Authenticator, 1Password and others work") : NONE[kind as keyof typeof NONE]}</p></div>
          <div className="sp-control">{t.on ? <><span className="pill ok">On</span><button className="btn" type="button" onClick={() => setEnding(true)}>Turn off</button></> : <button className="btn primary" type="button" disabled={!can || busy} onClick={async () => setSetup(await act("POST", "/api/me/two-step/start"))}>Set up</button>}</div></div>
        {mayRule && <div className="sp-row"><div><label htmlFor="steprule">Needed to approve a price</label><p>For everyone who may approve. An approved price is binding</p></div><div className="sp-control"><label className="switch"><input id="steprule" type="checkbox" checked={rule} disabled={busy} onChange={async (e) => {
          const on = e.target.checked;
          if (!on && !(await confirmDialog({ title: "Approve prices with a password alone?", text: "Anyone who learns an approver's password could then approve a binding price.", action: "Stop asking", danger: true }))) return;
          if (await act("POST", "/api/settings/two-step/rule", { on })) toast(on ? "Approving now needs two-step sign-in" : "Approving no longer needs it");
        }} /></label></div></div>}
      </section>
      {kind === "person" && <section className="sp-card"><div className="sp-row"><div><b>Password</b><p>Changing it signs you out everywhere else</p></div><div className="sp-control"><Link className="btn" href="/password">Change password</Link></div></div></section>}
      {setup && (
        <Sheet title="Set up two-step sign-in" about="Scan this with your authenticator app, then type the code it shows." close={() => setSetup(null)}>
          <FieldForm label="Turn on" busy={busy} cancel={() => setSetup(null)} values={{ code: "" }} fields={[{ k: "code", label: "Code from the app", type: "text", required: true, placeholder: "123 456", check: (v) => (/^\d{6}$/.test(v.replace(/\s/g, "")) ? "" : "It has 6 digits") }]}
            extra={<div className="qrbox"><div dangerouslySetInnerHTML={{ __html: setup.qr }} role="img" aria-label="Code to scan" /><p>Cannot scan it? Type this key into the app instead:<code data-raw>{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code></p></div>}
            save={async (_, v) => {
              const d = await act<{ codes: string[] }>("POST", "/api/me/two-step/confirm", { code: String(v.code) });
              if (d) { setSetup(null); setCodes(d.codes); }
              return !!d;
            }} />
        </Sheet>
      )}
      {codes && (
        <Sheet title="Keep these recovery codes" about="Each one signs you in once if you lose your phone. They are shown only now." close={() => setCodes(null)}>
          <div className="fform"><div className="fform-body"><ol className="recodes" data-raw>{codes.map((c) => <li key={c}>{c}</li>)}</ol></div>
            <footer className="fform-foot"><button className="btn" type="button" data-copy={codes.join("\n")} data-copy-note="Paste them somewhere safe"><Icon name="copy" size={14} />Copy all</button><button className="btn primary" type="button" onClick={() => setCodes(null)}>I have kept them</button></footer></div>
        </Sheet>
      )}
      {ending && (
        <Sheet title="Turn off two-step sign-in" about="Type a code from the app, or a recovery code." close={() => setEnding(false)}>
          <FieldForm label="Turn off" busy={busy} cancel={() => setEnding(false)} values={{ code: "" }} fields={[{ k: "code", label: "Code", type: "text", required: true }]} save={async (_, v) => {
            const ok = await act("POST", "/api/me/two-step/off", { code: String(v.code) });
            if (ok) { toast("Two-step sign-in is off"); setEnding(false); }
            return !!ok;
          }} />
        </Sheet>
      )}
    </>
  );
}

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
function deviceName(): string {
  const u = navigator.userAgent, on = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android phone" : /Mac/.test(u) ? "Mac" : /Windows/.test(u) ? "Windows computer" : "Computer";
  return `${on}, ${/Edg\//.test(u) ? "Edge" : /Firefox|FxiOS/.test(u) ? "Firefox" : /Chrome|CriOS/.test(u) ? "Chrome" : "Safari"}`;
}
type Here = "wait" | "off" | "on" | "blocked" | "install" | "none";

export function Phone({ kind, devices, pushKey }: MeView) {
  const { act, busy } = useAct();
  const [here, setHere] = useState<Here>("wait"), [turning, setTurning] = useState(false);
  const can = kind === "person" || kind === "main";
  useEffect(() => {
    void (async () => {
      const installed = matchMedia("(display-mode: standalone)").matches, apple = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setHere(apple && !installed ? "install" : "none");
      if (Notification.permission === "denied") return setHere("blocked");
      const reg = await navigator.serviceWorker.getRegistration("/");
      setHere((await reg?.pushManager.getSubscription()) && devices.length ? "on" : "off");
    })().catch(() => setHere("none"));
  }, [devices.length]);
  const turnOn = async () => {
    setTurning(true);
    try {
      if ((await Notification.requestPermission()) !== "granted") return setHere(Notification.permission === "denied" ? "blocked" : "off");
      await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const reg = await navigator.serviceWorker.ready, key = bytes(pushKey!);
      const old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe(); // it may belong to an older key
      const s = (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })).toJSON();
      if (await act("POST", "/api/me/devices", { name: deviceName(), endpoint: s.endpoint, keys: s.keys })) {
        setHere("on");
        toast("Alerts are on for this device");
      }
    } catch (e) {
      toast("Alerts could not be turned on", { text: (e as Error).message, tone: "bad" });
    } finally {
      setTurning(false);
    }
  };
  const SAY: Record<Here, string> = {
    wait: "Looking at this browser", on: "On. Deadlines and anything that needs a person show up here, even with the app closed", off: "Deadlines and anything that needs a person, even with the app closed",
    blocked: "This browser blocks alerts from this site. Allow notifications in the browser's site settings, then come back", install: "On an iPhone or iPad, first tap Share, then Add to Home Screen. Open Tender desk from there and come back to this page", none: "This browser cannot show alerts. Chrome, Edge, Firefox and Safari can",
  };
  return (
    <>
      <section className="sp-card">
        <header><h3>This device</h3><p>Free, and nothing to install on Android or a computer.</p></header>
        <div className="sp-row"><div><b>Alerts here</b><p>{can ? SAY[here] : NONE[kind as keyof typeof NONE]}</p></div><div className="sp-control">{here === "on" && can ? <span className="pill ok">On</span> : <button className="btn primary" type="button" disabled={!can || here !== "off" || turning} onClick={() => void turnOn()}><Icon name="bell" size={14} />{turning ? "Turning on" : "Turn on"}</button>}</div></div>
      </section>
      {devices.length > 0 && (
        <section className="sp-card">
          <header className="withact"><div><h3>Your devices</h3></div><button className="btn" type="button" disabled={busy} onClick={async () => { const d = await act<{ sent: number }>("POST", "/api/me/devices/test"); if (d) toast(`Test sent to ${d.sent} device${d.sent === 1 ? "" : "s"}`); }}><Icon name="send" size={14} />Send a test</button></header>
          {devices.map((d) => <div className="sp-row" key={d.id}><div><b>{d.name}</b><p suppressHydrationWarning>Added {since(d.created_at)}{d.last_at ? `, last alert ${since(d.last_at)}` : ""}</p></div><div className="sp-control"><button className="btn" type="button" disabled={busy} onClick={async () => (await act("DELETE", `/api/me/devices/${d.id}`)) && toast(`No more alerts on ${d.name}`)}>Remove</button></div></div>)}
        </section>
      )}
    </>
  );
}
