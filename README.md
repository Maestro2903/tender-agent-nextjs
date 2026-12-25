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
  <img src="docs/screenshots/board.webp" alt="Tenders: every open tender with its score, closing date, value and eligibility" width="100%" />
</p>

> [!NOTE]
> A person makes every Bid / No bid call and approves the exact amount. The agent never sees the GeM password.

## Why I built this

Finding the right tender by hand is slow. GeM alone puts out thousands of bids a day. Most are irrelevant, the useful ones hide inside 40-page PDFs, and one missed clause (turnover, BIS licence, delivery state, EMD) means you can't bid at all.

So the agent does the boring part: search the portals every morning, read everything, and tell you which tenders are worth your time and why. Every claim it makes comes with the PDF page it came from, so you can check it in one click.

## What it does

### Find and read

- **Collects tenders** from CPPP, Tamil Nadu, Kerala, Maharashtra and Puducherry, every morning or when you press Run now. GeM bids go in as PDF uploads ([here is why](#known-limits)).
- **Scores every listing first.** A small decision model reads the title, buyer, place and quantity before anything is downloaded. Listings that aren't furniture are set aside; the rest wait in "To read", best fit first.
- **Reads the documents.** Text is split into page-tagged chunks. Scanned pages are read by one model, then by a second one that has not seen the first text.
- **Pulls out the hard facts:** closing date, EMD, turnover, experience, BIS, delivery, quantities and the BoQ. Every value carries a quote, and code checks that quote against the PDF page. A quote that doesn't match is thrown out.
- **Shows what the buyer wants built.** Each item with its sizes, materials and the buyer's own drawing, beside the closest product you make in 3D, and every term of the agreement by topic.
- **Watches for changes by the buyer.** A new date, EMD or document makes a new version, so an approved price has to be approved again.

### Decide and price

- **Checks eligibility in code**, never by a model: turnover, experience, OEM, BIS, EMD, deadline, delivery state and order size.
- **Explains the close calls.** Claude writes the reasons only where they are needed, and each sentence is checked against the PDF.
- **Works out your price.** Unit costs, transport, overheads, profit and GST give the lowest price you can go to without losing money.
- **Remembers what others won with**, by product and by competitor, next to your own price.
- **Answers questions with a small team of agents.** A lead agent works with 14 tools. To compare tenders it sends a reader to each one at the same time, then writes one answer with the pages cited. It can suggest a reminder, a note or checklist items, and nothing is saved until you press the button ([how](docs/architecture.md#assistant-the-chat)).

### Bid and follow up

- **Prepares the paperwork** as one PDF: covering letter, bidder's details, compliance sheet, declarations, product sheets and certificates. What is missing stays blank, and you sign it.
- **Submits GeM bids you approve.** The agent submits that exact amount and nothing else ([how](#bidding-on-gem)).
- **Follows every bid to its result:** what needs you, what is with the buyer and at which stage, your position (L1, L2), and what was won or lost.
- **Keeps the reason for each loss**, with the winner, their price and how far yours was from it. The Bids page adds these up into a win rate and the main reason for losing.
- **Follows an order after a win:** delivery, inspection, invoice and payment, with reminders before each date and when something is late.
- **Keeps track of deposits.** What each buyer holds, when it expires, and when to ask for it back.

### Work as a team

- **Keeps an inbox** of prices to approve, tenders closing within a week and licences to renew.
- **Tells you in time**, by email, by free phone and desktop alerts, and in Google, Apple or Outlook calendars.
- **Gives each person a login and a role.** Four ready-made roles, or your own: no access, see, or see and edit for each area, with sensitive actions given one by one.
- **Asks for more than a password.** Two-step sign-in with an authenticator app. Approving a price needs it, because an approved price is binding.
- **Remembers who changed what**, with the old and new value.
- **Works on a phone**, with the main pages in a bar at the bottom and an Assistant that fills the screen.

### Run it

- **Tracks model cost** for every run, per model.
- **Says when something breaks.** Faults are kept on one Health page with keys and emails taken out, a missed morning run raises an alert, and GitHub checks the live site from outside during the day.
- **One-file backup.** Download everything from Settings or by a daily job, and restore it into any Postgres with one command.

## Screenshots

The bids, orders, deposits and past prices shown are sample data, and so are the company names in them.

| | |
|---|---|
| ![Design](docs/screenshots/design.webp) | ![Tender page](docs/screenshots/tender.webp) |
| **Design.** The buyer's own drawing beside the closest product you make, every detail linked to its page. | **Tender page.** The score, the eligibility checks and the reasons, each with its source. |
| ![Bids](docs/screenshots/bids.webp) | ![A lost bid](docs/screenshots/bid.webp) |
| **Bids.** Every bid from the price to the result, with your win rate. | **A bid.** How far it got, why it was lost, and the winner's price against yours. |
| ![Orders](docs/screenshots/orders.webp) | ![An order](docs/screenshots/order.webp) |
| **Orders.** What to deliver, invoice and collect, the most urgent first. | **An order.** Its progress, items, payments and deposits. |
| ![Assistant](docs/screenshots/ask.webp) | ![Inbox](docs/screenshots/inbox.webp) |
| **Assistant.** Three tenders read at the same time and compared in one table. | **Inbox.** What waits for you, soonest first. |
| ![Terms](docs/screenshots/terms.webp) | ![PDF viewer](docs/screenshots/pdf-viewer.webp) |
| **Terms.** What the agreement demands, by topic. | **PDF viewer.** Click a fact and it jumps to the page and highlights the quote. |
| ![Costs](docs/screenshots/costs.webp) | ![Past prices](docs/screenshots/prices.webp) |
| **Costs.** What the bid costs you, and the lowest safe price. | **Past prices.** What tenders like yours were won with. |
| ![Products](docs/screenshots/products.webp) | ![3D viewer](docs/screenshots/viewer-3d.webp) |
| **Products.** What you make, and how many open tenders ask for it. | **3D view.** Works like Blender's viewport, with the sizes drawn on the model. |
| ![Papers](docs/screenshots/papers.webp) | ![Calendar](docs/screenshots/calendar.webp) |
| **Papers.** The documents for a bid as one PDF, with what is still missing said first. | **Calendar.** Closing dates, openings, deliveries, licences and your reminders. |
| ![Roles](docs/screenshots/roles.webp) | ![History](docs/screenshots/history.webp) |
| **Roles.** What each role can open and do. | **History.** Who changed what, with the old and new value. |

<p align="center">
  <img src="docs/screenshots/phone.webp" alt="On a phone: the tenders, a lost bid, an order and the Assistant" width="100%" />
</p>

<p align="center"><b>On a phone.</b> The tenders, a lost bid, an order and the Assistant.</p>

More in [`docs/screenshots`](docs/screenshots): activity, a run, settings, company profile, health, sign-in, the compact list and dark mode.

## How it works

### Architecture

```mermaid
flowchart LR
  person(["Person in a browser"])
  subgraph vercel["Vercel"]
    web["Next.js dashboard"]
    cron(["Cron, every hour"])
    mail["Email sender"]
  end
  subgraph render["Render, Singapore"]
    api["Node + Hono server<br/>API, sign-in, 10-minute schedule"]
    agent["LangGraph agent<br/>collect, score, verify"]
    reader["Document reader<br/>scans, drawings, items, terms"]
    chat["Assistant<br/>lead agent and tender readers"]
    pg[("Postgres<br/>tenders, bids, orders,<br/>runs, checkpoints, PDFs")]
  end
  subgraph pc["Your computer, only to submit GeM bids"]
    helper["Bidding helper<br/>npm run bid"]
  end
  claude["Claude"]
  openrouter["OpenRouter<br/>decider, scan readers"]
  portals["CPPP and four<br/>state portals"]
  gem["GeM"]
  devices["Phones and computers<br/>that turned alerts on"]
  person --> web
  person -- "uploads GeM bid PDFs" --> web
  web -- "/api and /files passed through" --> api
  cron -- "wakes it" --> api
  api --> agent
  api --> reader
  api --> chat
  api -- "bids, orders, deposits" --> pg
  api -- "alerts" --> devices
  api --> mail
  agent --> pg
  reader --> pg
  chat --> pg
  chat --> claude
  agent --> portals
  agent --> claude
  agent --> openrouter
  reader --> claude
  reader --> openrouter
  helper -- "approved bids only" --> api
  helper -- "you sign in" --> gem
```

Everything runs on Vercel and Render, so no computer of yours has to stay on. GeM is the exception: a person downloads its bid PDFs and uploads them, and the bidding helper runs on your computer only while it submits a bid you approved. You can also submit on GeM yourself and skip the helper.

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

### The Assistant

```mermaid
flowchart LR
  q(["Your question"]) --> lead["Lead agent<br/>14 tools"]
  lead -- "one fact" --> look["Look-ups<br/>tenders, dates, bids, orders,<br/>prices, costs, products"]
  lead -- "several tenders" --> r1["Reader<br/>tender A"] & r2["Reader<br/>tender B"] & r3["Reader<br/>tender C"]
  look --> lead
  r1 & r2 & r3 -- "report with quotes" --> check{"code checks<br/>the quotes"}
  check --> lead
  lead --> answer["Answer with<br/>pages cited"]
  lead -. "a suggestion" .-> card["Card: reminder,<br/>note, checklist"]
  card -- "you press the button" --> saved[("Saved")]
```

The readers work at the same time, and each sees only its own tender. A tool your role may not use is never offered to the model, and one question can cost at most about $1.50.

### From a bid to the payment

```mermaid
flowchart LR
  decide["You mark<br/>a tender Bid"] --> price["Price approved<br/>by a person"]
  price --> sent["Submitted by the<br/>agent or by you"]
  sent --> stage["With the buyer<br/>stage, L1 or L2"]
  stage -- won --> order["Order"]
  stage -- lost --> why["Reason, winner,<br/>their price"]
  why --> past["Past prices"]
  order --> past
  order --> paid["Delivered, accepted,<br/>invoiced, paid"]
  sent -. "EMD, guarantee" .-> dep["Deposits"]
  paid -. "ask for it back" .-> dep
  why -. "ask for it back" .-> dep
```

A person records the buyer's stages and the result, because the portals show them behind a sign-in or a CAPTCHA. Where a bid or an order stands is worked out from its dates each time, never stored.

### Bidding on GeM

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
- `extract.md`, `explain.md`, `ask.md`, `assist.md`, `score.md`, `browser.md` hold one job each. `assist.md` is the Assistant's lead agent and `ask.md` its readers. The extraction one carries a glossary of how GeM and GePNIC documents word each field.
- `index.ts` builds the system prompt in a fixed order: shared part, then the company profile (for the jobs that need it), then the job. Only stable stuff goes in there. The tender text, product matches and the question go in the user turn.

Because the system prompt is identical across tenders, Claude's prompt cache reuses it. A follow-up question cost about 82% less in testing ($0.0069 vs $0.0384, with 14k tokens read from cache). Activity shows how many tokens came from cache for each model.

When you change a prompt, bump `PROMPT_VERSION`. Every run logs which version it used.

## Tech stack

| Part | What |
|---|---|
| Dashboard | [Next.js 16](https://nextjs.org) (App Router, server components) and React 19 on [Vercel](https://vercel.com) |
| Backend | Node 24 and [Hono](https://hono.dev) on [Render](https://render.com) |
| Agent | [LangGraph.js](https://langchain-ai.github.io/langgraphjs/) `StateGraph`, checkpointed after every step |
| Assistant | [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript) tool runner: a lead agent, 14 tools, and readers that run in parallel |
| Data | [PostgreSQL](https://www.postgresql.org): tenders, bids, orders, deposits, past prices, runs, checkpoints, people, settings and the PDFs |
| Models | Claude Sonnet 5.5 (extraction, items and terms, write-ups, Assistant), Perplexity decider (System 1), Claude Haiku 5.5 (backup). Each job's model is a setting |
| PDFs | `unpdf` for text and links, `pdf-lib` to hand single pages to the scan readers and to make the bid papers, [PDF.js](https://mozilla.github.io/pdf.js/) for the in-page viewer |
| 3D | [three.js](https://threejs.org), with models built in Blender by `scripts/models` ([licence](public/kb/models/LICENSE.txt)) |
| Sign-in and alerts | Signed cookies, scrypt passwords, authenticator codes (TOTP), Web Push through [web-push](https://github.com/web-push-libs/web-push), and email through Gmail with [Nodemailer](https://nodemailer.com) |
| Retrieval | BM25 over page-tagged chunks, for tender and company documents |
| Checks | GitHub Actions: type check, [Vitest](https://vitest.dev) and a production build on every push; the live site hourly, and known security holes in packages daily |

## Project structure

```
server/            the backend: sign-in, schedule, page data, every action
src/agent/         the agent: graph, director, collectors, reading, extraction, verification, scoring, models
src/agent/bids/    prices and the steps of a bid
src/agent/prompts/ every prompt, as markdown
src/app/           the Next.js pages, and the route that sends email
src/components/    the interface
src/lib/           rules shared by the pages and the server: permissions, bids, orders, costs, prices, formats
src/styles/        the design: colours, tables, phone and tablet layouts
src/web/           the dashboard's link to the backend, and Gmail
helper/            the bidding helper that runs on your computer
scripts/           backup and restore, sample data, the scan reader comparison, and models/, which builds the 3D products in Blender
docs/              the architecture page and the screenshots
fixtures/          saved portal pages the tests run on
test/              vitest, and postman/, a collection of 216 requests to the backend
.github/workflows/ the checks on every push, and the hourly look at the live site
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
| `npm run backup` | saves everything to a file, and keeps the newest 14 |
| `npm run restore -- <file>` | puts a backup into an empty database |
| `npm run samples` | adds made-up bids, orders and deposits to a database on your own computer; `npm run samples -- remove` takes them away |
| `npm run bid` | the bidding helper, on the computer where you sign in to GeM |

The tests run on real portal pages saved in `fixtures/`. The GeM PDFs aren't mine to redistribute, so they're gitignored and those tests skip without them.

## Deploying

- **Render:** `render.yaml` describes the web service and the database. Set the keys from `.env.example` on the service, with `PUBLIC_URL` as the Vercel address.
- **Vercel:** set `BACKEND_URL` to the Render address, and `CRON_SECRET` to the same value as on Render.
- **Email (optional):** set `GMAIL_USER` and `GMAIL_APP_PASSWORD` on Vercel, not Render, whose free plan blocks the mail ports. The backend hands each email to `/api/mail`, which sends it through Gmail with [Nodemailer](https://nodemailer.com).
- **Locked out of the main login?** Without the phone and the recovery codes, set `TWO_STEP_RESET=main` on Render, let it restart, sign in, then remove it.
- **Daily backup (optional):** set `BACKUP_TOKEN` on Render, then run `npm run backup` once a day on any computer. It keeps the newest 14.

Both deploy again on every push to `main`.

## Using it

Every list works the same way: tabs and search on top, rows that scroll on their own, and paging at the bottom. Tick rows to act on several at once; Shift ticks a range.

- **Inbox:** what waits for a person. `J` and `K` move, `X` selects, `H` snoozes until tomorrow.
- **Tenders:** every open tender, by lane, each with a score. "To read" holds the ones scored from their listing that wait for the full read. Search, filter by portal, sort, select several, and switch between comfortable and compact rows.
- **A tender:** Overview (why, and each eligibility check), Design (what to build), Terms (what the agreement asks), Details, Checklist, Notes, Scoring, Costs, Papers and Products. Read documents and Score again show their progress on the page. Decide Bid, No bid or Hold, with a reason.
  The arrow at the top goes back to your list as you left it; `[` and `]` step through it.
- **Calendar:** closing and opening dates, pre-bid meetings, deliveries, payments due, deposits that expire, licences that run out and your own reminders, by month. Choose a day to see it in full; `[` and `]` change the month.
- **Bids:** every bid from the price to the result, split into what needs you, ongoing, won, lost and closed. Each has its own page: the buyer's stage, your position (L1, L2), and for a lost bid the reason, the winner and how far your price was from theirs.
- **Orders:** what follows a win, and the deposits buyers hold. "Mark delivered", "Add the invoice" and "Add the payment" move an order along, from its own page or from the list.
- **Past prices:** winning prices you add by hand or paste from Excel, with a chart for each product, and who wins most. A bid you mark as won is added for you.
- **Assistant:** ask about any tender, or one to three you choose, and about your bids, orders, deposits, dates, past prices, costs and company record. It shows each look-up, writes the answer as you watch, and compares tenders in a table. Asked for a reminder, a note or checklist items, it prepares a card and you press the button.
- **Activity and Notifications:** every run with its log and cost, and the news from it.
- **Products and Company profile:** what every tender is matched and checked against. Add, edit, paste rows from a spreadsheet, or fill it in from a certificate; anything deleted can be restored from Trash.
- **Settings:** your own sign-in and phone alerts, then a page each for the schedule, portals, scoring and spending, models, people, roles, history, alerts, health, API keys and data. Saving one page never changes another.

## Known limits

Being upfront about what doesn't work yet:

- **Bidding is untested on GeM's real signed-in pages.** It works against a made-up form.
- **Reading a tender in full costs about $0.10 to $1** with the default models, so it starts when you ask. Settings can make it automatic.
- **GeM is not collected automatically.** Checked on 25 Dec 2026: GeM refuses connections from Render, and shows a CAPTCHA to a server in Mumbai and to a plain request from a home connection in India. The agent never solves or bypasses one. Download the bid PDF in a browser and upload it under Add a tender.
- **The free Render plan.** The schedule is checked every 10 minutes, which also keeps the server awake from 07:00 to 22:00 IST. At night it sleeps, takes about a minute to wake, and an hourly Vercel cron checks the schedule. It does not stay awake all night because the 750 free hours a month are shared by every free service in the Render workspace.
- **The free Render database is deleted 30 days after it is created.** Set `DATABASE_EXPIRES` and the app reminds you. To move: Settings, Data, Download backup, then `DATABASE_URL=<the new one> npm run restore -- <file>`, and set that address on Render.
- **CPPP and the state portals show only their 10 newest tenders** without a CAPTCHA, and their documents sit behind one, so those tenders are scored from their listing.
- **Changes by a buyer are found automatically only on CPPP and the state portals.** GeM asks for a CAPTCHA, so a person looks there and the app reminds them.
- **Alerts on an iPhone or iPad** work only after Tender Desk is added to the home screen, which is an Apple rule.
- **Karnataka is not covered.** Its portal has its own software, and its public search was not answering when it was tried on 25 Dec 2026.
- **Winning prices are not collected automatically.** The results pages ask for a CAPTCHA, so a person adds them.
- **The company data is a fictional demo** (Demo Furniture Works). Put the real record in under Company profile before using this for real bids.
