/** Secrets kept in the database, unreadable without SESSION_SECRET. `use` ties a sealed value to its one purpose. */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { secret } from "./settings";

const keyOf = (env: Env, use: string) => createHash("sha256").update(`${use}|${secret(env, "SESSION_SECRET") ?? secret(env, "DASHBOARD_PASSWORD") ?? "dev-only"}`).digest();

export function seal(env: Env, use: string, text: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", keyOf(env, use), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}
/** null when it was changed, made for something else, or SESSION_SECRET is not the one it was made with. */
export function unseal(env: Env, use: string, sealed: string): string | null {
  try {
    const b = Buffer.from(sealed, "base64url"), d = createDecipheriv("aes-256-gcm", keyOf(env, use), b.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
