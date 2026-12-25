import type { Shell } from "@/lib/views";
import type { IconName } from "./Icon";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  needs?: string; // the permission without which it is not shown (access.ts)
  /** Other addresses that light this item up. */
  also?: string[];
  count?: (s: Shell) => number;
  more?: boolean; // on a phone it is under More, not in the bar
  fresh?: boolean; // the count is news, not a total
}

/** Plain nouns for things people look for, in the order they work: what waits for me, tenders, bids, ask;
 * then what the agent did, and what we make and who we are. */
export const NAV: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { href: "/inbox", label: "Inbox", icon: "inbox", count: (s) => s.inbox, fresh: true },
      { href: "/", label: "Tenders", icon: "file", also: ["/tenders", "/compare"], count: (s) => s.waiting },
      { href: "/calendar", label: "Calendar", icon: "calendar", more: true },
      { href: "/bids", label: "Bids", icon: "gavel", needs: "bids.see", count: (s) => s.bids },
      { href: "/orders", label: "Orders", icon: "truck", needs: "orders.see", more: true },
      { href: "/ask", label: "Assistant", icon: "message", needs: "assistant.edit" },
    ],
  },
  {
    title: "Agent",
    items: [
      { href: "/runs", label: "Activity", icon: "activity", needs: "activity.see" },
      { href: "/notifications", label: "Notifications", icon: "bell", count: (s) => s.unread },
    ],
  },
  {
    title: "Company",
    items: [
      { href: "/products", label: "Products", icon: "package", needs: "products.see" },
      { href: "/prices", label: "Past prices", icon: "banknote", needs: "prices.see" },
      { href: "/company", label: "Company profile", icon: "building", needs: "company.see" },
    ],
  },
];

/** The menu this person gets: no areas they cannot open, no empty groups. */
export const navFor = (can: string[]) => NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.needs || can.includes(i.needs)) })).filter((g) => g.items.length);

export const isActive = (item: Pick<NavItem, "href" | "also">, path: string) =>
  [item.href, ...(item.also ?? [])].some((h) => (h === "/" ? path === "/" : path === h || path.startsWith(`${h}/`)));
