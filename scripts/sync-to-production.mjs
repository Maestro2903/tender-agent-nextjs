#!/usr/bin/env node
/**
 * Push what the local agent collected and read to the live site.
 *
 * GeM only answers Indian networks and refuses Cloudflare's, so GeM is collected and read by the agent
 * running on a computer in India (`npm run dev`, then Run now). This script copies its work to production:
 *
 *   D1  tenders, runs and their logs, version history, decisions, notifications, chat history, company
 *   KV  the tender PDFs, their read text, company documents (only files that changed since the last sync)
 *
 * Safe to run again and again:
 *   - a Bid / No bid / Hold made on the live site is never overwritten (the live value wins)
 *   - the company record only moves if the local one is newer
 *   - production settings are never touched (production keeps GeM switched off, for one)
 *   - checkpoints and sign-in failures stay where they are
 *
 * Usage: npm run sync            (build and upload)
 *        npm run sync -- --dry    (build the files, upload nothing)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const STATE = path.join(ROOT, ".cloudflare/state/v3");
const CONFIG = path.join(ROOT, "deploy/wrangler.deploy.jsonc");
const MANIFEST = path.join(ROOT, ".cloudflare/sync-manifest.json");
const DRY = process.argv.includes("--dry");
const WRANGLER = path.join(ROOT, "node_modules/.bin/wrangler");

const config = fs.readFileSync(CONFIG, "utf8");
const dbName = config.match(/"database_name":\s*"([^"]+)"/)?.[1];
const kvId = config.match(/"binding":\s*"FILES_KV",\s*"id":\s*"([0-9a-f]+)"/)?.[1];
if (!dbName || !kvId) throw new Error(`Could not read the D1 name or the FILES_KV id from ${CONFIG}`);

const work = fs.mkdtempSync(path.join(os.tmpdir(), "td-sync-"));

/** Copy a sqlite file with its WAL next to it, so a running dev server's latest writes come along. */
function openCopy(file) {
  const dest = path.join(work, path.basename(file));
  for (const ext of ["", "-wal", "-shm"]) if (fs.existsSync(file + ext)) fs.copyFileSync(file + ext, dest + ext);
  return new DatabaseSync(dest);
}

function pick(dir, test) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite").map((f) => path.join(dir, f));
  let best = null;
  for (const f of files) {
    const db = openCopy(f);
    const score = test(db);
    if (score > (best?.score ?? 0)) best = { db, score, file: f };
  }
  if (!best) throw new Error(`No local data found in ${dir}. Run the app locally first (npm run dev).`);
  return best.db;
}

const count = (db, table) => {
  try {
    return Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);
  } catch {
    return 0;
  }
};

// ---------------------------------------------------------------- D1

const d1 = pick(path.join(STATE, "d1/miniflare-D1DatabaseObject"), (db) => count(db, "tenders"));

const q = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  if (v instanceof Uint8Array) return `X'${Buffer.from(v).toString("hex")}'`;
  return `'${String(v).replaceAll("'", "''")}'`;
};
const cols = (table, skip = []) => d1.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name).filter((c) => !skip.includes(c));
const rows = (table, c) => d1.prepare(`SELECT ${c.join(", ")} FROM ${table}`).all();
const values = (r, c) => c.map((k) => q(r[k])).join(", ");

const sql = [];
const done = {};
const tenderIds = d1.prepare("SELECT tender_id FROM tenders").all().map((r) => r.tender_id);
// a run still going locally is synced once it finishes, so the live site never shows a run that isn't its own as running
const runIds = d1.prepare("SELECT run_id FROM runs WHERE status != 'running'").all().map((r) => r.run_id);
const inList = (ids) => (ids.length ? `(${ids.map(q).join(", ")})` : "('')");

