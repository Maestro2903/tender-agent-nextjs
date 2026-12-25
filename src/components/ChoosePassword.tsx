"use client";
import { useState } from "react";

export function ChoosePassword({ first }: { first: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      if (f.get("next") !== f.get("again")) return setError("The two new passwords are not the same");
      setBusy(true);
      const r = await fetch("/api/password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ current: f.get("current"), next: f.get("next") }) }).catch(() => null);
      if (r?.ok) return location.assign("/");
      setBusy(false);
      setError(((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "The server did not answer");
    }}>
      {error && <div className="notice bad" role="alert">{error}</div>}
      <div className="field"><label htmlFor="current">{first ? "One-time password" : "Password now"}</label><input id="current" name="current" type="password" autoComplete="current-password" required autoFocus /></div>
      <div className="field"><label htmlFor="next">New password</label><input id="next" name="next" type="password" autoComplete="new-password" minLength={10} required /><small className="faint">10 characters or more</small></div>
      <div className="field"><label htmlFor="again">New password again</label><input id="again" name="again" type="password" autoComplete="new-password" minLength={10} required /></div>
      <button className="btn primary" type="submit" disabled={busy}>Save password</button>
    </form>
  );
}
