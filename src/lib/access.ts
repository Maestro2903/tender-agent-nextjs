/**
 * Who may do what. One list for the server's gate, the screens and the role editor. An area is seen, or seen and
 * edited; a power is one sensitive act on its own. A role is a name and a set of these.
 */
export interface Area { id: string; label: string; about: string; levels: ("none" | "see" | "edit")[]; edit?: string }
export const AREAS: Area[] = [
  { id: "tenders", label: "Tenders", about: "The list, documents, notes, checklist, reminders and calendar", levels: ["see", "edit"] },
  { id: "bids", label: "Bids", about: "Prices offered, papers, and what was won or lost", levels: ["none", "see", "edit"] },
  { id: "orders", label: "Orders and deposits", about: "Delivery, invoices and payment after a win, with EMD and guarantees", levels: ["none", "see", "edit"] },
  { id: "costs", label: "Costs and profit", about: "What a bid costs you and what it leaves", levels: ["none", "see", "edit"] },
  { id: "prices", label: "Past prices", about: "What tenders were won with, and by whom", levels: ["none", "see", "edit"] },
  { id: "products", label: "Products", about: "What you make, with your price range", levels: ["none", "see", "edit"] },
  { id: "company", label: "Company profile", about: "Turnover, licences, past orders and documents", levels: ["none", "see", "edit"] },
  { id: "activity", label: "Agent runs", about: "Each run, its log and its cost", levels: ["none", "see", "edit"], edit: "See and run" },
  { id: "assistant", label: "Assistant", about: "Can look up bids, products and the company, so those are seen too", levels: ["none", "edit"], edit: "Can use" },
  { id: "settings", label: "Settings", about: "Schedule, portals, scoring, spending, models and alerts", levels: ["none", "see", "edit"] },
];
export const POWERS: { id: string; label: string; about: string; needs?: string }[] = [
  { id: "decide", label: "Decide on tenders", about: "Bid, no bid or hold" },
  { id: "approve", label: "Approve a price", about: "The exact amount that may be submitted. It is binding", needs: "bids.edit" },
  { id: "read", label: "Spend on reading", about: "Have a tender read or scored again. About $0.15 to $1 each" },
  { id: "delete", label: "Delete tenders", about: "And bring them back from Trash" },
  { id: "people", label: "Manage people and roles", about: "Only with access they have themselves" },
  { id: "backup", label: "Download a backup", about: "One file with everything in it, whatever else this role can see" },
];
export const ALL: string[] = [...AREAS.flatMap((a) => a.levels.filter((l) => l !== "none").map((l) => `${a.id}.${l}`)), ...POWERS.map((p) => p.id)].concat("assistant.see");

/** Known permissions only, with what each one needs: editing means seeing, approving a price means working on bids. */
export function tidy(perms: readonly string[]): string[] {
  const p = new Set(perms.filter((x) => ALL.includes(x)));
  p.add("tenders.see"); // the app is about tenders: without them there is nothing to open
  for (const x of POWERS) if (x.needs && p.has(x.id)) p.add(x.needs);
  if (p.has("assistant.edit")) for (const x of ["bids.see", "products.see", "company.see"]) p.add(x);
  for (const a of AREAS) if (p.has(`${a.id}.edit`)) p.add(`${a.id}.see`);
  return ALL.filter((x) => p.has(x));
}
export const levelOf = (perms: readonly string[], area: string) => (perms.includes(`${area}.edit`) ? "edit" : perms.includes(`${area}.see`) ? "see" : "none");
/** The set after an area changes level; taking something away takes what depends on it too. */
export function withLevel(perms: readonly string[], area: string, level: string): string[] {
  let p = perms.filter((x) => !x.startsWith(`${area}.`));
  if (level !== "none") p.push(`${area}.see`);
  if (level === "edit") p.push(`${area}.edit`);
  if (area === "bids" && level !== "edit") p = p.filter((x) => x !== "approve");
  if (level === "none" && ["bids", "products", "company"].includes(area)) p = p.filter((x) => !x.startsWith("assistant."));
  return tidy(p);
}
export const covers = (mine: readonly string[], theirs: readonly string[]) => theirs.every((x) => mine.includes(x));

export interface RoleDef { id: string; name: string; about: string; perms: string[]; fixed: boolean; people?: number }
const but = (...no: string[]) => tidy(ALL.filter((x) => !no.includes(x)));
/** Ready-made roles. They never change, so an update of the app cannot quietly widen or narrow someone's access. */
export const READY: RoleDef[] = [
  { id: "admin", name: "Admin", about: "Everything, with people, settings and backups", perms: tidy(ALL), fixed: true },
  { id: "manager", name: "Bid manager", about: "Runs the bids and approves prices, but not settings or people", perms: but("settings.edit", "people", "backup"), fixed: true },
  { id: "member", name: "Member", about: "Works on tenders and bids, but does not approve prices", perms: but("settings.edit", "people", "backup", "approve"), fixed: true },
  { id: "viewer", name: "Viewer", about: "Sees everything and changes nothing", perms: tidy([...AREAS.map((a) => `${a.id}.see`), "assistant.edit"]), fixed: true },
];

