/**
 * Dashboard sign-in: a login ID (DASHBOARD_USER) and password (DASHBOARD_PASSWORD), both backend environment variables.
 * An optional second login (DEMO_USER, DEMO_PASSWORD) is read-only: it can look at everything and ask a
 * few questions a day, but every change is refused (see server/index.ts). It is the one to share.
 * The session is an HMAC-signed cookie (SESSION_SECRET) carrying the login ID and its role, so decisions
 * are recorded against who made them.
 */
import { secret } from "../agent/settings";

export { secret };

export const COOKIE = "td_session";
/** The id of a role: a ready-made one, or one made in Settings (see access.ts). */
export type Role = string;
export interface Session {
  name: string;
  role: Role;
  person?: { id: string; version: number }; // a staff login; the two in the environment have none
}
export const MAX_AGE_S = 30 * 24 * 3600;
const enc = new TextEncoder();

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function hmac(key: string, data: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data))));
}

export function sameSecret(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function sessionKey(env: Env): string | null {
  return secret(env, "SESSION_SECRET") ?? secret(env, "DASHBOARD_PASSWORD");
}

export async function makeSession(env: Env, name: string, role: Role = "admin", person?: Session["person"]): Promise<string> {
  const key = sessionKey(env) ?? "dev-only";
  const payload = b64url(enc.encode(JSON.stringify({ n: name, r: role, ...(person ? { p: person.id, v: person.version } : {}), e: Math.floor(Date.now() / 1000) + MAX_AGE_S })));
  return `${payload}.${await hmac(key, payload)}`;
}

export async function readSession(env: Env, cookie: string | undefined): Promise<Session | null> {
  if (!cookie) return null;
  const [payload, sig] = cookie.split(".");
  if (!payload || !sig) return null;
  const key = sessionKey(env) ?? "dev-only";
  if (!sameSecret(sig, await hmac(key, payload))) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as { n: string; r?: Role; p?: string; v?: number; e: number };
    if (data.e <= Date.now() / 1000) return null;
    // A staff login's role is looked up on every request; the word in the cookie is never trusted for it.
    const role = data.p ? "none" : data.r === "viewer" ? "viewer" : "admin";
    return { name: data.n, role, ...(data.p ? { person: { id: data.p, version: data.v ?? 0 } } : {}) };
  } catch {
    return null;
  }
}

export function checkPassword(env: Env, given: string): boolean {
  const expected = secret(env, "DASHBOARD_PASSWORD");
  if (!expected) return false;
  return sameSecret(given, expected);
}

const sameId = (a: string, b: string) => sameSecret(a.trim().toLowerCase(), b.trim().toLowerCase());

/**
 * Login ID (case-insensitive) and password, both compared in constant time. Returns the role, or null.
 * No DASHBOARD_USER means any ID. The demo login only exists when both DEMO_USER and DEMO_PASSWORD are set.
 */
export function checkLogin(env: Env, id: string, password: string): Role | null {
  const expectedId = secret(env, "DASHBOARD_USER");
  const idOk = expectedId ? sameId(id, expectedId) : id.trim().length > 0;
  if (idOk && checkPassword(env, password)) return "admin";
  const demoId = secret(env, "DEMO_USER");
  const demoPass = secret(env, "DEMO_PASSWORD");
  if (demoId && demoPass && sameId(id, demoId) && sameSecret(password, demoPass)) return "viewer";
  return null;
}

/** The login ID as configured, so a session is always signed the same way whatever case was typed. */
export function loginName(env: Env, role: Role, typed: string): string {
  const configured = secret(env, role === "viewer" ? "DEMO_USER" : "DASHBOARD_USER")?.trim();
  return configured || typed;
}

export const passwordConfigured = (env: Env) => !!secret(env, "DASHBOARD_PASSWORD");
