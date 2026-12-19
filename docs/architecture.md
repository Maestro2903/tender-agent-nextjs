# How Tender Desk works

This is the long version of the "How it works" section in the README. It covers the run lifecycle, each step of the graph, how claims get verified, how scoring decides a lane, what's stored where, and how the dashboard is put together.

## The big picture

There's one app Worker (`tender-agent`) and one helper Worker (`tender-agent-egress`).

```
                         ┌──────────────────────────── tender-agent (Worker) ────────────────────────────┐
 browser ── HTTPS ──────►│  Astro pages + API routes        cron */5 ─► scheduler.tick()                  │
                         │        │                                   │                                    │
                         │        └──── startRun / status ───────────►│  TenderAgent (Durable Object)      │
                         │                                            │   alarm → advance graph 45 s slice │
                         │                                            │   checkpoints → D1                 │
                         │   D1: tenders, runs, run_events, settings, company, company_docs, checkpoints  │
                         │   KV: PDFs, page text, chunks          Workers AI     Browser Run (fallback)   │
                         └───────────────────────────────┬───────────────────────────────────────────────┘
                                                         │ service binding EGRESS
                                                         ▼
                                    tender-agent-egress (placed in AWS ap-south-1, Mumbai)
                                    fetches https://*.gov.in and *.nic.in only
```

Why two Workers: GeM and the TN portal refuse requests from outside India. A Durable Object runs where it was first created, not where placement puts the Worker, so portal calls go through a tiny Worker pinned to Mumbai. Everything else (pages, D1 reads) runs in the app Worker, which uses smart placement to sit next to the database.

## A run, start to finish

1. **Start.** Either the cron finds it's past the run time in Settings (`scheduler.ts`), or someone presses Run now (`POST /api/run`). Both call `TenderAgent.startRun()`. Only one run happens at a time; a second request gets the run already going.
2. **Step.** The Durable Object sets an alarm. Each alarm runs graph steps for about 45 seconds (`SLICE_MS`). LangGraph is compiled with `interruptAfter: "*"`, so every step ends at a checkpoint, saved to D1 by `checkpointer.ts`. Then the alarm re-arms.
3. **Resume.** If a slice throws (network blip, model timeout) it retries with backoff, up to a limit. If the isolate dies mid-run, the next alarm resumes from the last checkpoint. Nothing is redone that already finished.
4. **Cancel.** Stop run sets a flag. The next alarm marks the run cancelled, but keeps the totals it reached (portals, new tenders, processed) from the last checkpoint.
5. **Cost.** Every model call records its dollars, tokens and model id in a `RunBudget`. That's saved on the run after every tender and at the end of every slice, so the Runs page shows a per-model breakdown. When the per-run budget is used up, the remaining tenders are queued for the next run, not skipped.

## The graph

`src/agent/graph.ts` builds this:

```
START → load_memory → collect ⟲ (one portal per step) → triage ⟲ (8 listings per step) → plan → next ┬→ download → read → extract → classify → explain → publish → next
                                                                                                    └→ finalize → END
```

### load_memory
Reads `src/agent/memory/MAP.md` (where things are) and `RUNBOOK.md` (purpose and hard rules) into the run. It also works out "since when" from the last successful run.

### collect
One portal per step, recall-first. Nothing is dropped because a model thinks it won't fit; only duplicates, expired tenders and unchanged known tenders drop.

- **GeM** (`collect/gem.ts`): `GET /all-bids` for the CSRF token, then `POST /all-bids-data` per keyword, a few pages each. The keyword cursor is saved in the graph state, so a long search spans several slices.
- **CPPP and Tamil Nadu** (`collect/gepnic-feed.ts`): GePNIC moved to a Vue app over a JSON service at `/nggepnic_home_service`. Two calls are open with no CAPTCHA:
  - `POST /home/get-home-page-active-tenders` gives the 10 newest tenders;
  - `POST /home/tender-details {workItemId}` gives the full public record (organisation chain, dates, value, EMD, location, document list).

  Titles are matched against the keywords, and only matches cost a detail call. If the feed changes shape, the old browser path (`collect/gepnic.ts`) takes over.
- **Pacing** (`collect/http.ts`): a cookie jar, at least 3 seconds between any two requests to a portal, a per-run request budget, and retries on dropped connections. A 403, a challenge page, a login wall or a maintenance page becomes a portal status (`challenged`, `login_required`, `down`) and an alert. It never shows up as "0 tenders".
- **Dedupe**: same ref number on another portal, or same buyer plus a close title and the same closing day, means the tender joins the existing one.

### triage
Scores every new or carried-over listing that has no score yet, so every tender on the board has one. It sends the same rubric as the full score to System 1, but the state holds only what the listing says (title, buyer, place, quantity, and the catalogue products the title matches), and no gates are checked.

What happens next is decided in code (`score/triage.ts`):

