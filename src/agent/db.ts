/**
 * Postgres schema. Applied idempotently on first use, so a fresh deploy needs no migration step.
 * Bump SCHEMA_VERSION and append statements (never edit old ones) when the schema changes.
 */

import { Database } from "./pg";

const SCHEMA_VERSION = 16;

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
  // v5: bids, and what was done on each
  `CREATE TABLE IF NOT EXISTS bids (
     id TEXT COLLATE "C" PRIMARY KEY,
     tender_id TEXT COLLATE "C" NOT NULL,
     tender_version INTEGER NOT NULL,
     mode TEXT COLLATE "C" NOT NULL CHECK (mode IN ('agent', 'self')),
     status TEXT COLLATE "C" NOT NULL,
     amount NUMERIC(14, 2) CHECK (amount > 0),
     approved_by TEXT COLLATE "C",
     approved_at TEXT COLLATE "C",
     note TEXT COLLATE "C" NOT NULL DEFAULT '',
     created_by TEXT COLLATE "C" NOT NULL,
     created_at TEXT COLLATE "C" NOT NULL,
     updated_at TEXT COLLATE "C" NOT NULL
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS bids_one_per_tender ON bids (tender_id) WHERE status != 'withdrawn'`,
  `CREATE TABLE IF NOT EXISTS bid_events (
     id BIGSERIAL PRIMARY KEY,
     bid_id TEXT COLLATE "C" NOT NULL,
     at TEXT COLLATE "C" NOT NULL,
     by TEXT COLLATE "C" NOT NULL,
     message TEXT COLLATE "C" NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS bid_events_bid ON bid_events (bid_id, id)`,
  // v6: a question belongs to a chat; the older ones become one chat per set of tenders and person
  `ALTER TABLE asks ADD COLUMN IF NOT EXISTS thread TEXT COLLATE "C"`,
  `UPDATE asks SET thread = md5(tender_ids || '|' || by) WHERE thread IS NULL`,
  `CREATE INDEX IF NOT EXISTS asks_thread ON asks (by, thread, created_at)`,
  // v7: things people add, change and delete; a deleted row stays until someone empties it from Deleted items
  `ALTER TABLE tenders ADD COLUMN IF NOT EXISTS deleted_at TEXT COLLATE "C"`,
  `ALTER TABLE tenders ADD COLUMN IF NOT EXISTS edits TEXT COLLATE "C"`,
  `ALTER TABLE asks ADD COLUMN IF NOT EXISTS deleted_at TEXT COLLATE "C"`,
  `ALTER TABLE company_docs ADD COLUMN IF NOT EXISTS deleted_at TEXT COLLATE "C"`,
  `ALTER TABLE bids ADD COLUMN IF NOT EXISTS outcome TEXT COLLATE "C" CHECK (outcome IN ('won', 'lost'))`,
  `CREATE TABLE IF NOT EXISTS products (id TEXT COLLATE "C" PRIMARY KEY, json TEXT COLLATE "C" NOT NULL, deleted_at TEXT COLLATE "C", updated_at TEXT COLLATE "C" NOT NULL, updated_by TEXT COLLATE "C" NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS chat_names (thread TEXT COLLATE "C" NOT NULL, by TEXT COLLATE "C" NOT NULL, title TEXT COLLATE "C" NOT NULL, PRIMARY KEY (thread, by))`,
  `CREATE TABLE IF NOT EXISTS notes (id TEXT COLLATE "C" PRIMARY KEY, tender_id TEXT COLLATE "C" NOT NULL, body TEXT COLLATE "C" NOT NULL, by TEXT COLLATE "C" NOT NULL, at TEXT COLLATE "C" NOT NULL, edited_at TEXT COLLATE "C")`,
  `CREATE INDEX IF NOT EXISTS notes_tender ON notes (tender_id, at)`,
  `CREATE TABLE IF NOT EXISTS tasks (id TEXT COLLATE "C" PRIMARY KEY, tender_id TEXT COLLATE "C" NOT NULL, title TEXT COLLATE "C" NOT NULL, by TEXT COLLATE "C" NOT NULL, at TEXT COLLATE "C" NOT NULL, done_at TEXT COLLATE "C", done_by TEXT COLLATE "C")`,
  `CREATE INDEX IF NOT EXISTS tasks_tender ON tasks (tender_id, at)`,
  // v8: "Read the documents", one row per tender (reading.ts)
  `CREATE TABLE IF NOT EXISTS readings (tender_id TEXT COLLATE "C" PRIMARY KEY, status TEXT COLLATE "C" NOT NULL, json TEXT COLLATE "C" NOT NULL)`,
  // v9: inbox items someone put away for later
  `CREATE TABLE IF NOT EXISTS snoozes (item TEXT COLLATE "C" NOT NULL, by TEXT COLLATE "C" NOT NULL, until TEXT COLLATE "C" NOT NULL, PRIMARY KEY (item, by))`,
  // v10: reminders people set themselves, shown in the calendar
  `CREATE TABLE IF NOT EXISTS reminders (id TEXT COLLATE "C" PRIMARY KEY, title TEXT COLLATE "C" NOT NULL, at TEXT COLLATE "C" NOT NULL, tender_id TEXT COLLATE "C", by TEXT COLLATE "C" NOT NULL, created_at TEXT COLLATE "C" NOT NULL, sent_at TEXT COLLATE "C")`,
  `CREATE INDEX IF NOT EXISTS reminders_at ON reminders (at)`,
  // v11: working a bid: its owner, its costs, what others won with, and staff logins
  `ALTER TABLE tenders ADD COLUMN IF NOT EXISTS assigned_to TEXT COLLATE "C"`,
  `CREATE TABLE IF NOT EXISTS costs (tender_id TEXT COLLATE "C" PRIMARY KEY, json TEXT COLLATE "C" NOT NULL, updated_at TEXT COLLATE "C" NOT NULL, by TEXT COLLATE "C" NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS awards (
     id TEXT COLLATE "C" PRIMARY KEY, item TEXT COLLATE "C" NOT NULL, product_id TEXT COLLATE "C", quantity DOUBLE PRECISION NOT NULL, amount DOUBLE PRECISION NOT NULL,
     winner TEXT COLLATE "C", buyer TEXT COLLATE "C", ref_no TEXT COLLATE "C", awarded_on TEXT COLLATE "C", by TEXT COLLATE "C" NOT NULL, created_at TEXT COLLATE "C" NOT NULL, deleted_at TEXT COLLATE "C"
   )`,
  `CREATE INDEX IF NOT EXISTS awards_product ON awards (product_id)`,
  `CREATE TABLE IF NOT EXISTS people (
     id TEXT COLLATE "C" PRIMARY KEY, login TEXT COLLATE "C" NOT NULL UNIQUE, name TEXT COLLATE "C" NOT NULL, role TEXT COLLATE "C" NOT NULL CHECK (role IN ('admin', 'member', 'viewer')),
     hash TEXT COLLATE "C" NOT NULL, must_change INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 1, created_at TEXT COLLATE "C" NOT NULL, created_by TEXT COLLATE "C" NOT NULL,
     last_seen TEXT COLLATE "C", disabled_at TEXT COLLATE "C"
   )`,
  // v12: roles people make themselves, beside the ready-made ones
  `CREATE TABLE IF NOT EXISTS roles (id TEXT COLLATE "C" PRIMARY KEY, name TEXT COLLATE "C" NOT NULL, about TEXT COLLATE "C" NOT NULL DEFAULT '', perms TEXT COLLATE "C" NOT NULL, created_at TEXT COLLATE "C" NOT NULL, updated_at TEXT COLLATE "C" NOT NULL, by TEXT COLLATE "C" NOT NULL)`,
  `ALTER TABLE people DROP CONSTRAINT IF EXISTS people_role_check`,
  // v13: faults, one row for each kind
  `CREATE TABLE IF NOT EXISTS problems (
     id TEXT COLLATE "C" PRIMARY KEY, source TEXT COLLATE "C" NOT NULL, place TEXT COLLATE "C" NOT NULL, message TEXT COLLATE "C" NOT NULL, detail TEXT COLLATE "C" NOT NULL DEFAULT '',
     times INTEGER NOT NULL DEFAULT 1, first_at TEXT COLLATE "C" NOT NULL, last_at TEXT COLLATE "C" NOT NULL, fixed_at TEXT COLLATE "C", fixed_by TEXT COLLATE "C"
   )`,
  // v14: what a portal last said of a tender, orders, deposits, who changed what, two-step sign-in, phone alerts
  `CREATE TABLE IF NOT EXISTS watches (tender_id TEXT COLLATE "C" PRIMARY KEY REFERENCES tenders(tender_id) ON DELETE CASCADE, seen TEXT COLLATE "C", checked_at TEXT COLLATE "C", by TEXT COLLATE "C" NOT NULL, result TEXT COLLATE "C" NOT NULL DEFAULT '', next_at TEXT COLLATE "C")`,
  `CREATE TABLE IF NOT EXISTS orders (
     tender_id TEXT COLLATE "C" PRIMARY KEY REFERENCES tenders(tender_id) ON DELETE CASCADE, order_no TEXT COLLATE "C" NOT NULL DEFAULT '', ordered_on TEXT COLLATE "C", amount DOUBLE PRECISION, deliver_by TEXT COLLATE "C", delivered_on TEXT COLLATE "C", inspected_on TEXT COLLATE "C",
     invoice_no TEXT COLLATE "C" NOT NULL DEFAULT '', invoiced_on TEXT COLLATE "C", pay_by TEXT COLLATE "C", paid_on TEXT COLLATE "C", paid_amount DOUBLE PRECISION, contact TEXT COLLATE "C" NOT NULL DEFAULT '', note TEXT COLLATE "C" NOT NULL DEFAULT '', by TEXT COLLATE "C" NOT NULL, created_at TEXT COLLATE "C" NOT NULL, updated_at TEXT COLLATE "C" NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS deposits (
     id TEXT COLLATE "C" PRIMARY KEY, tender_id TEXT COLLATE "C" REFERENCES tenders(tender_id) ON DELETE SET NULL, kind TEXT COLLATE "C" NOT NULL, form TEXT COLLATE "C" NOT NULL, amount DOUBLE PRECISION NOT NULL, reference TEXT COLLATE "C" NOT NULL DEFAULT '', bank TEXT COLLATE "C" NOT NULL DEFAULT '',
     paid_on TEXT COLLATE "C", expires_on TEXT COLLATE "C", back_by TEXT COLLATE "C", returned_on TEXT COLLATE "C", returned_amount DOUBLE PRECISION, note TEXT COLLATE "C" NOT NULL DEFAULT '', by TEXT COLLATE "C" NOT NULL, created_at TEXT COLLATE "C" NOT NULL, deleted_at TEXT COLLATE "C"
   )`,
  `CREATE TABLE IF NOT EXISTS audit (id BIGSERIAL PRIMARY KEY, at TEXT COLLATE "C" NOT NULL, by TEXT COLLATE "C" NOT NULL, area TEXT COLLATE "C" NOT NULL, what TEXT COLLATE "C" NOT NULL, tender_id TEXT COLLATE "C", diff TEXT COLLATE "C")`,
  `CREATE TABLE IF NOT EXISTS two_step (who TEXT COLLATE "C" PRIMARY KEY, secret TEXT COLLATE "C" NOT NULL, codes TEXT COLLATE "C" NOT NULL, last_step BIGINT NOT NULL DEFAULT 0, enabled_at TEXT COLLATE "C")`,
  `CREATE TABLE IF NOT EXISTS push_devices (id TEXT COLLATE "C" PRIMARY KEY, who TEXT COLLATE "C" NOT NULL, name TEXT COLLATE "C" NOT NULL, endpoint TEXT COLLATE "C" NOT NULL UNIQUE, keys TEXT COLLATE "C" NOT NULL, created_at TEXT COLLATE "C" NOT NULL, last_at TEXT COLLATE "C")`,
  // v15: how a submitted bid is doing, and why it was lost
  `ALTER TABLE bids ADD COLUMN IF NOT EXISTS stage TEXT COLLATE "C"`,
  `ALTER TABLE bids ADD COLUMN IF NOT EXISTS rank INTEGER`,
  `ALTER TABLE bids ADD COLUMN IF NOT EXISTS lost_reason TEXT COLLATE "C"`,
  `ALTER TABLE bids ADD COLUMN IF NOT EXISTS result_note TEXT COLLATE "C" NOT NULL DEFAULT ''`,
  `ALTER TABLE bids ADD COLUMN IF NOT EXISTS winner TEXT COLLATE "C" NOT NULL DEFAULT ''`,
  `ALTER TABLE bids ADD COLUMN IF NOT EXISTS winning_amount NUMERIC(14, 2) CHECK (winning_amount > 0)`,
  // v16: questions asked each day by a login with a daily limit
  `CREATE TABLE IF NOT EXISTS ask_days (by TEXT COLLATE "C" NOT NULL, day TEXT COLLATE "C" NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (by, day))`,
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
