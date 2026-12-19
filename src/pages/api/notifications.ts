import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getDb } from "../../agent/db";

export const POST: APIRoute = async ({ redirect }) => {
  const db = await getDb(env);
  await db.prepare("UPDATE notifications SET read_at = ?1 WHERE read_at IS NULL").bind(new Date().toISOString()).run();
  return redirect("/notifications", 303);
};

/** New notifications since an id, for the toasts; plus the unread count for the badge. */
export const GET: APIRoute = async ({ url }) => {
  const db = await getDb(env);
  const after = Math.max(0, Number(url.searchParams.get("after")) || 0);
  const [items, unread] = await Promise.all([
    db
      .prepare("SELECT id, kind, title, body, tender_id, created_at FROM notifications WHERE id > ?1 ORDER BY id ASC LIMIT 5")
      .bind(after)
      .all<{ id: number; kind: string; title: string; body: string; tender_id: string | null; created_at: string }>(),
    db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NULL").first<{ n: number }>(),
  ]);
  return Response.json({ unread: unread?.n ?? 0, items: items.results });
};
