"use client";
import { useEffect, useState } from "react";
import { css } from "../web/page";

/** Shown while a page loads; it explains itself only when the free server has to wake up first. */
export function Waking() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div role="status" style={css("min-height:100vh;display:grid;place-content:center;justify-items:center;gap:12px;text-align:center;padding:24px")}>
      <span className="v3d-spin" aria-hidden="true" />
      <p className="muted small">{slow ? "Waking the server. After a quiet spell this takes about a minute." : "Loading"}</p>
    </div>
  );
}
