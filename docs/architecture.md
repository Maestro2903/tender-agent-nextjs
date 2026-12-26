# Architecture

How Tender Desk is put together: the parts and how they talk, a run from start to finish, each step of the graph, how a tender is read and checked, and the rules the agent follows.

## The parts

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

**Two sites answer only inside India.** Punjab National Bank and Puducherry drop every connection from abroad, and Render's nearest server is in Singapore. For these two the agent asks `/api/india` on the dashboard, which Vercel runs in Mumbai. That route needs the secret both sides share, fetches from these two addresses only (`src/lib/india.ts`), and refuses to follow them anywhere else. On a computer in India the agent asks the sites itself.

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

Every step is checkpointed to Postgres. After a deploy, a crash or a sleep, the run continues from the last finished step. 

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

## A run, start to finish

1. **Start.** Either the cron finds it's past the run time in Settings (`scheduler.ts`), or someone presses Run now (`POST /api/run`). Both call `TenderAgent.startRun()`. Only one run happens at a time; a second request gets the run already going.
2. **Step.** The director runs graph steps one after another. LangGraph is compiled with `interruptAfter: "*"`, so every step ends at a checkpoint, saved to Postgres by `checkpointer.ts`. The director works in passes of about 45 seconds and starts the next one itself.
3. **Resume.** If a step throws (network blip, model timeout) it retries with backoff, up to a limit. If the server stops mid-run, the next start resumes from the last checkpoint. Nothing is redone that already finished.
4. **Pause.** Pause sets a flag beside the run in `agent_state`, and the director stops after the step it is on. The row and the checkpoint stay, so a paused run survives a restart and Resume goes on from that step. It keeps its place as the current run: no other run starts meanwhile. A paused run does not keep the server awake.
5. **Cancel.** Stop sets a flag. The director then marks the run cancelled, but keeps the totals it reached (portals, new tenders, processed) from the last checkpoint.
6. **Cost.** Every model call records its dollars, tokens and model id in a `RunBudget`. That's saved on the run after every tender and at the end of every pass, so the run's page shows a per-model breakdown. When the per-run budget is used up, the run stops there and the remaining tenders wait for the next one, which takes each up at the step it had reached. Tenders over the "Tenders per run" limit wait too.
7. **Live.** What the run is doing this second ("900 of 2,153 tenders read") and what it has paid so far are kept in memory (`src/agent/now.ts`), because a run goes on in one process; the database hears of both only between steps. The run's page asks `/api/run/status` every second for new log lines and these two, the sidebar does the same on every other page, and both stop while the tab is hidden. The totals on the page are drawn again by the server when they change.

### Fitting in 512 MB

Render's free plan restarts a server that passes 512 MB. pdf.js unpacks every picture on a page, hundreds of MB for some scanned tenders, and Node gives little of it back. So `read/pdf.ts` opens each PDF in a thread of its own (`read/pdf-worker.mjs`), one at a time, and the memory goes when the thread ends. `npm run start:api` also keeps Node's own heap small. The same 15 real PDFs that took the server to 669 MB now peak at 363 MB.

A PDF that is still too heavy is left for a person: when its thread runs out of memory, or when the server stopped twice while opening it (`TenderStore.opening`), so that one file cannot stop a run again and again.

## The graph

`src/agent/graph.ts` builds this:

```
START → load_memory → collect ⟲ (one portal per step) → triage ⟲ (8 listings per step) → plan → next ┬→ download → read → extract → classify → explain → publish → next
                                                                                                    └→ brief → finalize → END
```

### load_memory
Reads `src/agent/memory/MAP.md` (where things are) and `RUNBOOK.md` (purpose and hard rules) and logs their size with the prompt version. It also works out "since when" from the last successful run, for the GeM search.

### collect
One portal per step, recall-first. No model drops anything here. Code keeps the titles that match the keywords in Settings, and leaves out duplicates, expired tenders and unchanged known ones.

