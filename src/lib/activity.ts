"use client";
/** One tender's reading and scoring, watched once however many parts of the page show it. */
import { useEffect, useSyncExternalStore } from "react";
import type { Activity } from "./views";

export interface Watched extends Activity {
  lost: boolean; // the server cannot be reached; the work goes on without us
  busy: boolean; // a click is on its way
}
type Entry = { now: Watched; subs: Set<() => void>; timer: ReturnType<typeof setTimeout> | null; misses: number; ended: Set<(what: "read" | "score") => void>; sub: (f: () => void) => () => void };
const all = new Map<string, Entry>();

export const active = (a: Activity) => a.read?.status === "running" || a.read?.status === "queued" || !!a.score;

function entry(id: string, first: Activity): Entry {
  let e = all.get(id);
  if (e) return e;
  const made: Entry = {
    now: { ...first, lost: false, busy: false }, subs: new Set(), timer: null, misses: 0, ended: new Set(),
    // the same function every time, or React would leave and join again on every draw
    sub: (f) => {
      made.subs.add(f);
      watch(id, made);
      return () => {
        made.subs.delete(f);
        if (made.subs.size || !made.timer) return;
        clearTimeout(made.timer);
        made.timer = null;
      };
    },
  };
  all.set(id, (e = made));
  return e;
}
function set(e: Entry, next: Partial<Watched>) {
  const before = e.now;
  e.now = { ...e.now, ...next };
  e.subs.forEach((f) => f());
  const reading = (a: Activity) => a.read?.status === "running" || a.read?.status === "queued";
  if (reading(before) && !reading(e.now)) e.ended.forEach((f) => f("read"));
  if (before.score && !e.now.score) e.ended.forEach((f) => f("score"));
}
function watch(id: string, e: Entry) {
  if (e.timer || !e.subs.size || !active(e.now)) return;
  // every 1.5 s, slower while the server does not answer
  e.timer = setTimeout(async () => {
    e.timer = null;
    if (document.visibilityState === "visible") {
      const r = await fetch(`/api/tenders/${encodeURIComponent(id)}/activity`).catch(() => null);
      if (r?.ok) {
        e.misses = 0;
        set(e, { ...((await r.json()) as Activity), lost: false });
      } else if (r?.status === 401) location.reload(); // signed out: the sign-in page takes over
      else {
        e.misses++;
        if (e.misses > 1) set(e, { lost: true });
      }
    }
    watch(id, e);
  }, Math.min(1500 * 2 ** e.misses, 15_000));
}

export function useActivity(id: string, first: Activity): Watched {
  const e = entry(id, first);
  // the page was drawn again, or opened again later: what the server just said is newer than what we remember
  useEffect(() => {
    if (e.now.busy) return;
    set(e, { ...first });
    watch(id, e);
  }, [id, e, first]);
  return useSyncExternalStore(e.sub, () => e.now, () => e.now);
}

/** Start or stop something; returns what went wrong, or null. */
export async function ask(id: string, method: "POST" | "DELETE", what: "read" | "rerun"): Promise<string | null> {
  const e = all.get(id);
  if (!e || e.now.busy) return null;
  set(e, { busy: true });
  try {
    const r = await fetch(`/api/tenders/${encodeURIComponent(id)}/${what}`, { method, headers: { accept: "application/json" } });
    const d = (await r.json().catch(() => ({}))) as Activity & { error?: string };
    if (!r.ok) return d.error ?? `The server answered ${r.status}`;
    set(e, { read: d.read, score: d.score, lost: false });
    watch(id, e);
    return null;
  } catch {
    return "The server could not be reached. Check your connection and try again";
  } finally {
    set(e, { busy: false });
  }
}

export function onEnded(id: string, f: (what: "read" | "score") => void): () => void {
  const e = all.get(id);
  e?.ended.add(f);
  return () => void e?.ended.delete(f);
}
