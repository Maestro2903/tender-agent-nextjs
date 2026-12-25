"use client";
/**
 * Back and forward between records, in the order of the list someone came from (Twenty, Linear). A list is
 * remembered when a row in it is opened (PageBehaviour); a record opened any other way uses `ids`.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BACK, FORWARD } from "@/lib/motion";
import { typing } from "@/lib/keys";
import { type Base, listed } from "@/lib/way-back";
import { Icon } from "./Icon";

export function RecordNav({ base, id, ids, noun }: { base: Base; id: string; ids: string[]; noun: string }) {
  const router = useRouter();
  const [seen, setSeen] = useState<string[] | null>(null);
  useEffect(() => setSeen(listed(base, id)), [base, id]);
  const list = seen?.includes(id) ? seen : ids;
  const at = list.indexOf(id);
  const to = (i: number) => (at >= 0 && list[i] ? `${base}/${encodeURIComponent(list[i])}` : null);
  const prev = to(at - 1), next = to(at + 1);
  useEffect(() => {
    const ac = new AbortController();
    addEventListener("keydown", (e) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
      const go = e.key === "[" ? prev : e.key === "]" ? next : null;
      if (go) router.push(go + location.hash, { transitionTypes: go === prev ? BACK : FORWARD });
    }, { signal: ac.signal });
    return () => ac.abort();
  }, [prev, next, router]);
  if (at < 0 || list.length < 2) return null;
  const step = (href: string | null, label: string, icon: "chevronLeft" | "chevronRight", key: string) =>
    href ? <Link href={href} transitionTypes={key === "[" ? BACK : FORWARD} aria-label={`${label} ${noun}`} title={`${label} ${noun} (${key})`}><Icon name={icon} size={15} /></Link> : <span aria-hidden="true"><Icon name={icon} size={15} /></span>;
  return (
    <div className="recnav">
      <small>{at + 1} of {list.length}</small>
      <div>{step(prev, "Previous", "chevronLeft", "[")}{step(next, "Next", "chevronRight", "]")}</div>
    </div>
  );
}
