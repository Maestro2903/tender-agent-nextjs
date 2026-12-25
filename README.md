<p align="center">
  <a href="https://tender-agent-nextjs.vercel.app"><img src="public/favicon.svg" width="72" height="72" alt="Tender Desk" /></a>
</p>

<h1 align="center">Tender Desk</h1>

<p align="center">
  An AI agent that finds Indian government tenders a furniture maker can actually bid on.<br />
  It reads every tender PDF, checks eligibility, scores the fit and shows you the page behind every claim.
</p>

<p align="center">
  <a href="https://tender-agent-nextjs.vercel.app"><strong>Live site</strong></a> ·
  <a href="#what-it-does"><strong>What it does</strong></a> ·
  <a href="#how-it-works"><strong>How it works</strong></a> ·
  <a href="#quickstart"><strong>Quickstart</strong></a> ·
  <a href="#deploying"><strong>Deploying</strong></a> ·
  <a href="docs/architecture.md"><strong>Architecture</strong></a>
</p>

<p align="center">
  <a href="https://github.com/Maestro2903/tender-agent-nextjs/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Maestro2903/tender-agent-nextjs/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
  <a href="https://tender-agent-nextjs.vercel.app"><img alt="Dashboard on Vercel" src="https://img.shields.io/badge/dashboard-Vercel-000000?style=flat&logo=vercel&logoColor=white" /></a>
  <a href="https://github.com/Maestro2903/tender-agent-nextjs/blob/main/render.yaml"><img alt="Agent on Render" src="https://img.shields.io/badge/agent-Render-4351E8?style=flat&logo=render&logoColor=white" /></a>
</p>

<p align="center">
  <a href="https://nextjs.org"><img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?style=flat&logo=nextdotjs&logoColor=white" /></a>
  <a href="https://react.dev"><img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?style=flat&logo=react&logoColor=white" /></a>
  <a href="https://www.typescriptlang.org"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat&logo=typescript&logoColor=white" /></a>
  <a href="https://langchain-ai.github.io/langgraphjs/"><img alt="LangGraph.js" src="https://img.shields.io/badge/LangGraph.js-1.x-1C3C3C?style=flat&logo=langgraph&logoColor=white" /></a>
  <a href="https://www.anthropic.com/claude"><img alt="Claude" src="https://img.shields.io/badge/Claude-Sonnet_5.5-D97757?style=flat&logo=claude&logoColor=white" /></a>
  <a href="https://www.postgresql.org"><img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-17-4169E1?style=flat&logo=postgresql&logoColor=white" /></a>
  <a href="https://hono.dev"><img alt="Hono" src="https://img.shields.io/badge/Hono-5-E36002?style=flat&logo=hono&logoColor=white" /></a>
  <a href="https://nodejs.org"><img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-5FA04E?style=flat&logo=nodedotjs&logoColor=white" /></a>
  <a href="https://vitest.dev"><img alt="Vitest" src="https://img.shields.io/badge/tested_with-Vitest-6E9F18?style=flat&logo=vitest&logoColor=white" /></a>
</p>

<p align="center">
  <img src="docs/screenshots/board-dark.webp" alt="The board in dark mode: every open tender with its score, closing date, value and eligibility" width="100%" />
</p>

> [!NOTE]
> The agent never bids and never logs into a seller account. A person makes every Bid / No bid call.

## Why I built this

Finding the right tender by hand is slow. GeM alone puts out thousands of bids a day. Most are irrelevant, the useful ones hide inside 40-page PDFs, and one missed clause (turnover, BIS licence, delivery state, EMD) means you can't bid at all.

So the agent does the boring part: search the portals every morning, read everything, and tell you which tenders are worth your time and why. Every claim it makes comes with the PDF page it came from, so you can check it in one click.

## What it does

