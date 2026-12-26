/**
 * Runtime settings. The dashboard's Settings page is the source of truth; they live in Postgres (one row, see settings.ts).
 * Defaults below are what the agent uses before anyone has saved anything.
 * Secrets never live here: they are environment variables on the backend.
 */

export interface PortalConfig {
  portal: string; // "gem", "cppp", "tntenders", "kerala"
  label: string;
  enabled: boolean;
  kind: "http" | "browser" | "directory" | "site"; // GeM's search, a GePNIC portal, a public list of other sites' tenders, or a buyer's own site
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
  fallback: string; // used for any job whose provider has no key set 
  brief: string; // lists the items and terms
  ocr: string; // reads scanned pages
  ocrCheck: string; // reads them again on its own; from another company, so the two do not share mistakes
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
  checkEveryHours: number; // between runs, look at the portals' newest tenders this often; 0: never
  reminders: string[]; // "HH:MM" IST: unreviewed shortlist reminder
  deadlineReminderDays: number;
  browserBackend: "browserbase" | "off";
  keywords: string[];
  portals: PortalConfig[];
  models: ModelChoice;
  thresholds: Thresholds;
  read: ReadConfig;
  rubricVersion: string;
  budgetUsdPerRun: number;
  autoRead: boolean; // read items and terms without being asked: after a run, and when a tender is opened
  budgetUsdPerRead: number; // for "Read the documents" on one tender
  maxTendersPerRun: number;
  notifyWebhook: string; // optional: Slack-style incoming webhook for alerts and reminders
  alertEmails: string[]; // who gets urgent alerts and the morning summary
  digestTime: string; // "HH:MM" IST for the summary; empty: no summary
  approveNeedsTwoStep: boolean; // approving a price asks for two-step sign-in
  calendarKey: string; // the secret part of the calendar address; empty: off
}

/** Portals that belong to one state, for the place of a tender that does not name it. */
export const PORTAL_STATE: Record<string, string> = { tntenders: "Tamil Nadu", kerala: "Kerala", maharashtra: "Maharashtra", puducherry: "Puducherry" };

export const DEFAULT_KEYWORDS = [
  "furniture", "almirah", "chair", "desk", "bench", "table", "cupboard", "locker", "rack",
  "sofa", "bed", "workstation", "cabinet", "stool", "trolley", "hospital bed", "fowler",
  "classroom", "library", "wardrobe",
];

/** Buyers' own sites that list their tenders openly (collect/sites). The last number: how many pages of the list are read. */
const BUYER_SITES: [portal: string, label: string, address: string, pages: number][] = [
  ["uco", "UCO Bank", "https://www.uco.bank.in/en/tenders", 1],
  ["iob", "Indian Overseas Bank", "https://www.iob.bank.in/en/tenders", 1],
  ["centralbank", "Central Bank of India", "https://centralbank.bank.in/en/active-tender", 5],
  ["pnb", "Punjab National Bank", "https://pnb.bank.in/Tender.aspx", 5],
  ["bob", "Bank of Baroda", "https://bankofbaroda.bank.in/tenders/zonal-regional-offices", 20],
  ["sai", "Sports Authority of India", "https://sportsauthorityofindia.nic.in/sai_new/tenders", 1],
  ["telangana", "Telangana tenders", "https://tender.telangana.gov.in/login.html", 30],
  ["nmdc", "NMDC", "https://nmdcportals.nmdc.co.in/nmdctender", 5],
  ["hal", "Hindustan Aeronautics", "https://hal-india.co.in/tender", 1],
  ["bpcl", "Bharat Petroleum", "https://www.bharatpetroleum.in/tenders/view-tenders.aspx", 1],
];