- **GeM** (`collect/gem.ts`): off by default, because GeM refuses Render and, since late December 2026, shows a CAPTCHA to a home connection too, so its bids are uploaded as PDFs. It last worked from a person's own computer on 19 December 2026. Where it answers: `GET /all-bids` for the CSRF token, then `POST /all-bids-data` per keyword, a few pages each. The keyword cursor is saved in the graph state, so a long search spans several passes.
- **CPPP, Tamil Nadu, Kerala, Maharashtra and Puducherry** (`collect/gepnic-feed.ts`): GePNIC moved to a Vue app over a JSON service at `/nggepnic_home_service`. Two calls are open with no CAPTCHA:
  - `POST /home/get-home-page-active-tenders` gives the 10 newest tenders;
  - `POST /home/tender-details {workItemId}` gives the full public record (organisation chain, dates, value, EMD, location, document list).

  Titles are matched against the keywords, and only matches cost a detail call. If the feed changes shape, the old browser path (`collect/gepnic.ts`) takes over, if Browserbase keys are set.
- **India Tenders** (`collect/directory.ts`): a free public MCP server with tenders of banks, government companies and Bihar, asked once a day in the full run. Portals the agent reads itself are left out, only new or moved tenders cost a detail request, and an id that does not name a real site is dropped. It gives the closing day without the hour, so a tender stays open until that day ends and its page says the hour is not given. When the list is away the run is still a good one.
- **Buyers' own sites** (`collect/sites/`): ten sites that show their tenders to any visitor, once a day in the full run. `sites.ts` has one entry each (its list, and how its files are reached), `page.ts` the small tools for tables, links, form values and dates, and `index.ts` keeps what matches and downloads the files.
  - A site is added only when a visitor gets its list without a CAPTCHA or a sign-in. An address behind the page that answers without one does not count, and a site's robots.txt is followed.
  - Requests carry the agent's own name, not a browser's. Files are fetched only from the site itself.
  - A list with nothing readable on it is `drifted`, not "0 tenders". One site away does not spoil the run; a person hears of it once, on the third run in a row that a working site fails.
  - Building work on Telangana counts only when its title says furniture.
- **Daytime checks** (`daycheck.ts`): every 2 hours after the morning run (Settings, Schedule) until 21:00, the 15-minute check reads the 10 newest tenders of each GePNIC portal. Finding nothing leaves no run behind. Finding something starts a run with trigger `check` for just those tenders, scored from their listing first. These runs do not count as the morning run, nor in the usual number of listings a portal shows.
- **Pacing** (`collect/http.ts`): a cookie jar, at least 3 seconds between any two requests to a portal, a per-run request budget, and retries on dropped connections. A 403, a challenge page, a login wall or a maintenance page becomes a portal status (`challenged`, `login_required`, `down`) and an alert. It never shows up as "0 tenders".
- **Dedupe**: same ref number on another portal, or same buyer plus a close title and the same closing day, means the tender joins the existing one.

### triage
Scores every new or carried-over listing that has no score yet, so nearly every open tender has one. It sends the same rubric as the full score to System 1, but the state holds only what the listing says (title, buyer, place, quantity, and the catalogue products the title matches), and no gates are checked.

What happens next is decided in code (`score/triage.ts`):

- System 1 calls it **not furniture** (category "none" with under 30% on our segments): set aside as a reject from the listing, no download. 5% of those go to the spot check instead, so a person sees some of what gets dropped.
- **Anything else** goes to **To read** (decision `queued`) with its listing score.

The "do we make it" answer only ranks the queue and never drops a tender. On a bare listing it is unreliable: the decider gave steel lockers to IS 3314, which we hold a licence for, a 10% chance. Each listing score records the rule it was judged under (`triageRules`). When the rule changes, old listing scores are judged again from their stored answers, with no model call.

Triage runs 8 listings per step, 4 at a time. If the free decision model fails, the rest of the run's listings go to Claude Haiku.

### plan
Picks what gets read in full this run. Tenders already read that only need a re-score or a write-up come first, then listing fits by score band (at or above the review score, then the rest), soonest deadline first within a band. Listings set aside in triage are skipped. A tender without documents is not taken again just for a write-up, since there is nothing to write it from. It's capped by "Tenders per run" in Settings; what doesn't fit keeps its listing score and waits for the next run.

### download
GeM: the bid PDF, plus ATC and spec attachments linked from it, saved to Postgres with their sha256. Buyers' own sites: up to 8 files for a tender, from the site or inside its ZIP files, whose sizes are checked before anything is unpacked. The words of Word and Excel files are set again as a plain PDF (`read/office.ts`), so the reader, the quote check and the viewer treat them like any other document; its first line says that pictures and layout are only in the original. What cannot be read is listed for a person. GePNIC documents sit behind a CAPTCHA, so a link to the portal is kept for a person instead. Links inside a PDF that someone uploaded are not followed.