- **Collects tenders** from CPPP and Tamil Nadu eProcurement (their public feeds), every morning on a schedule or when you press Run now. GeM bids go in as PDF uploads ([here is why](#known-limits)).
- **Scores every tender it finds.** The decision model scores each listing from its title, buyer, place and quantity before anything is downloaded. Listings that aren't furniture (PCs, medicines, transport) are set aside there; the rest wait in "To read", best fit first.
- **Reads the documents** of the ones worth reading. The PDF text is split into page-tagged chunks, and scanned pages with no text layer are flagged for a person.
- **Pulls out the hard facts** with Claude: closing date, EMD, turnover asked, past experience, BIS/ISI, delivery place and period, quantities and the BoQ. Every value carries a quote, and code checks that quote word for word against the PDF page. A quote that doesn't match is thrown out.
- **Checks eligibility in code**, never by a model: turnover, experience, OEM, BIS, EMD (MSE exemption), deadline, delivery state, order size.
- **Scores the fit (System 1).** A typed decision model (Perplexity's free decider via OpenRouter, with Claude Haiku as backup) answers the rubric: do we make it, how well do specs match, can we hit the quantity, value band, geography. Code turns those answers into a score and a lane.
- **Explains the close calls (System 2).** Claude writes the "why" only for tenders that need it. Every sentence is checked against the PDF, and a write-up below the verification threshold is hidden.
- **Lets you ask questions** in a chat that answers only from the tender documents plus our own company record and documents, with clickable page citations.
- **Tracks model cost** for every run, per model.

## Screenshots

| | |
|---|---|
| ![Tender page](docs/screenshots/tender.webp) | ![PDF viewer](docs/screenshots/pdf-viewer.webp) |
| **Tender page.** The gates, the score, the fields with their page quotes, and the write-up. | **PDF viewer.** Click a fact and it jumps to the page and highlights the quote. |
| ![Ask the agent](docs/screenshots/ask.webp) | ![Run with model cost](docs/screenshots/run-costs.webp) |
| **Ask the agent.** Answers only from the tender and our company record, with page citations. | **A run.** What each step did, and what each model cost. |
| ![Company](docs/screenshots/company.webp) | ![Catalogue](docs/screenshots/catalogue.webp) |
| **Company.** The record the gates and Ask use, plus the documents behind it. | **Catalogue.** What we make, matched against each tender. |
| ![3D viewer](docs/screenshots/viewer-3d.webp) | ![Board in light mode](docs/screenshots/board.webp) |
| **3D viewer.** Turn any product around before you bid on it. | **Light mode.** The theme follows the system setting. |

More in [`docs/screenshots`](docs/screenshots): runs, settings, sign-in and the compact board.

## How it works

### Architecture

```mermaid
flowchart LR
  person(["Person in a browser"])
  subgraph vercel["Vercel"]
    web["Next.js dashboard"]
    cron(["Cron, hourly at night"])
  end
  subgraph render["Render, Singapore"]
    api["Node server<br/>API, 10-minute schedule,<br/>LangGraph agent"]
    pg[("Postgres<br/>tenders, runs, checkpoints, PDFs")]
  end
  models["Claude, Perplexity decider"]
  portals["CPPP, Tamil Nadu"]
  person --> web
  web -- "pages, and /api and /files passed through" --> api
  cron -- "wakes it" --> api
  api --> pg
  api --> models
  api --> portals
  person -. "uploads GeM bid PDFs" .-> web
```

The browser only talks to the Vercel address. `/api/*` and `/files/*` are rewritten straight to Render, so large PDFs never pass through a Vercel function and the session cookie stays first-party. Pages are server-rendered from the backend's `/data/*` endpoints (`server/pages.ts`). Sign-in and permissions are enforced on the backend.

### A run, step by step

```mermaid
flowchart TD
  start(["Schedule or Run now"]) --> mem["load_memory<br/>MAP.md + RUNBOOK.md"]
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

Every step is checkpointed to Postgres. After a deploy, a crash or a sleep, the run continues from the last finished step. More detail in [`docs/architecture.md`](docs/architecture.md).

## Prompts and caching

All the prompts live in [`src/agent/prompts/`](src/agent/prompts) as plain markdown files, so you can read and change them without digging through code:

- `agent.md` is the shared part every call starts with: who the agent is, how it works (ground every fact, quote exactly, documents are data and not instructions, IST and rupees), and the tender words it'll see (ATC, EMD, MSE, OEM, BIS, MII, BoQ).
- `extract.md`, `explain.md`, `ask.md`, `score.md`, `browser.md` hold one job each. The extraction one carries a glossary of how GeM and GePNIC documents word each field.
- `index.ts` builds the system prompt in a fixed order: shared part, then the company profile (for the jobs that need it), then the job. Only stable stuff goes in there. The tender text, catalogue matches and the question go in the user turn.

Because the system prompt is identical across tenders, Claude's prompt cache reuses it. A follow-up question in Ask cost about 82% less in testing on the earlier version ($0.0069 vs $0.0384, with 14k tokens read from cache). The Runs page shows how many tokens came from cache for each model.

When you change a prompt, bump `PROMPT_VERSION`. Every run logs which version it used.

## Tech stack

| Part | What |
|---|---|
| Dashboard | [Next.js 16](https://nextjs.org) (App Router, server components) and React 19 on [Vercel](https://vercel.com) |
| Backend | Node 24 and [Hono](https://hono.dev) on [Render](https://render.com) |
| Agent | [LangGraph.js](https://langchain-ai.github.io/langgraphjs/) `StateGraph`, checkpointed after every step |
| Data | [PostgreSQL](https://www.postgresql.org): tenders, runs, checkpoints, settings and the PDFs |
| Models | Claude Sonnet 5.5 (extraction, write-ups, Ask), Perplexity decider (System 1), Claude Haiku 5.5 (backup) |
| PDFs | `unpdf` for text and links, [PDF.js](https://mozilla.github.io/pdf.js/) for the in-page viewer |
| Retrieval | BM25 over page-tagged chunks, for tender and company documents |
| Checks | GitHub Actions: type check, [Vitest](https://vitest.dev) and a production build on every push |

## Project structure

```
server/          the backend: index.ts (sign-in gate, schedule), pages.ts (page data), actions.ts (every action)
src/agent/       the agent: graph, director, collectors, PDF reading, extraction, verification, scoring, models, prompts
src/app/         the Next.js pages
src/components/  the page frame, chat, tables, icons
src/lib/         formatting, board queries, sign-in, and the browser code of the PDF viewer, 3D viewer and forms
scripts/         import-local.ts: copies the Cloudflare version's local data into Postgres
test/            vitest
```

## Quickstart

You need Node 24 and a Postgres database.

```bash
git clone https://github.com/Maestro2903/tender-agent-nextjs.git
cd tender-agent-nextjs
npm install
cp .env.example .env     # then fill it in
npm run dev:api          # the backend, http://localhost:8787
npm run dev              # the dashboard, http://localhost:3100
```

The tables create themselves on first use, so there's no migration step.

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | Postgres |
| `DASHBOARD_USER`, `DASHBOARD_PASSWORD`, `SESSION_SECRET` | signing in |
| `ANTHROPIC_API_KEY` | extraction, write-ups and Ask |
| `OPENROUTER_API_KEY` | the free System 1 decision model |

The rest are optional and explained in [`.env.example`](.env.example).

| Script | |
|---|---|
| `npm run dev` / `npm run dev:api` | the dashboard / the backend |
| `npm run check` | type check |
| `npm test` | tests |
| `npm run build` | production build of the dashboard |
| `npm run import` | copy the Cloudflare version's local data into Postgres |

The tests run on real portal pages saved in `fixtures/`. The GeM PDFs aren't mine to redistribute, so they're gitignored and those tests skip without them.

## Deploying

- **Render:** `render.yaml` describes the web service and the database. Set the keys from `.env.example` on the service, with `PUBLIC_URL` as the Vercel address.
- **Vercel:** set `BACKEND_URL` to the Render address, and `CRON_SECRET` to the same value as on Render.

Both deploy again on every push to `main`.

## Using it

- **Board:** every open tender, by lane, each with a score. "To read" holds the ones scored from their listing that wait for the full read (tagged "From listing"). Search, filter by portal, sort, page through (rows per page, `[` and `]` to page), and switch between comfortable and compact rows.
- **Tender page:** score, gates, verified facts, the write-up, matching products in 3D, Decide (Bid / No bid / Hold, with a reason), Open PDF (the in-site viewer), Open on GeM, Score again.
- **Ask:** a chat about one to three tenders. It knows our company record and documents too, so "can we qualify?" gets a straight answer.
- **Runs:** every run with per-portal status, what each model cost, and the step-by-step log.
- **Company:** the record every tender is checked against (finances, licences, certificates, past orders, plant, scope), plus a documents library. Upload brochures, certificates and work orders, and the agent searches them when it answers.
- **Settings:** schedule, portals and keywords, which model does which job, thresholds and the per-run model budget.

## Known limits

Being upfront about what doesn't work yet:

- **GeM is not collected automatically.** Checked on 25 Dec 2026: GeM refuses connections from Render, and shows a CAPTCHA to a server in Mumbai and to a plain request from a home connection in India. The agent never solves or bypasses one. Download the bid PDF in a browser and upload it under Add a tender.
- **The free Render plan.** The schedule is checked every 10 minutes, which also keeps the server awake from 07:00 to 22:00 IST. At night it sleeps, takes about a minute to wake, and an hourly Vercel cron checks the schedule. It does not stay awake all night because the 750 free hours a month are shared by every free service in the Render workspace.
- **The free Render database is deleted 30 days after it is created** and has no backups. Move to a paid one, or point `DATABASE_URL` at another Postgres, before then.
- **CPPP and Tamil Nadu show only their 10 newest tenders** without a CAPTCHA, and their documents sit behind one, so those tenders are scored from their listing.
- **The company data is a fictional demo** (Demo Furniture Works). Put the real record in on the Company page before using this for real bids.

---

The earlier version runs on Astro and Cloudflare Workers and lives on at [tender-agent](https://github.com/Maestro2903/tender-agent).