- System 1 calls it **not furniture** (category "none" with under 30% on our segments): set aside as a reject from the listing, no download. 5% of those go to the spot check instead, so a person sees some of what gets dropped.
- **Anything else** goes to **To read** (decision `queued`) with its listing score.

The "do we make it" answer only ranks the queue and never drops a tender. On a bare listing it is unreliable: the decider gave steel lockers to IS 3314, which we hold a licence for, a 10% chance. Each listing score records the rule it was judged under (`triageRules`). When the rule changes, old listing scores are judged again from their stored answers, with no model call.

Triage runs 8 listings per step, 4 at a time. If the free decision model fails, the rest of the run's listings go to the Workers AI scorer.

### plan
Picks what gets read in full this run. Tenders already read that only need a re-score or a write-up come first, then listing fits by score band (at or above the review score, then the rest), soonest deadline first within a band. Listings set aside in triage are skipped. It's capped by "Tenders per run" in Settings; what doesn't fit keeps its listing score and waits for the next run.

### download
GeM: the bid PDF, plus ATC and spec attachments linked from it, saved to KV with their sha256. GePNIC documents sit behind a CAPTCHA, so they're listed for a person instead.

### read
`read/pdf.ts` uses unpdf (pdf.js) to get per-page text and links. A page with almost no text is flagged as scanned. `read/gem.ts` strips GeM's unrelated "GeMARPTS" search block and parses the bid header (bid number, dates, turnover, experience, MSE and startup relaxations) with code. `read/chunker.ts` builds capped markdown chunks with `<!-- page: N -->` anchors.

### extract
Header fields parsed by code are kept as-is. Claude (`extract/extractor.ts`) fills in the rest with structured output. Each field comes back as `{value, quote, file_id, page}`.

### verify (inside extract and explain)
`verify/verifier.ts` checks every quote against the page text:

1. Normalise both sides (`normalise.ts`): NFKC, quotes and dashes, whitespace, ligatures, Hindi line noise.
2. Look for an exact substring on the cited page.
3. If that fails, do a fuzzy match (Sellers' algorithm) above a similarity bar.
4. If it's on a different page, it's marked `moved`. If nothing matches, it's `failed` and the claim is dropped.

The value must also appear inside its own quote, so a quote can't vouch for a number it doesn't contain.

### classify
- **Gates** (`score/gates.ts`), in code only: turnover, experience, OEM, BIS/ISI, EMD (MSE exemption), bid deadline, delivery location, order value band. Each gate is `pass`, `pass_exempt`, `fail` or `unknown`, with the tender's ask, our value, and the claim that backs it.
- **System 1** (`models/scorers.ts`): the rubric in `score/rubric.ts` (category, we make it, spec fit, quantity vs capacity, value band, geography) goes to a typed decision model. The default is Perplexity's free decider on OpenRouter, which returns a calibrated probability for each option. If it's rate-limited or down, an LLM scorer (Workers AI Llama) answers instead, and the score names the model that answered.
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
Claude writes the "why" for escalated tenders only, in sections (what's asked, what fits, what doesn't, why this decision). Every sentence needs a quote. If less than the threshold share verifies (95% by default), the write-up is hidden and the tender still shows its gates and reasons.

### publish / finalize
Each tender is saved with its scorecard and a history entry. Finalize writes the run summary, per-portal status and alerts, sends notifications (in-app, plus a Slack webhook if one is set) and stores the per-model cost.

## Ask (the chat)

`src/agent/space.ts`. For one to three tenders it builds a context from:

- **Our company profile** (`clientSummary()`): turnover by year, licences, certificates, past orders, capacity, delivery, scope.
- **Our company documents**: BM25 over the passages of every uploaded document, picking the top few that match the question.
- **The tenders**: the whole tender when it fits the budget, otherwise the chunks BM25 ranks highest for the question.

Claude answers with citation markers. Each citation's quote goes through the same verifier, and unverified ones are marked. Facts about our own company are tagged "(our profile)" and carry no citation, because they come from our record, not a tender.

## Company knowledge

`src/agent/kb/company.ts`.

- The **profile** lives in D1 (`company`, one row) and is edited on the Company page. `client.json` is only the starting point. `loadCompany()` puts the saved record into the knowledge base at the start of every run and every Ask, so the gates, System 1 and Ask all read the same facts. Saving also recomputes the 3-year average turnover and the BIS list the gates use.
- **Documents** are PDFs or text files. The bytes go to KV (`company/<id>`) and the text is split into page-tagged passages of about 1,400 characters, stored in D1 (`company_docs.passages`).

## What's stored where

**D1**

| Table | What |
|---|---|
| `tenders` | one row per tender; the full record is JSON in `data`; indexed columns for the board |
| `tender_changes`, `decisions` | version history and people's Bid / No bid / Hold calls |
| `runs`, `run_events` | run summaries (incl. per-model cost) and the step log |
| `checkpoints`, `checkpoint_writes` | LangGraph state, thread id = run id |
| `settings` | one row of runtime settings |
| `company`, `company_docs` | the company record and its documents' passages |
| `notifications`, `asks` | in-app notifications and chat history |
| `login_failures` | failed sign-ins, for the lockout |

The schema applies itself on first use (`db.ts`, bump `SCHEMA_VERSION` and append statements).

**KV** (`FILES_KV`)

- `tenders/<id>/v<version>/<file_id>.pdf`: the source documents
- `tenders/<id>/read/<file_id>.json`: page text, chunks, header fields, links
- `company/<doc id>`: uploaded company documents

## Prompts and the prompt cache

`src/agent/prompts/` holds every system prompt as markdown, with `index.ts` composing them:

```
system prompt  =  agent.md            shared: identity, working rules, tender vocabulary
               +  company profile     only for explain and Ask
               +  <task>.md           extract | explain | ask | score | browser
user turn      =  tender chunks, catalogue matches, the question   (changes every call)
```

Everything in the system prompt is stable for a deployment, so the Anthropic call marks it `cache_control: ephemeral`. In a run of 60 tenders, the extraction prompt (shared part plus the field glossary) is written to the cache once and read back for every other tender, at a tenth of the input price. The same goes for System 2. Ask also caches its first turn, so follow-up questions on the same tenders reuse the documents too.

Each call reports `cache_read_input_tokens`. The router prices cache reads at 0.1× and cache writes at 1.25×, records the cached tokens per model on the run, and the Runs page shows them. `PROMPT_VERSION` goes into every run's log, so a result can be traced back to the prompt that produced it.

The rules inside each task prompt are enforced by code, not trusted. Quotes are verified against the page, numbers must appear inside their quote, and System 1's probabilities are renormalised. So a prompt change can make the model better or worse at the job, but it can't make unverified facts reach the dashboard.

## Models

`models/router.ts` sends each role to its configured model and falls back to Workers AI when a provider has no key.

| Role | Default |
|---|---|
| System 1 | Perplexity decider (OpenRouter, free), Workers AI Llama as fallback |
| Extraction, System 2, Ask | Claude Sonnet 5.5 (structured output, server-side refusal fallback, prompt caching) |
| Browser driving (fallback only) | Workers AI Llama |

You can switch any of them on the Settings page.

## The dashboard

- Astro pages rendered on the server, one D1 round trip per page where possible (queries go out together).
- Astro's `ClientRouter` and hover prefetch make page switches client-side and near instant. A thin bar at the top shows while a page loads.
- The table pages (Board, Runs) fill the window, and only the table scrolls: a sticky header, a pinned pager, and off-screen rows skipped by the browser.
- The sidebar folds to icons (Ctrl/⌘ B) and the choice is remembered in a cookie.
- Toasts for saves and for new notifications, which are polled every 30 seconds.
- The PDF viewer draws the document with PDF.js (pdfjs-dist), so it looks the same in every browser and on phones: pages fit the width, stay sharp on retina screens and scroll as one column, drawn only as they come near. Next to it are the facts read from that document; clicking one jumps to its page and highlights its quote using PDF.js's text layer. Open in new tab (the browser's own viewer, for search and print) and Download are always there.
- 3D products use Google's `model-viewer` on a dark studio backdrop. The product thumbnails are rendered from the same models.

