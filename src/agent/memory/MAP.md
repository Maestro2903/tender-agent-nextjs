# MAP: where everything is (read at the start of every run)

- Runtime: a Node server on Render (`server/index.ts`, this agent and the API). The dashboard is a Next.js app on Vercel (`src/app/`).
- Agent code: `src/agent/` (`types.ts` = shared records, `settings-options.ts` = settings and defaults, `graph.ts` = the LangGraph pipeline).
- Listing triage: `src/agent/score/triage.ts`. Every collected listing is scored by System 1 before any download; only "not furniture" is set aside, the rest wait in To read.
- Run director: `src/agent/director.ts`. One run at a time; it advances the graph step by step.
- Checkpoints: Postgres tables `checkpoints` + `checkpoint_writes`, thread id = run id. A restart resumes from the last finished step.
- Settings: table `settings` (one row), edited on the dashboard's Settings page.
- Tenders: table `tenders` (one row per tender, full record in `data`), `tender_changes`, `decisions` (people only).
- Files: table `files`, keyed like folders:
  - `tenders/<tender_id>/v<version>/<file_id>.pdf`   source documents (sha256 in the tender record)
  - `tenders/<tender_id>/read/<file_id>.json`        page text, capped chunks, header fields, links
- Runs: table `runs` (summary JSON, including cost per model) and `run_events` (the step-by-step log the dashboard shows).
- After a decision: `bids` + `bid_events`, `orders`, `deposits`, `awards` (past winning prices), `costs`, `audit` (who changed what).
- Assistant: `src/agent/assistant.ts` (lead agent), `tools.ts` (what it can look up or suggest), `space.ts` (a reader for one tender).
- Company knowledge: table `company` (the record people edit on the Company page; `kb/client.json` is only its start)
  and `company_docs` (uploaded brochures, certificates, work orders, split into page-tagged passages; files under `company/<id>`).
- Catalogue: `src/agent/kb/catalogue.json`; 3D models in `public/kb/models/<id>.glb`.
- Portals:
  - GeM BidPlus: https://bidplus.gem.gov.in. Off: it refuses Render's network and shows a CAPTCHA elsewhere. People upload its bid PDFs.
  - CPPP: https://eprocure.gov.in (GePNIC JSON feed /nggepnic_home_service: 10 newest tenders + details; browser only if the feed breaks)
  - Tamil Nadu: https://tntenders.gov.in, and Kerala, Maharashtra and Puducherry (same GePNIC JSON feed; addresses in `settings-options.ts`)
- Schedule: checked every 10 minutes from 07:00 to 22:00 IST, and hourly at night by a Vercel cron that wakes the server (run time and reminders in Settings, IST).
