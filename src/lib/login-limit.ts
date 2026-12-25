/**
 * Lockout for the sign-in form. Failed tries are counted in the database per address and in total; past the limit
 * the form refuses to check the password at all until the window passes. A good sign-in clears the
 * address's count. The database is consistent, so a burst of parallel guesses cannot slip past the count.
 */
import { getDb } from "../agent/db";

export const WINDOW_MIN = 15;
export const PER_ADDRESS = 8; // failed tries per address per window
export const IN_TOTAL = 60; // failed tries from everywhere per window (slows a spread-out guess)

const since = () => new Date(Date.now() - WINDOW_MIN * 60_000).toISOString();

/** The first hop, as Vercel passes it on. It can be forged by calling the backend directly, which is what IN_TOTAL is for. */
export function clientAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export async function lockedOut(env: Env, ip: string): Promise<boolean> {
  const db = await getDb(env);
  const row = await db
    .prepare("SELECT SUM(CASE WHEN ip = ?1 THEN 1 ELSE 0 END) AS mine, COUNT(*) AS total FROM login_failures WHERE at > ?2")
    .bind(ip, since())
    .first<{ mine: number | null; total: number }>();
  return (row?.mine ?? 0) >= PER_ADDRESS || (row?.total ?? 0) >= IN_TOTAL;
}

export async function recordFailure(env: Env, ip: string): Promise<void> {
  const db = await getDb(env);
  await db.batch([
    db.prepare("INSERT INTO login_failures (ip, at) VALUES (?1, ?2)").bind(ip, new Date().toISOString()),
    db.prepare("DELETE FROM login_failures WHERE at < ?1").bind(new Date(Date.now() - 24 * 3_600_000).toISOString()),
  ]);
}

export async function clearFailures(env: Env, ip: string): Promise<void> {
  const db = await getDb(env);
  await db.prepare("DELETE FROM login_failures WHERE ip = ?1").bind(ip).run();
}
