import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { DECISION_MODELS, loadSettings, MODEL_OPTIONS, saveSettings, type Settings } from "../../agent/settings";
import { hmToMinutes } from "../../agent/time";

const list = (v: FormDataEntryValue | null) => String(v ?? "").split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
const num = (v: FormDataEntryValue | null, min: number, max: number, fallback: number) => {
  if (v === null || String(v).trim() === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const model = (v: FormDataEntryValue | null, fallback: string) => {
  const id = String(v ?? "");
  return MODEL_OPTIONS.some((m) => m.id === id) ? id : fallback;
};

export const POST: APIRoute = async ({ request, redirect }) => {
  const f = await request.formData();
  const cur = await loadSettings(env);
  const runTime = String(f.get("runTime") ?? cur.runTime);
  if (hmToMinutes(runTime) === null) return redirect("/settings?error=time", 303);
  const reminders = list(f.get("reminders")).filter((r) => hmToMinutes(r) !== null);
  const th = cur.thresholds;
  const thresholds = {
    ...th,
    shortlistScore: num(f.get("shortlistScore"), 0, 100, th.shortlistScore),
    reviewScore: num(f.get("reviewScore"), 0, 100, th.reviewScore),
    cMin: num(f.get("cMin"), 0, 100, th.cMin * 100) / 100,
    expiringHours: num(f.get("expiringHours"), 0, 720, th.expiringHours),
    spotCheckRate: num(f.get("spotCheckRate"), 0, 100, th.spotCheckRate * 100) / 100,
    maxEscalationShare: num(f.get("maxEscalationShare"), 0, 100, th.maxEscalationShare * 100) / 100,
    minVerifiedRatio: num(f.get("minVerifiedRatio"), 0, 100, th.minVerifiedRatio * 100) / 100,
  };
  const changed = (["shortlistScore", "reviewScore", "cMin", "expiringHours", "spotCheckRate"] as const).some((k) => thresholds[k] !== th[k]);
  if (changed) thresholds.version = `t-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
  const next: Settings = {
    ...cur,
    runTime,
    runDays: f.getAll("runDays").map(Number).filter((d) => d >= 0 && d <= 6),
    reminders,
    deadlineReminderDays: num(f.get("deadlineReminderDays"), 0, 30, cur.deadlineReminderDays),
    keywords: list(f.get("keywords")).slice(0, 80),
    browserBackend: f.get("browserBackend") === "off" ? "off" : f.get("browserBackend") === "cloudflare" ? "cloudflare" : "browserbase",
    portals: cur.portals.map((p) => ({
      ...p,
      enabled: f.get(`portal.${p.portal}.enabled`) === "on",
      keywords: list(f.get(`portal.${p.portal}.keywords`)),
      maxRequests: num(f.get(`portal.${p.portal}.maxRequests`), 1, 1000, p.maxRequests),
      maxPagesPerQuery: num(f.get(`portal.${p.portal}.maxPagesPerQuery`), 1, 20, p.maxPagesPerQuery),
    })),
    models: {
      ...cur.models,
      browser: model(f.get("model.browser"), cur.models.browser),
      extract: model(f.get("model.extract"), cur.models.extract),
      system2: model(f.get("model.system2"), cur.models.system2),
      chat: model(f.get("model.chat"), cur.models.chat),
      scorerLlm: model(f.get("model.scorerLlm"), cur.models.scorerLlm),
      fallback: model(f.get("model.fallback"), cur.models.fallback),
      scorerBackend: f.get("scorerBackend") === "llm" ? "llm" : "jev",
      jevVia: f.get("jevVia") === "typesafe" ? "typesafe" : "openrouter",
      jevModel: DECISION_MODELS.some((m) => m.id === f.get("jevModel")) ? String(f.get("jevModel")) : cur.models.jevModel,
    },
    thresholds,
    budgetUsdPerRun: num(f.get("budgetUsdPerRun"), 0, 500, cur.budgetUsdPerRun),
    maxTendersPerRun: num(f.get("maxTendersPerRun"), 1, 500, cur.maxTendersPerRun),
    notifyWebhook: /^https:\/\//.test(String(f.get("notifyWebhook") ?? "")) ? String(f.get("notifyWebhook")) : "",
  };
  if (!next.keywords.length) return redirect("/settings?error=keywords", 303);
  await saveSettings(env, next);
  return redirect(`/settings?saved=1${changed ? "&rescore=1" : ""}`, 303);
};