type Rule = [methods: string, path: RegExp, need: string | null];
/** What each address needs. A change that is not listed is refused, so a new one cannot be left open by mistake. */
const RULES: Rule[] = [
  ["GET", /^\/api\/backup$/, "backup"],
  ["GET", /^\/data\/bids(\/|$)|^\/api\/export\/bids$/, "bids.see"],
  ["GET", /^\/data\/orders(\/|$)/, "orders.see"],
  ["GET", /^\/data\/history$/, "people"],
  ["GET", /^\/data\/prices$|^\/api\/export\/prices$/, "prices.see"],
  ["GET", /^\/data\/products(\/|$)|^\/api\/export\/products$/, "products.see"],
  ["GET", /^\/data\/company$|^\/company\/docs\//, "company.see"],
  ["GET", /^\/data\/runs(\/|$)/, "activity.see"],
  ["GET", /^\/data\/ask$/, "assistant.edit"],
  ["GET", /^\/data\/(settings|health)$/, "settings.see"],
  ["GET", /^\/data\/roles$/, "people"],
  ["GET", /^\/api\/tenders\/[^/]+\/papers\.pdf$/, "bids.see"],
  ["GET", /./, null],
  ["*", /^\/api\/(logout|password)$/, null],
  ["*", /^\/api\/me\//, null], // each person's own sign-in and devices
  ["*", /^\/api\/problems$/, null], // a page that broke may say so, whoever is looking at it
  ["*", /^\/api\/problems\/fixed$/, "settings.edit"],
  ["*", /^\/api\/(delete|restore|purge)$/, null], // each kind is checked where it happens
  ["*", /^\/api\/ask(\/|$)|^\/api\/chats\//, "assistant.edit"],
  ["*", /^\/api\/awards(\/|$)/, "prices.edit"],
  ["*", /^\/api\/bids\/[^/]+\/approve$/, "approve"],
  ["*", /^\/api\/bids\/|^\/api\/tenders\/[^/]+\/bid$/, "bids.edit"],
  ["*", /^\/api\/tenders\/[^/]+\/order$|^\/api\/deposits(\/|$)/, "orders.edit"],
  ["*", /^\/api\/tenders\/[^/]+\/costs$/, "costs.edit"],
  ["*", /^\/api\/tenders\/[^/]+\/(read|rerun)$/, "read"],
  ["*", /^\/api\/tenders\/(decide|undecide)$|^\/api\/tenders\/[^/]+\/decide$/, "decide"],
  ["*", /^\/api\/(tenders|notes|tasks|reminders|inbox|notifications)(\/|$)/, "tenders.edit"],
  ["*", /^\/api\/company(\/|$)/, "company.edit"],
  ["*", /^\/api\/products(\/|$)/, "products.edit"],
  ["*", /^\/api\/run(\/|$)/, "activity.edit"],
  ["*", /^\/api\/(settings|calendar|mail)(\/|$)/, "settings.edit"],
  ["*", /^\/api\/(people|roles)(\/|$)/, "people"],
];
/** The permission an address needs: null for none, undefined when nobody may. */
export function needs(method: string, path: string): string | null | undefined {
  const m = method === "HEAD" || method === "OPTIONS" ? "GET" : method;
  return RULES.find(([on, re]) => (on === "*" || on === m) && re.test(path))?.[2];
}
/** What a notification is about decides who may see it: the part of its key before the first colon. Anything else is for everyone. */
export const NOTE_NEEDS: Record<string, string> = {
  deliver: "orders.see", pay: "orders.see", expires: "orders.see", back: "orders.see", bid: "bids.see", expiry: "company.see",
  run: "activity.see", failed: "activity.see", missed: "activity.see", alert: "activity.see", "read-stopped": "activity.see", problem: "settings.see", database: "settings.see",
};
export const mayHear = (perms: readonly string[], key: string | null | undefined): boolean => {
  const need = NOTE_NEEDS[(key ?? "").split(":")[0]];
  return !need || perms.includes(need);
};
/** The kinds this person may not see, for a query. */
export const unheard = (perms: readonly string[]): string => Object.keys(NOTE_NEEDS).filter((k) => !perms.includes(NOTE_NEEDS[k])).join(",");

/** What deleting, restoring or purging each kind of thing needs. */
export const TRASH: Record<string, string> = { tender: "delete", product: "products.edit", document: "company.edit", award: "prices.edit", deposit: "orders.edit", chat: "assistant.edit" };
