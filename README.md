# Tender Desk (Next.js)

An AI agent that finds Indian government tenders a furniture maker can actually bid on. It reads every tender PDF, checks the company against each eligibility rule, scores the fit against the catalogue, and puts a shortlist in front of a person.

It never bids and never logs into a seller account. A person makes every Bid / No bid call.

The dashboard is Next.js on Vercel. The agent (a LangGraph.js graph), its schedule and its Postgres database run on Render. The earlier version, Astro on Cloudflare, is a separate project: [tender-agent](https://github.com/Maestro2903/tender-agent).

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

## Why I built this

Finding the right tender by hand is slow. GeM alone puts out thousands of bids a day. Most are irrelevant, the useful ones hide inside 40-page PDFs, and one missed clause (turnover, BIS licence, delivery state, EMD) means you can't bid at all.

So the agent does the boring part: search the portals every morning, read everything, and tell you which tenders are worth your time and why. Every claim it makes comes with the PDF page it came from, so you can check it in one click.

## What it does

- **Collects tenders** from GeM BidPlus (keyword search through its listing API), CPPP and Tamil Nadu eProcurement (their public feed). It runs every morning on a schedule, or when you press Run now.
- **Scores every tender it finds.** The decision model scores each listing from its title, buyer, place and quantity before anything is downloaded. Listings that aren't furniture (PCs, medicines, transport) are set aside there; the rest wait in "To read", best fit first.
- **Reads the documents** of the ones worth reading. The PDF text is split into page-tagged chunks, and scanned pages with no text layer are flagged for a person.
- **Pulls out the hard facts** with Claude: closing date, EMD, turnover asked, past experience, BIS/ISI, delivery place and period, quantities and the BoQ. Every value carries a quote, and code checks that quote word for word against the PDF page. A quote that doesn't match is thrown out.
- **Checks eligibility in code**, never by a model: turnover, experience, OEM, BIS, EMD (MSE exemption), deadline, delivery state, order size.
- **Scores the fit (System 1).** A typed decision model (Perplexity's free decider via OpenRouter, with Claude Haiku as backup) answers the rubric: do we make it, how well do specs match, can we hit the quantity, value band, geography. Code turns those answers into a score and a lane.
- **Explains the close calls (System 2).** Claude writes the "why" only for tenders that need it. Every sentence is checked against the PDF, and a write-up below the verification threshold is hidden.
- **Lets you ask questions** in a chat that answers only from the tender documents plus our own company record and documents, with clickable page citations.
- **Tracks model cost** for every run, per model.

## How it works

```mermaid
flowchart LR
  person(["Person in a browser"])
  subgraph vercel["Vercel"]
    web["Next.js dashboard"]
    cron(["Cron, hourly"])
  end
  subgraph render["Render, Singapore"]
    api["Node server<br/>API, schedule, LangGraph agent"]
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

Because the system prompt is identical across tenders, Claude's prompt cache reuses it. A follow-up question in Ask cost about 82% less in testing ($0.0069 vs $0.0384, with 14k tokens read from cache). The Runs page shows how many tokens came from cache for each model.

When you change a prompt, bump `PROMPT_VERSION`. Every run logs which version it used.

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

## Running it locally

You need Node 24 and a Postgres database.

```bash
npm install
cp .env.example .env     # then fill it in
npm run dev:api          # the backend, http://localhost:8787
npm run dev              # the dashboard, http://localhost:3100
```

The tables create themselves on first use. `npm test` runs the tests, `npm run check` the type check.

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

- **GeM is not collected automatically.** Checked on 25 Dec 2026: GeM refuses connections from Render, and shows a CAPTCHA to a server in Mumbai and to a plain request from a home connection in India. The agent never solves or bypasses one. Download the bid PDF in a browser and upload it under Add a tender.
- **The free Render plan.** The schedule is checked every 10 minutes, which also keeps the server awake from 07:00 to 22:00 IST. At night it sleeps, takes about a minute to wake, and an hourly Vercel cron checks the schedule. It does not stay awake all night because the 750 free hours a month are shared by every free service in the Render workspace.
- **The free Render database is deleted 30 days after it is created** and has no backups. Move to a paid one, or point `DATABASE_URL` at another Postgres, before then.
- **CPPP and Tamil Nadu show only their 10 newest tenders** without a CAPTCHA, and their documents sit behind one, so those tenders are scored from their listing.
- **The company data is a fictional demo** (Demo Furniture Works). Put the real record in on the Company page before using this for real bids.
