/** npm run backup: downloads a backup from TENDER_DESK_URL into ./backups and keeps the newest 14. For a daily job. */
import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { createReadStream } from "node:fs";

const KEEP = 14;
const { TENDER_DESK_URL: url, BACKUP_TOKEN: token, BACKUP_DIR: dir = "backups" } = process.env;
if (!url || !token) throw new Error("Set TENDER_DESK_URL and BACKUP_TOKEN");
await mkdir(dir, { recursive: true, mode: 0o700 });
const res = await fetch(`${url.replace(/\/$/, "")}/api/backup`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15 * 60_000) });
if (!res.ok || !res.body) throw new Error(`The backend answered HTTP ${res.status}`);
const name = `${dir}/tender-desk-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-")}.backup.gz`;
await pipeline(Readable.fromWeb(res.body as never), createWriteStream(`${name}.part`, { mode: 0o600 }));
// a file that was cut off must not push out a good one
let tail = "";
for await (const b of createReadStream(`${name}.part`).pipe(createGunzip())) tail = (tail + (b as Buffer).toString("latin1")).slice(-60);
if (!/\{"end":\d+\}\n$/.test(tail)) throw new Error("The download was cut off; the .part file is not a full backup");
await rename(`${name}.part`, name);
const old = (await readdir(dir)).filter((f) => /^tender-desk-.*\.backup\.gz$/.test(f)).sort().reverse().slice(KEEP);
for (const f of old) await rm(`${dir}/${f}`);
console.log(`${name}, ${((await stat(name)).size / 1_048_576).toFixed(1)} MB`);
