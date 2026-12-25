/**
 * The whole database as one compressed file, and back. No pg_dump: the free host has no shell, and any
 * Postgres can read this. One JSON object a line: a header, every row, then a last line with the count, so a
 * file that was cut off is noticed before anything is written.
 */
import { createGunzip, createGzip } from "node:zlib";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type { Database } from "./pg";

const FORMAT = "tender-desk-backup";
const SKIP = new Set(["login_failures", "push_devices"]); // addresses of failed sign-ins and of phones: of no use elsewhere
const PER_FETCH: Record<string, number> = { files: 4 }; // PDFs are megabytes each; everything else is small

interface Header { format: string; version: number; schema: number; at: string; tables: string[] }

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
const tablesOf = async (db: Pick<Database["pool"], "query">) =>
  (await db.query<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name")).rows.map((r) => r.table_name);

async function* lines(db: Database): AsyncGenerator<string> {
  const c = await db.pool.connect();
  try {
    // one moment in time for every table, however long the download takes
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const tables = (await tablesOf(c)).filter((t) => !SKIP.has(t));
    const schema = Number((await c.query("SELECT value FROM meta WHERE key = 'schema_version'")).rows[0]?.value ?? 0);
    yield `${JSON.stringify({ format: FORMAT, version: 1, schema, at: new Date().toISOString(), tables } satisfies Header)}\n`;
    let rows = 0;
    for (const t of tables) {
      await c.query(`DECLARE backup NO SCROLL CURSOR FOR SELECT * FROM ${quoted(t)}`);
      for (;;) {
        const r = await c.query(`FETCH ${PER_FETCH[t] ?? 500} FROM backup`);
        if (!r.rows.length) break;
        for (const row of r.rows as Record<string, unknown>[]) {
          for (const [k, v] of Object.entries(row)) if (Buffer.isBuffer(v)) row[k] = { base64: v.toString("base64") };
          yield `${JSON.stringify([t, row])}\n`;
          rows++;
        }
      }
      await c.query("CLOSE backup");
    }
    yield `${JSON.stringify({ end: rows })}\n`;
  } finally {
    await c.query("ROLLBACK").catch(() => undefined);
    c.release();
  }
}

export function backup(db: Database): Readable {
  const text = Readable.from(lines(db));
  const zip = createGzip();
  text.on("error", (e) => zip.destroy(e));
  zip.on("close", () => text.destroy()); // the download was given up: let the connection go
  return text.pipe(zip);
}

/** Puts a backup into an empty database. All of it, or none of it. */
export async function restore(db: Database, file: Readable): Promise<{ rows: number; at: string; tables: Record<string, number> }> {
  const c = await db.pool.connect();
  const counts: Record<string, number> = {};
  try {
    await c.query("BEGIN");
    for (const t of ["tenders", "files", "runs"]) {
      if (Number((await c.query(`SELECT COUNT(*) AS n FROM ${t}`)).rows[0].n)) throw new Error("That database already has data in it. Restore into an empty one.");
    }
    const mine = Number((await c.query("SELECT value FROM meta WHERE key = 'schema_version'")).rows[0]?.value ?? 0);
    const columns = new Map<string, Set<string>>();
    for (const r of (await c.query<{ t: string; c: string }>("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public'")).rows) {
      columns.set(r.t, (columns.get(r.t) ?? new Set()).add(r.c));
    }
    let head: Header | null = null, end: number | null = null, rows = 0;
    const unzip = createGunzip();
    file.on("error", (e) => unzip.destroy(e));
    for await (const line of createInterface({ input: file.pipe(unzip), crlfDelay: Infinity })) {
      const x = JSON.parse(line) as Header | { end: number } | [string, Record<string, unknown>];
      if (!head) {
        head = x as Header;
        if (head.format !== FORMAT) throw new Error("This is not a Tender desk backup");
        if (head.schema > mine) throw new Error("This backup is from a newer version of the app. Update the app first.");
        continue;
      }
      if (!Array.isArray(x)) {
        end = (x as { end: number }).end;
        continue;
      }
      const [table, row] = x;
      const known = columns.get(table);
      if (!known) throw new Error(`The backup has a table this app does not know: ${table}`);
      rows++;
      counts[table] = (counts[table] ?? 0) + 1;
      if (table === "meta" && row.key === "schema_version") continue;
      const names = Object.keys(row).filter((k) => known.has(k));
      const values = names.map((k) => {
        const v = row[k] as { base64?: string } | null;
        return v && typeof v === "object" && typeof v.base64 === "string" ? Buffer.from(v.base64, "base64") : row[k];
      });
      await c.query(`INSERT INTO ${quoted(table)} (${names.map(quoted).join(", ")}) VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")})`, values);
    }
    if (!head || end === null || end !== rows) throw new Error("The backup file is not complete, so nothing was restored");
    // numbered tables go on counting after the last restored row
    for (const r of (await c.query<{ t: string; c: string }>("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND column_default LIKE 'nextval%'")).rows) {
      await c.query(`SELECT setval(pg_get_serial_sequence($1, $2), GREATEST((SELECT COALESCE(MAX(${quoted(r.c)}), 0) FROM ${quoted(r.t)}), 1))`, [r.t, r.c]);
    }
    await c.query("COMMIT");
    return { rows, at: head.at, tables: counts };
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}
