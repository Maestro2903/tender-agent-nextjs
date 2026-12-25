"use client";
/**
 * Back to the list someone came from, with its search, page and scroll position. `href` is where the page
 * belongs, for when it was opened from a link or a new tab. PageBehaviour remembers the list.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "./Icon";

function cameFrom(list: string): { list: string; opened: string } | null {
  try {
    return JSON.parse(sessionStorage.getItem(`from:${list}`) ?? "null") as { list: string; opened: string } | null;
  } catch {
    return null; // private mode: go to where the page belongs
  }
}

export function BackLink({ href, label, list }: { href: string; label: string; list?: "/tenders" | "/products" | "/runs" }) {
  const router = useRouter();
  return (
    <Link
      className="backlink"
      href={href}
      aria-label={`Back to ${label}`}
      title={`Back to ${label}`}
      onClick={(e) => {
        if (!list || e.metaKey || e.ctrlKey || e.shiftKey) return;
        const from = cameFrom(list);
        if (!from) return;
        e.preventDefault();
        // straight from the list: the browser's own step back also restores the scroll position
        if (from.opened === location.pathname) router.back();
        else router.push(from.list);
      }}>
      <Icon name="arrowLeft" size={16} />
    </Link>
  );
}
