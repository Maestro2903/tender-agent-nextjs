/**
 * Copies the Cloudflare version's local data (.cloudflare/state) into this version's Postgres: tenders and
 * their files, runs, decisions, notifications, chats and the company record. Settings are not copied, and
 * the old data is only read. Rows already in Postgres are kept, so it is safe to run again.
 *
 *   npm run import                      into DATABASE_URL from .env
 *   DATABASE_URL=... npm run import     into another database (Render's external address)
 */
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getDb } from "../src/agent/db";
import type { Statement } from "../src/agent/pg";
import { nowIso } from "../src/agent/time";

const STATE = ".cloudflare/state/v3";
const work = mkdtempSync(join(tmpdir(), "tender-import-"));

/** The sqlite file in a folder that has the most rows of `table`, opened from a copy. */
function newest(dir: string, table: string): DatabaseSync {
  let best: { db: DatabaseSync; n: number } | null = null;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sqlite"))) {
    for (const ext of ["", "-wal", "-shm"]) if (existsSync(join(dir, f + ext))) copyFileSync(join(dir, f + ext), join(work, f + ext));
    const db = new DatabaseSync(join(work, f));
    try {
      const n = Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n);
      if (n > (best?.n ?? 0)) best = { db, n };
    } catch {
      // another database, without that table
    }
  }
  if (!best) throw new Error(`No local data in ${dir}`);
  return best.db;
}

const db = await getDb(process.env as Env);
const d1 = newest(join(STATE, "d1/miniflare-D1DatabaseObject"), "tenders");

async function write(statements: Statement[], label: string) {
  let added = 0;
  for (let i = 0; i < statements.length; i += 200) for (const r of await db.batch(statements.slice(i, i + 200))) added += r.meta.changes;
  console.log(`${label}: ${added} added of ${statements.length}`);
}

// The numbered logs only go into an empty table, so nothing is doubled.
const TABLES: { name: string; skip?: string; where?: string }[] = [
  { name: "tenders" },
  { name: "runs", where: "status != 'running'" },
  { name: "asks" },
  { name: "company" },
  { name: "company_docs" },
  { name: "notifications", skip: "id" },
  { name: "tender_changes", skip: "id" },
  { name: "decisions", skip: "id" },
  { name: "run_events", skip: "n", where: "run_id IN (SELECT run_id FROM runs WHERE status != 'running')" },
];
for (const t of TABLES) {
  if (t.skip && (await db.prepare(`SELECT 1 AS x FROM ${t.name} LIMIT 1`).first())) {
    console.log(`${t.name}: already has rows, left alone`);
    continue;
  }
  const cols = d1.prepare(`PRAGMA table_info(${t.name})`).all().map((c) => String(c.name)).filter((c) => c !== t.skip);
  const rows = d1.prepare(`SELECT ${cols.join(", ")} FROM ${t.name}${t.where ? ` WHERE ${t.where}` : ""}${t.skip ? ` ORDER BY ${t.skip}` : ""}`).all();
  const insert = db.prepare(`INSERT OR IGNORE INTO ${t.name} (${cols.join(", ")}) VALUES (${cols.map((_, i) => `?${i + 1}`).join(", ")})`);
  await write(rows.map((r) => insert.bind(...cols.map((c) => r[c]))), t.name);
}

const kv = newest(join(STATE, "kv/miniflare-KVNamespaceObject"), "_mf_entries");
const blobs = readdirSync(join(STATE, "kv")).map((d) => join(STATE, "kv", d, "blobs")).filter(existsSync);
const have = new Set((await db.prepare("SELECT key FROM files").all<{ key: string }>()).results.map((r) => r.key));
let files = 0;
let bytes = 0;
for (const e of kv.prepare("SELECT key, blob_id, metadata FROM _mf_entries").all() as { key: string; blob_id: string; metadata: string | null }[]) {
  if (have.has(e.key) || e.key.endsWith(".md")) continue; // the .md copies are not used any more
  const path = blobs.map((b) => join(b, e.blob_id)).find(existsSync);
  if (!path) continue;
  const data = readFileSync(path);
  const type = (e.metadata && (JSON.parse(e.metadata) as { contentType?: string }).contentType) || "application/octet-stream";
  await db.prepare("INSERT OR IGNORE INTO files (key, content_type, bytes, updated_at) VALUES (?1, ?2, ?3, ?4)").bind(e.key, type, data, nowIso()).run();
  files++;
  bytes += data.length;
}
console.log(`files: ${files} added (${(bytes / 2 ** 20).toFixed(1)} MB)`);
await db.pool.end();
rmSync(work, { recursive: true, force: true });