// tenders: the live site's human decision and "opened" mark win over the local copy
{
  const c = cols("tenders");
  const human = ["human_decision", "human_reason", "human_by", "human_at", "reviewed_at"];
  const set = c
    .filter((k) => k !== "tender_id" && k !== "created_at")
    .map((k) => (human.includes(k) ? `${k} = COALESCE(tenders.${k}, excluded.${k})` : `${k} = excluded.${k}`))
    .join(", ");
  for (const r of rows("tenders", c)) sql.push(`INSERT INTO tenders (${c.join(", ")}) VALUES (${values(r, c)}) ON CONFLICT(tender_id) DO UPDATE SET ${set};`);
  done.tenders = tenderIds.length;
}
// runs and their logs: local runs replace themselves; the live site's own runs are left alone
{
  const c = cols("runs");
  for (const r of rows("runs", c).filter((r) => runIds.includes(r.run_id))) sql.push(`INSERT OR REPLACE INTO runs (${c.join(", ")}) VALUES (${values(r, c)});`);
  sql.push(`DELETE FROM run_events WHERE run_id IN ${inList(runIds)};`);
  const e = cols("run_events", ["n"]);
  const ev = rows("run_events", e).filter((r) => runIds.includes(r.run_id));
  for (const r of ev) sql.push(`INSERT INTO run_events (${e.join(", ")}) VALUES (${values(r, e)});`);
  done.runs = runIds.length;
  done.run_events = ev.length;
}
// version history follows the tender
{
  sql.push(`DELETE FROM tender_changes WHERE tender_id IN ${inList(tenderIds)};`);
  const c = cols("tender_changes", ["id"]);
  const rs = rows("tender_changes", c);
  for (const r of rs) sql.push(`INSERT INTO tender_changes (${c.join(", ")}) VALUES (${values(r, c)});`);
  done.tender_changes = rs.length;
}
// decisions made locally are added; nothing on the live site is removed
{
  const c = cols("decisions", ["id"]);
  const rs = rows("decisions", c);
  for (const r of rs) {
    sql.push(
      `INSERT INTO decisions (${c.join(", ")}) SELECT ${values(r, c)} WHERE NOT EXISTS (SELECT 1 FROM decisions WHERE tender_id = ${q(r.tender_id)} AND at = ${q(r.at)} AND by = ${q(r.by)});`,
    );
  }
  done.decisions = rs.length;
}
// notifications keep their read state on the live site
{
  const c = cols("notifications", ["id"]);
  const rs = rows("notifications", c);
  for (const r of rs) sql.push(`INSERT INTO notifications (${c.join(", ")}) VALUES (${values(r, c)}) ON CONFLICT(key) DO NOTHING;`);
  done.notifications = rs.length;
}
// chat history and company documents never change once written
for (const table of ["asks", "company_docs"]) {
  const c = cols(table);
  const rs = rows(table, c);
  for (const r of rs) sql.push(`INSERT OR IGNORE INTO ${table} (${c.join(", ")}) VALUES (${values(r, c)});`);
  done[table] = rs.length;
}
// the company record: the newer one wins
{
  const c = cols("company");
  for (const r of rows("company", c)) {
    sql.push(
      `INSERT INTO company (${c.join(", ")}) VALUES (${values(r, c)}) ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, updated_by = excluded.updated_by WHERE excluded.updated_at > company.updated_at;`,
    );
  }
  done.company = count(d1, "company");
}

const sqlFile = path.join(work, "d1.sql");
fs.writeFileSync(sqlFile, sql.join("\n") + "\n");
const longest = Math.max(...sql.map((s) => Buffer.byteLength(s)));
if (longest > 100_000) throw new Error(`A statement is ${longest} bytes; D1 allows 100,000. Nothing was uploaded.`);

// ---------------------------------------------------------------- KV

const blobs = path.join(STATE, "kv", kvId, "blobs");
const kv = pick(path.join(STATE, "kv/miniflare-KVNamespaceObject"), (db) => {
  try {
    const sample = db.prepare("SELECT blob_id FROM _mf_entries LIMIT 20").all();
    return sample.filter((r) => fs.existsSync(path.join(blobs, r.blob_id))).length ? count(db, "_mf_entries") : 0;
  } catch {
    return 0;
  }
});
const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : {};
const next = { ...manifest };
const kvFiles = [];
let chunk = [];
let chunkBytes = 0;
let changed = 0;
let changedBytes = 0;
const flush = () => {
  if (!chunk.length) return;
  const f = path.join(work, `kv-${kvFiles.length}.json`);
  fs.writeFileSync(f, JSON.stringify(chunk));
  kvFiles.push(f);
  chunk = [];
  chunkBytes = 0;
};
for (const e of kv.prepare("SELECT key, blob_id, metadata FROM _mf_entries ORDER BY key").all()) {
  if (manifest[e.key] === e.blob_id) continue; // unchanged since the last sync
  const file = path.join(blobs, e.blob_id);
  if (!fs.existsSync(file)) continue;
  const data = fs.readFileSync(file);
  const item = { key: e.key, value: data.toString("base64"), base64: true };
  if (e.metadata) item.metadata = JSON.parse(e.metadata);
  chunk.push(item);
  chunkBytes += item.value.length;
  changed++;
  changedBytes += data.length;
  next[e.key] = e.blob_id;
  if (chunkBytes > 20_000_000) flush();
}
flush();

const mb = (n) => `${(n / 1_048_576).toFixed(1)} MB`;
console.log(`Local data: ${Object.entries(done).map(([k, v]) => `${v} ${k}`).join(", ")}`);
console.log(`Files: ${changed} changed since the last sync (${mb(changedBytes)}) in ${kvFiles.length} upload${kvFiles.length === 1 ? "" : "s"}`);

if (DRY) {
  console.log(`Dry run: nothing uploaded. Files are in ${work}`);
  process.exit(0);
}

const run = (args) => execFileSync(WRANGLER, args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_HIDE_BANNER: "true" } }).toString();

for (const f of kvFiles) {
  run(["kv", "bulk", "put", f, "--namespace-id", kvId, "--remote"]);
  console.log(`Uploaded ${path.basename(f)}`);
}
run(["d1", "execute", dbName, "--remote", "--file", sqlFile, "--config", CONFIG, "--yes"]);
console.log(`Wrote ${sql.length} statements to D1 (${dbName})`);

fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });
fs.writeFileSync(MANIFEST, JSON.stringify(next));
fs.rmSync(work, { recursive: true, force: true });
console.log("Synced. The live site now has the local agent's tenders, reads and documents.");
