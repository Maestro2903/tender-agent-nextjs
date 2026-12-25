/** Reading and saving the settings row, and the keys the backend has. */
import { getDb } from "./db";
import { mergeSettings, type Settings } from "./settings-options";

export * from "./settings-options";

export async function loadSettings(env: Env): Promise<Settings> {
  const db = await getDb(env);
  const row = await db.prepare("SELECT json FROM settings WHERE id = 1").first<{ json: string }>();
  return mergeSettings(row ? (JSON.parse(row.json) as Partial<Settings>) : null);
}

export async function saveSettings(env: Env, settings: Settings): Promise<void> {
  const db = await getDb(env);
  const clean = mergeSettings(settings);
  await db
    .prepare(
      "INSERT INTO settings (id, json, updated_at) VALUES (1, ?1, ?2) ON CONFLICT(id) DO UPDATE SET json = ?1, updated_at = ?2",
    )
    .bind(JSON.stringify(clean), new Date().toISOString())
    .run();
}

/** Which keys are configured (names only, never values). */
export function keyStatus(env: Env): Record<string, boolean> {
  const e = env as unknown as Record<string, unknown>;
  const names = ["ANTHROPIC_API_KEY", "BROWSERBASE_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "TYPESAFE_API_KEY"];
  return Object.fromEntries(names.map((n) => [n, typeof e[n] === "string" && (e[n] as string).trim().length > 0]));
}

export function secret(env: Env, name: string): string | null {
  const v = (env as unknown as Record<string, unknown>)[name];
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
