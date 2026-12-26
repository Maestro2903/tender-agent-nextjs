"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { fileSize } from "@/lib/format";
import { FORWARD } from "@/lib/motion";
import { Icon } from "./Icon";

type State = "wait" | "send" | "added" | "known" | "trash" | "closed" | "bad";
interface Row { id: number; file: File; state: State; tenderId?: string; number?: string; title?: string; error?: string }
const SAYS: Record<State, string> = {
  wait: "Waiting", send: "Reading", added: "Added, being scored", known: "Already here", trash: "Not added: it is in Trash",
  closed: "Not added: the date in this PDF has passed. For a reverse auction, use the form below with the new date", bad: "Not added",
};
const TONE: Partial<Record<State, string>> = { added: "st-ok", bad: "st-bad", closed: "st-warn", trash: "st-warn" };
const MAX = 24 * 1024 * 1024;

/** Many GeM bids at once: each PDF is its own tender, and the server reads its number, buyer and dates. */
export function GemDrop() {
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const queue = useRef<Row[]>([]), busy = useRef(false), last = useRef(0);
  const set = (id: number, to: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...to } : r)));

  const work = async () => {
    if (busy.current) return;
    busy.current = true;
    for (let r = queue.current.shift(); r; r = queue.current.shift()) {
      if (r.file.size > MAX) {
        set(r.id, { state: "bad", error: "It is larger than 24 MB" });
        continue;
      }
      set(r.id, { state: "send" });
      try {
        const res = await fetch("/api/tenders/gem", { method: "POST", headers: { "content-type": "application/pdf" }, body: r.file });
        const a = (await res.json().catch(() => ({}))) as Partial<Row>;
        set(r.id, res.ok && a.state ? a : { state: "bad", error: a.error ?? "The server did not answer. Try this file again" });
      } catch {
        set(r.id, { state: "bad", error: "The connection was lost. Try this file again" });
      }
    }
    busy.current = false;
  };
  const take = (files: FileList | null) => {
    const more = [...(files ?? [])].map((file): Row => ({ id: ++last.current, file, state: "wait" }));
    queue.current.push(...more);
    setRows((all) => [...all, ...more]);
    void work();
  };

  return (
    <div className="gemdrop">
      <div className={`filedrop${over ? " over" : ""}`} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
        <Icon name="upload" size={18} />
        <b>Drop GeM bid PDFs here, or choose them</b>
        <span>As many as you like. Each one becomes its own tender.</span>
        <input type="file" accept="application/pdf" multiple aria-label="GeM bid PDFs" onChange={(e) => { take(e.target.files); e.target.value = ""; }} />
      </div>
      {rows.length > 0 && (
        <ul className="gemrows" aria-live="polite">{rows.map((r) => (
          <li key={r.id}>
            <span><b>{r.tenderId ? <Link href={`/tenders/${encodeURIComponent(r.tenderId)}`} transitionTypes={FORWARD}>{r.title}</Link> : r.title ?? r.file.name}</b><small>{r.number ? `${r.number}, ${r.file.name}` : fileSize(r.file.size)}</small></span>
            <em className={TONE[r.state]}>{r.state === "send" && <span className="spin on" aria-hidden="true" />}{SAYS[r.state]}{r.error && `. ${r.error}`}</em>
          </li>
        ))}</ul>
      )}
    </div>
  );
}