### read
`read/pdf.ts` uses unpdf (pdf.js) to get per-page text and links. A page with almost no text is flagged as scanned. `read/gem.ts` strips GeM's unrelated "GeMARPTS" search block and parses the bid header (bid number, dates, turnover, experience, MSE and startup relaxations) with code. `read/chunker.ts` builds capped markdown chunks with `<!-- page: N -->` anchors.

Scanned pages, and pages of the buyer's own documents that carry a drawing, go to `read/ocr.ts`. The first model turns the page upright if it must and transcribes it; Claude Sonnet boxes the drawings. At most 40 pages are looked at for one tender. A second model, by default from another company, transcribes the scan without seeing the first text. Both texts are stored. The verifier accepts a quote from a scan only when the second text has every number and nine in ten words of it; an empty text never agrees with a full one. The readers are set in Settings and go through OpenRouter; when it refuses (no credit, busy), Claude Sonnet and Haiku take over. Read documents says so when the reason is credit or a key. Scans may use half of a run's budget, and 60% in Read documents, so scoring always has the rest.

### extract
Header fields parsed by code win when their quote verifies. Claude (`extract/extractor.ts`) fills in the rest with structured output. Each field comes back as `{value, quote, file_id, page}`.

### verify (inside extract and explain)
`verify/verifier.ts` checks every quote against the page text:

