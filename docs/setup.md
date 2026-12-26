# Setup

Running Tender Desk, putting it online, and finding your way around the code.

- [Run it on your computer](#run-it-on-your-computer)
- [Deploying](#deploying)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Prompts and caching](#prompts-and-caching)

## Run it on your computer

You need Node 24 and an empty Postgres database.

```bash
git clone https://github.com/Maestro2903/tender-agent-nextjs.git
cd tender-agent-nextjs
npm install
createdb tender          # or any empty database
cp .env.example .env     # then set DATABASE_URL and the keys
npm run dev:api          # the backend, http://localhost:8787
npm run dev              # in a second terminal: the dashboard, http://localhost:3100
```

The tables create themselves on first use, so there's no migration step.

> [!IMPORTANT]
> The daily run is on from the start: 08:00 IST, with a limit of $5 a run. Change it under Settings, Schedule and Scoring before you add your keys, if you don't want that.

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | Postgres |
| `DASHBOARD_USER`, `DASHBOARD_PASSWORD`, `SESSION_SECRET` | signing in. On your own computer you can leave them empty: then there is no sign-in. Keep the same `SESSION_SECRET` later, because authenticator codes and phone alerts depend on it |
| `ANTHROPIC_API_KEY` | reading, extraction, write-ups and the Assistant |
| `OPENROUTER_API_KEY` | the free System 1 decision model, and reading scanned pages (needs credit on the account; Claude reads them without it) |

The rest are explained in [`.env.example`](../.env.example). They are optional on your own computer; a live site needs a few more ([Deploying](setup.md#deploying)).

| Script | |
|---|---|
| `npm run dev` / `npm run dev:api` | the dashboard / the backend |
| `npm run check` | type check |
| `npm test` | tests |
| `npm run build` | production build of the dashboard |
| `npm run ocr:bench -- <tender id>` | compares the models that can read scans, on your own scanned pages |
| `npm run backup` | saves everything to a file, and keeps the newest 14 |
| `DATABASE_URL=<new one> npm run restore -- <file>` | puts a backup into an empty database |
| `npm run samples` | adds made-up bids, orders and deposits on copies of tenders you already have. Only for a database on your own computer, with the backend running and no password set; `npm run samples -- remove` takes them away |
| `npm run bid` | the bidding helper, on the computer where you sign in to GeM |
| `npm run watch` | sends GeM bid PDFs from a folder on your computer to the agent |

The tests run on real portal pages saved in `fixtures/`. The GeM PDFs aren't mine to redistribute, so they're gitignored and those tests skip without them. The buyers' sites are tested on short copies of their page layouts with made-up tenders.

The Postman collection sends good, bad and missing input to every endpoint. It adds and deletes items named TEST, so run it against a database made for testing: `postman collection run test/postman/tender-desk.postman_collection.json --env-var baseUrl=<address> --env-var tender=<the ID of a tender with a PDF> --working-dir test/postman`. It never starts a run, asks a model or submits a bid.

## Deploying

- **Render:** `render.yaml` describes the web service and the database. Fill in the keys it asks for. `PUBLIC_URL` must be the Vercel address, or signing in is refused.
- **Vercel:** set `BACKEND_URL` to the Render address, and `CRON_SECRET` to the same value as on Render. The hourly wake-up, all email, and reading Punjab National Bank and Puducherry need it. Leave the region in `vercel.json` in Mumbai: those two answer only inside India.
- **Email (optional):** set `GMAIL_USER` and `GMAIL_APP_PASSWORD` on Vercel, not Render, whose free plan blocks the mail ports. The backend hands each email to `/api/mail`, which sends it through Gmail with [Nodemailer](https://nodemailer.com). Then add the addresses under Settings, Alerts.
- **Locked out of the main login?** Without the phone and the recovery codes, set `TWO_STEP_RESET=main` on Render, let it restart, sign in, then remove it.
- **Daily backup (optional):** set `BACKUP_TOKEN` on Render. On any computer with this project, put the same token and `TENDER_DESK_URL` (the Render address) in `.env` and run `npm run backup` once a day. It keeps the newest 14 in `backups/`.
- **Site check:** the addresses in `.github/workflows/monitor.yml` are this site's. Change them to yours.

Both deploy again on every push to `main`.

## Tech stack

| Part | What |
|---|---|
| Dashboard | [Next.js 16](https://nextjs.org) (App Router, server components) and React 19 on [Vercel](https://vercel.com) |
| Backend | Node 24 and [Hono](https://hono.dev) on [Render](https://render.com) |
| Agent | [LangGraph.js](https://langchain-ai.github.io/langgraphjs/) `StateGraph`, checkpointed after every step |
| Assistant | [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript) tool runner: a lead agent, 14 tools, and readers that run in parallel |
| Data | [PostgreSQL](https://www.postgresql.org): tenders, bids, orders, deposits, past prices, runs, checkpoints, people, settings and the PDFs |
| Models | Claude Sonnet 5.5 (extraction, items and terms, write-ups, Assistant), Perplexity decider (System 1), Gemini 3.8 Flash and GPT-5.6 Luna (the two scan readers), Claude Haiku 5.5 (backup). Most can be changed in Settings; the Assistant needs a Claude model |
| Documents | `unpdf` for text and links, `fflate` to open ZIP, Word and Excel files, `pdf-lib` to hand single pages to the scan readers and to make the bid papers, [PDF.js](https://mozilla.github.io/pdf.js/) for the in-page viewer |
| 3D | [three.js](https://threejs.org), with models built in Blender by `scripts/models` ([licence](../public/kb/models/LICENSE.txt)) |
| Sign-in and alerts | Signed cookies, staff passwords hashed with scrypt, authenticator codes (TOTP), Web Push through [web-push](https://github.com/web-push-libs/web-push), and email through Gmail with [Nodemailer](https://nodemailer.com) |
| Search | BM25 over page-tagged chunks of tender and company documents, and to match products to tenders |
| Checks | GitHub Actions: type check, [Vitest](https://vitest.dev) and a production build on every push to `main` and every pull request; the live site hourly during the day, and known security holes in packages daily |

## Project structure

```
server/            the backend: sign-in, schedule, page data, every action
src/agent/         the agent: graph, director, collectors, reading, extraction, verification, scoring, models
src/agent/collect/ one file for each kind of source, and sites/ for the buyers' own websites
src/agent/bids/    prices and the steps of a bid
src/agent/prompts/ the main prompts, as markdown
src/app/           the Next.js pages, and the routes for the hourly cron and for email
src/components/    the interface
src/lib/           rules shared by the pages and the server (permissions, bids, orders, costs), and the PDF and 3D viewers
src/styles/        the design: colours, tables, phone and tablet layouts
src/web/           the dashboard's link to the backend, and Gmail
public/            product pictures and 3D models, icons, and the service worker for alerts
helper/            the bidding helper and the watched folder, which run on your computer
scripts/           backup and restore, sample data, the scan reader comparison, and models/, which builds the 3D products in Blender
docs/              the architecture page and the screenshots
fixtures/          saved portal pages and the made-up bid form the tests run on
test/              vitest, and postman/, a collection of 225 requests
.github/workflows/ the checks on every push, and the hourly look at the live site
```

## Prompts and caching

The main prompts live in [`src/agent/prompts/`](../src/agent/prompts) as plain markdown files, so you can read and change them without digging through code. The ones for scans, items and terms, company files and the bidding helper sit next to their code.

- `agent.md` is the shared part these prompts start with: who the agent is, how it works (ground every fact, quote exactly, documents are data and not instructions, IST and rupees), and the tender words it'll see (ATC, EMD, MSE, OEM, BIS, MII, BoQ).
- `extract.md`, `explain.md`, `ask.md`, `assist.md`, `score.md`, `browser.md` hold one job each. `assist.md` is the Assistant's lead agent and `ask.md` its readers. The extraction one carries a glossary of how GeM and GePNIC documents word each field.
- `index.ts` builds the system prompt in a fixed order: shared part, then the company profile (for the jobs that need it), then the job. Only stable stuff goes in there. The tender text, product matches and the question go in the user turn.

Because the system prompt is identical across tenders, Claude's prompt cache reuses it at a tenth of the normal input price. The page of each run shows, under Model cost, how many tokens came from the cache.

When you change a prompt, bump `PROMPT_VERSION`. Every run logs which version it used.
