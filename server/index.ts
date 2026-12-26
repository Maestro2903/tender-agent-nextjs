/**
 * The backend, on Render: the agent, its schedule, the database and every action of the dashboard.
 * The Next.js app on Vercel renders the pages from /data/* and passes /api/* and /files/* straight through,
 * so the browser only ever talks to one address and the session cookie stays first-party.
 */
import { reader } from "../src/agent/reading";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { getDb } from "../src/agent/db";
import { checkPortals } from "../src/agent/daycheck";
import { loadSettings } from "../src/agent/settings";
import { director, tick } from "../src/agent/scheduler";
import { istParts } from "../src/agent/time";
import { COOKIE, passwordConfigured, readSession, sameSecret } from "../src/lib/auth";
import { actions } from "./actions";
import { env, publicUrl, Refused, type App } from "./context";
import { pages } from "./pages";
import { calendarRoutes } from "./calendar";
import { data } from "./data";
import { needs, READY } from "../src/lib/access";
import { describe, record } from "../src/agent/audit";
import { me, twoStep } from "./me";
import { orders } from "./orders";
import { health } from "./health";
import { report } from "../src/agent/problems";
import { office, people, roles } from "./office";
import { records } from "./records";

const READ = ["GET", "HEAD", "OPTIONS"];
const PUBLIC = [/^\/health(\/deep)?$/, /^\/api\/login(\/code)?$/, /^\/api\/calendar\/[\w-]{32}\.ics$/]; // the calendar address carries its own key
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
    c.set("perms", READY[0].perms);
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
  const role = await roles.get(person?.role ?? who.role);
  if (person?.must_change && !["/api/password", "/api/logout", "/data/people"].includes(c.req.path)) return c.json({ error: "Choose your own password first" }, 403, { "x-choose-password": "1" });
  const perms = role?.perms ?? [], need = needs(c.req.method, c.req.path);
  if (need === undefined || (need && !perms.includes(need))) return c.json({ error: role ? `Your role, ${role.name}, does not allow this` : "Your role was removed. Ask an admin for another" }, 403, { "x-no-access": "1" });
  c.set("user", who.name);
  c.set("role", role?.id ?? "none");
  c.set("perms", perms);
  c.set("person", person?.id);
  await next();
  // What went through is written in the history, in the route's own words when it has them.
  if (read || c.res.status >= 400 || /[?&](error|docerror)=|saved=error/.test(c.res.headers.get("location") ?? "")) return;
  const entry = c.get("audit") === undefined ? describe(c.req.method, c.req.path) : c.get("audit");
  if (entry) await record(env, who.name, entry).catch((e) => console.error("history failed", e));
});

app.get("/health", (c) => c.json({ ok: true }));
app.route("/", calendarRoutes);
app.route("/", health);
app.route("/data", pages);
app.route("/", data);
app.route("/", office);
app.route("/", orders);
app.route("/", me);
app.route("/", records);
app.route("/", actions);
app.notFound((c) => c.json({ error: "Not found" }, 404));
/** Postgres: text for a number, a number out of range, a zero byte. The caller sent it, so it is not our failure. */
const BAD_VALUE = new Set(["22P02", "22003", "22021", "22P05"]);

app.onError((e, c) => {
  if (e instanceof Refused) return c.json({ error: e.message }, e.status);
  if (BAD_VALUE.has((e as { code?: string }).code ?? "")) return c.json({ error: "That value is not valid" }, 400);
  console.error(c.req.method, c.req.path, e);
  void report(env, { source: "server", place: `${c.req.method} ${c.req.path.replace(/^(\/(?:api|data)\/[^/]+)\/[^/]+/, "$1/…")}`, error: e }, publicUrl);
  return c.json({ error: "Something went wrong on the server" }, 500);
});

const port = Number(env.PORT) || 8787;
const server = serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () => console.log(`Backend on port ${port}`));

const check = () =>
  tick(env, new Date(), publicUrl).then(async (log) => [...log, ...(await checkPortals(env, await loadSettings(env), (slot, ids) => director(env).startRun("check", slot, publicUrl, ids)))]).then(
    (log) => log.length && console.log("tick", log.join("; ")),
    (e) => {
      console.error("tick failed", e);
      void report(env, { source: "schedule", place: "The 15-minute check", error: e }, publicUrl);
    },
  );
reader(env, publicUrl).resume().catch((e) => console.error("reading resume failed", e));
director(env).resume().catch((e) => console.error("resume failed", e));
/**
 * The schedule: every 15 minutes. Render's free plan stops a server that gets no requests for 15 minutes, so
 * from 07:00 to 22:00 IST it also requests its own address, every 10 minutes to stay clear of that. At night it may sleep, because
 * the free plan's 750 hours a month are shared by every free service in the workspace; an hourly Vercel cron
 * (vercel.json) wakes it.
 */
const schedule = setInterval(() => void check(), 15 * 60_000);
const awake = setInterval(() => {
  const { h } = istParts(new Date());
  if (env.RENDER_EXTERNAL_URL && h >= 7 && h < 22) void fetch(`${env.RENDER_EXTERNAL_URL}/health`, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
}, 10 * 60_000);
void check();

// The way back in for an owner who lost the phone and the recovery codes: set it, restart, then remove it.
if (env.TWO_STEP_RESET === "main") void twoStep.off("main").then((was) => was && console.log("Two-step sign-in was turned off for the main login"), (e) => console.error("two-step reset failed", e));

// A promise nobody waited for: note it and carry on, as one failed lookup should not stop the server.
process.on("unhandledRejection", (e) => {
  console.error("unhandled rejection", e);
  void report(env, { source: "server", place: "In the background", error: e }, publicUrl);
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    clearInterval(schedule);
    clearInterval(awake);
    director(env).stop();
    reader(env).close();
    server.close(async () => {
      await getDb(env).then((db) => db.pool.end()).catch(() => undefined);
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
