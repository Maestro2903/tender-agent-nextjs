# MAP: where everything is (read at the start of every run)

- Runtime: one Cloudflare Worker named `tender-agent` (Astro dashboard + this agent), smart placement.
  Portal requests go through the private Worker `tender-agent-egress`, pinned to Mumbai (service binding EGRESS).
- Agent code: `src/agent/` (`types.ts` = shared records, `settings.ts` = runtime settings, `graph.ts` = the LangGraph pipeline).
- Listing triage: `src/agent/score/triage.ts`. Every collected listing is scored by System 1 before any download; only "not furniture" is set aside, the rest wait in To read.
- Run director: Durable Object `TenderAgent` (`src/agent/director.ts`). One run at a time; it advances the graph in short slices on alarms.
- Checkpoints: D1 tables `checkpoints` + `checkpoint_writes`, thread id = run id. A restart resumes from the last finished step.
- Settings: D1 `settings` (one row), edited on the dashboard's Settings page.
- Tenders: D1 `tenders` (one row per tender, full record in `data`), `tender_changes`, `decisions` (people only).
- Files: Workers KV (binding FILES_KV), one folder per tender:
  - `tenders/<tender_id>/v<version>/<file_id>.pdf`   source documents (sha256 in the tender record)
  - `tenders/<tender_id>/read/<file_id>.json`        page text, capped chunks, header fields, links
- Runs: D1 `runs` (summary JSON, including cost per model) and `run_events` (the step-by-step log the dashboard shows).
- Company knowledge: D1 `company` (the record people edit on the Company page; `kb/client.json` is only its start)
  and `company_docs` (uploaded brochures, certificates, work orders, split into page-tagged passages; files in KV `company/<id>`).
- Catalogue: `src/agent/kb/catalogue.json`; 3D models in `public/kb/models/<id>.glb`.
- Portals:
  - GeM BidPlus: https://bidplus.gem.gov.in (listing API: GET /all-bids, POST /all-bids-data, GET /showbidDocument/<b_id>)
  - CPPP: https://eprocure.gov.in (GePNIC JSON feed /nggepnic_home_service: 10 newest tenders + details; browser only if the feed breaks)
  - Tamil Nadu: https://tntenders.gov.in (same GePNIC JSON feed)
- Schedule: Worker cron every 5 minutes checks the run time and reminders in Settings (IST).
