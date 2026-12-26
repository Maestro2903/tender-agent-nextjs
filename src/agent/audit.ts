/** Who changed what, for the History page. A line is written for every change that went through (server/index.ts). */
import { getDb } from "./db";
import { nowIso } from "./time";

export interface Diff { k: string; from: string; to: string }
export interface Entry { area: string; what: string; tenderId?: string; diff?: Diff[] }
export interface Line { id: number; at: string; by: string; area: string; what: string; tender_id: string | null; ref_no: string | null; diff: string | null }
export const KEEP = 20_000;

const say = (v: unknown): string => (v === null || v === undefined || v === "" ? "empty" : v === true ? "on" : v === false ? "off" : Array.isArray(v) ? (v.length ? v.join(", ") : "empty") : typeof v === "object" ? JSON.stringify(v) : String(v)).slice(0, 300);
/** Only the values that differ, one level into objects. `hide` names values that must not be written down. */
export function differences(a: object, b: object, names: Record<string, string> = {}, hide: string[] = []): Diff[] {
  const out: Diff[] = [], walk = (x: Record<string, unknown>, y: Record<string, unknown>, pre: string, deep: number) => {
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
      if (JSON.stringify(x[k] ?? null) === JSON.stringify(y[k] ?? null)) continue;
      const both = [x[k], y[k]].every((v) => v && typeof v === "object" && !Array.isArray(v));
      if (both && deep) walk(x[k] as Record<string, unknown>, y[k] as Record<string, unknown>, `${pre}${k}.`, deep - 1);
      else if (hide.includes(k)) out.push({ k: names[k] ?? k, from: x[k] ? "set" : "empty", to: y[k] ? "changed" : "empty" });
      else out.push({ k: names[pre + k] ?? names[k] ?? pre + k, from: say(x[k]), to: say(y[k]) });
    }
  };
  walk(a as Record<string, unknown>, b as Record<string, unknown>, "", 1);
  return out.slice(0, 60);
}

export async function record(env: Env, by: string, e: Entry): Promise<void> {
  const db = await getDb(env);
  const r = await db.prepare("INSERT INTO audit (at, by, area, what, tender_id, diff) VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING id").bind(nowIso(), by, e.area, e.what.slice(0, 300), e.tenderId ?? null, e.diff?.length ? JSON.stringify(e.diff) : null).first<{ id: number }>();
  if (r && r.id % 500 === 0) await db.prepare("DELETE FROM audit WHERE id <= ?1").bind(r.id - KEEP).run();
}

type Say = [method: string, path: RegExp, area: string, what: string];
/** Words for a change whose route did not describe itself. The first match counts. */
const WORDS: Say[] = [
  ["POST", /^\/api\/tenders$/, "Tenders", "Added a tender"],
  ["*", /^\/api\/tenders\/[^/]+\/costs$/, "Bids", "Changed the costs"],
  ["*", /^\/api\/tenders\/(decide|undecide)$|\/decide$/, "Tenders", "Changed a decision"],
  ["*", /^\/api\/tenders\/assign$/, "Tenders", "Changed who has a tender"],
  ["DELETE", /^\/api\/tenders\/[^/]+\/read$/, "Tenders", "Stopped reading the documents"],
  ["*", /^\/api\/tenders\/[^/]+\/(read|rerun)$/, "Tenders", "Had it read or scored again"],
  ["*", /^\/api\/tenders\/[^/]+\/(check|checked)$/, "Tenders", "Checked the portal for changes"],
  ["*", /^\/api\/tenders\/[^/]+\/files/, "Tenders", "Changed the documents"],
  ["*", /^\/api\/tenders\/[^/]+\/order$/, "Orders", "Changed the order"],
  ["*", /^\/api\/tenders\/[^/]+\/bid$/, "Bids", "Started a bid"],
  ["*", /^\/api\/deposits/, "Orders", "Changed a deposit"],
  ["*", /^\/api\/bids\/[^/]+\/withdraw$/, "Bids", "Withdrew a bid"],
  ["*", /^\/api\/bids\/[^/]+\/submitted$/, "Bids", "Marked a bid as submitted"],
  ["*", /^\/api\/bids\//, "Bids", "Changed a bid"],
  ["*", /^\/api\/tenders\//, "Tenders", "Changed a tender"],
  ["*", /^\/api\/awards/, "Past prices", "Changed past prices"],
  ["*", /^\/api\/products/, "Products", "Changed a product"],
  ["*", /^\/api\/company\/docs/, "Company", "Changed the company documents"],
  ["*", /^\/api\/company/, "Company", "Changed the company profile"],
  ["*", /^\/api\/run\/pause$/, "Agent", "Paused a run"],
  ["*", /^\/api\/run\/resume$/, "Agent", "Resumed a run"],
  ["*", /^\/api\/run/, "Agent", "Started or stopped a run"],
  ["*", /^\/api\/calendar$/, "Settings", "Changed the calendar address"],
  ["*", /^\/api\/settings/, "Settings", "Changed the settings"],
  ["*", /^\/api\/people/, "People", "Changed a login"],
  ["*", /^\/api\/roles/, "People", "Changed a role"],
  ["*", /^\/api\/password$/, "Sign-in", "Changed their password"],
];
/** Personal or passing things that would only bury the rest. */
const QUIET = /^\/api\/(login|logout|tick|helper|ask|chats|inbox|notifications|notes|tasks|reminders|problems|mail|me)(\/|$)/;
export function describe(method: string, path: string): Entry | null {
  if (QUIET.test(path)) return null;
  const w = WORDS.find(([m, re]) => (m === "*" || m === method) && re.test(path));
  const id = /^\/api\/tenders\/([^/]+)\//.exec(path)?.[1];
  return { area: w?.[2] ?? "Other", what: w?.[3] ?? `Changed ${path.split("/")[2]}`, tenderId: id ? decodeURIComponent(id) : undefined };
}
