/**
 * The browser layer, used only when a portal's public feed is gone: hosted Chrome from Browserbase, a
 * session from its REST API driven over CDP (BROWSERBASE_API_KEY, BROWSERBASE_PROJECT_ID).
 *
 * The model never sees raw HTML. It gets an accessibility-style snapshot where every interactive
 * element has a short ref (e1, e2, ...), refreshed after every action, and it may only send one of a few
 * allow-listed commands. CAPTCHA, login, payment and bid controls are never touched.
 */
import puppeteer, { type Browser, type Page } from "puppeteer-core";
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

class PuppeteerBrowser implements BrowserSession {
  private constructor(private browser: Browser, private page: Page, private release: () => Promise<void>) {}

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
      const browser = await puppeteer.connect({ browserWSEndpoint: session.connectUrl, defaultViewport: null });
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
