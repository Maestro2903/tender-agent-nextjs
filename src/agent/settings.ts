/**
 * Runtime settings. The dashboard's Settings page is the source of truth; they live in D1 (one row).
 * Defaults below are what the agent uses before anyone has saved anything.
 * Secrets never live here: they are Worker secrets (env.ANTHROPIC_API_KEY, ...).
 */
import { getDb } from "./db";

export interface PortalConfig {
  portal: string; // "gem", "cppp", "tntenders"
  label: string;
  enabled: boolean;
  kind: "http" | "browser"; // deterministic HTTP adapter, or the model-driven browser
  baseUrl: string;
  keywords: string[]; // empty -> Settings.keywords
  categoryIds: string[];
  maxRequests: number; // politeness budget per run
  minDelayS: number; // between requests; never below 3 s
  maxPagesPerQuery: number;
}

export interface ModelChoice {
  browser: string; // drives the browser on GePNIC-style portals
  extract: string; // pulls hard fields with quotes
  system2: string; // writes the reasons
  chat: string; // agent space
  scorerBackend: "jev" | "llm";
  jevModel: string;
  jevVia: "openrouter" | "typesafe";
  scorerLlm: string; // calibrated-LLM System 1 fallback
  fallback: string; // used for any job whose provider has no key set (Workers AI needs none)
}

export interface Thresholds {
  version: string;
  shortlistScore: number;
  reviewScore: number;
  cMin: number; // min p_act over decisive questions for SHORTLIST
  rejectEscalateBelow: number; // a reject with p_act below this still goes to System 2
  expiringHours: number;
  spotCheckRate: number;
  maxEscalationShare: number; // of the tenders scored in one run; overflow waits for the next run
  minVerifiedRatio: number; // below this the write-up is hidden
}

export interface ReadConfig {
  chunkChars: number;
  chunkCharsDevanagari: number;
  wholeDocBudgetChars: number; // send the tender whole if it fits (no retrieval)
}

export interface Settings {
  version: string;
  runTime: string; // "HH:MM" IST
  runDays: number[]; // 0 = Sunday
  reminders: string[]; // "HH:MM" IST: unreviewed shortlist reminder
  deadlineReminderDays: number;
  browserBackend: "browserbase" | "cloudflare" | "off";
  keywords: string[];
  portals: PortalConfig[];
  models: ModelChoice;
  thresholds: Thresholds;
  read: ReadConfig;
  rubricVersion: string;
  budgetUsdPerRun: number;
  maxTendersPerRun: number;
  notifyWebhook: string; // optional: Slack-style incoming webhook for alerts and reminders
}

export const DEFAULT_KEYWORDS = [
  "furniture", "almirah", "chair", "desk", "bench", "table", "cupboard", "locker", "rack",
  "sofa", "bed", "workstation", "cabinet", "stool", "trolley", "hospital bed", "fowler",
  "classroom", "library", "wardrobe",
];

export const DEFAULT_SETTINGS: Settings = {
  version: "settings-2",
  runTime: "08:00",
  runDays: [0, 1, 2, 3, 4, 5, 6],
  reminders: ["10:30"],
  deadlineReminderDays: 3,
  browserBackend: "browserbase",
  keywords: DEFAULT_KEYWORDS,
  portals: [
    {
      portal: "gem", label: "GeM BidPlus", enabled: true, kind: "http",
      baseUrl: "https://bidplus.gem.gov.in", keywords: [], categoryIds: [],
      maxRequests: 300, minDelayS: 3, maxPagesPerQuery: 3,
    },
    {
      portal: "cppp", label: "CPPP eProcure", enabled: true, kind: "browser",
      baseUrl: "https://eprocure.gov.in/eprocure/app", keywords: [], categoryIds: [],
      maxRequests: 40, minDelayS: 3, maxPagesPerQuery: 1,
    },
    {
      portal: "tntenders", label: "Tamil Nadu tenders", enabled: true, kind: "browser",
      baseUrl: "https://tntenders.gov.in/nicgep/app", keywords: [], categoryIds: [],
      maxRequests: 40, minDelayS: 3, maxPagesPerQuery: 1,
    },
  ],
  models: {
    // Claude writes; Perplexity's free decider (OpenRouter) scores every tender, Workers AI backs it up.
    browser: "workers-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    extract: "anthropic/claude-sonnet-5-5",
    system2: "anthropic/claude-sonnet-5-5",
    chat: "anthropic/claude-sonnet-5-5",
    scorerBackend: "jev",
    jevModel: "perplexity/pplx-decider-v1.3:free",
    jevVia: "openrouter",
    scorerLlm: "workers-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    fallback: "workers-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  },
  thresholds: {
    version: "t-2026-12-19",
    shortlistScore: 70,
    reviewScore: 45,
    cMin: 0.6,
    rejectEscalateBelow: 0.75,
    expiringHours: 72,
    spotCheckRate: 0.05,
    maxEscalationShare: 0.5,
    minVerifiedRatio: 0.95,
  },
  read: { chunkChars: 20_000, chunkCharsDevanagari: 10_000, wholeDocBudgetChars: 120_000 },
  rubricVersion: "r-2026-12-04",
  budgetUsdPerRun: 5,
  maxTendersPerRun: 60,
  notifyWebhook: "",
};

