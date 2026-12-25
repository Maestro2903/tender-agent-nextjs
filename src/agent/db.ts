/**
 * Postgres schema. Applied idempotently on first use, so a fresh deploy needs no migration step.
 * Bump SCHEMA_VERSION and append statements (never edit old ones) when the schema changes.
 */

import { Database } from "./pg";

const SCHEMA_VERSION = 4;

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS meta (key TEXT COLLATE "C" PRIMARY KEY, value TEXT COLLATE "C" NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT COLLATE "C" NOT NULL, updated_at TEXT COLLATE "C" NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tenders (
     tender_id TEXT COLLATE "C" PRIMARY KEY,
     portal TEXT COLLATE "C" NOT NULL,
     portal_id TEXT COLLATE "C" NOT NULL,
     ref_no TEXT COLLATE "C" NOT NULL DEFAULT '',
     title TEXT COLLATE "C" NOT NULL DEFAULT '',
     buyer_org TEXT COLLATE "C" NOT NULL DEFAULT '',
     location TEXT COLLATE "C" NOT NULL DEFAULT '',
     bid_end_at TEXT COLLATE "C",
     published_at TEXT COLLATE "C",
     version INTEGER NOT NULL DEFAULT 1,
     status TEXT COLLATE "C" NOT NULL DEFAULT 'new',
     decision TEXT COLLATE "C",
     score DOUBLE PRECISION,
     score_min DOUBLE PRECISION,
     score_max DOUBLE PRECISION,
     verified_ratio DOUBLE PRECISION,
     escalate INTEGER NOT NULL DEFAULT 0,
     duplicate_of TEXT COLLATE "C",
     human_decision TEXT COLLATE "C",
     human_reason TEXT COLLATE "C",
     human_by TEXT COLLATE "C",
     human_at TEXT COLLATE "C",
     reviewed_at TEXT COLLATE "C",
     data TEXT COLLATE "C" NOT NULL,
     created_at TEXT COLLATE "C" NOT NULL,
     updated_at TEXT COLLATE "C" NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS tenders_decision ON tenders (decision, bid_end_at)`,
  `CREATE INDEX IF NOT EXISTS tenders_ref ON tenders (ref_no)`,
  `CREATE TABLE IF NOT EXISTS tender_changes (
     id BIGSERIAL PRIMARY KEY,
     tender_id TEXT COLLATE "C" NOT NULL,
     version INTEGER NOT NULL,
     at TEXT COLLATE "C" NOT NULL,
     summary TEXT COLLATE "C" NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS tender_changes_tender ON tender_changes (tender_id, id)`,
  `CREATE TABLE IF NOT EXISTS decisions (
     id BIGSERIAL PRIMARY KEY,
     tender_id TEXT COLLATE "C" NOT NULL,
     decision TEXT COLLATE "C" NOT NULL,
     reason TEXT COLLATE "C" NOT NULL,
     by TEXT COLLATE "C" NOT NULL,
     at TEXT COLLATE "C" NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS runs (
     run_id TEXT COLLATE "C" PRIMARY KEY,
     run_date TEXT COLLATE "C" NOT NULL,
     slot TEXT COLLATE "C" UNIQUE,
     trigger TEXT COLLATE "C" NOT NULL,
     status TEXT COLLATE "C" NOT NULL,
     data TEXT COLLATE "C" NOT NULL,
     started_at TEXT COLLATE "C" NOT NULL,
     finished_at TEXT COLLATE "C",
     cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0
   )`,
  `CREATE INDEX IF NOT EXISTS runs_started ON runs (started_at)`,
  `CREATE TABLE IF NOT EXISTS run_events (
     n BIGSERIAL PRIMARY KEY,
     run_id TEXT COLLATE "C" NOT NULL,
     ts TEXT COLLATE "C" NOT NULL,
     level TEXT COLLATE "C" NOT NULL,
     stage TEXT COLLATE "C" NOT NULL,
     portal TEXT COLLATE "C",
     tender_id TEXT COLLATE "C",
     message TEXT COLLATE "C" NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS run_events_run ON run_events (run_id, n)`,
  `CREATE TABLE IF NOT EXISTS notifications (
     id BIGSERIAL PRIMARY KEY,
     key TEXT COLLATE "C" UNIQUE,
     kind TEXT COLLATE "C" NOT NULL,
     title TEXT COLLATE "C" NOT NULL,
     body TEXT COLLATE "C" NOT NULL DEFAULT '',
     tender_id TEXT COLLATE "C",
     created_at TEXT COLLATE "C" NOT NULL,
     read_at TEXT COLLATE "C"
   )`,
  `CREATE TABLE IF NOT EXISTS asks (
     id TEXT COLLATE "C" PRIMARY KEY,
     tender_ids TEXT COLLATE "C" NOT NULL,
     question TEXT COLLATE "C" NOT NULL,
     answer TEXT COLLATE "C" NOT NULL,
     by TEXT COLLATE "C" NOT NULL,
     created_at TEXT COLLATE "C" NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS checkpoints (
     thread_id TEXT COLLATE "C" NOT NULL,
     checkpoint_ns TEXT COLLATE "C" NOT NULL DEFAULT '',
     checkpoint_id TEXT COLLATE "C" NOT NULL,
     parent_checkpoint_id TEXT COLLATE "C",
     type TEXT COLLATE "C",
     checkpoint TEXT COLLATE "C" NOT NULL,
     metadata TEXT COLLATE "C" NOT NULL,
     PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
   )`,
  `CREATE TABLE IF NOT EXISTS checkpoint_writes (
     thread_id TEXT COLLATE "C" NOT NULL,
     checkpoint_ns TEXT COLLATE "C" NOT NULL DEFAULT '',
     checkpoint_id TEXT COLLATE "C" NOT NULL,
     task_id TEXT COLLATE "C" NOT NULL,
     idx INTEGER NOT NULL,
     channel TEXT COLLATE "C" NOT NULL,
     type TEXT COLLATE "C",
     value TEXT COLLATE "C",
     task_path TEXT COLLATE "C" NOT NULL DEFAULT '',
     PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
   )`,
  // v2: the company's own record and documents (the RAG side people feed)
  `CREATE TABLE IF NOT EXISTS company (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT COLLATE "C" NOT NULL, updated_at TEXT COLLATE "C" NOT NULL, updated_by TEXT COLLATE "C" NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS company_docs (
     id TEXT COLLATE "C" PRIMARY KEY,
     name TEXT COLLATE "C" NOT NULL,
     kind TEXT COLLATE "C" NOT NULL,
     mime TEXT COLLATE "C" NOT NULL,
     bytes INTEGER NOT NULL,
     pages INTEGER NOT NULL DEFAULT 0,
     scanned INTEGER NOT NULL DEFAULT 0,
     passages TEXT COLLATE "C" NOT NULL DEFAULT '[]',
     created_at TEXT COLLATE "C" NOT NULL,
     created_by TEXT COLLATE "C" NOT NULL DEFAULT ''
   )`,
  // v3: failed sign-ins, for the lockout on the login page
  `CREATE TABLE IF NOT EXISTS login_failures (ip TEXT COLLATE "C" NOT NULL, at TEXT COLLATE "C" NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS login_failures_at ON login_failures (at)`,
  // the run in progress, so a restart picks it up again
  `CREATE TABLE IF NOT EXISTS agent_state (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL)`,
  // tender PDFs, their read text and company documents (a free Render service has no disk that lasts)
  `CREATE TABLE IF NOT EXISTS files (key TEXT PRIMARY KEY, content_type TEXT NOT NULL, bytes BYTEA NOT NULL, updated_at TEXT NOT NULL)`,
];

let ready: Promise<Database> | null = null;

async function open(url: string): Promise<Database> {
  const db = new Database(url);
  try {
    const row = await db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").first<{ value: string }>().catch((e: { code?: string }) => {
      if (e.code === "42P01") return null; // a new database: no tables yet
      throw e;
    });
    if (!row || Number(row.value) < SCHEMA_VERSION) {
      await db.batch([
        ...STATEMENTS.map((s) => db.prepare(s)),
        db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1").bind(String(SCHEMA_VERSION)),
      ]);
    }
    return db;
  } catch (e) {
    await db.pool.end().catch(() => undefined);
    throw e;
  }
}

/** The database with the schema applied (once per process). */
export function getDb(env: Env): Promise<Database> {
  if (!env.DATABASE_URL) return Promise.reject(new Error("DATABASE_URL is not set"));
  ready ??= open(env.DATABASE_URL).catch((e) => {
    ready = null; // try again on the next request
    throw e;
  });
  return ready;
}
