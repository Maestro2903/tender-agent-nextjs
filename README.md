<p align="center">
  <a href="https://tender-agent-nextjs.vercel.app"><img src="public/favicon.svg" width="64" height="64" alt="Tender Desk" /></a>
</p>

<h1 align="center">Tender Desk</h1>

<p align="center">
  An AI agent that finds the government tenders a furniture maker in India can actually bid on,<br />
  reads their documents, and shows the page behind every fact.
</p>

<p align="center">
  <a href="https://tender-agent-nextjs.vercel.app"><strong>Live site</strong></a> ·
  <a href="docs/guide.md"><strong>Guide</strong></a> ·
  <a href="docs/architecture.md"><strong>Architecture</strong></a> ·
  <a href="docs/setup.md"><strong>Setup</strong></a>
</p>

<p align="center">
  <a href="https://github.com/Maestro2903/tender-agent-nextjs/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Maestro2903/tender-agent-nextjs/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?style=flat&logo=nextdotjs&logoColor=white" />
  <img alt="LangGraph.js" src="https://img.shields.io/badge/LangGraph.js-1.x-1C3C3C?style=flat&logo=langgraph&logoColor=white" />
  <img alt="Claude" src="https://img.shields.io/badge/Claude-Sonnet_5.5-D97757?style=flat&logo=claude&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-17-4169E1?style=flat&logo=postgresql&logoColor=white" />
</p>

<p align="center">
  <img src="docs/readme/cover.webp" alt="The tenders waiting for a decision, each with its score, closing date, value and eligibility" width="100%" />
</p>

## Why

GeM, the government's marketplace, alone puts out thousands of bids a day. Most are irrelevant, the useful ones hide inside 40-page PDFs, and one missed clause (turnover, a BIS licence, the delivery state, the deposit) means you can't bid at all.

Tender Desk does the slow part. Every morning it searches the portals, scores what it finds, reads the documents it can get and tells you which tenders are worth your time. You make every decision: **nothing is bid until a person approves the exact amount.**

## What you get

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/why.webp" alt="The reasons for a tender's score, each with its page number" />
      <p><b>Reasons you can check</b><br />What fits, what doesn't and what is missing. Every sentence of the write-up names its page.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/quote.webp" alt="A PDF with the quoted line highlighted, beside the facts read from it" />
      <p><b>Facts tied to the PDF</b><br />Click a fact to see its line highlighted. One that code can't find in the document is left empty.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/design.webp" alt="The buyer's drawing of a steel almirah beside the closest product in 3D" />
      <p><b>What the buyer wants built</b><br />Their drawing, sizes and materials, beside the closest product you make, in 3D.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/assistant.webp" alt="The Assistant reading three tenders and comparing them in a table" />
      <p><b>An assistant that reads for you</b><br />Ask about any tender, bid or order. To compare tenders, it reads them side by side.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/price.webp" alt="The costs of a bid, ending in the lowest safe price" />
      <p><b>The lowest safe price</b><br />Unit costs, transport, overheads, profit and GST, down to the price below which you lose money.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/result.webp" alt="A lost bid with the winner's price, the difference and how far it got" />
      <p><b>Every bid to its end</b><br />Won or lost, by how much and why. Then the order, the invoice, the payment and the deposit.</p>
    </td>
  </tr>
</table>

It also fills in the paperwork for a bid, sends reminders by email, phone and calendar, and gives each person a role. The [guide](docs/guide.md) has every page, with pictures.

## On your phone

<p align="center">
  <img src="docs/readme/phone.webp" alt="On a phone: the tenders, deciding on one, choosing a date and the menu" width="100%" />
</p>

The same desk, made for a thumb. Every menu, form and date comes up from the bottom, and a pull down puts it away.

## Watch it work

<p align="center">
  <img src="docs/readme/at-work.webp" alt="A run in progress: the sites it searched, the tender it is reading and the spending so far" width="100%" />
