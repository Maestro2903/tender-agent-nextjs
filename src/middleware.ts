/**
 * Every page and API route needs a signed-in person, except the sign-in page and static files.
 * With no DASHBOARD_PASSWORD set, only local development (localhost) is let through.
 */
import { defineMiddleware } from "astro:middleware";
import { env } from "cloudflare:workers";
import { COOKIE, passwordConfigured, readSession } from "./lib/auth";

/** The only changes a read-only demo login may make: signing out, and Ask (which caps itself per day). */
const VIEWER_MAY_POST = [/^\/api\/logout\/?$/, /^\/api\/ask\/?$/];
const READ = ["GET", "HEAD", "OPTIONS"];

const PUBLIC = [/^\/login\/?$/, /^\/_astro\//, /^\/kb\//, /^\/favicon/, /^\/robots\.txt$/];

/** Sent on every response, the sign-in page included. */
function harden(res: Response): Response {
  try {
    return setHeaders(res);
  } catch {
    return setHeaders(new Response(res.body, res)); // headers were read-only (a passed-through response)
  }
}

function setHeaders(res: Response): Response {
  // Same-origin framing only: the site's PDF viewer embeds its own /files responses; nobody else can frame it.
  res.headers.set("x-frame-options", "SAMEORIGIN");
  res.headers.set("content-security-policy", "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'");
  res.headers.set("referrer-policy", "same-origin");
  res.headers.set("x-content-type-options", "nosniff");
  res.headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  res.headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  return res;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  if (PUBLIC.some((re) => re.test(pathname))) return harden(await next());
  const local = ["localhost", "127.0.0.1"].includes(context.url.hostname);
  if (!passwordConfigured(env) && local) {
    const s = await readSession(env, context.cookies.get(COOKIE)?.value);
    context.locals.user = s?.name ?? "Local developer";
    context.locals.role = s?.role ?? "admin";
    return harden(await next());
  }
  const session = await readSession(env, context.cookies.get(COOKIE)?.value);
  if (!session) {
    if (pathname.startsWith("/api/") || pathname.startsWith("/files/")) {
      return harden(new Response(JSON.stringify({ error: "Sign in first" }), { status: 401, headers: { "content-type": "application/json" } }));
    }
    return harden(context.redirect(`/login?next=${encodeURIComponent(pathname + context.url.search)}`));
  }
  context.locals.user = session.name;
  context.locals.role = session.role;
  if (session.role === "viewer" && !READ.includes(context.request.method) && !VIEWER_MAY_POST.some((re) => re.test(pathname))) {
    return harden(new Response(JSON.stringify({ error: "This is a read-only demo login, so changes are switched off." }), { status: 403, headers: { "content-type": "application/json" } }));
  }
  return harden(await next());
});
