"use client";
/**
 * Back to the list someone came from, with its search, page and scroll position. `href` is where the page
 * belongs, for when it was opened from a link or a new tab. PageBehaviour remembers the list.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BACK } from "@/lib/motion";
import { type Base, returnTo, wayBack } from "@/lib/way-back";
import { Icon } from "./Icon";

export function BackLink({ href, label, record }: { href: string; label: string; record?: { base: Base; id: string } }) {
  const router = useRouter();
  return (
    <Link
      className="backlink"
      href={href}
      transitionTypes={BACK}
      aria-label={`Back to ${label}`}
      title={`Back to ${label}`}
      onClick={(e) => {
        if (!record || e.metaKey || e.ctrlKey || e.shiftKey) return;
        const place = wayBack(record.base, record.id);
        if (!place) return;
        e.preventDefault();
        router.push(place.url, { transitionTypes: BACK });
        returnTo(place);
      }}>
      <Icon name="arrowLeft" size={16} />
    </Link>
  );
}
