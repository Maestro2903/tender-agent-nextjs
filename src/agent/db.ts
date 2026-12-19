/**
 * D1 schema. Applied idempotently on first use, so a fresh deploy needs no migration step.
 * Bump SCHEMA_VERSION and append statements (never edit old ones) when the schema changes.
 */

const SCHEMA_VERSION = 3;

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tenders (
     tender_id TEXT PRIMARY KEY,
     portal TEXT NOT NULL,
     portal_id TEXT NOT NULL,
     ref_no TEXT NOT NULL DEFAULT '',
     title TEXT NOT NULL DEFAULT '',
     buyer_org TEXT NOT NULL DEFAULT '',
     location TEXT NOT NULL DEFAULT '',
     bid_end_at TEXT,
     published_at TEXT,
     version INTEGER NOT NULL DEFAULT 1,
     status TEXT NOT NULL DEFAULT 'new',
     decision TEXT,
     score INTEGER,
     score_min INTEGER,
     score_max INTEGER,
     verified_ratio REAL,
     escalate INTEGER NOT NULL DEFAULT 0,
     duplicate_of TEXT,
     human_decision TEXT,
     human_reason TEXT,
     human_by TEXT,
     human_at TEXT,
     reviewed_at TEXT,
     data TEXT NOT NULL,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS tenders_decision ON tenders (decision, bid_end_at)`,
  `CREATE INDEX IF NOT EXISTS tenders_ref ON tenders (ref_no)`,
  `CREATE TABLE IF NOT EXISTS tender_changes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     tender_id TEXT NOT NULL,
     version INTEGER NOT NULL,
     at TEXT NOT NULL,
     summary TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS tender_changes_tender ON tender_changes (tender_id, id)`,
  `CREATE TABLE IF NOT EXISTS decisions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     tender_id TEXT NOT NULL,
     decision TEXT NOT NULL,
     reason TEXT NOT NULL,
     by TEXT NOT NULL,
     at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS runs (
     run_id TEXT PRIMARY KEY,
     run_date TEXT NOT NULL,
     slot TEXT UNIQUE,
     trigger TEXT NOT NULL,
     status TEXT NOT NULL,
     data TEXT NOT NULL,
     started_at TEXT NOT NULL,
     finished_at TEXT,
     cost_usd REAL NOT NULL DEFAULT 0
   )`,
  `CREATE INDEX IF NOT EXISTS runs_started ON runs (started_at)`,
  `CREATE TABLE IF NOT EXISTS run_events (
     n INTEGER PRIMARY KEY AUTOINCREMENT,
     run_id TEXT NOT NULL,
     ts TEXT NOT NULL,
     level TEXT NOT NULL,
     stage TEXT NOT NULL,
     portal TEXT,
     tender_id TEXT,
     message TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS run_events_run ON run_events (run_id, n)`,
  `CREATE TABLE IF NOT EXISTS notifications (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     key TEXT UNIQUE,
     kind TEXT NOT NULL,
     title TEXT NOT NULL,
     body TEXT NOT NULL DEFAULT '',
     tender_id TEXT,
     created_at TEXT NOT NULL,
     read_at TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS asks (
     id TEXT PRIMARY KEY,
     tender_ids TEXT NOT NULL,
     question TEXT NOT NULL,
     answer TEXT NOT NULL,
     by TEXT NOT NULL,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS checkpoints (
     thread_id TEXT NOT NULL,
     checkpoint_ns TEXT NOT NULL DEFAULT '',
     checkpoint_id TEXT NOT NULL,
     parent_checkpoint_id TEXT,
     type TEXT,
     checkpoint TEXT NOT NULL,
     metadata TEXT NOT NULL,
     PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
   )`,
  `CREATE TABLE IF NOT EXISTS checkpoint_writes (
     thread_id TEXT NOT NULL,
     checkpoint_ns TEXT NOT NULL DEFAULT '',
     checkpoint_id TEXT NOT NULL,
     task_id TEXT NOT NULL,
     idx INTEGER NOT NULL,
     channel TEXT NOT NULL,
     type TEXT,
     value TEXT,
     task_path TEXT NOT NULL DEFAULT '',
     PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
   )`,
  // v2: the company's own record and documents (the RAG side people feed)
  `CREATE TABLE IF NOT EXISTS company (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS company_docs (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     kind TEXT NOT NULL,
     mime TEXT NOT NULL,
     bytes INTEGER NOT NULL,
     pages INTEGER NOT NULL DEFAULT 0,
     scanned INTEGER NOT NULL DEFAULT 0,
     passages TEXT NOT NULL DEFAULT '[]',
     created_at TEXT NOT NULL,
     created_by TEXT NOT NULL DEFAULT ''
   )`,
  // v3: failed sign-ins, for the lockout on the login page
  `CREATE TABLE IF NOT EXISTS login_failures (ip TEXT NOT NULL, at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS login_failures_at ON login_failures (at)`,
];

let ready: Promise<void> | null = null;

async function ensureSchema(db: D1Database): Promise<void> {
  try {
    const row = await db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").first<{ value: string }>();
    if (row && Number(row.value) >= SCHEMA_VERSION) return;
  } catch {
    // meta table does not exist yet
  }
  await db.batch(STATEMENTS.map((s) => db.prepare(s)));
  await db
    .prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1")
    .bind(String(SCHEMA_VERSION))
    .run();
}

/** The D1 database with the schema applied (once per isolate). */
export async function getDb(env: Env): Promise<D1Database> {
  if (!ready) {
    ready = ensureSchema(env.DB).catch((e) => {
      ready = null;
      throw e;
    });
  }
  await ready;
  return env.DB;
}
