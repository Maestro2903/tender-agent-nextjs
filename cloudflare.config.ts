import { bindings, defineConfig, exports, triggers } from "cf/config";

/**
 * One Worker: the Astro dashboard, the cron schedule check and the TenderAgent Durable Object that runs
 * the LangGraph pipeline. D1 holds tenders, runs, settings and checkpoints; KV (or R2) holds the PDFs and
 * the markdown read from them; Browserbase or Browser Run is the browser for portals that need one.
 */
export default defineConfig({
  worker: {
    name: "tender-agent",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/worker.ts",
    triggers: [triggers.scheduled({ schedule: "*/5 * * * *" })],
    env: {
      DB: bindings.d1({ name: "tender-agent", id: "daa0c3c1-9ae7-47a9-975b-ce9b49452a63" }),
      // Tender PDFs and read results. KV, because R2 is not enabled on the account yet; to use R2 instead,
      // enable it in the dashboard and bind a bucket as FILES (src/agent/files.ts prefers it).
      FILES_KV: bindings.kv({ id: "1f280725aaf2427bb9951318efa8aae2" }),
      BROWSER: bindings.browser({ dev: { remote: false } }), // local Chrome in dev; the agent uses Browserbase by default
      // Workers AI: the built-in model provider, used whenever a third-party key is not set
      AI: bindings.ai(),
      // Model keys (Worker secrets; locally from .dev.vars)
      ANTHROPIC_API_KEY: bindings.secret(),
      GEMINI_API_KEY: bindings.secret(),
      OPENROUTER_API_KEY: bindings.secret(),
      TYPESAFE_API_KEY: bindings.secret(),
      BROWSERBASE_API_KEY: bindings.secret(),
      BROWSERBASE_PROJECT_ID: bindings.secret(),
      // Dashboard sign-in
      DASHBOARD_USER: bindings.secret(),
      DASHBOARD_PASSWORD: bindings.secret(),
      // Optional read-only login to share (a resume, a demo): it can look but not change anything
      DEMO_USER: bindings.secret(),
      DEMO_PASSWORD: bindings.secret(),
      SESSION_SECRET: bindings.secret(),
    },
    exports: {
      TenderAgent: exports.durableObject({ storage: "sqlite" }),
    },
    observability: { enabled: true },
  },
});