1. Normalise both sides (`normalise.ts`): NFKC, quotes and dashes, whitespace, ligatures, words split at a line end.
2. Look for an exact substring on the cited page.
3. If it is on another page of the same file, it's marked `moved`, and counts.
4. A near match (Sellers' algorithm) on the cited page or its neighbours is marked `fuzzy`, and never counts as verified.
5. Otherwise it's `not_found`.

Every number in the value must also stand in its quote, so a quote can't vouch for a number it doesn't contain. Words and yes or no answers are not compared. So the check proves that the text is on the page, not that the model understood it.

### classify
- **Gates** (`score/gates.ts`), in code only: turnover, experience, OEM, BIS/ISI, EMD (MSE exemption), bid deadline, delivery location, order value band. The values come from the step before; delivery place and order size can only send a tender to review, never rule it out. For BIS, every standard the tender names must be covered by a licence that still runs: none is a fail, some or one that ran out is for a person to decide. Each gate is `pass`, `pass_exempt`, `fail` or `unknown`, with the tender's ask, our value, and the claim that backs it.
- **System 1** (`models/scorers.ts`): the rubric in `score/rubric.ts` (category, we make it, spec fit, quantity vs capacity, value band, geography) goes to a typed decision model. The default is Perplexity's free decider on OpenRouter, which returns a calibrated probability for each option. If it's rate-limited or down, an LLM scorer (Claude Haiku) answers instead, and the score names the model that answered.
- **Score** (`score/scorer.ts`): weighted rubric answers make a score out of 100. A missing answer keeps the range open (`scoreMin`–`scoreMax`) instead of counting as zero.
- **The lane**, decided in code:

| Condition | Lane |
|---|---|
| any gate fails | ineligible |
| a gate unknown, or a decisive question unanswered | review |
| closes inside the prep buffer | expiring |
| score ≥ shortlist score and confidence ≥ the floor | shortlist |
| score ≥ review score, or low confidence | review |
| low-confidence reject | reject (sent to System 2 for a second look) |
| random sample of confident rejects | spot check |
| everything else | reject |

Before the full read, a tender sits in **To read** (`queued`) with a listing score, or in reject or spot check if triage set it aside.

### explain
Claude writes the "why" for escalated tenders only (shortlisted, expiring, close calls and unanswered gates) whose documents are stored, and for at most half of a run's tenders, in sections (what's asked, what fits, what doesn't, why this decision). Every sentence needs a quote. If less than the threshold share verifies (95% by default), the write-up is hidden and the tender still shows its gates and reasons.

### brief
Runs once every tender is scored. With "Read documents automatically" on in Settings, it hands the open tenders in Shortlist, Review and Expiring whose documents were not read yet to the document reader (see below). It is off by default.

### publish / finalize
Each tender is saved with its scorecard. Finalize writes the run summary, per-portal status and alerts, sends notifications and stores the per-model cost.

## Assistant (the chat)

`src/agent/assistant.ts` is a lead agent (Claude, with the SDK's tool runner) and `src/agent/tools.ts` is what it can do.

- **Looking things up:** tenders, one tender, its pages, its history, the calendar, bids, orders and deposits, past prices, costs, our products and our documents. A tool the person's role may not use is not offered to the model.
- **Readers.** For a question about several tenders the lead calls `study_tenders`: a separate reader goes through each tender's documents at the same time (`src/agent/space.ts`), sees no other tender, and reports with quotes that code checks against the page. The lead writes one answer from the reports. This is the supervisor and researchers pattern of LangChain's Open Deep Research, with its rule of one agent unless the work splits. A reader that fails is reported and the others carry on. At most 4 at once and 6 for a question, 2 for the demo login.
- **Limits:** 14 rounds, 24 look-ups and $1.50 for a question. After 24 look-ups or $1.50 each tool answers "enough, write what you have", so the total can end slightly above that. If it is still looking things up after 14 rounds, it stops and asks for a narrower question.
- **Actions** are only suggested. `suggest_action` makes a card (a reminder, a note, checklist items, or having documents read) whose address and shape come from code. The model writes the words, and the person sees them before pressing. The person's click sends it with the person's own permissions, once. The assistant cannot decide, price or submit, so an instruction hidden in a tender has nothing to act with.
- **Citations:** a page mark becomes a link only when that page was read during this answer. Anything else shows as unverified.
- **On screen:** `/api/ask` answers with a line of JSON for each event (a step, words, the checked answer), so look-ups and the draft show as they happen. Page marks are left out of the draft and appear once checked. Stopping cuts the connection, which stops the lead agent. Rewording a question replaces it and what followed, once the new answer is in.

## Read documents

The button on a tender does not start a run. `src/agent/reading.ts` keeps one row per tender in `readings`, with its own budget (Settings, default $2), at most two at a time on Render and four elsewhere. What a person asked for goes before what the agent queued itself. A second click joins the reading that is going. After a restart it continues; pages already read are stored and not paid for again. The page asks `/api/tenders/:id/activity` while something is going on, and shows progress, a lost connection, a stop or a failure in place.

Once the pages are read, `extract/brief.ts` lists the products a few pages at a time (one long answer skips rows), merges what several schedules repeat, then reads the details five products at a time. Code checks each quote, checks that a count stands in the row it is claimed from, and adds the counts up. If the sum is not the "Total Quantity" GeM prints, it goes through again page by page, then reads the bid's own list. A mismatch that is left is shown on the tender.

"Score again" does use a run. If one is going, the tender waits in `meta.waiting_tenders` and gets its own run right after.

## Inbox and notifications

`server/inbox.ts` works the inbox out on every request: bids to finish, undecided tenders in Shortlist, Review or Expiring that close within 7 days, licences and certificates that run out within 60, a failed last run. Only snoozes are stored, per person, and nothing stays snoozed past the last day before it closes. Notifications are a log of what happened; a finished run with nothing shortlisted is logged as read.

`src/agent/notify.ts` is the one way out. Every notification is kept in the app. Alerts, deadlines and reminders also go to devices that turned them on. `NOTE_NEEDS` in `src/lib/access.ts` says which role may see which kind: orders and deposits, bids, runs, licences and faults only reach people who may open those parts, in the app and on their devices. A Slack webhook, if set, gets every notification. Email carries alerts, deadlines and the reminders people set at once; the morning summary lists open bids and tenders to decide. In an open page new ones appear as toasts in one stack; several at once become one that says how many.

## Bids

`src/agent/bids/` and `helper/`. A bid moves through price, approved, working, (needs a person), submitted, and then to its result ([after the documents are read](#after-the-documents-are-read)). The price options come from code: the product's price range times quantity, and none at all if any line has no price. An approval is for one amount and one version of the tender.

The watched folder (`npm run watch`, `helper/watch.ts`) sends new PDFs from one folder to `/api/helper/pdf`; the GeM box on the Add a tender page sends them to `/api/tenders/gem`, which does the same without a program on anyone's computer. Code reads the bid number, buyer and dates GeM printed; a file without a GeM bid number is refused, and so are a number that is already known and a closing date that has passed. When a buyer's own site had already pointed to that GeM bid without its PDF (NMDC does), the PDF joins that tender and it is scored again.

The helper (`npm run bid`) runs on a person's computer with its own Chrome profile and reaches only `/api/helper/*`, with `HELPER_TOKEN`. In `helper/driver.ts` the model picks steps and the code decides whether each is allowed: it cannot type text, tick a declaration, pay, or use the final button until the bid number, the amount and the live approval all match. It knows buttons by their names. The text of the pages goes to Claude; what is typed into a box is replaced by "filled in", except the price.

## Company knowledge

`src/agent/kb/company.ts`.

- The **profile** lives in Postgres (`company`, one row) and is edited under Company profile. `client.json` is only the starting point. `loadCompany()` puts the saved record into the knowledge base at the start of every run and every question, so the gates, System 1 and the Assistant all read the same facts. Saving also recomputes the 3-year average turnover and the BIS list the gates use.
- **Documents** are PDFs or text files. The bytes go to the `files` table (`company/<id>`) and the text is split into page-tagged passages of about 1,400 characters, stored in Postgres (`company_docs.passages`).

## What's stored where

Everything is in one Postgres database: tenders, version history, people's decisions, runs and their logs, the company record, staff logins, roles, bids, orders, deposits, costs, past prices, products, document readings, reminders, notifications, chats, the history of changes, faults, settings, checkpoints, and the files themselves (table `files`: PDFs, their read text, company documents). The schema is in `src/agent/db.ts` and applies itself.

## Prompts and the prompt cache

`src/agent/prompts/` holds the main system prompts as markdown (scans, items and terms, company files and the bidding helper keep theirs beside their code), with `index.ts` composing them:

```
system prompt  =  agent.md            shared: identity, working rules, tender vocabulary
               +  company profile     only for the jobs that need it: write-ups and the Assistant
               +  <task>.md           extract | explain | assist | ask | score | browser
user turn      =  tender chunks, catalogue matches, the question   (changes every call)
```

The system prompt stays the same until someone edits the company profile, so the Anthropic call marks it `cache_control: ephemeral`. In a run of 60 tenders, the extraction prompt (shared part plus the field glossary) is written to the cache once and read back for every other tender, at a tenth of the input price. The same goes for System 2.

Each call reports `cache_read_input_tokens`. The router prices cache reads at 0.1× and cache writes at 1.25×, records the cached tokens per model on the run, and Activity shows them. `PROMPT_VERSION` goes into every run's log, so a run's results can be traced back to the prompts behind them. Read documents and the Assistant do not log one.

Code does not trust the prompts for what matters most: quotes are verified against the page, numbers must appear inside their quote, and System 1's probabilities are renormalised. A hard fact that fails is left empty; an item or a term that is doubtful is shown marked Check.

## Models

Most jobs' models are settings. By default Claude Sonnet 5.5 extracts, writes and answers, Perplexity's free decider scores (System 1), Gemini 3.8 Flash and GPT-5.6 Luna read scans, and Claude Haiku 5.5 steps in when the decider is down or its key is missing. The Assistant's lead agent is always a Claude model.

## 3D products

`scripts/models/build.py` makes the models in Blender from the sizes in `catalogue.json` and writes them to `public/kb/models`, in metres, standing on the floor. Seven start from an MIT-licensed collection. Pages show a picture first; `src/lib/scene3d.ts` (three.js) loads only when someone opens a model, and `src/lib/viewer.ts` is the window around it. The sizes drawn on a model are the product's own numbers, not measured from the mesh.

## Screens

One set of pages for every width. `src/styles/touch.css` holds what changes: up to 767 px a bar at the bottom and most tables as cards, from 768 to 1100 px the sidebar as icons, and on any touch screen about 40 to 44 px to tap and 16 px in fields. Opening a record from a list stores that list's address and order for the tab, which is what the back arrow and the `‹ ›` buttons use.

**Sidebar.** `SideMenu.tsx` is the one menu behind both corners: `WorkspaceMenu.tsx` at the top for the company, whose name comes from the company profile, and `AccountMenu.tsx` at the bottom for the person. An entry is there only when the person's role opens that page. The numbers beside the pages refresh every 30 seconds, and a run's stage, time and spending every second.

**On a phone** the bar at the bottom holds the five things used most. Its last button opens `MoreSheet.tsx`, a panel that rises from the bottom with every other page, the agent and the account.

**What opens where.** One rule for everything that opens over a page:

| Kind | Used for | Examples | Built in |
|---|---|---|---|
| **Dialog** in the middle, as tall as its content | a short task: up to five fields, a file, a list to paste | Add a document, Add person, Add the payment | `Sheet.tsx` |
| **Panel** from the right, the page still in view | a long record | Edit details, an order, a product, a price | `Sheet.tsx` with `side` |
| **Question** in the middle | what cannot be undone, and approving a price | Approve ₹4,87,500?, Leave without saving? | `lib/confirm.ts` |
| **Popover** at its button | a choice, a menu, one small form | Decide, Compare, the calendar, row menus | `Pop.tsx`, `Menu.tsx`, `DateInput.tsx` |
| **Undo** in a message, no question | what can be taken back | deleting a product, a note, a reminder | `lib/toast.ts` |

A box that shows something only once, such as a new password or recovery codes, closes with its own button and in no other way (`once`). A form with something typed in it asks before it closes. A question starts on Cancel, and a press beside it does nothing, so it is never answered by accident. Behind a dialog or a question the page is dimmed more than beside a panel, and it does not scroll. Each goes away the way it came (`src/lib/leaving.ts`, `src/styles/leaving.css`), or at once for people who asked their system for less motion. On a phone all of them except search come from the bottom: `src/styles/phone.css` gives them that shape, and `src/lib/phone.ts` one pull down that closes them.

**Fields.** `FieldForm.tsx` draws every record's form. Numbers take only digits and are grouped the Indian way as they are typed (`NumberInput.tsx`), and a day or a time can be typed in any usual way or chosen (`DateInput.tsx`). How typed text is read is in `src/lib/typed.ts`. Help stands under a field; a hint inside one is only ever a format, and `test/fields.test.ts` checks that.

**Lists.** Inbox, Tenders, Bids, Orders, Products, Past prices, Activity and Trash share one frame: `<Page fill>` makes the page as tall as the window, `.boardbar` holds the tabs and the search (Activity and Trash have none), and only `.scrollbody` inside the card scrolls, so the column names and the paging stay put. `ListPager.tsx` pages lists that are already in the browser, `Pager.tsx` those the server pages. `Ticks.tsx` gives Bids, Orders, Products and Past prices their tick boxes, with Shift for a range, and the bar that acts on the ticked rows; Inbox and Tenders have their own. The ones from `Ticks.tsx` are hidden up to 767 px. Up to 900 px wide the page itself scrolls.

**Assistant on a phone.** The chat fills the screen under its own bar, with past chats and tenders in side drawers. Its height follows the visible part of the screen, so that the keyboard does not cover the question box.

Moves between pages use React's `ViewTransition` (`src/components/PageMotion.tsx`, `src/styles/motion.css`): into a record from the right, back from the left, and a plain fade between sidebar pages. Links say which with `transitionTypes`. Products load when the pointer reaches them, so their picture can travel to the page; tenders do not, because loading one marks it as opened.

## Backups and alerts

`src/agent/backup.ts` writes every table except failed sign-ins and the devices that get alerts, at one moment in time, as compressed lines of JSON with a count at the end; a file without that count is refused. A restore goes into an empty database in one transaction. `src/agent/mail.ts` writes the emails and `src/web/gmail.ts` sends them from Vercel. The calendar feed (`server/data.ts`) is public but its address holds a random key, which Settings can replace.

## Sign-in

A login ID and password, checked on the backend, with a signed cookie that lasts 30 days. Eight failed tries from one address, or 60 in total, lock the form for 15 minutes. The optional demo login can look at almost everything (not people, roles, history, backups or alert addresses) and ask 20 questions a day, but change nothing. Questions are counted before they are answered, in `ask_days`, so deleting a chat does not give any back.

Staff have their own logins (`src/agent/people.ts`): a scrypt hash, a one-time password they must replace, and a role. Four roles are ready-made and fixed in code; others are made in Settings and kept in the table `roles`.

`src/lib/access.ts` is the one list of permissions. The gate in `server/index.ts` looks up what each address needs before the route runs, and refuses any change that is not listed there; a test checks that every route that changes something has a rule. Pages that mix areas, such as a tender or the inbox, leave out the parts a role cannot see. The same goes for notifications, phone alerts, and the log and cost of a run. The Assistant can read out bids, products and the company record, so a role that may use it sees those too. Nobody can give, edit or take over access they do not have themselves. A change to what a role allows applies to the next request. Giving someone another role or a new password, or switching the login off, ends their session.

**Two steps.** `src/agent/two-step.ts` is TOTP (RFC 6238). With it on, the right password only sets a sealed cookie good for 5 minutes, and `/login/code` asks for the code. A code works once, and wrong ones are counted like wrong passwords. The app's secret is encrypted with a key made from `SESSION_SECRET`; recovery codes are kept as hashes, so they still work if that secret changes. An admin can turn it off for someone who lost a phone; for the main login, start the server once with `TWO_STEP_RESET=main`. Approving a price needs it unless that rule is switched off in Settings, Sign-in.

**History.** `server/index.ts` writes a line to `audit` for the changes people make, except personal ones such as reminders, snoozes and chats, and edits to notes and checklists. A route can describe itself with `c.set("audit", …)`, with old and new values; otherwise `src/agent/audit.ts` has words for its address. Addresses that hold a secret are written only as changed. The newest 20,000 lines are kept.

## After the documents are read

**Changes by the buyer** (`src/agent/watch.ts`). The 15-minute check asks CPPP and the state portals about up to six tenders at a time: every 3 hours when one closes within 3 days, every 6 when someone chose Bid or Hold, daily for the undecided ones in Shortlist, Review and Expiring, and never during a run. The answer is compared with the last one. A difference makes a new version, pins the new closing date over the one in the old PDF, and raises an alert. An answer about another tender is thrown away. Tenders marked Bid or Hold that only a person can check bring a reminder after 3 days, or 1 day when closing is near.

**Bids** (`src/lib/bids.ts`, `src/agent/bids/store.ts`). Each bid has a page, `/bids/:tenderId`. `bidState()` works out where it stands from what is stored: waiting for a person, ongoing, won, lost or closed. A submitted bid can carry the buyer's stage and our position by price (L1 is the lowest). A lost one takes a reason from a fixed list, a note, and the winner's price, which is kept under Past prices as well. A cancelled tender is not counted in the win rate, and a bid that was never sent before the closing time shows as missed.

**Orders and deposits** (`src/lib/orders.ts`, `server/orders.ts`). A bid marked won gets an order. Its state is worked out from its dates and never stored, so it cannot be out of step with them. Each order has a page, `/orders/:tenderId`: the next step on top, then progress, items, payment and deposits, with the buyer, the tender and the history of changes beside them. A bid that only has a deposit opens there too, and alerts about either lead to it. EMD is ready to ask for once the bid is lost or withdrawn, or the order is paid.

**Alerts on devices** (`src/agent/push.ts`, `public/sw.js`). Web Push, with a key pair the server makes once and keeps encrypted. The service worker shows alerts and stores no pages. Only the browsers' own push services are ever called.

## When something breaks

`src/agent/problems.ts` keeps faults in the table `problems`: errors a route did not expect, the 15-minute check failing, and pages that broke in someone's browser (`src/lib/report.ts`). The same fault is one row with a count, whatever tender it happened on. A new one, or one that returns after being marked fixed, raises an alert. Email addresses, query strings and the usual shapes of keys and passwords are removed before anything is stored.

If the day's run has not started three hours after its time, that is an alert too. `/health` answers while the server is up and is what Render asks; `/health/deep` also checks the database and the schedule, says only working or not, and is asked hourly from 07:15 to 21:15 IST by `.github/workflows/monitor.yml`. When that fails, GitHub emails the owner.

## Working a bid

- **Costs** (`src/lib/cost.ts`): plain sums, the same on the page and the server. A line without a cost keeps the result blank rather than counting as free.
- **Past prices** (`src/lib/prices.ts`, table `awards`): typed or pasted by people. A bid marked won adds its own price, a lost one the winner's when it is known, and undoing the result removes it. Portals show prices with GST, so our range is compared with GST added.
- **Papers** (`src/agent/paperwork.ts`): `pdf-lib` draws them from the company record and the verified fields. Our own notes, such as the states we serve, never go in, and neither does the price.

## Hard rules the agent follows

Straight from `RUNBOOK.md`:

- A CAPTCHA, bot challenge, login page or maintenance page stops the portal and alerts a person. Never solve it, bypass it or retry around it.
- At most one request every 3 seconds per portal, inside a per-run budget.
- No claim without a quote, no quote without a page, no page without a file hash. Unverified means unknown, which means review, not reject. The one exception: turnover and experience pass when a confirmed MSE or startup relaxation covers them.
- GeM dates carry a wrong "Z"; they're IST.
- The agent never writes the decision fields. Only a person sets Bid / No bid / Hold.
