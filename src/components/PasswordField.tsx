"use client";
import { useState } from "react";

const svg = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

/** A password with a show / hide button. */
export function PasswordField() {
  const [show, setShow] = useState(false);
  const label = show ? "Hide password" : "Show password";
  return (
    <div className="pw">
      <input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required />
      <button type="button" className="pw-toggle" aria-controls="password" aria-pressed={show} aria-label={label} title={label} onClick={() => setShow(!show)}>
        <svg className="pw-show" {...svg}><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></svg>
        <svg className="pw-hide" {...svg}><path d="M10.6 5.6A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.5 6.6C3.9 8.3 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9.6 9.6 0 0 0 4.9-1.3" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /><path d="m3 3 18 18" /></svg>
      </button>
    </div>
  );
}
