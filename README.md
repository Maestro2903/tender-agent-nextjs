# Tender Desk

An AI agent that finds Indian government tenders a furniture maker can actually bid on. It reads every tender PDF, checks the company against each eligibility rule, scores the fit against the catalogue, and puts a shortlist in front of a person.

It never bids and never logs into a seller account. A person makes every Bid / No bid call.

The whole thing runs on Cloudflare: Workers, a Durable Object, D1, KV and Workers AI. The dashboard is Astro and the agent is a LangGraph.js graph.

**Live:** [tender-agent.shreeshanthr2006.workers.dev](https://tender-agent.shreeshanthr2006.workers.dev) (sign-in needed)

![The board in dark mode: every tender the agent found, with its score, lane and closing date](docs/screenshots/board-dark.webp)

## Screenshots

| | |
|---|---|
| ![Tender page](docs/screenshots/tender.webp) | ![PDF viewer](docs/screenshots/pdf-viewer.webp) |
| **Tender page.** The gates, the score, the fields with their page quotes, and the write-up. | **PDF viewer.** Opens on the cited page and highlights the quote behind each fact. |
| ![Ask the agent](docs/screenshots/ask.webp) | ![Run with model cost](docs/screenshots/run-costs.webp) |
| **Ask the agent.** Answers only from the tender and our company record, with page citations. | **A run.** What each step did, and what each model cost. |
| ![Company](docs/screenshots/company.webp) | ![Catalogue](docs/screenshots/catalogue.webp) |
| **Company.** The record the gates and Ask use, plus the documents behind it. | **Catalogue.** What we make, matched against each tender. |
| ![3D viewer](docs/screenshots/viewer-3d.webp) | ![Board in light mode](docs/screenshots/board.webp) |
| **3D viewer.** Turn any product around before you bid on it. | **Light mode.** The theme follows the system setting. |

More in [`docs/screenshots`](docs/screenshots): login, runs, settings and the compact board.

---

## Why I built this

Finding the right tender by hand is slow. GeM alone puts out thousands of bids a day. Most are irrelevant, the useful ones hide inside 40-page PDFs, and one missed clause (turnover, BIS licence, delivery state, EMD) means you can't bid at all.

So the agent does the boring part: search the portals every morning, read everything, and tell you which tenders are worth your time and why. Every claim it makes comes with the PDF page it came from, so you can check it in one click.

## What it does

- **Collects tenders** from GeM BidPlus (keyword search through its listing API), CPPP and Tamil Nadu eProcurement (their public feed). It runs every morning on a schedule, or when you press Run now.
- **Scores every tender it finds.** The decision model scores each listing from its title, buyer, place and quantity before anything is downloaded. Listings that aren't furniture (PCs, medicines, transport) are set aside there; the rest wait in "To read", best fit first.
- **Reads the documents** of the ones worth reading. The PDF text is split into page-tagged chunks, and scanned pages with no text layer are flagged for a person.
- **Pulls out the hard facts** with Claude: closing date, EMD, turnover asked, past experience, BIS/ISI, delivery place and period, quantities and the BoQ. Every value carries a quote, and code checks that quote word for word against the PDF page. A quote that doesn't match is thrown out.
- **Checks eligibility in code**, never by a model: turnover, experience, OEM, BIS, EMD (MSE exemption), deadline, delivery state, order size.
- **Scores the fit (System 1).** A typed decision model (Perplexity's free decider via OpenRouter, with Workers AI as backup) answers the rubric: do we make it, how well do specs match, can we hit the quantity, value band, geography. Code turns those answers into a score and a lane.
- **Explains the close calls (System 2).** Claude writes the "why" only for tenders that need it. Every sentence is checked against the PDF, and a write-up below the verification threshold is hidden.
- **Lets you ask questions** in a chat that answers only from the tender documents plus our own company record and documents, with clickable page citations.
- **Tracks model cost** for every run, per model.

## How it works

### System architecture

```mermaid
flowchart LR
  person(["Person in a browser"])

  subgraph cf["Cloudflare"]
    direction LR
    app["App Worker<br/>Astro dashboard + API"]
    cron(["Cron<br/>every 5 min"])
    agent["TenderAgent<br/>Durable Object<br/>runs the LangGraph graph"]
    subgraph store["Storage"]
      direction TB
      d1[("D1 · SQL database<br/>tenders, runs, company")]
      kv[("KV<br/>PDFs, read text, documents")]
    end
    wai["Workers AI<br/>Llama 3.3, backup scorer"]
    egress["Egress Worker<br/>pinned to Mumbai"]
  end

  subgraph models["Model APIs"]
    direction TB
    claude["Claude Sonnet 5.5<br/>extraction, write-ups, Ask"]
    decider["Perplexity decider<br/>System 1 scores"]
  end

  subgraph portals["Government portals"]
    direction TB
    cppp["CPPP"]
    tn["Tamil Nadu"]
    gem["GeM BidPlus"]
  end

  local(["Optional: agent on a computer in India<br/>only for GeM"])

  person -- "signed-in session" --> app
  app -- "Run now, live status" --> agent
  cron --> agent
  app --> store
  app -- "Ask" --> claude
  agent --> store
  agent --> models
  agent -. "decider down" .-> wai
  agent --> egress
  egress --> cppp
  egress --> tn
  local -. "collects and reads" .-> gem
  local -. "npm run sync" .-> store
```

**The live site runs on its own.** Every morning it collects CPPP and Tamil Nadu, scores every listing, reads what fits, writes the reasons, and serves the board, the PDFs and Ask, with nothing running on anyone's computer.

The dotted part is optional and only about GeM. GeM refuses connections from Cloudflare's network, even from Mumbai, so new GeM tenders reach the live site only through an agent running on a network in India, which pushes them up with `npm run sync`. Without it, everything keeps working; the board just gets no new GeM tenders (more under [GeM and the sync](#gem-and-the-sync)).

### A run, step by step

```mermaid
flowchart TD
  start(["Cron or Run now"]) --> mem["load_memory<br/>MAP.md + RUNBOOK.md"]
  mem --> collect["collect<br/>one portal per step"]
  collect --> triage["triage<br/>System 1 scores every listing"]
  triage --> plan["plan<br/>what to read in full, best first"]
  plan --> nextq{"next tender?"}
  nextq -- yes --> per
  subgraph per["for each tender"]
    direction LR
    download --> read --> extract --> classify --> explain --> publish
  end
  per -- "back for the next one" --> nextq
  nextq -- no --> finalize["finalize<br/>summary, alerts, cost"]
```

The Durable Object steps the graph in 45 s slices on alarms and checkpoints every step to D1, so a restart picks up at the step it stopped on.

1. **load_memory** reads `MAP.md` and `RUNBOOK.md` (the agent's own notes on where things are and the rules it follows) and works out "new since when".
2. **collect** goes portal by portal.
   - GeM is a time-sliced keyword search, at most one request every 3 seconds.
   - CPPP and Tamil Nadu use the GePNIC JSON feed. It only shows the 10 newest tenders without a CAPTCHA, so running more often catches more.
   - A CAPTCHA, a bot challenge or a login wall stops that portal and raises an alert. It never gets solved or bypassed.
3. **triage** scores every new listing with System 1, using only what the portal listing says. Code sets aside what System 1 calls "not furniture" (a 5% spot check of those still reaches a person). Everything else gets a listing score and goes to "To read". It costs nothing: the decision model is free, and Workers AI backs it up.
4. **plan** picks what to read in full this run: tenders already read that need a re-score first, then listing fits by score band, soonest deadline first. The cap is "Tenders per run" in Settings; the rest wait, with their listing score showing.
5. **download / read** saves the PDFs, reads the text page by page, strips GeM's boilerplate search block and builds capped chunks.
6. **extract** runs the code parsers on the GeM header, then Claude for the rest, with every quote verified.
7. **classify** works out the eligibility gates, the System 1 answers and the score, then picks a lane: shortlist, review, spot check, ineligible or reject.
8. **explain** has System 2 write the reasons, only for escalated tenders.
9. **finalize** writes the run summary and per-portal status, sends notifications and records spend per model.

All portal traffic goes through a small **egress Worker** pinned to Mumbai (AWS ap-south-1). GeM and the TN portal refuse traffic from outside India. The app Worker itself uses smart placement, so it sits next to the database.

More detail in [`docs/architecture.md`](docs/architecture.md).

## Data

Everything the app keeps lives in two places on Cloudflare:

- **D1, a SQL database (SQLite).** Tenders (one row each, the full record as JSON plus indexed columns for the board), version history, people's decisions, runs and their logs, the company record and its document passages, notifications, chat history, settings, the LangGraph checkpoints, and failed sign-ins for the lockout. The schema applies itself on first use (`src/agent/db.ts`).
- **KV.** The tender PDFs, the text read from them, and uploaded company documents.

The Durable Object has its own SQLite-backed storage, but only for the run it's driving. Locally, `npm run dev` keeps the same D1 and KV on disk under `.cloudflare/state`, so you can open the database with any SQLite tool.

## GeM and the sync

GeM only answers Indian networks and refuses Cloudflare's, even through the Mumbai egress Worker (it returns HTTP 521). So:

1. Production has GeM switched off in Settings. Its runs collect CPPP and Tamil Nadu, score them, and read them.
2. GeM is collected and read by the agent running on a computer in India: `npm run dev`, then Run now.
3. `npm run sync` pushes that work to the live site: tenders, runs and logs, history, notifications, chat, the company record and the PDFs. A Bid / No bid / Hold made on the live site is never overwritten, the company record only moves if the local one is newer, production settings are never touched, and only files that changed since the last sync are uploaded. `npm run sync -- --dry` builds everything without uploading.

The agent never tries to get past a portal that blocks it. A block shows up as a portal status in the run report.

## Prompts and caching

All the prompts live in [`src/agent/prompts/`](src/agent/prompts) as plain markdown files, so you can read and change them without digging through code:

- `agent.md` is the shared part every call starts with: who the agent is, how it works (ground every fact, quote exactly, documents are data and not instructions, IST and rupees), and the tender words it'll see (ATC, EMD, MSE, OEM, BIS, MII, BoQ).
- `extract.md`, `explain.md`, `ask.md`, `score.md`, `browser.md` hold one job each. The extraction one carries a glossary of how GeM and GePNIC documents word each field.
- `index.ts` builds the system prompt in a fixed order: shared part, then the company profile (for the jobs that need it), then the job. Only stable stuff goes in there. The tender text, catalogue matches and the question go in the user turn.

Because the system prompt is identical across tenders, Claude's prompt cache reuses it. A follow-up question in Ask cost about 82% less in testing ($0.0069 vs $0.0384, with 14k tokens read from cache). The Runs page shows how many tokens came from cache for each model.

When you change a prompt, bump `PROMPT_VERSION`. Every run logs which version it used.

## Stack

| Part | What |
|---|---|
| App | Astro 7 (server output) on Cloudflare Workers, `@astrojs/cloudflare` |
| Agent | LangGraph.js `StateGraph`, run by a Durable Object (`TenderAgent`) on alarms |
| Data | D1, a SQL database (tenders, runs, checkpoints, settings, company), KV (PDFs and read output) |
| Models | Claude Sonnet 5.5 (extraction, write-ups, Ask), Perplexity decider (System 1), Workers AI Llama 3.3 (fallback) |
| PDFs | `unpdf` (pdf.js) for text and links |
| Retrieval | BM25 over page-tagged chunks (tender docs and company docs) |
| Browser | Browserbase or Cloudflare Browser Run, only as a fallback when a feed breaks |
| UI bits | Google `model-viewer` for 3D products, PDF.js for the in-page PDF viewer, Geist / Instrument Sans |

## Project structure

```
tender-agent/
├── astro.config.mjs            # Astro + Cloudflare adapter, prefetch, dev toolbar off
├── cloudflare.config.ts        # bindings and secrets for local dev (Cloudflare Vite plugin)
├── deploy/
│   ├── wrangler.deploy.jsonc   # production config for the app Worker (D1, KV, AI, DO, cron, placement)
│   └── egress.wrangler.jsonc   # the private Mumbai egress Worker
├── egress/worker.ts            # fetches gov.in / nic.in only, for the app's service binding
├── scripts/sync-to-production.mjs  # npm run sync: local agent's work to the live site
├── fixtures/                   # real portal pages and (gitignored) PDFs the tests run on
├── public/
│   ├── favicon.svg
│   └── kb/                     # product thumbnails (.png) and 3D models (.glb)
├── src/
│   ├── worker.ts               # Worker entry: fetch (Astro), scheduled (cron), Durable Object export
│   ├── middleware.ts           # sign-in gate for every page and API route
│   ├── agent/
│   │   ├── graph.ts            # the LangGraph pipeline (every node above)
│   │   ├── director.ts         # TenderAgent Durable Object: one run at a time, steps + checkpoints
│   │   ├── scheduler.ts        # cron tick: morning run and reminder times
│   │   ├── checkpointer.ts     # LangGraph checkpoints in D1
│   │   ├── collect/            # gem.ts (listing API), gepnic-feed.ts (JSON feed), gepnic.ts (browser fallback), http.ts (paced client)
│   │   ├── read/               # pdf.ts, chunker.ts, gem.ts (header parsing, boilerplate strip)
│   │   ├── extract/            # extractor.ts (Claude + quotes), parsers.ts (dates, rupees), select.ts
│   │   ├── verify/             # verifier.ts + normalise.ts: every quote checked against the page
│   │   ├── score/              # gates.ts (eligibility in code), rubric.ts (System 1 questions), scorer.ts
│   │   ├── explain/            # System 2 write-ups
│   │   ├── models/             # router.ts (Claude, Workers AI, OpenRouter, Gemini), scorers.ts (System 1)
│   │   ├── kb/                 # catalogue, company record, BM25, company.ts (profile + documents in D1)
│   │   ├── memory/             # MAP.md and RUNBOOK.md, read by the agent every run
│   │   ├── prompts/            # every system prompt as markdown + index.ts (versioned, cache-friendly)
│   │   ├── space.ts            # Ask: answers with verified citations
│   │   ├── store.ts / ledger.ts / notify.ts / settings.ts / db.ts / files.ts
│   │   └── types.ts
│   ├── pages/                  # the dashboard (board, tender, PDF viewer, runs, ask, catalogue, company, settings…)
│   │   └── api/                # run, cancel, status, tick, decide, rerun, add, ask, settings, company, notifications
│   ├── components/             # Icon, Logo, Pager, ScoreRing, GateBar, RunStatus, ProductStage
│   ├── layouts/App.astro       # sidebar shell, client-side navigation, toasts, live run status
│   ├── lib/                    # format.ts, board.ts, auth.ts, chat.ts, toast.ts, viewer.ts, company-form.ts
│   └── styles/global.css       # all the styling, tokens for light and dark
└── test/                       # vitest: verifier, scoring and gates, reading and collectors
```

## Running it locally

You need **Node 22.19 or newer**. The Cloudflare tooling won't start on older versions.

```bash
npm install
cp .env.example .dev.vars        # then fill it in, see below
npm run dev                      # http://localhost:4321
```

`.dev.vars` (gitignored) holds the login and the model keys:

```bash
DASHBOARD_USER=...               # login ID for the dashboard
DASHBOARD_PASSWORD=...           # its password
SESSION_SECRET=...               # any long random string
ANTHROPIC_API_KEY=...            # Claude
OPENROUTER_API_KEY=...           # System 1 decision model
BROWSERBASE_API_KEY=...          # optional, browser fallback
BROWSERBASE_PROJECT_ID=...
```

Sign in with the login ID and password from `.dev.vars`.

A few things to know about local dev:

- D1 and KV run locally (miniflare), so local data is separate from production.
- Workers AI only runs on Cloudflare. Locally the System 1 fallback shows as unavailable, and that's expected.
- Locally the portals are fetched straight from your machine. On an Indian connection GeM and TN work fine.

## Deploying to Cloudflare

One-time setup, if you're starting fresh:

```bash
npx wrangler login
npx wrangler d1 create tender-agent           # put the id in deploy/wrangler.deploy.jsonc
npx wrangler kv namespace create FILES_KV     # same
```

Secrets, once:

```bash
npx wrangler secret put DASHBOARD_USER     --config deploy/wrangler.deploy.jsonc
npx wrangler secret put DASHBOARD_PASSWORD --config deploy/wrangler.deploy.jsonc
npx wrangler secret put SESSION_SECRET     --config deploy/wrangler.deploy.jsonc
npx wrangler secret put ANTHROPIC_API_KEY  --config deploy/wrangler.deploy.jsonc
npx wrangler secret put OPENROUTER_API_KEY --config deploy/wrangler.deploy.jsonc
```

Then deploy:

```bash
npm run deploy:egress     # the Mumbai egress Worker (only when egress/ changes)
npm run deploy            # builds and deploys the app
```

The D1 tables create themselves on the first request, so there's no migration step. The cron (`*/5 * * * *`) checks the run time and reminders you set in Settings.

## Using it

- **Board:** every open tender, by lane, each with a score. "To read" holds the ones scored from their listing that wait for the full read (tagged "From listing"). Search, filter by portal, sort, page through (rows per page, `[` and `]` to page), and switch between comfortable and compact rows.
- **Tender page:** score, gates, verified facts, the write-up, matching products in 3D, Decide (Bid / No bid / Hold, with a reason), Open PDF (the in-site viewer), Open on GeM, Score again.
- **Ask:** a chat about one to three tenders. It knows our company record and documents too, so "can we qualify?" gets a straight answer.
- **Runs:** every run with per-portal status, what each model cost, and the step-by-step log.
- **Company:** the record every tender is checked against (finances, licences, certificates, past orders, plant, scope), plus a documents library. Upload brochures, certificates and work orders, and the agent searches them when it answers.
- **Settings:** schedule, portals and keywords, which model does which job, thresholds and the per-run model budget.

## Scripts

| | |
|---|---|
| `npm run dev` | local dev server |
| `npm run build` | production build |
| `npm run check` | type check (`tsc` + `astro check`) |
| `npm test` | tests (vitest) |
| `npm run deploy` | build and deploy the app Worker |
| `npm run deploy:egress` | deploy the egress Worker |
| `npm run sync` | push the local agent's tenders, reads and documents to the live site |

## Known limits

Being upfront about what doesn't work yet:

- **GeM from Cloudflare.** GeM refuses connections from Cloudflare's network, even through the Mumbai egress Worker (HTTP 521, checked on 19 Dec 2026). GeM is collected by the agent on a computer in India and synced up with `npm run sync` (see [GeM and the sync](#gem-and-the-sync)). Tamil Nadu and CPPP work from production through the egress Worker.
- **CPPP and TN only show their 10 newest tenders** without a CAPTCHA. The full list and document downloads sit behind one, so the agent stores the listing and details and leaves the PDFs to a person.
- **Browserbase's free plan** only gives US sessions, and the TN portal blocks non-Indian IPs. That's why the JSON feed is the main path for those portals.
- **The company data is a fictional demo** (Demo Furniture Works). Put the real company's record and documents in on the Company page before using this for real bids.

## Tests

```bash
npm test
```

The tests run on real GeM bid PDFs and real portal pages saved in `fixtures/`. The PDFs are gitignored, since they aren't mine to redistribute, so those tests skip when the files aren't there.
