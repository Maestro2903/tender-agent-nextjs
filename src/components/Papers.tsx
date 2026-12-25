"use client";
/** Choose the papers for a bid and get them as one PDF, with whatever is still missing said first. */
import Link from "next/link";
import { useState } from "react";
import { DOC_KINDS } from "@/agent/labels";
import { toast } from "@/lib/toast";
import type { OfficeView } from "@/lib/views";
import { Icon } from "./Icon";

export function Papers({ tenderId, office }: { tenderId: string; office: OfficeView }) {
  const [want, setWant] = useState(() => new Set<string>(office.papers.filter((p) => !(p.id === "products" || p.id === "orders") || !p.missing.length).map((p) => p.id)));
  const [docs, setDocs] = useState(() => new Set<string>(office.attachable.filter((d) => d.pdf && d.kind !== "brochure" && d.kind !== "other").map((d) => d.id)));
  const [busy, setBusy] = useState(false);
  const flip = (set: typeof setWant, id: string) => set((s) => {
    const n = new Set(s);
    if (!n.delete(id)) n.add(id);
    return n;
  });
  const blanks = [...new Map(office.papers.filter((p) => want.has(p.id)).flatMap((p) => p.missing).map((m) => [m.label, m])).values()];
  const make = async () => {
    setBusy(true);
    const r = await fetch(`/api/tenders/${encodeURIComponent(tenderId)}/papers.pdf?${new URLSearchParams({ parts: [...want].join(","), docs: [...docs].join(",") })}`).catch(() => null);
    setBusy(false);
    if (!r?.ok) return toast("The papers were not made", { text: ((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "The server did not answer", tone: "bad" });
    const skipped = decodeURIComponent(r.headers.get("x-skipped") ?? "");
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(await r.blob()), download: /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "papers.pdf" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    if (skipped) toast("Papers downloaded, but some files are locked or damaged", { text: `Add these yourself: ${skipped}`, tone: "warn", ms: 12_000 });
    else toast("Papers downloaded", { text: "Read them, fill in any blank lines, then sign." });
  };
  const n = want.size + docs.size;
  return (
    <section className="card papers">
      <div className="card-head"><div><h2>Papers for this bid</h2><p>Filled in from your company profile and this tender. The price is never in them</p></div>
        <button className="btn primary" type="button" disabled={!n || busy} onClick={() => void make()}><Icon name="download" size={14} />{busy ? "Making them" : "Download PDF"}</button>
      </div>
      {blanks.length > 0 && <div className="notice warn"><Icon name="alert" /><span>These print as blank lines until you add them: {blanks.map((b, i) => <span key={b.label}>{i > 0 && ", "}<Link className="link" href={b.href}>{b.label}</Link></span>)}.</span></div>}
      <ul className="paperlist">{office.papers.map((p) => (
        <li key={p.id}><label><input type="checkbox" checked={want.has(p.id)} disabled={p.id === "products" && p.missing.length > 0} onChange={() => flip(setWant, p.id)} /><span><b>{p.label}</b><small>{p.about}</small></span></label>
          <span className={`pill ${p.missing.length ? "warn" : "ok"}`}>{p.missing.length ? `${p.missing.length} missing` : "Ready"}</span></li>
      ))}</ul>
      <h3>Your documents to attach</h3>
      {office.attachable.length ? <ul className="paperlist">{office.attachable.map((d) => (
        <li key={d.id}><label><input type="checkbox" checked={docs.has(d.id)} disabled={!d.pdf} onChange={() => flip(setDocs, d.id)} /><span><b>{d.name}</b><small>{DOC_KINDS[d.kind] ?? d.kind}{d.pdf ? `, ${d.pages} page${d.pages === 1 ? "" : "s"}` : ". Only PDFs can be attached"}</small></span></label></li>
      ))}</ul> : <p className="muted papernone">None uploaded yet. <Link className="link" href="/company#documents">Add your certificates and work orders</Link> once, and attach them to any bid.</p>}
      <p className="costnote">If the buyer gives their own format, use that one. Check every declaration is true before you sign it.</p>
    </section>
  );
}