## Sign-in

`src/middleware.ts` gates every page and API route. The login ID and password are Worker secrets (`DASHBOARD_USER`, `DASHBOARD_PASSWORD`), compared in constant time. The session is an HMAC-signed cookie (`SESSION_SECRET`, HttpOnly, SameSite=Lax, Secure on https) that lasts 30 days. Rotating `SESSION_SECRET` signs everyone out.

- **Demo login** (optional, `DEMO_USER` and `DEMO_PASSWORD`): a read-only login to share, on a resume for example. The middleware refuses every change it tries with a 403 (sign out and Ask are the only posts it may make), Ask is capped at 20 questions a day, opening a tender doesn't mark it opened, and the Run now button is hidden. The sidebar labels it "Read-only demo".
- **Lockout** (`lib/login-limit.ts`): after 8 failed tries from one address in 15 minutes, or 60 from everywhere, the form stops checking passwords until the window passes. Failures are counted in D1, so parallel guesses can't race past the count.
- **Cross-site posts**: Astro's origin check blocks them.
- **Headers** on every response: no framing by other sites, `nosniff`, HSTS, a strict referrer policy, and no camera, microphone or location.
- **Egress Worker**: reached only through the service binding (`workers_dev` and preview URLs are off), so it can't be used as an open proxy.

## Hard rules the agent follows

Straight from `RUNBOOK.md`:

- A CAPTCHA, bot challenge, login page or maintenance page stops the portal and alerts a person. Never solve it, bypass it or retry around it.
- At most one request every 3 seconds per portal, inside a per-run budget.
- No claim without a quote, no quote without a page, no page without a file hash. Unverified means unknown, which means review, never reject.
- GeM dates carry a wrong "Z"; they're IST.
- The agent never writes the decision fields. Only a person sets Bid / No bid / Hold.
