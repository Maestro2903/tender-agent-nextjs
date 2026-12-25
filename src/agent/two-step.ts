/**
 * Two-step sign-in: after the password, a 6-digit code from an authenticator app (TOTP, RFC 6238), or one of
 * ten recovery codes, each good once. The app's secret is sealed; recovery codes are kept only as hashes.
 */
import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { sameSecret } from "../lib/auth";
import { getDb } from "./db";
import { seal, unseal } from "./seal";
import { nowIso } from "./time";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const STEP_S = 30;

export function base32(bytes: Uint8Array): string {
  let bits = 0, n = 0, out = "";
  for (const b of bytes) {
    n = (n << 8) | b;
    bits += 8;
    while (bits >= 5) out += B32[(n >>> (bits -= 5)) & 31];
    n &= (1 << bits) - 1;
  }
  return bits ? out + B32[(n << (5 - bits)) & 31] : out;
}
export function fromBase32(text: string): Buffer {
  let bits = 0, n = 0;
  const out: number[] = [];
  for (const ch of text.replace(/[\s=]/g, "").toUpperCase()) {
    n = (n << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) out.push((n >>> (bits -= 8)) & 255);
    n &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}
/** The code an authenticator app shows during one 30-second step. */
export function codeAt(secret: string, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", fromBase32(secret)).update(msg).digest(), at = h[h.length - 1] & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** The step a code belongs to, one either side allowed for a clock that is a little off; null when it is wrong or was used. */
export function matchStep(secret: string, code: string, lastStep: number, now = Date.now()): number | null {
  const at = Math.floor(now / 1000 / STEP_S);
  let found: number | null = null;
  for (const s of [at - 1, at, at + 1]) if (sameSecret(codeAt(secret, s), code) && s > lastStep) found = s;
  return found;
}

const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const recovery = () => Array.from({ length: 2 }, () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");
const hash = (code: string) => createHash("sha256").update(code.toLowerCase().replace(/[^a-z0-9]/g, "")).digest("base64url");

interface Row { who: string; secret: string; codes: string; last_step: number; enabled_at: string | null }
export class TwoStep {
  constructor(private env: Env) {}
  private db = () => getDb(this.env);
  private row = async (who: string) => (await this.db()).prepare("SELECT * FROM two_step WHERE who = ?1").bind(who).first<Row>();

  async status(who: string): Promise<{ on: boolean; since: string | null; left: number }> {
    const r = await this.row(who);
    return { on: !!r?.enabled_at, since: r?.enabled_at ?? null, left: r?.enabled_at ? (JSON.parse(r.codes) as string[]).length : 0 };
  }
  on = async (who: string) => !!(await this.row(who))?.enabled_at;
  async everyone(): Promise<Set<string>> {
    return new Set((await (await this.db()).prepare("SELECT who FROM two_step WHERE enabled_at IS NOT NULL").all<{ who: string }>()).results.map((r) => r.who));
  }

  /** A new secret, not in force until a code from it is typed back. */
  async start(who: string): Promise<string | null> {
    const secret = base32(randomBytes(20));
    const r = await (await this.db()).prepare("INSERT INTO two_step (who, secret, codes, last_step) VALUES (?1, ?2, '[]', 0) ON CONFLICT (who) DO UPDATE SET secret = ?2, last_step = 0 WHERE two_step.enabled_at IS NULL").bind(who, seal(this.env, `two-step:${who}`, secret)).run();
    return r.meta.changes ? secret : null;
  }
  /** Turns it on, and returns the recovery codes: shown once, kept nowhere. */
  async confirm(who: string, code: string): Promise<string[] | null> {
    const r = await this.row(who), secret = r && unseal(this.env, `two-step:${who}`, r.secret);
    const step = secret && !r.enabled_at ? matchStep(secret, code, r.last_step) : null;
    if (step === null) return null;
    const codes = Array.from({ length: 10 }, recovery);
    await (await this.db()).prepare("UPDATE two_step SET enabled_at = ?2, last_step = ?3, codes = ?4 WHERE who = ?1").bind(who, nowIso(), step, JSON.stringify(codes.map(hash))).run();
    return codes;
  }
  /** Right code or recovery code, each only once, also when two requests arrive together. */
  async check(who: string, typed: string): Promise<"code" | "recovery" | null> {
    const r = await this.row(who);
    if (!r?.enabled_at) return null;
    const db = await this.db(), digits = typed.replace(/\s/g, "");
    if (/^\d{6}$/.test(digits)) {
      const secret = unseal(this.env, `two-step:${who}`, r.secret), step = secret ? matchStep(secret, digits, r.last_step) : null;
      return step !== null && (await db.prepare("UPDATE two_step SET last_step = ?2 WHERE who = ?1 AND last_step < ?2").bind(who, step).run()).meta.changes ? "code" : null;
    }
    const codes = JSON.parse(r.codes) as string[], h = hash(typed);
    if (!codes.includes(h)) return null;
    return (await db.prepare("UPDATE two_step SET codes = ?2 WHERE who = ?1 AND codes = ?3").bind(who, JSON.stringify(codes.filter((c) => c !== h)), r.codes).run()).meta.changes ? "recovery" : null;
  }
  off = async (who: string): Promise<boolean> => (await (await this.db()).prepare("DELETE FROM two_step WHERE who = ?1").bind(who).run()).meta.changes > 0;
}
