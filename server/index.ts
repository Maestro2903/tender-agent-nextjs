/**
 * The backend, on Render: the agent, its schedule, the database and every action of the dashboard.
 * The Next.js app on Vercel renders the pages from /data/* and passes /api/* and /files/* straight through,
 * so the browser only ever talks to one address and the session cookie stays first-party.
 */
import { reader } from "../src/agent/reading";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { getDb } from "../src/agent/db";
import { director, tick } from "../src/agent/scheduler";
import { istParts } from "../src/agent/time";
import { COOKIE, passwordConfigured, readSession, sameSecret } from "../src/lib/auth";
import { actions } from "./actions";
import { env, publicUrl, Refused, type App } from "./context";
import { pages } from "./pages";
import { calendarRoutes } from "./calendar";
import { data } from "./data";
import { office, people } from "./office";
import { records } from "./records";

/** The only changes a read-only demo login may make: signing out, and Ask (which caps itself per day). */
const VIEWER_MAY_POST = [/^\/api\/logout$/, /^\/api\/ask$/];
/** What a member's login may not do: approve a price, or change settings, people, the calendar address or a backup. */
const ADMIN_ONLY = [/^\/api\/settings(\/|$)/, /^\/api\/people(\/|$)/, /^\/api\/calendar$/, /^\/api\/mail\//, /^\/api\/purge$/, /^\/api\/bids\/[^/]+\/approve$/];
const READ = ["GET", "HEAD", "OPTIONS"];
const PUBLIC = [/^\/health$/, /^\/api\/login$/, /^\/api\/calendar\/[\w-]{32}\.ics$/]; // the calendar address carries its own key
const ORIGINS = new Set((env.PUBLIC_URL ?? "http://localhost:3100").split(",").map((u) => new URL(u.trim()).origin));

const cookie = (header: string | undefined, name: string) =>
  header?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

const app = new Hono<App>();

app.use(async (c, next) => {
  await next();
  c.res.headers.set("x-content-type-options", "nosniff");
  c.res.headers.set("x-frame-options", "SAMEORIGIN");
  c.res.headers.set("referrer-policy", "same-origin");
  if (!c.res.headers.has("cache-control")) c.res.headers.set("cache-control", "private, no-store");
});

app.use(async (c, next) => {
  const read = READ.includes(c.req.method);
  const bearer = c.req.header("authorization")?.replace(/^Bearer /, "") ?? "";
  if (c.req.path === "/api/tick" && env.CRON_SECRET && sameSecret(bearer, env.CRON_SECRET)) return next();
  // A backup job on another machine may read the backup, and nothing else.
  if (c.req.path === "/api/backup" && bearer && env.BACKUP_TOKEN && sameSecret(bearer, env.BACKUP_TOKEN)) {
    c.set("user", "Backup job");
    c.set("role", "admin");
    return next();
  }
  // The bidding helper reaches only its own two addresses, and only with its token.
  if (c.req.path.startsWith("/api/helper/")) {
    return env.HELPER_TOKEN && sameSecret(bearer, env.HELPER_TOKEN) ? next() : c.json({ error: "The helper's token is not right" }, 401);
  }
  // A form on another site must not act with someone's session.
  if (!read && !ORIGINS.has(c.req.header("origin") ?? "")) return c.json({ error: "This request came from another site" }, 403);
  if (PUBLIC.some((re) => re.test(c.req.path))) return next();
  const session = await readSession(env, cookie(c.req.header("cookie"), COOKIE));
  // A staff login that was switched off, or whose role or password changed, has to sign in again.
  const person = session?.person ? await people.get(session.person.id) : null;
  if (session?.person && (!person || person.disabled_at || person.version !== session.person.version)) return c.json({ error: "Sign in again" }, 401);
  // With no password set, only a developer's own machine is let through.
  const who = session ?? (!passwordConfigured(env) && !env.RENDER ? { name: "Local developer", role: "admin" as const } : null);
  if (!who) return c.json({ error: "Sign in first" }, 401);
  const ownPassword = !!person && c.req.path === "/api/password";
  if (who.role === "viewer" && !read && !ownPassword && !VIEWER_MAY_POST.some((re) => re.test(c.req.path))) {
    return c.json({ error: "This is a read-only demo login, so changes are switched off." }, 403);
  }
  if (person?.must_change && !["/api/password", "/api/logout", "/data/people"].includes(c.req.path)) return c.json({ error: "Choose your own password first" }, 403, { "x-choose-password": "1" });
  if (who.role !== "admin" && (c.req.path === "/api/backup" || (!read && !ownPassword && who.role === "member" && ADMIN_ONLY.some((re) => re.test(c.req.path))))) return c.json({ error: "Only an admin can do this" }, 403);
  c.set("user", who.name);
  c.set("role", who.role);
  c.set("person", person?.id);
  return next();
});

app.get("/health", (c) => c.json({ ok: true }));
app.route("/", calendarRoutes);
app.route("/data", pages);
app.route("/", data);
app.route("/", office);
app.route("/", records);
app.route("/", actions);
app.notFound((c) => c.json({ error: "Not found" }, 404));
/** Postgres: text for a number, a number out of range, a zero byte. The caller sent it, so it is not our failure. */
const BAD_VALUE = new Set(["22P02", "22003", "22021", "22P05"]);

app.onError((e, c) => {
  if (e instanceof Refused) return c.json({ error: e.message }, e.status);
  if (BAD_VALUE.has((e as { code?: string }).code ?? "")) return c.json({ error: "That value is not valid" }, 400);
  console.error(c.req.method, c.req.path, e);
  return c.json({ error: "Something went wrong on the server" }, 500);
});

const port = Number(env.PORT) || 8787;
const server = serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () => console.log(`Backend on port ${port}`));

const check = () =>
  tick(env, new Date(), publicUrl).then(
    (log) => log.length && console.log("tick", log.join("; ")),
    (e) => console.error("tick failed", e),
  );
reader(env, publicUrl).resume().catch((e) => console.error("reading resume failed", e));
director(env).resume().catch((e) => console.error("resume failed", e));
/**
 * The schedule: every 10 minutes. Render's free plan stops a server that gets no requests for 15 minutes, so
 * from 07:00 to 22:00 IST each check also requests this server's own address. At night it may sleep, because
 * the free plan's 750 hours a month are shared by every free service in the workspace; an hourly Vercel cron
 * (vercel.json) wakes it.
 */
const every10 = setInterval(() => {
  void check();
  const { h } = istParts(new Date());
  if (env.RENDER_EXTERNAL_URL && h >= 7 && h < 22) void fetch(`${env.RENDER_EXTERNAL_URL}/health`, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
}, 10 * 60_000);
void check();

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    clearInterval(every10);
    director(env).stop();
    reader(env).close();
    server.close(async () => {
      await getDb(env).then((db) => db.pool.end()).catch(() => undefined);
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