</p>

The log and the spending move every second. Pause a run and pick it up later from the same step. Each run has a spending limit, $5 unless you change it.

## Where it looks

| Source | What it gets |
|---|---|
| **Government portals:** CPPP, Tamil Nadu, Kerala, Maharashtra, Puducherry | the newest tenders, every morning and every 2 hours in the day |
| **Buyers' own sites:** UCO Bank, Indian Overseas Bank, Central Bank of India, Punjab National Bank, Bank of Baroda, Sports Authority of India, Telangana | the tenders and their documents, once a day |
| **Buyers' own sites, list only:** NMDC, Hindustan Aeronautics, Bharat Petroleum | the tenders, once a day |
| **[India Tenders](https://github.com/s-hari-haran/india-mcp)**, a free public list | more buyers, once a day |
| **GeM** | the bid PDFs you drop on the website, as many as you like |

GeM is by hand because it shows a CAPTCHA, and the agent never gets around one. When it submits a bid you approved, you sign in to GeM yourself; it never sees the password. [More about GeM](docs/gem.md)

## How it works

```mermaid
flowchart LR
  find["Find<br/>portals, sites,<br/>your PDFs"] --> score["Score<br/>every listing,<br/>before any download"]
  score --> read["Read<br/>PDF, Word, Excel,<br/>scans"]
  read --> check["Check<br/>code finds each<br/>quote in the PDF"]
  check --> you(["You decide<br/>and approve<br/>the price"])
  you --> bid["Bid<br/>by the agent<br/>or by you"]
  bid --> after["Follow<br/>result, order,<br/>payment"]
```

- **Models read, code decides.** Claude takes the facts out of a document. Plain code checks the quotes and compares the numbers with your company's record.
- **Two models read a scan.** The second has not seen the first one's text, and a fact from a scan is confirmed only when both agree.
- **It survives a restart.** Each step is saved to Postgres, so a run goes on from the last one finished.

The dashboard is Next.js on Vercel. The agent is LangGraph on a Node server at Render, with Postgres beside it. [Read the architecture](docs/architecture.md)

## Quickstart

You need Node 24 and an empty Postgres database.

```bash
git clone https://github.com/Maestro2903/tender-agent-nextjs.git
cd tender-agent-nextjs
npm install
createdb tender          # or any empty database
cp .env.example .env     # set DATABASE_URL and the keys
npm run dev:api          # the agent, http://localhost:8787
npm run dev              # in a second terminal: the dashboard, http://localhost:3100
```

The tables create themselves. The company in it is a made-up demo, so put in your own under Company profile.

> [!IMPORTANT]
> The daily run is on from the start, at 08:00 IST, and it spends money on your keys. Change the time and the limit under Settings, Schedule and Scoring.

Every setting, the scripts and how to put it online: [Setup](docs/setup.md)

## Good to know

- **Submitting bids on GeM by itself has only been tested on a made-up form.** Watch the first few, because a submitted bid is binding.
- **The government portals show only their 10 newest tenders** without a CAPTCHA, and not their documents.
- **Reading a tender's items, drawings and terms costs about $0.15 to $1**, so it starts when you ask.
- **It runs on free plans.** The server sleeps at night, and the free database stops after 30 days unless you move it.

The full list is in [Known limits](docs/limits.md).

## Documentation

| Page | What is in it |
|---|---|
| [Guide](docs/guide.md) | every feature and page, with pictures |
| [Architecture](docs/architecture.md) | the parts, a run step by step, how facts are checked |
| [Setup](docs/setup.md) | settings, scripts, tests, deploying, project structure |
| [GeM](docs/gem.md) | adding GeM bids, and the bidding helper |
| [Known limits](docs/limits.md) | what doesn't work yet, and why |

---

The bids, orders, prices and competitors in the pictures are made up. The tenders and buyers are real public ones; nothing here says anything about those buyers.
