/** Fetches a page of a site that only answers inside India (lib/india.ts). Only the backend calls this, with the shared secret. */
import { z } from "zod";
import { sameSecret } from "@/lib/auth";
import { indiaOnly } from "@/lib/india";

export const maxDuration = 60;

const KEEP = ["user-agent", "accept", "accept-language", "content-type", "cookie", "referer"];
const Ask = z.object({ url: z.string().max(4000).refine(indiaOnly), method: z.enum(["GET", "POST"]), headers: z.record(z.string(), z.string()), body: z.string().max(4_000_000).optional() });

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || !sameSecret(given, secret)) return Response.json({ error: "Not allowed" }, { status: 401 });
  const ask = Ask.safeParse(await req.json().catch(() => null));
  if (!ask.success) return Response.json({ error: "Not a page this route fetches" }, { status: 400 });
  let { url, method, body } = ask.data;
  const headers = Object.fromEntries(Object.entries(ask.data.headers).filter(([k]) => KEEP.includes(k.toLowerCase())));
  const signal = AbortSignal.timeout(35_000), cookies: string[] = [];
  try {
    for (let hop = 0; hop < 6; hop++) {
      const res = await fetch(url, { method, headers, body, redirect: "manual", signal, cache: "no-store" });
      cookies.push(...res.headers.getSetCookie());
      const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!to) {
        // the site's own answer, whatever its status, handed on as it arrives
        return new Response(res.body, { headers: {
          "content-type": "application/octet-stream", "cache-control": "no-store", "x-site-status": String(res.status), "x-site-type": res.headers.get("content-type") ?? "",
          "x-site-url": encodeURIComponent(url), "x-site-cookies": encodeURIComponent(JSON.stringify(cookies)),
        } });
      }
      await res.body?.cancel();
      url = new URL(to, url).href;
      if (!indiaOnly(url)) return Response.json({ error: "It sent us to another site" }, { status: 502 });
      if (method === "POST" && res.status !== 307 && res.status !== 308) {
        method = "GET";
        body = undefined;
        delete headers["content-type"];
      }
    }
    return Response.json({ error: "It kept sending us on" }, { status: 502 });
  } catch (e) {
    const code = ((e as Error).cause as { code?: string } | undefined)?.code ?? (e as Error).name;
    return Response.json({ error: code }, { status: 502 });
  }
}
