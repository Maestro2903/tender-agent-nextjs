import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/india/route";
import { PacedClient, viaIndia } from "../src/agent/collect/http";
import { indiaOnly } from "../src/lib/india";

const KEY = "a-secret-for-this-test";
const ask = (body: unknown, key = KEY) => POST(new Request("http://x/api/india", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(body) }));
/** Stands in for the network: the route is called straight, the site is made up. */
const network = (site: (url: string, init: RequestInit) => Response) => vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => (String(url).endsWith("/api/india") ? POST(new Request(url, init)) : site(String(url), init))));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("asking from India", () => {
  it("fetches the two sites and nothing else", async () => {
    expect(["https://pnb.bank.in/Tender.aspx", "https://pudutenders.gov.in/nicgep/app"].map(indiaOnly)).toEqual([true, true]);
    expect(["http://pnb.bank.in/", "https://pnb.bank.in:8443/", "https://pnb.bank.in.evil.test/", "https://evil.test/?pnb.bank.in", "https://a@pnb.bank.in/", "http://169.254.169.254/", "x"].map(indiaOnly)).toEqual(Array(7).fill(false));
    vi.stubEnv("CRON_SECRET", KEY);
    network(() => new Response("never"));
    expect((await ask({ url: "https://evil.test/", method: "GET", headers: {} })).status).toBe(400);
    expect((await ask({ url: "https://pnb.bank.in/", method: "GET", headers: {} }, "wrong")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await ask({ url: "https://pnb.bank.in/", method: "GET", headers: {} }, "")).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("hands over the form, the cookies, the final address and the bytes", async () => {
    vi.stubEnv("CRON_SECRET", KEY);
    const seen: string[] = [];
    network((url, init) => {
      const h = new Headers(init.headers);
      seen.push(`${init.method} ${url} ${h.get("cookie") ?? ""} ${h.get("content-type") ?? ""} ${init.body ?? ""}`);
      return url.endsWith("Tender.aspx") ? new Response(null, { status: 302, headers: { location: "/ViewTender.aspx?tenID=7", "set-cookie": "a=1; path=/" } }) : new Response(new Uint8Array([37, 80, 0, 255]), { headers: { "content-type": "application/pdf", "set-cookie": "b=2" } });
    });
    const res = await viaIndia("https://pnb.bank.in/Tender.aspx", { method: "POST", headers: { cookie: "s=9" }, body: new URLSearchParams({ t: "x y" }) });
    expect(seen).toEqual(["POST https://pnb.bank.in/Tender.aspx s=9 application/x-www-form-urlencoded;charset=UTF-8 t=x+y", "GET https://pnb.bank.in/ViewTender.aspx?tenID=7 s=9  "]);
    expect([res.status, res.url, res.headers.get("content-type"), res.headers.getSetCookie()]).toEqual([200, "https://pnb.bank.in/ViewTender.aspx?tenID=7", "application/pdf", ["a=1; path=/", "b=2"]]);
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([37, 80, 0, 255]);
  });

  it("does not follow the site to somewhere else, and keeps the site's own refusal", async () => {
    vi.stubEnv("CRON_SECRET", KEY);
    network(() => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
    await expect(viaIndia("https://pnb.bank.in/", {})).rejects.toThrow("another site");
    network(() => new Response("no", { status: 403 }));
    vi.stubEnv("RENDER_EXTERNAL_URL", "https://agent.test");
    await expect(new PacedClient("pnb", 3000, { remaining: 5 }).request("https://pnb.bank.in/")).rejects.toMatchObject({ status: "challenged" });
  });
});
