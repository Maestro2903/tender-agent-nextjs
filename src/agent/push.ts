/**
 * Alerts on a phone or computer (Web Push): free, and with no account to make. Each person turns it on per
 * device. The server's own key pair is made once and kept sealed. A device that is gone is forgotten.
 */
import * as webpush from "web-push";
import { getDb } from "./db";
import { seal, unseal } from "./seal";
import { nowIso } from "./time";

export interface Device { id: string; who: string; name: string; created_at: string; last_at: string | null }
export interface Alert { title: string; body?: string; path?: string }
/** Only the browsers' own push services: the address comes from the browser, and the server will call it. */
const HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*notify\.windows\.com)$/;
export function pushAddress(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port && !u.username && HOSTS.test(u.hostname);
  } catch {
    return false;
  }
}

let keys: { publicKey: string; privateKey: string } | null = null;
export async function pushKeys(env: Env): Promise<{ publicKey: string; privateKey: string }> {
  if (keys) return keys;
  const db = await getDb(env);
  const get = async () => (await db.prepare("SELECT value FROM meta WHERE key = 'push_keys'").first<{ value: string }>())?.value;
  let kept = await get(), open = kept && unseal(env, "push", kept);
  if (!open) {
    const made = seal(env, "push", JSON.stringify(webpush.generateVAPIDKeys()));
    // devices joined to a key that can no longer be read would never hear anything again
    if (kept) await db.batch([db.prepare("DELETE FROM push_devices"), db.prepare("DELETE FROM meta WHERE key = 'push_keys'")]);
    await db.prepare("INSERT INTO meta (key, value) VALUES ('push_keys', ?1) ON CONFLICT (key) DO NOTHING").bind(made).run();
    kept = await get();
    open = unseal(env, "push", kept!);
  }
  return (keys = JSON.parse(open!) as typeof keys)!;
}

export class Devices {
  constructor(private env: Env) {}
  async of(who: string): Promise<Device[]> {
    return (await (await getDb(this.env)).prepare("SELECT id, who, name, created_at, last_at FROM push_devices WHERE who = ?1 ORDER BY created_at").bind(who).all<Device>()).results;
  }
  async add(who: string, name: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<string> {
    const id = crypto.randomUUID(), db = await getDb(this.env);
    const r = await db.prepare("INSERT INTO push_devices (id, who, name, endpoint, keys, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (endpoint) DO UPDATE SET who = ?2, name = ?3, keys = ?5 RETURNING id").bind(id, who, name, sub.endpoint, JSON.stringify(sub.keys), nowIso()).first<{ id: string }>();
    await db.prepare("DELETE FROM push_devices WHERE who = ?1 AND id NOT IN (SELECT id FROM push_devices WHERE who = ?1 ORDER BY created_at DESC LIMIT 10)").bind(who).run();
    return r!.id;
  }
  remove = async (who: string, id: string) => (await (await getDb(this.env)).prepare("DELETE FROM push_devices WHERE who = ?1 AND id = ?2").bind(who, id).run()).meta.changes > 0;
  removeAll = async (who: string) => void (await (await getDb(this.env)).prepare("DELETE FROM push_devices WHERE who = ?1").bind(who).run());

  /** To one person's devices, or to everyone's. Returns how many took it. */
  async send(a: Alert, who?: string, contact = "mailto:alerts@example.com"): Promise<number> {
    const db = await getDb(this.env);
    const to = (await db.prepare("SELECT id, endpoint, keys FROM push_devices WHERE ?1::text IS NULL OR who = ?1").bind(who ?? null).all<{ id: string; endpoint: string; keys: string }>()).results;
    if (!to.length) return 0;
    const { publicKey, privateKey } = await pushKeys(this.env);
    const text = JSON.stringify({ title: a.title.slice(0, 120), body: (a.body ?? "").slice(0, 240), path: a.path ?? "/notifications" });
    const ok = await Promise.all(to.map(async (d) => {
      try {
        await webpush.sendNotification({ endpoint: d.endpoint, keys: JSON.parse(d.keys) as { p256dh: string; auth: string } }, text, { TTL: 12 * 3600, urgency: "high", timeout: 10_000, vapidDetails: { subject: contact, publicKey, privateKey } });
        await db.prepare("UPDATE push_devices SET last_at = ?2 WHERE id = ?1").bind(d.id, nowIso()).run();
        return true;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.prepare("DELETE FROM push_devices WHERE id = ?1").bind(d.id).run();
        else console.error("phone alert failed:", code ?? (e as Error).message);
        return false;
      }
    }));
    return ok.filter(Boolean).length;
  }
}
