/**
 * The browser layer: one interface, the backend is a setting.
 *   browserbase  hosted Chrome from Browserbase: a session from its REST API, driven over a CDP WebSocket
 *                that the Worker opens itself (BROWSERBASE_API_KEY, BROWSERBASE_PROJECT_ID)
 *   cloudflare   Browser Run, headless Chrome on Cloudflare's network, through the BROWSER binding
 * If the chosen backend is not configured, the other one is used.
 *
 * The model never sees raw HTML. It gets an accessibility-style snapshot where every interactive
 * element has a short ref (e1, e2, ...), refreshed after every action, and it may only send one of a few
 * allow-listed commands. CAPTCHA, login, payment and bid controls are never touched.
 */
import puppeteer, { type Browser, type ConnectionTransport, type Page } from "@cloudflare/puppeteer";
import { secret } from "../settings";

export interface SnapshotItem {
  ref: string;
  role: string;
  name: string;
}

export interface BrowserSession {
  open(url: string): Promise<void>;
  url(): string;
  html(): Promise<string>;
  snapshot(): Promise<{ title: string; items: SnapshotItem[]; text: string }>;
  click(ref: string): Promise<void>;
  scroll(direction: "up" | "down", px?: number): Promise<void>;
  wait(ms: number): Promise<void>;
  close(): Promise<void>;
}

export class BrowserUnavailable extends Error {}

const FORBIDDEN = /captcha|login|log in|sign in|password|otp|pay|bid submission|submit bid|register/i;

/** CDP over a WebSocket the Worker opens itself (fetch with an Upgrade header). */
class WorkerWebSocketTransport implements ConnectionTransport {
  onmessage?: (message: string) => void;
  onclose?: () => void;
  private dec = new TextDecoder();

  private constructor(private ws: WebSocket) {
    ws.addEventListener("message", (e: MessageEvent) => this.onmessage?.(typeof e.data === "string" ? e.data : this.dec.decode(e.data as ArrayBuffer)));
    ws.addEventListener("close", () => this.onclose?.());
    ws.addEventListener("error", () => this.onclose?.());
  }

  static async open(url: string): Promise<WorkerWebSocketTransport> {
    const res = await fetch(url.replace(/^wss:/, "https:").replace(/^ws:/, "http:"), { headers: { Upgrade: "websocket" } });
    const ws = (res as Response & { webSocket?: WebSocket | null }).webSocket;
    if (!ws) throw new BrowserUnavailable(`Browser WebSocket was refused (HTTP ${res.status})`);
    ws.accept();
    return new WorkerWebSocketTransport(ws);
  }

  send(message: string) {
    this.ws.send(message);
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // already closed
    }
  }
}

class PuppeteerBrowser implements BrowserSession {
  private constructor(private browser: Browser, private page: Page, private release: () => Promise<void>) {}