export const DEFAULT_SETTINGS: Settings = {
  version: "settings-2",
  runTime: "08:00",
  runDays: [0, 1, 2, 3, 4, 5, 6],
  checkEveryHours: 2,
  reminders: ["10:30"],
  deadlineReminderDays: 3,
  browserBackend: "browserbase",
  keywords: DEFAULT_KEYWORDS,
  portals: [
    {
      // off: GeM refuses Render's network and shows other servers a CAPTCHA (checked 2026-12-25); add its bids by PDF
      portal: "gem", label: "GeM BidPlus", enabled: false, kind: "http",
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
    {
      portal: "kerala", label: "Kerala tenders", enabled: true, kind: "browser",
      baseUrl: "https://etenders.kerala.gov.in/nicgep/app", keywords: [], categoryIds: [],
      maxRequests: 40, minDelayS: 3, maxPagesPerQuery: 1,
    },
    {
      portal: "maharashtra", label: "Maharashtra tenders", enabled: true, kind: "browser",
      baseUrl: "https://mahatenders.gov.in/nicgep/app", keywords: [], categoryIds: [],
      maxRequests: 40, minDelayS: 3, maxPagesPerQuery: 1,
    },
    {
      portal: "puducherry", label: "Puducherry tenders", enabled: true, kind: "browser",
      baseUrl: "https://pudutenders.gov.in/nicgep/app", keywords: [], categoryIds: [],
      maxRequests: 40, minDelayS: 3, maxPagesPerQuery: 1,
    },
    {
      // banks, government companies and Bihar, from a free public list; asked once a day, in the full run
      portal: "indiatenders", label: "India Tenders", enabled: true, kind: "directory",
      baseUrl: "https://india-mcp.pages.dev/mcp", keywords: [], categoryIds: ["furniture-supplies"],
      maxRequests: 60, minDelayS: 3, maxPagesPerQuery: 4,
    },
    ...BUYER_SITES.map(([portal, label, baseUrl, pages]): PortalConfig => ({ portal, label, baseUrl, enabled: true, kind: "site", keywords: [], categoryIds: [], maxRequests: 80, minDelayS: 3, maxPagesPerQuery: pages })),
  ],
  models: {
    // Claude writes; Perplexity's free decider (OpenRouter) scores every tender, Haiku backs it up.
    browser: "anthropic/claude-haiku-5-5",
    extract: "anthropic/claude-sonnet-5-5",
    system2: "anthropic/claude-sonnet-5-5",
    chat: "anthropic/claude-sonnet-5-5",
    scorerBackend: "jev",
    jevModel: "perplexity/pplx-decider-v1.3:free",
    jevVia: "openrouter",
    scorerLlm: "anthropic/claude-haiku-5-5",
    fallback: "anthropic/claude-haiku-5-5",
    brief: "anthropic/claude-sonnet-5-5",
    ocr: "openrouter/google/gemini-3.8-flash",
    ocrCheck: "openrouter/openai/gpt-5.6-luna",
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
  autoRead: false,
  budgetUsdPerRead: 2,
  maxTendersPerRun: 60,
  notifyWebhook: "",
  alertEmails: [],
  digestTime: "09:00",
  approveNeedsTwoStep: true,
  calendarKey: "",
};

/** Typed decision models for System 1 (OpenRouter's decisions endpoint). */
export const DECISION_MODELS: { id: string; label: string }[] = [
  { id: "perplexity/pplx-decider-v1.3:free", label: "Perplexity Decider v1.3 (free)" },
  { id: "typesafe/jev-1.14", label: "TypeSafe Jev 1.14" },
];

/** Models offered in Settings, with list prices in USD per million tokens (input / output). */
export const MODEL_OPTIONS: { id: string; label: string; roles: string[]; inPerM: number; outPerM: number }[] = [
  { id: "anthropic/claude-opus-5-5", label: "Claude Opus 5.5", roles: ["brief", "extract", "system2", "chat"], inPerM: 4, outPerM: 20 },
  { id: "anthropic/claude-sonnet-5-5", label: "Claude Sonnet 5.5", roles: ["brief", "ocr", "extract", "system2", "chat", "browser", "scorer"], inPerM: 2, outPerM: 10 },
  { id: "anthropic/claude-haiku-5-5", label: "Claude Haiku 5.5", roles: ["brief", "ocr", "extract", "system2", "chat", "browser", "scorer", "fallback"], inPerM: 0.1, outPerM: 0.5 },
  { id: "gemini/gemini-3.8-flash", label: "Gemini 3.8 Flash", roles: ["browser", "extract", "chat", "scorer", "fallback"], inPerM: 0.75, outPerM: 3.75 },
  { id: "gemini/gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", roles: ["browser", "scorer"], inPerM: 0.1, outPerM: 0.4 },
  { id: "openrouter/moonshotai/kimi-k3.1-pro", label: "Kimi K3.1 Pro (OpenRouter)", roles: ["browser", "system2", "chat"], inPerM: 3, outPerM: 15 },
  { id: "openrouter/google/gemini-3.8-flash", label: "Gemini 3.8 Flash (OpenRouter)", roles: ["brief", "ocr"], inPerM: 0.825, outPerM: 4.125 },
  { id: "openrouter/google/gemini-4-hydrogen", label: "Gemini 4 Hydrogen (OpenRouter)", roles: ["brief", "ocr"], inPerM: 1.5, outPerM: 7.5 },
  { id: "openrouter/google/gemini-4-neon", label: "Gemini 4 Neon (OpenRouter)", roles: ["brief", "ocr"], inPerM: 3, outPerM: 15 },
  { id: "openrouter/openai/gpt-5.6-luna", label: "GPT-5.6 Luna (OpenRouter)", roles: ["brief", "ocr"], inPerM: 0.2, outPerM: 1.2 },
  { id: "openrouter/anthropic/claude-sonnet-5.6", label: "Claude Sonnet 5.6 (OpenRouter)", roles: ["ocr"], inPerM: 2, outPerM: 10 },
  { id: "openrouter/anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5 (OpenRouter)", roles: ["ocr"], inPerM: 0.1, outPerM: 0.5 },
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
    // a portal added to the app since the settings were saved joins the list
    portals: [...(saved.portals ?? []), ...s.portals.filter((d) => !saved.portals?.some((p) => p.portal === d.portal))].map((p) => {
      const base = s.portals.find((d) => d.portal === p.portal);
      return { ...(base ?? s.portals[0]), ...p, minDelayS: Math.max(3, p.minDelayS ?? 3) };
    }),
  };
  return out;
}
