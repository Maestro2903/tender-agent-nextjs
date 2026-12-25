/** What belongs to the person signed in: two-step sign-in and alerts on their devices. And the history of changes. */
import { Hono, type Context } from "hono";
import QRCode from "qrcode";
import { z } from "zod";
import { record, type Line } from "../src/agent/audit";
import { getDb } from "../src/agent/db";
import { Devices, pushAddress, pushKeys } from "../src/agent/push";
import { seal, unseal } from "../src/agent/seal";
import { loadSettings, saveSettings } from "../src/agent/settings";
import { TwoStep } from "../src/agent/two-step";
import { COOKIE, makeSession, MAX_AGE_S, type Session } from "../src/lib/auth";
import { pageSize } from "../src/lib/lanes";
import { clearFailures, lockedOut, recordFailure } from "../src/lib/login-limit";
import type { HistoryView, MeView } from "../src/lib/views";
import { can, COOKIE_FLAGS, env, publicUrl, read, Refused, type App } from "./context";

export const me = new Hono<App>();
export const twoStep = new TwoStep(env);
export const devices = new Devices(env);
const Code = z.object({ code: z.string({ error: "Type the code" }).trim().min(6, "Type the whole code").max(40) });

/** What two-step sign-in and devices are kept under. The shared demo login has none: one visitor would lock out the rest. */
export const keyFor = (s: { person?: string; role: string; user: string }): string | null => (s.person ? `p:${s.person}` : s.role === "admin" && s.user !== "Local developer" && s.user !== "Backup job" ? "main" : null);
const mine = (c: Context<App>) => keyFor({ person: c.get("person"), role: c.get("role"), user: c.get("user") });
const own = (c: Context<App>): string => {
  const k = mine(c);
  if (!k) throw new Refused(c.get("user") === "Local developer" ? "There is no login on this computer. Set DASHBOARD_PASSWORD to try this" : "The shared demo login cannot use this", 403);
  return k;
};
const needsStep = async (c: Context<App>) => {
  const k = mine(c);
  return !!k && (await loadSettings(env)).approveNeedsTwoStep && !(await twoStep.on(k));
};
/** Approving a price is binding, so it asks for more than a password. */
export async function mustHaveTwoStep(c: Context<App>): Promise<void> {
  if (await needsStep(c)) throw new Refused("Turn on two-step sign-in first: Settings, Sign-in. A price is binding once approved", 403);
}
export const stepMissing = needsStep;

