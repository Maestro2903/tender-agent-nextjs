"use client";
import { css } from "../web/page";

export default function ErrorPage() {
  return (
    <div style={css("min-height:100vh;display:grid;place-content:center;justify-items:center;gap:12px;text-align:center;padding:24px")}>
      <h1>The server did not answer</h1>
      <p className="muted">It may still be waking up. Nothing you saved is lost.</p>
      <button className="btn primary" type="button" onClick={() => location.reload()}>Try again</button>
    </div>
  );
}
