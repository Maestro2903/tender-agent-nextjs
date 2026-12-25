/**
 * The bidding helper: npm run bid. It opens Chrome on this computer, a person signs in to GeM, and the agent
 * submits the bids approved on the dashboard. It runs on plain Node (no tsx): tsx rewrites the functions that
 * are sent into the page, and they stop working there. The sign-in stays in ~/.tender-desk/chrome on this computer.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import puppeteer from "puppeteer-core";
import { Driver, runBid } from "./driver.ts";

const SITE = (process.env.TENDER_DESK_URL ?? "").replace(/\/$/, "");
const TOKEN = process.env.HELPER_TOKEN ?? "";
const KEY = process.env.ANTHROPIC_API_KEY ?? "";
const PORTAL = "https://gem.gov.in/";
const HOSTS = /(^|\.)gem\.gov\.in$/;
if (!SITE || !TOKEN || !KEY) {
  console.error("Set TENDER_DESK_URL, HELPER_TOKEN and ANTHROPIC_API_KEY in .env first.");
  process.exit(1);
}

const terminal = createInterface({ input: process.stdin, output: process.stdout });
const api = async <T>(path: string, body: unknown = {}): Promise<T> => {
  const r = await fetch(`${SITE}/api/helper/${path}`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(100_000) });
  if (!r.ok) throw new Error(`Tender Desk answered HTTP ${r.status}`);
  return (await r.json()) as T;
};
type Claimed = { bid: { id: string; amount: number } | null; tender: { number: string; title: string } };

const browser = await puppeteer.launch({ channel: "chrome", headless: false, defaultViewport: null, userDataDir: join(homedir(), ".tender-desk", "chrome") });
const page = (await browser.pages())[0] ?? (await browser.newPage());
await page.goto(PORTAL, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => console.log("GeM did not open. Open it in the window yourself."));
let working: string | null = null;

const quit = async () => {
  if (working) await api(`bids/${working}`, { status: "needs_person", message: "The helper was closed while working on this bid. Check the portal before trying again" }).catch(() => undefined);
  await browser.close().catch(() => undefined);
  process.exit(0);
};
process.on("SIGINT", quit);
terminal.on("SIGINT", quit);
browser.on("disconnected", quit);

console.log("\nSign in to GeM in the Chrome window that opened. Your password stays there.");
await terminal.question("Press Enter here once you are signed in. ");
console.log("Waiting for approved bids. Press Ctrl+C to stop.\n");

for (;;) {
  const got = await api<Claimed>("claim").catch((e: Error) => (console.log(e.message), null));
  if (!got?.bid) {
    await new Promise((r) => setTimeout(r, 30_000));
    continue;
  }
  const { bid, tender } = got;
  working = bid.id;
  const job = { number: tender.number, title: tender.title, amount: bid.amount };
  const amount = `₹${new Intl.NumberFormat("en-IN").format(bid.amount)}`;
  console.log(`\n${tender.number}: ${tender.title.slice(0, 80)}\nApproved amount: ${amount}`);
  const log = (message: string) => {
    console.log(`  ${message}`);
    void api(`bids/${bid.id}`, { status: "working", message }).catch(() => undefined);
  };
  const driver = new Driver(page, job, HOSTS, async (what) => {
    await api(`bids/${bid.id}`, { status: "needs_person", message: what }).catch(() => undefined);
    await terminal.question(`\n  Your turn: ${what}\n  Press Enter here when it is done. `);
    await api(`bids/${bid.id}`, { status: "working", message: "A person finished that step" }).catch(() => undefined);
  }, async () => (await api<{ ok: boolean }>(`bids/${bid.id}/check`, { amount: bid.amount })).ok);
  const out = await runBid(driver, job, KEY, log).catch((e: Error) => ({ status: "needs_person" as const, message: `The agent stopped: ${e.message.slice(0, 200)}` }));
  await api(`bids/${bid.id}`, out).catch((e: Error) => console.log(`Could not save the result: ${e.message}`));
  working = null;
  console.log(`${out.status === "submitted" ? "Submitted" : "Needs you"}: ${out.message}`);
}
