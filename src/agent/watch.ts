/**
 * Has a tender changed since we read it? CPPP and the state portals answer for one tender without a CAPTCHA, so
 * the ones people care about are asked about again by themselves: every 3 hours when closing is near, every 6
 * when someone chose Bid or Hold, daily otherwise. GeM asks for a CAPTCHA, so people are reminded to look there.
 */
import type { FetchFn } from "./collect/http";
import { PacedClient, PortalAccessError } from "./collect/http";
import { readGepnicTender, type Seen } from "./collect/gepnic-feed";
import { getDb } from "./db";
import { notify } from "./notify";
import type { Settings } from "./settings";
import { TenderStore } from "./store";
import { istDate, istParts, nowIso } from "./time";
import type { Tender } from "./types";
import { fmtIst, tidyTitle } from "../lib/format";

export interface Watch { tender_id: string; seen: string | null; checked_at: string | null; by: string; result: string; next_at: string | null }
const HOUR = 3_600_000;
export const canWatch = (t: Tender, s: Settings) => !!t.listing.feedId && s.portals.some((p) => p.portal === t.listing.portal && p.kind === "browser");

/** What is different, in words. Documents are told apart by name and size. */
export function whatChanged(old: Seen, now: Seen): string[] {
  const out: string[] = [], day = (x: string | null) => (x ? fmtIst(x) : "not stated");
  if (now.closes && old.closes !== now.closes) out.push(`Closing date moved from ${day(old.closes)} to ${day(now.closes)}`);
  if (now.opens && old.opens !== now.opens) out.push(`Bids open ${day(now.opens)}, not ${day(old.opens)}`);
  if (now.emd !== old.emd && now.emd) out.push(`EMD is now ${now.emd}, not ${old.emd || "stated"}`);
  if (now.status !== old.status && now.status) out.push(`The portal now shows it as ${now.status}`);
  const names = (s: Seen) => new Map(s.docs.map((d) => [d.name, d.size]));
  const a = names(old), b = names(now);
  for (const [name, size] of b) if (!a.has(name)) out.push(`New document: ${name}`); else if (a.get(name) !== size) out.push(`Document replaced: ${name}`);
  for (const name of a.keys()) if (!b.has(name)) out.push(`Document removed: ${name}`);
  return out;
}

async function keep(env: Env, id: string, w: { seen?: Seen; by: string; result: string; next: Date | null }): Promise<void> {
  await (await getDb(env)).prepare("INSERT INTO watches (tender_id, seen, checked_at, by, result, next_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (tender_id) DO UPDATE SET seen = COALESCE(?2, watches.seen), checked_at = COALESCE(?3, watches.checked_at), by = ?4, result = ?5, next_at = ?6")
    .bind(id, w.seen ? JSON.stringify(w.seen) : null, w.result.startsWith("Could not") ? null : nowIso(), w.by, w.result, w.next?.toISOString() ?? null).run();
}

/** Asks the portal about one tender, and takes in what changed. */
export async function checkTender(env: Env, settings: Settings, t: Tender, o: { now?: Date; mine?: boolean; baseUrl?: string; send?: FetchFn } = {}): Promise<{ changes: string[]; error?: string; blocked?: boolean }> {
  const now = o.now ?? new Date(), store = new TenderStore(env), cfg = settings.portals.find((p) => p.portal === t.listing.portal)!;
  const left = t.listing.bidEndAt ? Date.parse(t.listing.bidEndAt) - now.getTime() : Infinity;
  const next = new Date(now.getTime() + (left < 72 * HOUR ? 3 : o.mine ? 6 : 24) * HOUR);
  try {
    const { seen, id } = await readGepnicTender(new PacedClient(cfg.portal, cfg.minDelayS * 1000, { remaining: 1 }, o.send), cfg.baseUrl, t.listing.feedId!);
    if (`${t.listing.portal}-${id}` !== t.tenderId) throw new Error("the portal answered about another tender");
    const row = await (await getDb(env)).prepare("SELECT seen FROM watches WHERE tender_id = ?1").bind(t.tenderId).first<{ seen: string | null }>();
    // the first look has nothing to compare documents with, but the closing date is known from the listing
    const old = row?.seen ? (JSON.parse(row.seen) as Seen) : { ...seen, closes: t.listing.bidEndAt ?? seen.closes };
    const changes = whatChanged(old, seen);
    if (changes.length) {
      await store.portalChange(t.tenderId, { bidEndAt: seen.closes, bidOpenAt: seen.opens }, changes.join("; "), "Portal");
      const docs = changes.some((c) => /document/i.test(c));
      await notify(env, settings, { key: `changed:${t.tenderId}:${now.toISOString().slice(0, 13)}`, kind: "alert", title: `Tender changed: ${tidyTitle(t.listing.title).slice(0, 80)}`, body: `${changes.join(". ")}.${docs ? " Download the new files from the portal and check them." : ""}`, tenderId: t.tenderId }, o.baseUrl);
    }
    await keep(env, t.tenderId, { seen, by: "Portal", result: changes.join("; ") || "Nothing changed", next });
    return { changes };
  } catch (e) {
    const error = (e as Error).message;
    await keep(env, t.tenderId, { by: "Portal", result: `Could not check: ${error}`.slice(0, 300), next: new Date(now.getTime() + 6 * HOUR) });
    return { changes: [], error, blocked: e instanceof PortalAccessError && e.status !== "drifted" };
  }
}

