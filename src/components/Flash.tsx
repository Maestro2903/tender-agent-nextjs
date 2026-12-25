"use client";
import { useEffect } from "react";
import { toast, type Tone } from "../lib/toast";

/** A toast after a form posts back (?saved=1, say). The flag leaves the address, so a reload does not repeat it. */
export function Flash({ title, text, tone = "ok" }: { title: string; text?: string; tone?: Tone }) {
  useEffect(() => {
    const url = new URL(location.href);
    const flags = ["saved", "rescore", "queued", "uploaded", "deleted"].filter((k) => url.searchParams.has(k));
    if (!flags.length) return; // already shown
    flags.forEach((k) => url.searchParams.delete(k));
    window.history.replaceState(window.history.state, "", url);
    toast(title, { text, tone });
  }, [title, text, tone]);
  return null;
}
