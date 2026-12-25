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
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/board-dark.webp" />
    <img src="docs/screenshots/board.webp" alt="Tenders: every open tender with its score, closing date, value and eligibility" width="100%" />
  </picture>
</p>

> [!NOTE]
> A person makes every Bid / No bid call and approves the exact amount. The agent never sees the GeM password.

## Why I built this

Finding the right tender by hand is slow. GeM alone puts out thousands of bids a day. Most are irrelevant, the useful ones hide inside 40-page PDFs, and one missed clause (turnover, BIS licence, delivery state, EMD) means you can't bid at all.

So the agent does the boring part: search the portals every morning, read everything, and tell you which tenders are worth your time and why. Every claim it makes comes with the PDF page it came from, so you can check it in one click.

## What it does

- **Collects tenders** from CPPP and Tamil Nadu eProcurement (their public feeds), every morning on a schedule or when you press Run now. GeM bids go in as PDF uploads ([here is why](#known-limits)).
- **Scores every tender it finds.** The decision model scores each listing from its title, buyer, place and quantity before anything is downloaded. Listings that aren't furniture (PCs, medicines, transport) are set aside there; the rest wait in "To read", best fit first.
- **Reads the documents** of the ones worth reading. The PDF text is split into page-tagged chunks, and scanned pages are read by a model, then read again by a second one that has not seen the first text.
- **Pulls out the hard facts** with Claude: closing date, EMD, turnover asked, past experience, BIS/ISI, delivery place and period, quantities and the BoQ. Every value carries a quote, and code checks that quote word for word against the PDF page. A quote that doesn't match is thrown out.
- **Checks eligibility in code**, never by a model: turnover, experience, OEM, BIS, EMD (MSE exemption), deadline, delivery state, order size.
- **Scores the fit (System 1).** A typed decision model (Perplexity's free decider via OpenRouter, with Claude Haiku as backup) answers the rubric: do we make it, how well do specs match, can we hit the quantity, value band, geography. Code turns those answers into a score and a lane.
- **Explains the close calls (System 2).** Claude writes the "why" only for tenders that need it. Every sentence is checked against the PDF, and a write-up below the verification threshold is hidden.
- **Lays out what the buyer wants built.** Every item with its quantity, sizes, materials and the buyer's own drawing, next to the closest product you make in 3D, and every term of the agreement by topic. Each line links to its page; what could not be confirmed is marked "Check". On GeM bids the quantities are added up in code and compared with the total the bid prints.
- **Shows every product in 3D.** 32 models at their real size, in a viewport that works like Blender's: an axis ball, wireframe, solid and material looks, flat views, and the sizes drawn on the model.
- **Works on a phone.** Tables become cards, the main pages sit in a bar at the bottom, and a tablet gets the sidebar as icons.
- **Keeps an inbox.** Prices to approve, tenders closing within a week and licences to renew, with search, snooze and bulk decisions. News from the agent is separate, under Notifications.
- **Submits GeM bids you approve.** Mark a tender Bid, choose whether the agent or you submit it, then pick a price worked out from your products or type your own. The agent submits that exact amount and nothing else ([how](#bidding)).
- **Answers questions** about one tender, or across all of them. It looks things up with tools (search tenders, read one, search its PDFs, your products, your documents, price options, bids) and cites the page. The tools only read; none of them can decide, approve or submit.
- **Tracks model cost** for every run, per model.

## Screenshots

| | |
|---|---|
| ![Design](docs/screenshots/design.webp) | ![Tender page](docs/screenshots/tender.webp) |
| **Design.** The buyer's own drawing beside the closest product you make, sizes compared, every detail linked to its page. | **Tender page.** The score, the eligibility checks and the reasons, each with its source. |
| ![Terms](docs/screenshots/terms.webp) | ![PDF viewer](docs/screenshots/pdf-viewer.webp) |
| **Terms.** What the agreement demands, by topic. | **PDF viewer.** Click a fact and it jumps to the page and highlights the quote. |
| ![Inbox](docs/screenshots/inbox.webp) | ![Assistant](docs/screenshots/ask.webp) |
| **Inbox.** What waits for you, soonest first. | **Assistant.** Answers from the tenders and your own record, with page citations. |
| ![Products](docs/screenshots/products.webp) | ![3D viewer](docs/screenshots/viewer-3d.webp) |
| **Products.** What you make, and how many open tenders ask for it. | **3D view.** Works like Blender's viewport: axis ball, wireframe, flat views, and the sizes drawn on the model. |
| ![Activity](docs/screenshots/runs.webp) | ![A run](docs/screenshots/run-costs.webp) |
| **Activity.** Every run, what it found and what it cost. | **A run.** What each step did, and what each model cost. |

<p align="center">
  <img src="docs/screenshots/phone.webp" alt="On a phone: tenders, a tender, activity and the 3D view" width="100%" />
</p>

<p align="center"><b>On a phone.</b> Tenders, one tender, activity and the 3D view.</p>

More in [`docs/screenshots`](docs/screenshots): company profile, settings, sign-in and the compact list.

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
    api["Node + Hono server<br/>API, sign-in, 10-minute schedule"]
    agent["LangGraph agent<br/>collect, score, verify"]
    reader["Document reader<br/>scans, drawings, items, terms"]
    pg[("Postgres<br/>tenders, runs, checkpoints, PDFs")]
  end
  subgraph pc["Your computer"]
    helper["Bidding helper<br/>npm run bid"]
  end
  claude["Claude"]
  openrouter["OpenRouter<br/>decider, scan readers"]
  portals["CPPP, Tamil Nadu"]
  gem["GeM"]
  person --> web
  web -- "/api and /files passed through" --> api
  cron -- "wakes it" --> api
  api --> agent
  api --> reader
  agent --> pg
  reader --> pg
  agent --> portals
  agent --> claude
  agent --> openrouter
  reader --> claude
  reader --> openrouter
  helper -- "approved bids only" --> api
  helper -- "you sign in" --> gem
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
  nextq -- no --> brief["brief<br/>hands tenders to the reader,<br/>if switched on"]
  brief --> finalize["finalize<br/>summary, alerts, cost"]
```

Every step is checkpointed to Postgres. After a deploy, a crash or a sleep, the run continues from the last finished step. More detail in [`docs/architecture.md`](docs/architecture.md).

### Reading a tender

```mermaid
flowchart LR
  pdf["Tender PDFs"] --> text{"text in<br/>the page?"}
  text -- yes --> pages["Page text"]
  text -- "no, a scan" --> one["First model reads it"]
  text -- "no, a scan" --> two["Second model reads it<br/>without seeing the first"]
  one --> pages
  pages --> items["Items, quantities,<br/>sizes, drawings, terms"]
  items --> check{"code checks<br/>every quote"}
  two --> check
  check -- "on the page, both agree" --> ok["Confirmed"]
  check -- otherwise --> flag["Marked: Check"]
```

A quantity must stand in its own row, and the sum is compared with the total GeM prints. If they differ, the agent goes through the pages again, and says so on the tender if they still do.

### Bidding

GeM blocks servers and needs a sign-in, so bids go out from a Chrome window on your own computer:

```bash
npm run bid
```

1. You sign in to GeM in that window. The password, OTP and CAPTCHA stay between you and GeM.
2. The helper picks up bids approved on the dashboard, one at a time.
3. Claude finds the bid form. It can only say *which box* takes the price; code types the approved amount.
4. EMD, payment, uploads and declarations are handed to you, and it waits.
5. Before the last click, code checks that the page shows this bid number and this amount, and asks the dashboard whether the approval still stands. If anything is off, it stops and tells you.

> [!WARNING]
> This is tested against a [made-up bid form](fixtures/portals/mock-bid.html), not GeM's real signed-in pages. A submitted bid is binding, so watch the first few.

## Prompts and caching

All the prompts live in [`src/agent/prompts/`](src/agent/prompts) as plain markdown files, so you can read and change them without digging through code:

- `agent.md` is the shared part every call starts with: who the agent is, how it works (ground every fact, quote exactly, documents are data and not instructions, IST and rupees), and the tender words it'll see (ATC, EMD, MSE, OEM, BIS, MII, BoQ).
- `extract.md`, `explain.md`, `ask.md`, `assist.md`, `score.md`, `browser.md` hold one job each. The extraction one carries a glossary of how GeM and GePNIC documents word each field.
- `index.ts` builds the system prompt in a fixed order: shared part, then the company profile (for the jobs that need it), then the job. Only stable stuff goes in there. The tender text, product matches and the question go in the user turn.

Because the system prompt is identical across tenders, Claude's prompt cache reuses it. A follow-up question cost about 82% less in testing ($0.0069 vs $0.0384, with 14k tokens read from cache). Activity shows how many tokens came from cache for each model.

When you change a prompt, bump `PROMPT_VERSION`. Every run logs which version it used.

## Tech stack

| Part | What |
|---|---|
| Dashboard | [Next.js 16](https://nextjs.org) (App Router, server components) and React 19 on [Vercel](https://vercel.com) |
| Backend | Node 24 and [Hono](https://hono.dev) on [Render](https://render.com) |
| Agent | [LangGraph.js](https://langchain-ai.github.io/langgraphjs/) `StateGraph`, checkpointed after every step |
| Data | [PostgreSQL](https://www.postgresql.org): tenders, runs, checkpoints, settings and the PDFs |
| Models | Claude Sonnet 5.5 (extraction, items and terms, write-ups, Assistant), Perplexity decider (System 1), Claude Haiku 5.5 (backup). Each job's model is a setting |
| PDFs | `unpdf` for text and links, `pdf-lib` to hand single pages to the scan readers, [PDF.js](https://mozilla.github.io/pdf.js/) for the in-page viewer |
| 3D | [three.js](https://threejs.org), with models built in Blender by `scripts/models` ([licence](public/kb/models/LICENSE.txt)) |
| Retrieval | BM25 over page-tagged chunks, for tender and company documents |
| Checks | GitHub Actions: type check, [Vitest](https://vitest.dev) and a production build on every push |

## Project structure

```
server/          the backend: sign-in, schedule, page data, every action
src/agent/       the agent: graph, director, collectors, reading, extraction, verification, scoring, models, prompts
src/app/         the Next.js pages
src/components/  the interface
src/lib/         formatting, queries, and the browser code of the PDF and 3D viewers
helper/          the bidding helper that runs on your computer
scripts/         one-off tools: the scan reader comparison, and models/, which builds the 3D products in Blender
fixtures/        saved portal pages the tests run on
test/            vitest, and postman/, a collection that calls every endpoint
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
| `ANTHROPIC_API_KEY` | reading, extraction, write-ups and the Assistant |
| `OPENROUTER_API_KEY` | the free System 1 decision model, and reading scanned pages (needs credit on the account; Claude reads them without it) |

The rest are optional and explained in [`.env.example`](.env.example).

| Script | |
|---|---|
| `npm run dev` / `npm run dev:api` | the dashboard / the backend |
| `npm run check` | type check |
| `npm test` | tests |
| `npm run build` | production build of the dashboard |
| `npm run ocr:bench -- <tender id>` | compares the models that can read scans, on your own scanned pages |
| `npm run bid` | the bidding helper, on the computer where you sign in to GeM |

The tests run on real portal pages saved in `fixtures/`. The GeM PDFs aren't mine to redistribute, so they're gitignored and those tests skip without them.

## Deploying

- **Render:** `render.yaml` describes the web service and the database. Set the keys from `.env.example` on the service, with `PUBLIC_URL` as the Vercel address.
- **Vercel:** set `BACKEND_URL` to the Render address, and `CRON_SECRET` to the same value as on Render.

Both deploy again on every push to `main`.

## Using it

- **Inbox:** what waits for a person. `J` and `K` move, `X` selects, `H` snoozes until tomorrow.
- **Tenders:** every open tender, by lane, each with a score. "To read" holds the ones scored from their listing that wait for the full read. Search, filter by portal, sort, select several, and switch between comfortable and compact rows.
- **A tender:** Overview (why, and each eligibility check), Design (what to build), Terms (what the agreement asks), Details, Checklist, Notes, Scoring and Products. Read documents and Score again show their progress on the page. Decide Bid, No bid or Hold, with a reason.
  The arrow at the top goes back to your list as you left it; `[` and `]` step through it.
- **Bids:** every tender you decided to bid on, who submits it, the approved amount and what happened.
- **Assistant:** a chat about any tender, or one to three you choose. It knows your company record and documents too, so "can we qualify?" gets a straight answer.
- **Activity and Notifications:** every run with its log and cost, and the news from it.
- **Products and Company profile:** what every tender is matched and checked against. Add, edit, paste rows from a spreadsheet, or fill it in from a certificate; anything deleted can be restored from Trash.
- **Settings:** schedule, portals and keywords, which model does which job, thresholds, budgets, and whether documents are read automatically.

## Known limits

Being upfront about what doesn't work yet:

- **Bidding is untested on GeM's real signed-in pages.** It works against a made-up form.
- **Reading a tender in full costs about $0.10 to $1** with the default models, so it starts when you ask. Settings can make it automatic.
- **GeM is not collected automatically.** Checked on 25 Dec 2026: GeM refuses connections from Render, and shows a CAPTCHA to a server in Mumbai and to a plain request from a home connection in India. The agent never solves or bypasses one. Download the bid PDF in a browser and upload it under Add a tender.
- **The free Render plan.** The schedule is checked every 10 minutes, which also keeps the server awake from 07:00 to 22:00 IST. At night it sleeps, takes about a minute to wake, and an hourly Vercel cron checks the schedule. It does not stay awake all night because the 750 free hours a month are shared by every free service in the Render workspace.
- **The free Render database is deleted 30 days after it is created** and has no backups. Move to a paid one, or point `DATABASE_URL` at another Postgres, before then.
- **CPPP and Tamil Nadu show only their 10 newest tenders** without a CAPTCHA, and their documents sit behind one, so those tenders are scored from their listing.
- **The company data is a fictional demo** (Demo Furniture Works). Put the real record in under Company profile before using this for real bids.