/** Called every 15 minutes: a few tenders at a time, never while a run is using the portals. */
export async function watchTenders(env: Env, settings: Settings, baseUrl = "", now = new Date(), send?: FetchFn): Promise<string[]> {
  const db = await getDb(env), log: string[] = [];
  if (await db.prepare(`SELECT 1 AS x FROM runs WHERE status = 'running' AND data NOT LIKE '%"pause":"paused"%' LIMIT 1`).first()) return log;
  const portals = settings.portals.filter((p) => p.kind === "browser" && p.enabled).map((p) => p.portal);
  const due = (await db.prepare(
    `SELECT t.tender_id, t.human_decision FROM tenders t LEFT JOIN watches w ON w.tender_id = t.tender_id
     WHERE t.portal = ANY(string_to_array(?1, ',')) AND t.duplicate_of IS NULL AND t.deleted_at IS NULL AND (t.bid_end_at IS NULL OR t.bid_end_at > ?2)
       AND (t.human_decision IN ('bid', 'hold') OR (t.human_decision IS NULL AND t.decision IN ('shortlist', 'review', 'expiring'))) AND (w.next_at IS NULL OR w.next_at <= ?2)
     ORDER BY t.human_decision IS NULL, w.next_at NULLS FIRST LIMIT 40`,
  ).bind(portals.join(","), now.toISOString()).all<{ tender_id: string; human_decision: string | null }>()).results;
  const store = new TenderStore(env), stopped = new Set<string>();
  let asked = 0;
  for (const r of due) {
    if (asked >= 6) break;
    const t = await store.get(r.tender_id);
    if (!t || !canWatch(t, settings) || stopped.has(t.listing.portal)) continue;
    asked++;
    const c = await checkTender(env, settings, t, { now, mine: !!r.human_decision, baseUrl, send });
    if (c.blocked) stopped.add(t.listing.portal);
    if (c.changes.length) log.push(`changed on the portal: ${t.tenderId}`);
  }
  if (istParts(now).h >= 9) log.push(...(await remindToLook(env, settings, baseUrl, now)));
  return log;
}

/** Tenders only a person can check: marked Bid or Hold, and nobody looked for 3 days (1 day in the last 2 days). */
async function remindToLook(env: Env, settings: Settings, baseUrl: string, now: Date): Promise<string[]> {
  const db = await getDb(env);
  const rows = (await db.prepare(
    `SELECT t.tender_id, t.title, t.bid_end_at, t.data, COALESCE(w.checked_at, t.human_at) AS looked FROM tenders t LEFT JOIN watches w ON w.tender_id = t.tender_id
     WHERE t.human_decision IN ('bid', 'hold') AND t.duplicate_of IS NULL AND t.deleted_at IS NULL AND t.bid_end_at > ?1 ORDER BY t.bid_end_at LIMIT 100`,
  ).bind(now.toISOString()).all<{ tender_id: string; title: string; bid_end_at: string; data: string; looked: string | null }>()).results;
  const old = rows.filter((r) => !canWatch(JSON.parse(r.data) as Tender, settings) && now.getTime() - Date.parse(r.looked ?? "1970-01-01") > (Date.parse(r.bid_end_at) - now.getTime() < 48 * HOUR ? 24 : 72) * HOUR);
  if (!old.length) return [];
  const sent = await notify(env, settings, {
    key: `look:${istDate(now)}`, kind: "reminder", title: old.length === 1 ? `Check for changes: ${tidyTitle(old[0].title).slice(0, 80)}` : `Check ${old.length} tenders for changes`,
    body: `${old.length === 1 ? "" : `${old.slice(0, 4).map((r) => tidyTitle(r.title).slice(0, 60)).join("; ")}. `}The agent cannot check these itself, so only a person can look. Open it there, then say on the tender page whether anything changed.`, tenderId: old.length === 1 ? old[0].tender_id : undefined,
  }, baseUrl);
  return sent ? [`reminder to check ${old.length} by hand`] : [];
}

/** A person looked on the portal themselves. */
export async function lookedMyself(env: Env, t: Tender, by: string, change: { closes: string | null; what: string } | null): Promise<void> {
  const changes: string[] = [];
  if (change) {
    const old = t.fields.bidEndAt ?? t.listing.bidEndAt;
    if (change.closes && change.closes !== old) changes.push(`Closing date moved from ${old ? fmtIst(old) : "not stated"} to ${fmtIst(change.closes)}`);
    if (change.what) changes.push(change.what);
    await new TenderStore(env).portalChange(t.tenderId, { bidEndAt: change.closes }, changes.join("; "), by);
  }
  await keep(env, t.tenderId, { by, result: changes.join("; ") || "Nothing changed", next: null });
}
