/**
 * Notifications: alerts (a portal needs a person), reminders (unreviewed shortlist, bid deadlines) and
 * run results. Stored in Postgres and shown in the dashboard; also posted to a Slack-style webhook when one is
 * set in Settings. A `key` makes a notification idempotent (one reminder per slot per day).
 */
import { mayHear, unheard } from "../lib/access";
import { alertHref } from "../lib/orders";
import { getDb } from "./db";
import { sendMail } from "./mail";
import { Devices } from "./push";
import type { Settings } from "./settings";
import { nowIso } from "./time";

export interface Note {
  key?: string;
  kind: "alert" | "reminder" | "run" | "deadline";
  title: string;
  body?: string;
  tenderId?: string;
  now?: boolean; // a person asked to be told at this time, so it does not wait for the summary
  quiet?: boolean; // kept in the inbox, but never counted as unread
}

export async function notify(env: Env, settings: Settings, note: Note, baseUrl?: string): Promise<boolean> {
  const db = await getDb(env);
  const r = await db
    .prepare("INSERT OR IGNORE INTO notifications (key, kind, title, body, tender_id, created_at, read_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(note.key ?? null, note.kind, note.title, note.body ?? "", note.tenderId ?? null, nowIso(), note.quiet ? nowIso() : null)
    .run();
  const inserted = (r.meta.changes ?? 0) > 0;
  if (inserted && settings.notifyWebhook && /^https:\/\//.test(settings.notifyWebhook)) {
    const link = baseUrl && note.tenderId ? `\n${baseUrl}${alertHref(note.key ?? "", note.tenderId)}` : "";
    await fetch(settings.notifyWebhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `${note.title}${note.body ? `\n${note.body}` : ""}${link}` }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
  }
  const urgentNow = note.now || note.kind === "alert" || note.kind === "deadline" || note.kind === "reminder";
  if (inserted && urgentNow && !note.quiet) {
    const site = baseUrl || env.PUBLIC_URL?.split(",")[0].trim() || "";
    await new Devices(env).send({ title: note.title, body: note.body, path: note.tenderId ? alertHref(note.key ?? "", note.tenderId) : "/notifications" }, (perms) => mayHear(perms, note.key), site.startsWith("https:") ? site : undefined).catch((e: Error) => console.error("phone alerts failed:", e.message));
  }
  // Email only what cannot wait; the morning summary covers reminders, unless it is switched off.
  const urgent = note.now || note.kind === "alert" || note.kind === "deadline" || (note.kind === "reminder" && !settings.digestTime);
  if (inserted && urgent && !note.quiet && settings.alertEmails.length) {
    const base = baseUrl || env.PUBLIC_URL?.split(",")[0].trim().replace(/\/$/, "") || "";
    await sendMail(env, settings.alertEmails, {
      subject: note.title, intro: note.body || undefined, sections: [],
      button: note.tenderId ? { label: alertHref(note.key ?? "", note.tenderId).startsWith("/orders") ? "Open the order" : "Open the tender", href: `${base}${alertHref(note.key ?? "", note.tenderId)}` } : { label: "Open Tender desk", href: `${base}/notifications` },
      settingsUrl: `${base}/settings/alerts`,
    }).catch((e: Error) => console.error("email failed:", e.message));
  }
  return inserted;
}

/** Which notifications a query may return: ?N holds the kinds this person may not see (`unheard`). */
export const HEARD = (n: number) => `split_part(COALESCE(key, ''), ':', 1) <> ALL(string_to_array(?${n}, ','))`;

export async function unreadCount(env: Env, perms: readonly string[]): Promise<number> {
  const db = await getDb(env);
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NULL AND ${HEARD(1)}`).bind(unheard(perms)).first<{ n: number }>();
  return r?.n ?? 0;
}
