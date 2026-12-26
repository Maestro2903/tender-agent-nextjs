/**
 * The watched folder: npm run watch. Save GeM bid PDFs into it, and each one is sent to Tender Desk, read and
 * scored. It looks only inside this one folder, sends only PDFs, and never moves, changes or deletes a file.
 */
import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const SITE = (process.env.TENDER_DESK_URL ?? "").replace(/\/$/, "");
const TOKEN = process.env.HELPER_TOKEN ?? "";
const FOLDER = (process.env.TENDER_FOLDER || join(homedir(), "Tender PDFs")).replace(/^~(?=\/)/, homedir());
const HOME = join(homedir(), ".tender-desk");
const SENT = join(HOME, "sent.json"); // what was dealt with, so a restart does not send it again
const EVERY = 10_000, MAX = 24 * 1024 * 1024;

if (!SITE || !TOKEN) {
  console.error("Set TENDER_DESK_URL and HELPER_TOKEN in .env first.");
  process.exit(1);
}
const url = new URL(SITE);
if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
  console.error("TENDER_DESK_URL must start with https://, so the token is not sent in the open.");
  process.exit(1);
}

type Answer = { state?: "added" | "known" | "trash" | "closed"; number?: string; title?: string; error?: string };
const say = (name: string, what: string) => console.log(`${new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}  ${name}\n       ${what}`);
const words = (a: Answer) => {
  const t = `${a.number}: ${(a.title ?? "").slice(0, 80)}`;
  return a.state === "added" ? `Added ${t}` : a.state === "trash" ? `Not added, it is in Trash. ${t}` : a.state === "closed" ? `Not added, the closing date in this PDF has passed. If a reverse auction is open for it, add it on the Add a tender page with the new date. ${t}` : `Already in Tender Desk. ${t}`;
};

await mkdir(FOLDER, { recursive: true });
await mkdir(HOME, { recursive: true });
const sent = new Set<string>(await readFile(SENT, "utf8").then((x) => JSON.parse(x) as string[]).catch(() => []));
const settled = new Map<string, string>(); // a file still being downloaded changes between two looks
const checked = new Set<string>(); // files that need no second look while they stay the same
let away = false;

async function look() {
  for (const name of (await readdir(FOLDER)).sort()) {
    if (name.startsWith(".") || !/\.pdf$/i.test(name)) continue;
    const path = join(FOLDER, name), s = await lstat(path).catch(() => null);
    if (!s?.isFile() || !s.size) continue;
    const stamp = `${name}:${s.size}:${s.mtimeMs}`;
    if (checked.has(stamp)) continue;
    if (settled.get(name) !== stamp) {
      settled.set(name, stamp);
      continue;
    }
    if (s.size > MAX) {
      say(name, "Not added, it is larger than 24 MB.");
      checked.add(stamp);
      continue;
    }
    const bytes = await readFile(path), id = createHash("sha256").update(bytes).digest("hex");
    if (sent.has(id)) {
      checked.add(stamp);
      continue;
    }
    let r: Response;
    try {
      r = await fetch(`${SITE}/api/helper/pdf`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/pdf" }, body: new Uint8Array(bytes), signal: AbortSignal.timeout(120_000) });
    } catch {
      if (!away) console.log("Tender Desk does not answer. The files wait, and are tried again.");
      away = true;
      return;
    }
    if (r.status === 401) {
      console.error("Tender Desk did not accept HELPER_TOKEN. It must be the same here and on the server.");
      process.exit(1);
    }
    const a = (await r.json().catch(() => ({}))) as Answer;
    // the file itself was refused: say so once. Anything else is the server's trouble, so try again later
    if (!r.ok && r.status !== 413 && r.status !== 422) {
      if (!away) console.log(`Tender Desk answered HTTP ${r.status}. The files wait, and are tried again.`);
      away = true;
      return;
    }
    away = false;
    say(name, r.ok ? words(a) : `Not added. ${a.error ?? "It was refused"}.`);
    checked.add(stamp);
    sent.add(id);
    await writeFile(SENT, JSON.stringify([...sent].slice(-5000)));
  }
}

console.log(`Watching ${FOLDER}\nSave GeM bid PDFs there. They go to ${SITE}. Press Ctrl+C to stop.\n`);
for (;;) {
  await look().catch((e: Error) => console.log(`Could not read the folder: ${e.message}`));
  await new Promise((r) => setTimeout(r, EVERY));
}
