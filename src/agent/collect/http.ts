/**
 * Polite HTTP for portals: a cookie jar, at least `minDelayS` (>= 3 s) between any two requests to the
 * same portal, a per-run request budget, and explicit portal statuses instead of exceptions that could
 * be mistaken for "0 tenders".
 */
import { indiaOnly, type Asked } from "../../lib/india";
import { sayDoing } from "../now";
import type { PortalStatus } from "../types";

export class PortalAccessError extends Error {
  constructor(public status: PortalStatus, message: string, public needsHuman = true) {
    super(message);
  }
}

export const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

// One clock per portal for the whole process, so a new session never fires straight after the last one.
const lastRequestAt = new Map<string, number>();

/** "fetch failed" hides why; the cause says it (refused, timed out, unknown host). */
function reason(e: unknown): string {
  const cause = e instanceof Error ? (e.cause as { code?: string } | undefined) : undefined;
  if (cause?.code === "ECONNREFUSED") return "the portal refused the connection from this server's network";
  return cause?.code ?? (e instanceof Error ? e.message : String(e));
}

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** The same request, made by the dashboard's route in Mumbai. The answer reads as if the site had given it here. */
export const viaIndia: FetchFn = async (url, init) => {
  const base = (process.env.PUBLIC_URL ?? "http://localhost:3100").split(",")[0].trim().replace(/\/$/, "");
  const asked = new Request(url, init); // works out the content type of a form
  const ask: Asked = { url, method: asked.method === "POST" ? "POST" : "GET", headers: Object.fromEntries(asked.headers), body: asked.method === "POST" ? await asked.text() : undefined };
  const cookie = new Headers(init.headers).get("cookie");
  if (cookie) ask.headers.cookie = cookie;
  const res = await fetch(`${base}/api/india`, { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? ""}`, "content-type": "application/json" }, body: JSON.stringify(ask), signal: init.signal });
  const status = Number(res.headers.get("x-site-status"));
  if (!status) {
    const said = ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `HTTP ${res.status}`;
    throw new Error(`asked from India: ${said}`);
  }
  const out = new Response([204, 304].includes(status) ? null : res.body, { status, headers: { "content-type": res.headers.get("x-site-type") ?? "" } });
  for (const c of JSON.parse(decodeURIComponent(res.headers.get("x-site-cookies") ?? "%5B%5D")) as string[]) out.headers.append("set-cookie", c);
  Object.defineProperty(out, "url", { value: decodeURIComponent(res.headers.get("x-site-url") ?? "") || url });
  return out;
};
/** On Render the two sites that only answer in India are asked from Mumbai; a computer in India asks them itself. */
const straight: FetchFn = (url, init) => (process.env.RENDER_EXTERNAL_URL && indiaOnly(url) ? viaIndia(url, init) : fetch(url, init));

export class PacedClient {
  private cookies = new Map<string, string>();
  requests = 0;

  constructor(
    private portal: string,
    private minDelayMs: number,
    private budget: { remaining: number },
    private send: FetchFn = straight,
    private agent = USER_AGENT,
  ) {
    this.minDelayMs = Math.max(3000, minDelayMs);
  }

  /** For the live log, when a source can say more than how often it was asked. */
  say(text: string): void {
    sayDoing(this.portal, text);
  }

  cookie(name: string): string | undefined {
    return this.cookies.get(name);
  }

  async request(url: string, init: RequestInit & { expectHtml?: boolean } = {}): Promise<Response> {
    if (this.budget.remaining <= 0) {
      throw new PortalAccessError("rate_limited", `${this.portal} request budget for this run is used up; the rest waits for the next run`, false);
    }
    this.budget.remaining--;
    const last = lastRequestAt.get(this.portal) ?? 0;
    const wait = last + this.minDelayMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestAt.set(this.portal, Date.now());
    this.requests++;
    if (this.requests === 1) this.say("Waiting for its answer");

    const headers = new Headers(init.headers);
    headers.set("user-agent", this.agent);
    headers.set("accept-language", "en-IN,en;q=0.9");
    if (this.cookies.size) headers.set("cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    let res: Response | null = null;
    let lastErr: unknown;
    // A dropped connection is retried twice (still paced); a portal is only "down" when it keeps failing.
    for (let attempt = 0; attempt < 3 && !res; attempt++) {
      if (attempt) {
        this.say(`No answer yet, try ${attempt + 1} of 3`);
        await new Promise((r) => setTimeout(r, this.minDelayMs * attempt));
        lastRequestAt.set(this.portal, Date.now());
      }
      try {
        res = await this.send(url, { ...init, headers, redirect: "follow", signal: AbortSignal.timeout(40_000) });
        if (res.status >= 500 && attempt < 2) {
          lastErr = new Error(`HTTP ${res.status}`);
          res = null;
        }
      } catch (e) {
        lastErr = e;
      }
    }
    if (!res) {
      throw new PortalAccessError("down", `${this.portal} request failed after 3 tries: ${reason(lastErr)}`);
    }
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    if (res.status === 403) throw new PortalAccessError("challenged", `${this.portal} returned HTTP 403`);
    if (res.status === 401) throw new PortalAccessError("login_required", `${this.portal} requires authentication`);
    if (res.status === 429) throw new PortalAccessError("rate_limited", `${this.portal} returned HTTP 429`);
    if (res.status >= 500) throw new PortalAccessError("down", `${this.portal} returned HTTP ${res.status}`);
    if (!res.ok) throw new PortalAccessError("drifted", `${this.portal} returned unexpected HTTP ${res.status}`);
    return res;
  }
}

// F5 BIG-IP injects a /TSPD/ loader into every normal GeM page, so "tspd" alone is not a challenge.
const STRONG = ["please enable javascript to view the page content", "what code is in the image", "the requested url was rejected"];
const WEAK = ["tspd", "support id", "captcha", "security challenge"];

/**
 * Classify a page: a challenge, login wall or maintenance notice stops the portal and alerts a person.
 * `expect` is a marker only the real page contains.
 */
export function detectBlock(text: string, url = "", expect?: string): PortalStatus | null {
  const lower = (text ?? "").toLowerCase();
  const real = !!expect && lower.includes(expect.toLowerCase());
  let path = "";
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    path = "";
  }
  if (!real && STRONG.some((p) => lower.includes(p))) return "challenged";
  if (path.endsWith("/announcement.html") || ["under maintenance", "currently under maintenance", "services are being restored", "important notice"].some((p) => lower.includes(p))) {
    if (!real) return "down";
  }
  if (["login required", "please login", "please log in", "sign in to continue", "authentication required"].some((p) => lower.includes(p)) || /\/(login|signin)(\/|$)/.test(path)) {
    if (!real) return "login_required";
  }
  if (!real && text.length < 20_000 && WEAK.some((p) => lower.includes(p))) return "challenged";
  return null;
}
