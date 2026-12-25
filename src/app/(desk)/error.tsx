"use client";
import { Icon } from "@/components/Icon";

/** Shown inside the panel: the sidebar stays, so the rest of the app is one click away. */
export default function DeskError() {
  return (
    <main className="main"><div className="content"><div className="card empty dotted pagestate" role="alert">
      <span className="glyph"><Icon name="refresh" size={20} /></span>
      <h1>This page did not load</h1>
      <p>The server may still be waking up. Nothing you saved is lost.</p>
      <div className="actions"><button className="btn" type="button" onClick={() => location.reload()}>Try again</button></div>
    </div></div></main>
  );
}