  /** Cloudflare Browser Run through the BROWSER binding. */
  static async cloudflare(env: Env): Promise<PuppeteerBrowser> {
    const binding = (env as unknown as { BROWSER?: unknown }).BROWSER;
    if (!binding) throw new BrowserUnavailable("No BROWSER binding configured");
    const browser = await puppeteer.launch(binding as Parameters<typeof puppeteer.launch>[0], { keep_alive: 60_000 });
    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 900 });
    return new PuppeteerBrowser(browser, page, async () => undefined);
  }

  /** A Browserbase session, created over its REST API and driven over CDP. */
  static async browserbase(env: Env): Promise<PuppeteerBrowser> {
    const key = secret(env, "BROWSERBASE_API_KEY");
    const projectId = secret(env, "BROWSERBASE_PROJECT_ID");
    if (!key || !projectId) throw new BrowserUnavailable("BROWSERBASE_API_KEY and BROWSERBASE_PROJECT_ID are not set");
    const res = await fetch("https://api.browserbase.com/v1/sessions", {
      method: "POST",
      headers: { "X-BB-API-Key": key, "content-type": "application/json" },
      body: JSON.stringify({ projectId, timeout: 600, browserSettings: { viewport: { width: 1366, height: 900 } } }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new BrowserUnavailable(`Browserbase refused a session: HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
    const session = (await res.json()) as { id: string; connectUrl: string };
    const release = async () => {
      await fetch(`https://api.browserbase.com/v1/sessions/${session.id}`, {
        method: "POST",
        headers: { "X-BB-API-Key": key, "content-type": "application/json" },
        body: JSON.stringify({ projectId, status: "REQUEST_RELEASE" }),
        signal: AbortSignal.timeout(15_000),
      }).catch(() => undefined);
    };
    try {
      const transport = await WorkerWebSocketTransport.open(session.connectUrl);
      const browser = await puppeteer.connect({ transport, defaultViewport: null } as Parameters<typeof puppeteer.connect>[0]);
      const pages = await browser.pages();
      const page = pages[0] ?? (await browser.newPage());
      return new PuppeteerBrowser(browser, page, release);
    } catch (e) {
      await release();
      throw e;
    }
  }

  async open(url: string) {
    await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  }

  url() {
    return this.page.url();
  }

  html() {
    return this.page.content();
  }

  async snapshot() {
    return this.page.evaluate((forbidden: string) => {
      const block = new RegExp(forbidden, "i");
      const items: { ref: string; role: string; name: string }[] = [];
      let n = 0;
      const els = Array.from(document.querySelectorAll("a[href], button, [role=button], [role=link], select, [onclick]"));
      for (const el of els) {
        const r = (el as HTMLElement).getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const name = ((el as HTMLElement).innerText || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 80);
        if (!name || block.test(name)) continue;
        const ref = `e${++n}`;
        el.setAttribute("data-agent-ref", ref);
        items.push({ ref, role: el.tagName.toLowerCase() === "a" ? "link" : "button", name });
        if (n >= 120) break;
      }
      const text = (document.body?.innerText ?? "").replace(/\s+\n/g, "\n").slice(0, 6000);
      return { title: document.title, items, text };
    }, FORBIDDEN.source);
  }

  async click(ref: string) {
    const el = await this.page.$(`[data-agent-ref="${ref}"]`);
    if (!el) throw new Error(`No element ${ref} in the current snapshot`);
    await Promise.all([
      this.page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => undefined),
      el.click(),
    ]);
  }

  async scroll(direction: "up" | "down", px = 800) {
    await this.page.evaluate((dy: number) => window.scrollBy(0, dy), direction === "down" ? px : -px);
  }

  async wait(ms: number) {
    await new Promise((r) => setTimeout(r, Math.min(ms, 5000)));
  }

  async close() {
    await this.browser.close().catch(() => undefined);
    await this.release();
  }
}

export async function openBrowser(env: Env, backend: string): Promise<BrowserSession> {
  if (backend === "off") throw new BrowserUnavailable("The browser backend is switched off in Settings");
  const hasBrowserbase = !!secret(env, "BROWSERBASE_API_KEY") && !!secret(env, "BROWSERBASE_PROJECT_ID");
  if (backend === "browserbase" && hasBrowserbase) return PuppeteerBrowser.browserbase(env);
  if (backend === "cloudflare" || !hasBrowserbase) return PuppeteerBrowser.cloudflare(env);
  return PuppeteerBrowser.browserbase(env);
}

/** Validate one model command against the allow list. Returns null when it is not allowed. */
export function parseCommand(text: string): { cmd: "done" } | { cmd: "click"; ref: string } | { cmd: "scroll"; dir: "up" | "down"; px: number } | { cmd: "wait"; ms: number } | null {
  const t = text.trim().replace(/\s+/g, " ");
  if (/^done$/i.test(t)) return { cmd: "done" };
  let m = /^click @?(e\d{1,3})$/i.exec(t);
  if (m) return { cmd: "click", ref: m[1].toLowerCase() };
  m = /^scroll (up|down)(?: (\d{1,4}))?$/i.exec(t);
  if (m) return { cmd: "scroll", dir: m[1].toLowerCase() as "up" | "down", px: Number(m[2] ?? 800) };
  m = /^wait (\d{1,4})$/i.exec(t);
  if (m) return { cmd: "wait", ms: Number(m[1]) };
  return null;
}