/** Typed decision models for System 1 (OpenRouter's decisions endpoint). */
export const DECISION_MODELS: { id: string; label: string }[] = [
  { id: "perplexity/pplx-decider-v1.3:free", label: "Perplexity Decider v1.3 (free)" },
  { id: "typesafe/jev-1.14", label: "TypeSafe Jev 1.14" },
];

/** Models offered in Settings, with list prices in USD per million tokens (input / output). */
export const MODEL_OPTIONS: { id: string; label: string; roles: string[]; inPerM: number; outPerM: number }[] = [
  { id: "anthropic/claude-opus-5-5", label: "Claude Opus 5.5", roles: ["extract", "system2", "chat"], inPerM: 4, outPerM: 20 },
  { id: "anthropic/claude-sonnet-5-5", label: "Claude Sonnet 5.5", roles: ["extract", "system2", "chat", "browser", "scorer"], inPerM: 2, outPerM: 10 },
  { id: "anthropic/claude-haiku-5-5", label: "Claude Haiku 5.5", roles: ["extract", "system2", "chat", "browser", "scorer"], inPerM: 0.1, outPerM: 0.5 },
  { id: "gemini/gemini-3.8-flash", label: "Gemini 3.8 Flash", roles: ["browser", "extract", "chat", "scorer"], inPerM: 0.75, outPerM: 3.75 },
  { id: "gemini/gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", roles: ["browser", "scorer"], inPerM: 0.1, outPerM: 0.4 },
  { id: "openrouter/moonshotai/kimi-k3.1-pro", label: "Kimi K3.1 Pro (OpenRouter)", roles: ["browser", "system2", "chat"], inPerM: 3, outPerM: 15 },
  { id: "workers-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Llama 3.3 70B on Workers AI (no key needed)", roles: ["browser", "extract", "system2", "chat", "scorer", "fallback"], inPerM: 0.29, outPerM: 2.25 },
];

export function priceFor(model: string): { inPerM: number; outPerM: number } {
  const hit = MODEL_OPTIONS.find((m) => m.id === model || m.id.endsWith(`/${model}`));
  return hit ?? { inPerM: 3, outPerM: 15 }; // unknown model: assume a mid-tier price so the budget stays honest
}

/** Deep-merge saved settings over the defaults so a new field always has a value. */
export function mergeSettings(saved: Partial<Settings> | null | undefined): Settings {
  const s = structuredClone(DEFAULT_SETTINGS);
  if (!saved) return s;
  const out: Settings = {
    ...s,
    ...saved,
    models: { ...s.models, ...(saved.models ?? {}) },
    thresholds: { ...s.thresholds, ...(saved.thresholds ?? {}) },
    read: { ...s.read, ...(saved.read ?? {}) },
    portals: (saved.portals?.length ? saved.portals : s.portals).map((p) => {
      const base = s.portals.find((d) => d.portal === p.portal);
      return { ...(base ?? s.portals[0]), ...p, minDelayS: Math.max(3, p.minDelayS ?? 3) };
    }),
  };
  return out;
}

export async function loadSettings(env: Env): Promise<Settings> {
  const db = await getDb(env);
  const row = await db.prepare("SELECT json FROM settings WHERE id = 1").first<{ json: string }>();
  return mergeSettings(row ? (JSON.parse(row.json) as Partial<Settings>) : null);
}

export async function saveSettings(env: Env, settings: Settings): Promise<void> {
  const db = await getDb(env);
  const clean = mergeSettings(settings);
  await db
    .prepare(
      "INSERT INTO settings (id, json, updated_at) VALUES (1, ?1, ?2) ON CONFLICT(id) DO UPDATE SET json = ?1, updated_at = ?2",
    )
    .bind(JSON.stringify(clean), new Date().toISOString())
    .run();
}

/** Which keys are configured (names only, never values). */
export function keyStatus(env: Env): Record<string, boolean> {
  const e = env as unknown as Record<string, unknown>;
  const names = ["ANTHROPIC_API_KEY", "BROWSERBASE_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "TYPESAFE_API_KEY"];
  return Object.fromEntries(names.map((n) => [n, typeof e[n] === "string" && (e[n] as string).trim().length > 0]));
}

export function secret(env: Env, name: string): string | null {
  const v = (env as unknown as Record<string, unknown>)[name];
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