me.get("/data/me", async (c) => {
  const k = mine(c), s = await loadSettings(env);
  return c.json({
    kind: c.get("person") ? "person" : k ? "main" : c.get("user") === "Local developer" ? "local" : "demo", user: c.get("user"), twoStep: k ? await twoStep.status(k) : { on: false, since: null, left: 0 },
    approves: can(c, "approve"), rule: s.approveNeedsTwoStep, mayRule: can(c, "settings.edit") && can(c, "people"), devices: k ? await devices.of(k) : [], pushKey: k ? (await pushKeys(env)).publicKey : null,
  } satisfies MeView);
});
me.post("/api/me/two-step/start", async (c) => {
  const secret = await twoStep.start(own(c));
  if (!secret) throw new Refused("Two-step sign-in is already on");
  const uri = `otpauth://totp/${encodeURIComponent(`Tender desk:${c.get("user")}`)}?${new URLSearchParams({ secret, issuer: "Tender desk" }).toString().replace(/\+/g, "%20")}`;
  return c.json({ secret, qr: await QRCode.toString(uri, { type: "svg", margin: 0, errorCorrectionLevel: "M" }) });
});
/** Guesses here count like guesses at the sign-in form. */
async function guarded<T>(k: string, test: () => Promise<T | null>): Promise<T> {
  if (await lockedOut(env, `2:${k}`)) throw new Refused("Too many tries. Wait 15 minutes");
  const ok = await test();
  if (!ok) {
    await recordFailure(env, `2:${k}`);
    throw new Refused("That code is not right. Codes change every 30 seconds");
  }
  await clearFailures(env, `2:${k}`);
  return ok;
}
me.post("/api/me/two-step/confirm", async (c) => {
  const k = own(c), { code } = await read(c, Code);
  const codes = await guarded(k, () => twoStep.confirm(k, code.replace(/\s/g, "")));
  await record(env, c.get("user"), { area: "Sign-in", what: "Turned on two-step sign-in" });
  return c.json({ codes });
});
me.post("/api/me/two-step/off", async (c) => {
  const k = own(c), { code } = await read(c, Code);
  await guarded(k, () => twoStep.check(k, code));
  await twoStep.off(k);
  await record(env, c.get("user"), { area: "Sign-in", what: "Turned off two-step sign-in" });
  return c.json({ ok: true });
});
me.post("/api/settings/two-step/rule", async (c) => {
  if (!can(c, "people")) throw new Refused("Only someone who manages people can change this", 403);
  const { on } = await read(c, z.object({ on: z.boolean() })), s = await loadSettings(env);
  await saveSettings(env, { ...s, approveNeedsTwoStep: on });
  c.set("audit", { area: "Settings", what: on ? "Approving a price now needs two-step sign-in" : "Approving a price no longer needs two-step sign-in" });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ the second step of signing in

const STEP = "td_step", STEP_S = 300;
interface Waiting { k: string; name: string; role: string; person?: Session["person"]; next: string; exp: number }
/** The password was right. Nothing is signed in yet: a sealed note, good for 5 minutes, says who is halfway. */
export function askForCode(w: Omit<Waiting, "exp">): string {
  return `${STEP}=${seal(env, "step", JSON.stringify({ ...w, exp: Date.now() + STEP_S * 1000 }))}; Max-Age=${STEP_S}; ${COOKIE_FLAGS}`;
}
me.post("/api/login/code", async (c) => {
  const form = await c.req.raw.formData().catch(() => null), note = c.req.header("cookie")?.split(/;\s*/).find((x) => x.startsWith(`${STEP}=`))?.slice(STEP.length + 1);
  const open = note ? unseal(env, "step", note) : null, w = open ? (JSON.parse(open) as Waiting) : null;
  if (!w || w.exp < Date.now()) return c.redirect("/login?error=again", 303);
  if (await lockedOut(env, `2:${w.k}`)) return c.redirect("/login?error=locked", 303);
  const how = await twoStep.check(w.k, String(form?.get("code") ?? "").slice(0, 40));
  if (!how) {
    await recordFailure(env, `2:${w.k}`);
    return c.redirect("/login/code?error=wrong", 303);
  }
  await clearFailures(env, `2:${w.k}`);
  await record(env, w.name, { area: "Sign-in", what: how === "recovery" ? "Signed in with a recovery code" : "Signed in with two steps" });
  c.header("set-cookie", `${COOKIE}=${await makeSession(env, w.name, w.role, w.person)}; Max-Age=${MAX_AGE_S}; ${COOKIE_FLAGS}`);
  c.header("set-cookie", `${STEP}=; Max-Age=0; ${COOKIE_FLAGS}`, { append: true });
  return c.redirect(w.next, 303);
});

// ------------------------------------------------------------------ alerts on a device

const Sub = z.object({ name: z.string().trim().min(1).max(60), endpoint: z.string().max(1000).refine(pushAddress, "This browser's alert service is not one we know"), keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}=*$/), auth: z.string().regex(/^[\w-]{20,30}=*$/) }) });
me.post("/api/me/devices", async (c) => {
  const s = await read(c, Sub);
  return c.json({ id: await devices.add(own(c), s.name, { endpoint: s.endpoint, keys: s.keys }) });
});
me.delete("/api/me/devices/:id", async (c) => {
  if (!(await devices.remove(own(c), c.req.param("id")))) throw new Refused("That device is already gone", 404);
  return c.json({ ok: true });
});
me.post("/api/me/devices/test", async (c) => {
  const n = await devices.send({ title: "Tender desk can reach you here", body: "Deadlines and anything that needs you will show up like this.", path: "/settings/phone" }, own(c), publicUrl.startsWith("https:") ? publicUrl : undefined);
  if (!n) throw new Refused("No device took it. Turn alerts on again on that device");
  return c.json({ sent: n });
});

// ------------------------------------------------------------------ history

me.get("/data/history", async (c) => {
  const db = await getDb(env), by = c.req.query("by") ?? "", area = c.req.query("area") ?? "", size = pageSize(c.req.query("size")), page = Math.max(1, Math.min(10_000, Math.floor(Number(c.req.query("page"))) || 1));
  const where = "WHERE (?1 = '' OR a.by = ?1) AND (?2 = '' OR a.area = ?2)";
  const [n, rows, names, areas] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS n FROM audit a ${where}`).bind(by, area).first<{ n: number }>(),
    db.prepare(`SELECT a.*, t.ref_no FROM audit a LEFT JOIN tenders t ON t.tender_id = a.tender_id ${where} ORDER BY a.id DESC LIMIT ?3 OFFSET ?4`).bind(by, area, size, (page - 1) * size).all<Line>(),
    db.prepare("SELECT DISTINCT by FROM audit ORDER BY by").all<{ by: string }>(), db.prepare("SELECT DISTINCT area FROM audit ORDER BY area").all<{ area: string }>(),
  ]);
  return c.json({ total: n?.n ?? 0, page, size, by, area, rows: rows.results.map((r) => ({ ...r, diff: r.diff ? JSON.parse(r.diff) : [] })), names: names.results.map((x) => x.by), areas: areas.results.map((x) => x.area) } satisfies HistoryView);
});
