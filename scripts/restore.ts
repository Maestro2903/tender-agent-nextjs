/** npm run restore -- tender-desk-2026-12-25.backup.gz: puts a backup into the empty database at DATABASE_URL. */
import { createReadStream, existsSync } from "node:fs";
import { restore } from "../src/agent/backup";
import { getDb } from "../src/agent/db";

const file = process.argv[2];
if (!file || !existsSync(file)) throw new Error("Give the backup file: npm run restore -- <file>");
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the new, empty database");
const db = await getDb(process.env as Env);
console.log(`Restoring into ${new URL(process.env.DATABASE_URL).host}`);
const r = await restore(db, createReadStream(file));
console.log(`Restored ${r.rows} rows from the backup of ${r.at}`);
for (const [t, n] of Object.entries(r.tables)) console.log(`  ${t}: ${n}`);
await db.pool.end();
