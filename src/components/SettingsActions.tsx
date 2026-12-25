"use client";
/** The buttons in Settings that act at once, outside the form: test email, calendar address, backup. */
import { useState } from "react";
import { confirmDialog } from "@/lib/confirm";
import { toast } from "@/lib/toast";
import { Icon } from "./Icon";

async function post<T>(url: string, body: unknown = {}): Promise<T | null> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const d = (await r?.json().catch(() => null)) as (T & { error?: string }) | null;
  if (r?.ok) return d;
  toast(d?.error ?? "The server did not answer", { tone: "warn" });
  return null;
}

export function TestMail({ ready, saved }: { ready: boolean; saved: number }) {
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const d = await post<{ to: string[] }>("/api/mail/test");
    if (d) toast("Test email sent", { text: d.to.join(", ") });
    setBusy(false);
  };
  return <button className="btn" type="button" disabled={!ready || !saved || busy} title={!ready ? "Needs the Gmail app password first" : !saved ? "Add an address and save first" : undefined} onClick={() => void send()}><Icon name="send" size={14} />{busy ? "Sending" : "Send a test"}</button>;
}

export function CalendarFeed({ url: first }: { url: string | null }) {
  const [url, setUrl] = useState(first);
  const [busy, setBusy] = useState(false);
  const change = async (on: boolean) => {
    if (url && !(await confirmDialog({ title: on ? "Make a new address?" : "Turn the calendar off?", text: "Calendars that use the current address stop updating.", action: on ? "New address" : "Turn off" }))) return;
    setBusy(true);
    const d = await post<{ url: string | null }>("/api/calendar", { on });
    if (d) {
      setUrl(d.url);
      toast(d.url ? "Calendar address ready" : "Calendar turned off");
    }
    setBusy(false);
  };
  if (!url) return <button className="btn" type="button" disabled={busy} onClick={() => void change(true)}><Icon name="calendar" size={14} />Turn on</button>;
  const webcal = url.replace(/^https?:/, "webcal:");
  return (
    <div className="feed">
      <span className="feed-url"><input type="text" readOnly value={url} aria-label="Calendar address" data-ignore onFocus={(e) => e.currentTarget.select()} /><button className="btn" type="button" data-copy={url} data-copy-note="Paste it where your calendar asks for an address"><Icon name="copy" size={14} />Copy</button></span>
      <span className="feed-acts">
        <a className="btn" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noopener">Add to Google</a>
        <a className="btn" href={webcal}>Add to Apple or Outlook</a>
        <button className="btn ghost" type="button" disabled={busy} onClick={() => void change(true)}>New address</button>
        <button className="btn ghost" type="button" disabled={busy} onClick={() => void change(false)}>Turn off</button>
      </span>
    </div>
  );
}
