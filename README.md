<p align="center">
  <a href="https://tender-agent-nextjs.vercel.app"><img src="public/favicon.svg" width="72" height="72" alt="Tender Desk" /></a>
</p>

<h1 align="center">Tender Desk</h1>

<p align="center">
  An AI agent that finds Indian government tenders a furniture maker can actually bid on.<br />
  It finds and scores new tenders every morning, reads their documents, checks eligibility and shows you the page behind each fact.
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
  <img src="docs/screenshots/board.webp" alt="Tenders: the ones to review, with score, closing date, value and eligibility" width="100%" />
</p>

> [!NOTE]
> A person makes every Bid / No bid call and approves the exact amount. The agent never sees the GeM password.

## Why I built this

Finding the right tender by hand is slow. GeM alone puts out thousands of bids a day. Most are irrelevant, the useful ones hide inside 40-page PDFs, and one missed clause (turnover, BIS licence, delivery state, EMD) means you can't bid at all.

So the agent does the boring part: search the portals and the buyers' own sites every morning, read the documents, and tell you which tenders are worth your time and why. A fact it takes from a PDF links to its page, so you can check it in one click.

## What it does

### Find and read

- **Collects tenders** from CPPP, Tamil Nadu, Kerala, Maharashtra and Puducherry, every morning or when you press Run now. Between runs it looks at their newest tenders every 2 hours until 21:00. It keeps the ones whose title matches your keywords. It has a GeM search too, but GeM now shows a CAPTCHA, so GeM bids go in as PDFs: drop as many as you like on the website, from any computer or phone ([more](#collecting-from-gem)).
- **Reads buyers' own websites** once a day: UCO Bank, Indian Overseas Bank, Central Bank of India, Punjab National Bank, Bank of Baroda, the Sports Authority of India and the whole Telangana portal, with their documents. NMDC, Hindustan Aeronautics and Bharat Petroleum give the list only.
- **Finds more buyers** once a day through [India Tenders](https://github.com/s-hari-haran/india-mcp), a free public list kept by someone else.
- **Scores every listing first.** A small decision model reads the title, buyer, place and quantity before anything is downloaded. Listings that aren't furniture are set aside; the rest wait in "To read", best fit first.
- **Reads the documents:** PDF, Word (.docx) and Excel (.xlsx), and ZIP files of them. Text is split into page-tagged chunks. Scanned pages are read by one model, then by a second one that has not seen the first text, up to 40 pages for each tender.
- **Pulls out the hard facts:** closing date, EMD, turnover, experience, BIS, delivery, quantities and the BoQ. Every value carries a quote, and code checks that the quote is in the PDF and holds the number. A value that fails is left empty.
- **Shows what the buyer wants built.** Each item with its sizes, materials and the buyer's own drawing, beside the closest product you make in 3D, and the terms of the agreement by topic.
- **Watches CPPP and the state portals for changes by the buyer.** A new date, EMD or document makes a new version, so an approved price has to be approved again.

### Decide and price

- **Checks eligibility in code.** A model reads the values out of the PDF; code compares them with your company record: turnover, experience, OEM, BIS, EMD, deadline, delivery state and order size. A BIS licence that has run out does not count.
- **Explains the good ones and the close calls.** Claude writes the reasons for tenders whose documents were read, and each sentence is checked against the PDF.
- **Works out your price.** Unit costs, transport, overheads, profit and GST give the lowest price you can go to without losing money.
- **Remembers what others won with**, by product and by competitor, next to your own price.
- **Answers questions with a small team of agents.** A lead agent works with 14 tools. To compare tenders it sends a reader to each one at the same time, then writes one answer with the pages cited. It can suggest a reminder, a note, checklist items or having documents read, and nothing happens until you press the button ([how](docs/architecture.md#assistant-the-chat)).

### Bid and follow up

- **Prepares the paperwork** as one PDF: covering letter, bidder's details, compliance sheet, declarations, product sheets, past orders and your certificates. What is missing stays blank, and you sign it.
- **Submits GeM bids you approve.** The agent submits that exact amount and nothing else ([how](#bidding-on-gem)).
- **Follows every bid to its result:** what needs you, what is with the buyer and at which stage, your position (L1, L2), and what was won or lost.
- **Keeps the reason for each loss**, with the winner, their price and how far yours was from it. The Bids page adds these up into a win rate and the main reason for losing.
- **Follows an order after a win:** delivery, inspection, invoice and payment, with reminders before the delivery date and when a delivery or a payment is late.
- **Keeps track of deposits.** What each buyer holds, when it expires, and when to ask for it back.

### Work as a team

- **Keeps an inbox** of bids to finish, good tenders closing within a week that nobody has decided on, and licences to renew.
- **Tells you in time**, by email, by free phone and desktop alerts, in Slack, and in Google, Apple or Outlook calendars.
- **Gives each person a login and a role.** Four ready-made roles, or your own: no access, see, or see and edit for most areas, with sensitive actions given one by one.
- **Asks for more than a password.** Each person can turn on two-step sign-in with an authenticator app. Approving a price needs it unless an admin switches that rule off, because an approved price is binding.
- **Remembers who changed what**, with the old and new value for prices, costs, orders, deposits, roles and settings.
- **Works on a phone**, with the main pages in a bar at the bottom and an Assistant that fills the screen.

### Run it

- **Tracks model cost** for every run, per model. An Assistant answer shows its own cost. Reading a tender's documents on request is counted separately, with its own limit.
- **Says when something breaks.** Faults are kept on one Health page with keys and emails taken out, a missed morning run raises an alert, and GitHub checks the live site from outside during the day.
- **One-file backup.** Download your data from Settings, or with a daily job you set up, and restore it into an empty Postgres with one command.

## Screenshots

The agent at work: it has searched the sites and is reading the tenders it picked. Pause, Resume and Stop are on the page and in the sidebar.

<p align="center">
  <img src="docs/screenshots/live-run.webp" alt="A run in progress: the tender it is reading, the spending so far, and a log that grows as the agent works" width="100%" />
</p>

The bids, orders, deposits, costs, past prices, history and the PDFs being added are made up, and so are the competitors' names. The tenders and buyers beside them are real public ones; nothing here says anything about those buyers.

| | |
|---|---|
| ![Design](docs/screenshots/design.webp) | ![Tender page](docs/screenshots/tender.webp) |
| **Design.** The buyer's own drawing beside the closest product you make, every detail linked to its page. | **Tender page.** The score, how eligibility stands, and the reasons, with the page behind each sentence of the write-up. |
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
| ![Adding GeM bids](docs/screenshots/add.webp) | ![Run log](docs/screenshots/run-log.webp) |
| **Adding GeM bids.** Drop the PDFs; each becomes a tender, named from what GeM printed on it. | **Run log.** A line for each portal and tender, with what came of it and how long it took. It moves along while the run does. |
| ![Sources](docs/screenshots/sources.webp) | ![Settings](docs/screenshots/settings.webp) |
| **Sources.** Government portals and buyers' own sites in groups, each with its own switch. | **Scoring.** Where a tender goes by its score, and how much a run may spend. |
| ![Roles](docs/screenshots/roles.webp) | ![History](docs/screenshots/history.webp) |
| **Roles.** What each role can open and do. | **History.** Who changed what, and what it was before. |

<p align="center">
  <img src="docs/screenshots/phone.webp" alt="On a phone: the tenders, a lost bid, an order and the Assistant" width="100%" />
</p>

<p align="center"><b>On a phone.</b> The tenders, a lost bid, an order and the Assistant.</p>

More in [`docs/screenshots`](docs/screenshots): activity, a run's cost, company profile, health, sign-in, the compact list and dark mode.

## How it works

### Architecture

```mermaid
flowchart LR
  person(["Person in a browser"])
  subgraph vercel["Vercel"]
    web["Next.js dashboard"]
    cron(["Cron, every hour"])
    mail["Email sender<br/>through Gmail"]
  end
  subgraph render["Render, Singapore"]
    api["Node + Hono server<br/>API, sign-in, 15-minute schedule"]
    agent["LangGraph agent<br/>collect, score, verify"]
    reader["Document reader<br/>scans, drawings, items, terms"]
    chat["Assistant<br/>lead agent and tender readers"]
    pg[("Postgres<br/>tenders, bids, orders,<br/>runs, checkpoints, PDFs")]
  end
  subgraph pc["Your computer, only for GeM"]
    folder["Watched folder<br/>npm run watch"]
    helper["Bidding helper<br/>npm run bid"]
  end
  claude["Claude"]
  openrouter["OpenRouter<br/>decider, scan readers"]
  portals["CPPP, state portals<br/>and buyers' own sites"]
  gem["GeM"]
  devices["Phones and computers<br/>that turned alerts on"]
  person --> web
  person -- "uploads GeM bid PDFs" --> web
  person -. "or saves them here" .-> folder
  folder --> api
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
  helper -- "finds the form" --> claude
```

Everything runs on Vercel and Render, so no computer of yours has to stay on. GeM is the exception: a person downloads its bid PDFs and drops them on the website, and the bidding helper runs on your computer only while it submits a bid you approved. You can also submit on GeM yourself and skip the helper.

The app and all its data come from the Vercel address. `/api/*` and `/files/*` are passed straight to Render, except the cron and email routes, which run on Vercel, so large PDFs never pass through a Vercel function and the session cookie stays first-party. Pages are server-rendered from the backend's `/data/*` endpoints. One thing comes from elsewhere: on a phone, the 3D view loads Google's AR viewer from a public CDN. Sign-in and permissions are enforced on the backend.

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
  check -- doubtful --> flag["Shown, marked: Check"]
  check -- "not in the PDF" --> out["Left out"]
```

This is what Read documents does for the items and the terms. For the hard facts, such as the closing date or the EMD, anything not confirmed is left empty.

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
  lead -. "a suggestion" .-> card["Card: reminder, note,<br/>checklist, read documents"]
  card -- "you press the button" --> saved[("Done")]
```

The readers work at the same time, and each sees only its own tender. A tool your role may not use is never offered to the model, and it stops looking things up once a question has cost $1.50.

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

A person records the buyer's stages and the result, because the portals show them behind a sign-in or a CAPTCHA. Where an order stands is worked out from its dates each time, never stored.

### Collecting from GeM

The agent has its own GeM search: it looks up your keywords, downloads each bid PDF with its attachments, and scores them like any other tender. Whether it can run depends on GeM, not on this project:

| Where the project runs | GeM search |
|---|---|
| Your own computer, 19 Dec 2026 | worked: 370 listings in one run |
| Your own computer, 26 Dec 2026 | GeM shows a CAPTCHA |
| Render | GeM refuses the connection |

The agent never solves or gets around a CAPTCHA, so the search is switched off and a person uploads the PDFs. To try it again, run the project on your own computer ([Quickstart](#quickstart)), switch on GeM under Settings, Portals, and press Run now. If GeM still asks for a CAPTCHA, the run says so and carries on with the other portals.

**Adding GeM bids needs no program on your computer.** Open Add a tender on the website, on a computer or a phone, and drop any number of GeM bid PDFs. Each becomes its own tender: the server reads the number, buyer and closing date from the PDF, then scores it. A bid that is already there, has closed, or isn't a GeM bid is not added, and the page says why.

**The watched folder** is optional, for someone who downloads many bids on one computer and wants to skip the website. On the computer where you download the bids, put `TENDER_DESK_URL` (the Render address) and `HELPER_TOKEN` (the same long random text as on Render) in `.env`, then:

```bash
npm run watch
```

Save GeM bid PDFs in the `Tender PDFs` folder in your home folder (or set `TENDER_FOLDER`). Within about 20 seconds each one is added the same way, and the terminal says what happened. It looks only in that folder and never moves or deletes a file.

### Bidding on GeM

GeM blocks servers and needs a sign-in, so bids go out from a Chrome window on your own computer.

That computer needs Google Chrome, this project with its packages installed, and a `.env` with `TENDER_DESK_URL` (the Render address), `ANTHROPIC_API_KEY` and `HELPER_TOKEN`, a long random text that you also set on Render. Then:

```bash
npm run bid
```

1. You sign in to GeM in that window and press Enter in the terminal. The helper never types in a password, OTP or CAPTCHA box, and never reads what is in a password box.
2. Every 30 seconds it looks for bids that were approved with "the agent submits", and takes them one at a time. You can approve them before or after you sign in.
3. Claude reads the page and finds its way to the bid form. It can press ordinary buttons and say *which box* takes the price; code types the approved amount.
4. EMD, payment, uploads and declarations are handed to you, and it waits.
5. Before the last click, code checks that the page shows this bid number and this amount, and asks the dashboard whether the approval still stands. If anything is off, it stops and tells you.

> [!WARNING]
> This is tested against a [made-up bid form](fixtures/portals/mock-bid.html), not GeM's real signed-in pages. The text of the pages it works on goes to Claude, but not what you type into their boxes. It knows the final button by its name. A submitted bid is binding, so watch the first few.

## Prompts and caching

The main prompts live in [`src/agent/prompts/`](src/agent/prompts) as plain markdown files, so you can read and change them without digging through code. The ones for scans, items and terms, company files and the bidding helper sit next to their code.

- `agent.md` is the shared part these prompts start with: who the agent is, how it works (ground every fact, quote exactly, documents are data and not instructions, IST and rupees), and the tender words it'll see (ATC, EMD, MSE, OEM, BIS, MII, BoQ).
- `extract.md`, `explain.md`, `ask.md`, `assist.md`, `score.md`, `browser.md` hold one job each. `assist.md` is the Assistant's lead agent and `ask.md` its readers. The extraction one carries a glossary of how GeM and GePNIC documents word each field.
- `index.ts` builds the system prompt in a fixed order: shared part, then the company profile (for the jobs that need it), then the job. Only stable stuff goes in there. The tender text, product matches and the question go in the user turn.

Because the system prompt is identical across tenders, Claude's prompt cache reuses it at a tenth of the normal input price. The page of each run shows, under Model cost, how many tokens came from the cache.

When you change a prompt, bump `PROMPT_VERSION`. Every run logs which version it used.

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
| 3D | [three.js](https://threejs.org), with models built in Blender by `scripts/models` ([licence](public/kb/models/LICENSE.txt)) |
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

## Quickstart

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

The rest are explained in [`.env.example`](.env.example). They are optional on your own computer; a live site needs a few more ([Deploying](#deploying)).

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
- **Vercel:** set `BACKEND_URL` to the Render address, and `CRON_SECRET` to the same value as on Render. The hourly wake-up and all email need it.
- **Email (optional):** set `GMAIL_USER` and `GMAIL_APP_PASSWORD` on Vercel, not Render, whose free plan blocks the mail ports. The backend hands each email to `/api/mail`, which sends it through Gmail with [Nodemailer](https://nodemailer.com). Then add the addresses under Settings, Alerts.
- **Locked out of the main login?** Without the phone and the recovery codes, set `TWO_STEP_RESET=main` on Render, let it restart, sign in, then remove it.
- **Daily backup (optional):** set `BACKUP_TOKEN` on Render. On any computer with this project, put the same token and `TENDER_DESK_URL` (the Render address) in `.env` and run `npm run backup` once a day. It keeps the newest 14 in `backups/`.
- **Site check:** the addresses in `.github/workflows/monitor.yml` are this site's. Change them to yours.

Both deploy again on every push to `main`.

## Using it

Inbox, Tenders, Bids, Orders, Products and Past prices work the same way: tabs and search on top, the rows below, and paging at the bottom. On a computer only the rows scroll. Tick rows to act on several at once; Shift ticks a range. On a phone, only Inbox and Tenders have tick boxes.

`⌘K` or `/` searches tenders and opens any page. Your company's name at the top left opens what belongs to the company: its profile, people and roles, settings and Trash. Your own name at the bottom left has your sign-in, phone alerts, keyboard shortcuts, theme and log out.

- **Inbox:** what waits for a person. `J` and `K` move, `X` selects, `H` snoozes until tomorrow, unless it closes within two days.
- **Tenders:** every open tender, by lane, with its score. "To read" holds the ones scored from their listing that wait for the full read. Search, filter by portal, sort, select several, and switch between comfortable and compact rows.
- **A tender:** Overview (why, and each eligibility check), Design (what to build), Terms (what the agreement asks), Details, Checklist, Notes, Scoring, Costs, Papers and Products. Read documents and Score again show their progress on the page. Decide Bid, No bid or Hold, with a reason. You can also correct a detail by hand, give the tender to someone, or compare it with another.
  The arrow at the top goes back to your list as you left it; `[` and `]` step through it.
- **Calendar:** closing and opening dates, pre-bid meetings, deliveries, payments due, deposits that expire, licences that run out and your own reminders, by month. Choose a day to see it in full; `[` and `]` change the month.
- **Bids:** every bid from the price to the result, split into what needs you, ongoing, won, lost and closed. Each has its own page: the buyer's stage, your position (L1, L2), and for a lost bid the reason, the winner and how far your price was from theirs.
- **Orders:** what follows a win, and the deposits buyers hold. Add the order, then mark it delivered and accepted, add the invoice, and add the payment, from its own page or from the "…" menu in the list.
- **Past prices:** winning prices you add by hand or paste from Excel, and who wins most. Choose a product to see its prices on a chart. A bid you mark as won is added for you, and so is a lost one when you type the winner's price.
- **Assistant:** ask about any tender, or one to three you choose, and about your bids, orders, deposits, dates, past prices, costs and company record. It shows each look-up, writes the answer as you watch, and compares tenders in a table. Asked for a reminder, a note, checklist items or a reading, it prepares a card and you press the button.
- **Activity:** every run with its cost and its log: a line for each portal and tender, problems in amber or red, and the steps inside. While a run goes, its log, progress and spending update every second, in the sidebar too. Pause it and it stops after the step it is on, for as long as you like, and Resume goes on from there. Stop ends it for good and keeps the tenders that are done. Export keeps the agent's own notes.
- **Notifications:** finished runs, reminders, closing dates, changes by buyers, late orders and problems.
- **Products:** what every tender is matched against. Add, edit, copy or export.
- **Company profile:** what every tender is checked against. Edit it, paste rows from a spreadsheet, or fill it in from a certificate.
- **Trash:** deleted tenders, products, company documents, past prices, deposits and your own chats can be restored.
- **Settings:** your own sign-in and phone alerts, then a page each for the schedule, portals (in three groups: government portals, buyers' own sites and other sources), scoring and spending, models, people, roles, history, alerts, health, API keys and data. Saving one page never changes another.

## Known limits

Being upfront about what doesn't work yet:

- **Bidding is untested on GeM's real signed-in pages.** It works against a made-up form.
- **Read documents costs about $0.15 to $1 for a tender** with the default models, so it starts when you ask. That is the step that lists the items, drawings and terms. A run already takes the hard facts from an uploaded PDF. Settings can make the reading automatic.
- **GeM is not collected automatically at the moment.** The search is built in, but GeM refuses Render and shows a CAPTCHA elsewhere, a home connection in India included ([details](#collecting-from-gem)). Until that changes, download the bid PDF in a browser and upload it under Add a tender, together with the ATC and specification files it links to: links inside an uploaded PDF are not followed. The watched folder takes the bid PDF only.
- **The free Render plan.** While the server is awake it checks the schedule every 15 minutes, and it keeps itself awake from 07:00 to 22:00 IST. At night it sleeps and takes about a minute to wake. A Vercel cron calls it every hour, day and night. It does not stay awake all night because the 750 free hours a month are shared by every free service in the Render workspace.
- **The free Render database stops working 30 days after it is created,** and is deleted 14 days after that unless you upgrade it. Set `DATABASE_EXPIRES` and the app reminds you. To move, before it stops: Settings, Data, Download backup, then `DATABASE_URL=<the new one> npm run restore -- <file>`, and set that address on Render. Keep the same `SESSION_SECRET`, and turn phone alerts on again afterwards.
- **CPPP and the state portals show only their 10 newest tenders** without a CAPTCHA, and their documents sit behind one, so those tenders are scored from their listing. Their eligibility can't be checked without the documents, so they stay in Review until you download the files and add them to the tender.
- **The buyers' own sites are read as any visitor sees them.** When a site changes its page the run says so, and that site is missing until its file in `src/agent/collect/sites/` is changed. UCO Bank shows no closing date in its list, so it comes from the PDF. Bank of Baroda asks robots not to fetch its PDFs, so only its ZIP files are read. Many of these tenders are branch interiors with civil and electrical work, not furniture alone. Older .doc and .xls files are left for a person.
- **India Tenders gives the closing day but not the hour, and no documents.** Check both on the buyer's own site; the tender page links to it. One person keeps that list, so it may stop. The run then says so and carries on.
- **Changes by a buyer are found automatically only on CPPP and the state portals.** GeM asks for a CAPTCHA, so a person looks there, and the app reminds them about tenders marked Bid or Hold.
- **Alerts on an iPhone or iPad** work only after Tender Desk is added to the home screen, which is an Apple rule.
- **Karnataka and Bihar are not read directly.** Both ask a visitor for a CAPTCHA before showing their tenders.
- **Winning prices are not collected automatically.** The results pages ask for a CAPTCHA, so a person adds them.
- **The company data is a fictional demo** (Demo Furniture Works). Put the real record in under Company profile before using this for real bids.
