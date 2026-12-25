/**
 * Logins for staff, beside the two in the environment. An admin adds a person and gets a one-time password to
 * pass on; the person chooses their own at the first sign-in. Only a scrypt hash is kept. Switching a login off,
 * or changing its password or role, ends its open sessions (each session carries the login's version).
 */
import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { READY, tidy, type RoleDef } from "../lib/access";
import type { Role } from "../lib/auth";
import { getDb } from "./db";
import { nowIso } from "./time";

export interface Person { id: string; login: string; name: string; role: Role; must_change: number; version: number; created_at: string; created_by: string; last_seen: string | null; disabled_at: string | null }
type Row = Person & { hash: string };
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const derive = (password: string, salt: Buffer) => new Promise<Buffer>((ok, bad) => scrypt(password.normalize("NFKC"), salt, 32, COST, (e, k) => (e ? bad(e) : ok(k))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${COST.N}$${salt.toString("base64")}$${(await derive(password, salt)).toString("base64")}`;
}
export async function samePassword(password: string, hash: string): Promise<boolean> {
  const [, , salt, key] = hash.split("$");
  const want = Buffer.from(key ?? "", "base64"), got = await derive(password, Buffer.from(salt ?? "", "base64"));
  return want.length === got.length && timingSafeEqual(want, got);
}
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"; // none that look alike
export const oneTime = () => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");

const FIELDS = "id, login, name, role, must_change, version, created_at, created_by, last_seen, disabled_at";
const seen = new Map<string, { at: number; person: Person | null }>(); // asked on every request, so remembered for a few seconds

export class People {
  constructor(private env: Env) {}
  private db = () => getDb(this.env);

  async list(): Promise<Person[]> {
    return (await (await this.db()).prepare(`SELECT ${FIELDS} FROM people ORDER BY disabled_at IS NOT NULL, name`).all<Person>()).results;
  }
  async get(id: string): Promise<Person | null> {
    const old = seen.get(id);
    if (old && Date.now() - old.at < 5000) return old.person;
    const person = await (await this.db()).prepare(`SELECT ${FIELDS} FROM people WHERE id = ?1`).bind(id).first<Person>();
    seen.set(id, { at: Date.now(), person });
    return person;
  }
  /** The person, if the login and password are right. A login that does not exist takes as long as one that does. */
  async signIn(login: string, password: string): Promise<Person | null> {
    const row = await (await this.db()).prepare("SELECT * FROM people WHERE login = ?1 AND disabled_at IS NULL").bind(login.trim().toLowerCase()).first<Row>();
    const ok = await samePassword(password, row?.hash ?? `scrypt$0$${Buffer.alloc(16).toString("base64")}$${Buffer.alloc(32).toString("base64")}`);
    if (!row || !ok) return null;
    await (await this.db()).prepare("UPDATE people SET last_seen = ?2 WHERE id = ?1").bind(row.id, nowIso()).run();
    seen.delete(row.id);
    return row;
  }
  async add(p: { login: string; name: string; role: Role }, by: string): Promise<{ id: string; password: string } | null> {
    const id = crypto.randomUUID(), password = oneTime();
    const r = await (await this.db())
      .prepare("INSERT INTO people (id, login, name, role, hash, must_change, version, created_at, created_by) VALUES (?1, ?2, ?3, ?4, ?5, 1, 1, ?6, ?7) ON CONFLICT DO NOTHING")
      .bind(id, p.login.trim().toLowerCase(), p.name.trim(), p.role, await hashPassword(password), nowIso(), by)
      .run();
    return r.meta.changes ? { id, password } : null;
  }
  private async change(id: string, set: string, ...args: unknown[]): Promise<boolean> {
    const r = await (await this.db()).prepare(`UPDATE people SET ${set}, version = version + 1 WHERE id = ?1`).bind(id, ...args).run();
    seen.delete(id);
    return r.meta.changes > 0;
  }
  setRole = (id: string, role: Role) => this.change(id, "role = ?2", role);
  setOff = (id: string, off: boolean) => this.change(id, "disabled_at = ?2", off ? nowIso() : null);
  async reset(id: string): Promise<string | null> {
    const password = oneTime();
    return (await this.change(id, "hash = ?2, must_change = 1", await hashPassword(password))) ? password : null;
  }
  async choose(id: string, current: string, next: string): Promise<Person | null> {
    const row = await (await this.db()).prepare("SELECT * FROM people WHERE id = ?1 AND disabled_at IS NULL").bind(id).first<Row>();
    if (!row || !(await samePassword(current, row.hash))) return null;
    await this.change(id, "hash = ?2, must_change = 0", await hashPassword(next));
    return this.get(id);
  }
}

/** Roles: the ready-made ones, which never change, and the ones people make. */
export class Roles {
  private known: { at: number; list: RoleDef[] } | null = null; // asked on every request, so remembered for a few seconds
  constructor(private env: Env) {}

  async list(): Promise<RoleDef[]> {
    if (this.known && Date.now() - this.known.at < 5000) return this.known.list;
    const r = await (await getDb(this.env)).prepare("SELECT id, name, about, perms FROM roles ORDER BY name").all<{ id: string; name: string; about: string; perms: string }>();
    const list = [...READY, ...r.results.map((x) => ({ ...x, perms: tidy(JSON.parse(x.perms) as string[]), fixed: false }))];
    this.known = { at: Date.now(), list };
    return list;
  }
  get = async (id: string): Promise<RoleDef | null> => (await this.list()).find((r) => r.id === id) ?? null;
  async save(r: { id?: string; name: string; about: string; perms: string[] }, by: string): Promise<string> {
    const id = r.id ?? crypto.randomUUID(), now = nowIso();
    await (await getDb(this.env)).prepare("INSERT INTO roles (id, name, about, perms, created_at, updated_at, by) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6) ON CONFLICT (id) DO UPDATE SET name = ?2, about = ?3, perms = ?4, updated_at = ?5, by = ?6").bind(id, r.name, r.about, JSON.stringify(tidy(r.perms)), now, by).run();
    this.known = null;
    return id;
  }
  async remove(id: string): Promise<void> {
    await (await getDb(this.env)).prepare("DELETE FROM roles WHERE id = ?1").bind(id).run();
    this.known = null;
  }
}
