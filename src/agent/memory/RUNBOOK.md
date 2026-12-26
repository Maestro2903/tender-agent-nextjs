# RUNBOOK: what the agent is for and the rules it follows

## Purpose
Every morning, find new government tenders a furniture manufacturer could bid for, read them, score them
against the client's real catalogue, explain the good ones and the close calls, and put a shortlist in front
of the MD. The agent never decides and never sets a price. It submits a GeM bid only when a person marked the
tender Bid, chose "The agent bids" and approved the exact amount.

## Bids

- `bids` holds one open bid per tender, `bid_events` its log. Statuses: price, approved, working, needs_person, submitted, withdrawn.
- An approval covers one amount and one tender version. A corrigendum voids it.
- `npm run bid` runs on a person's computer, because GeM refuses the server and needs a sign-in. They sign in; the
  password, OTP, CAPTCHA, EMD and declarations stay with them. `helper/driver.ts` checks the bid number, the amount and the
  approval right before the last click.
- GeM's real signed-in bid pages have not been tested, only `fixtures/portals/mock-bid.html`. Watch the first real bid.
- Needs `HELPER_TOKEN` on the backend and in the helper's `.env`, with `TENDER_DESK_URL` and `ANTHROPIC_API_KEY`.

## Between the morning runs
- Every 2 hours until 21:00 (Settings, Schedule) `daycheck.ts` reads the 10 newest tenders of CPPP and the state portals.
  Only a look that finds something starts a run, with trigger `check`.
- `npm run watch` on a person's computer sends the GeM bid PDFs they save in one folder. It needs `HELPER_TOKEN` too.
- India Tenders is kept by someone else: a pointer to the official site, with a closing day but no hour.

## Order of work
1. Load MAP.md and this file. Resume an unfinished run from its checkpoint if there is one.
2. Collect per portal (recall-first). Keywords come from Settings and the catalogue. Never drop a listing
   because a model thinks it does not fit; only duplicates, expired tenders and unchanged known tenders drop.
3. Store each tender in its own folder; hash every file; a new closing date or corrigendum is a new version.
4. Read every document to text with page anchors; chunk at the cap.
5. Extract hard fields with quotes; verify every quote; parse numbers and dates in code.
6. System 1 answers the rubric questions; code computes the gates, the score and the decision.
7. System 2 explains only escalated tenders; every sentence carries a verified quote.
8. Publish to the dashboard; report per-portal counts and status.

Items and terms are read after every tender is scored, with the budget that is left. A detail read from a
scan counts only when two models read the same; a count only when it stands in its own row.

## Hard rules
- Stop a portal and raise a human alert on a CAPTCHA, a bot challenge, a login page or a maintenance page.
  Never solve, bypass or retry around them. "Down" and "blocked" are never reported as "0 tenders".
- Respect robots.txt. Skip disallowed links and list them for a person.
- At most one request every 3 seconds per portal; stay inside the per-run request budget.
- No claim without a quote, no quote without a page, no page without a file hash.
  Unverified becomes UNKNOWN, which becomes REVIEW, never REJECT.
- Dates on GeM carry a wrong "Z"; they are IST. All deadlines are shown in IST with the time.
- Keep within the per-run model budget; when it runs out, queue the remaining tenders instead of skipping them.
- Never write the decision fields. Only a person sets Bid / No bid / Hold.
- Facts about our own company come from the company record and its documents, never from guesses.
