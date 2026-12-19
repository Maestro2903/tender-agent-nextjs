/**
 * Polite HTTP for portals: a cookie jar, at least `minDelayS` (>= 3 s) between any two requests to the
 * same portal, a per-run request budget, and explicit portal statuses instead of exceptions that could
 * be mistaken for "0 tenders".
 */
import type { PortalStatus } from "../types";

export class PortalAccessError extends Error {
  constructor(public status: PortalStatus, message: string, public needsHuman = true) {
    super(message);
  }
}

export const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

// One clock per portal for the whole isolate, so a new session never fires straight after the last one.
const lastRequestAt = new Map<string, number>();

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/**
 * How portal requests leave Cloudflare. In production they go through the EGRESS service binding, a
 * private Worker pinned near Mumbai (GeM refuses Cloudflare locations outside India); locally, plain fetch.
 */
export function portalFetch(env: Env): FetchFn {
  const egress = (env as unknown as { EGRESS?: { fetch(input: string, init?: RequestInit): Promise<Response> } }).EGRESS;
  return egress ? (url, init) => egress.fetch(url, init) : (url, init) => fetch(url, init);
}

export class PacedClient {
  private cookies = new Map<string, string>();
  requests = 0;

  constructor(
    private portal: string,
    private minDelayMs: number,
    private budget: { remaining: number },
    private send: FetchFn = (url, init) => fetch(url, init),
  ) {
    this.minDelayMs = Math.max(3000, minDelayMs);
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

    const headers = new Headers(init.headers);
    headers.set("user-agent", USER_AGENT);
    headers.set("accept-language", "en-IN,en;q=0.9");
    if (this.cookies.size) headers.set("cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    let res: Response | null = null;
    let lastErr: unknown;
    // A dropped connection is retried twice (still paced); a portal is only "down" when it keeps failing.
    for (let attempt = 0; attempt < 3 && !res; attempt++) {
      if (attempt) {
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
      throw new PortalAccessError("down", `${this.portal} request failed after 3 tries: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
    }
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    if (res.status === 403) throw new PortalAccessError("challenged", `${this.portal} returned HTTP 403`);
    if (res.status === 401) throw new PortalAccessError("login_required", `${this.portal} requires authentication`);
    if (res.status === 429) throw new PortalAccessError("rate_limited", `${this.portal} returned HTTP 429`);
    // 521/522/523/530 come from Cloudflare itself: the portal refused or dropped the connection from Cloudflare's network
    if ([521, 522, 523, 530].includes(res.status)) {
      throw new PortalAccessError("down", `${this.portal} refused the connection from Cloudflare's network (HTTP ${res.status}). It only answers some networks; collect this portal with the agent running on a computer in India and sync`);
    }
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
