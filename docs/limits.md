# Known limits

Being upfront about what doesn't work yet:

- **Bidding is untested on GeM's real signed-in pages.** It works against a made-up form.
- **Read documents costs about $0.15 to $1 for a tender** with the default models, so it starts when you ask. That is the step that lists the items, drawings and terms. A run already takes the hard facts from an uploaded PDF. Settings can make the reading automatic.
- **GeM is not collected automatically at the moment.** The search is built in, but GeM refuses Render and shows a CAPTCHA elsewhere, a home connection in India included ([details](gem.md#collecting-from-gem)). Until that changes, download the bid PDF in a browser and upload it under Add a tender, together with the ATC and specification files it links to: links inside an uploaded PDF are not followed. The watched folder takes the bid PDF only.
- **The free Render plan.** While the server is awake it checks the schedule every 15 minutes, and it keeps itself awake from 07:00 to 22:00 IST. At night it sleeps and takes about a minute to wake. A Vercel cron calls it every hour, day and night. It does not stay awake all night because the 750 free hours a month are shared by every free service in the Render workspace.
- **The free Render database stops working 30 days after it is created,** and is deleted 14 days after that unless you upgrade it. Set `DATABASE_EXPIRES` and the app reminds you. To move, before it stops: Settings, Data, Download backup, then `DATABASE_URL=<the new one> npm run restore -- <file>`, and set that address on Render. Keep the same `SESSION_SECRET`, and turn phone alerts on again afterwards.
- **CPPP and the state portals show only their 10 newest tenders** without a CAPTCHA, and their documents sit behind one, so those tenders are scored from their listing. Their eligibility can't be checked without the documents, so they stay in Review until you download the files and add them to the tender.
- **The buyers' own sites are read as any visitor sees them.** When a site changes its page the run says so, and that site is missing until its file in `src/agent/collect/sites/` is changed. UCO Bank shows no closing date in its list, so it comes from the PDF. Bank of Baroda asks robots not to fetch its PDFs, so only its ZIP files are read. Many of these tenders are branch interiors with civil and electrical work, not furniture alone. Older .doc and .xls files are left for a person.
- **India Tenders gives the closing day but not the hour, and no documents.** Check both on the buyer's own site; the tender page links to it. One person keeps that list, so it may stop. The run then says so and carries on.
- **Changes by a buyer are found automatically only on CPPP and the state portals.** GeM asks for a CAPTCHA, so a person looks there, and the app reminds them about tenders marked Bid or Hold.
- **Alerts on an iPhone or iPad** work only after Tender Desk is added to the home screen, which is an Apple rule.
- **Punjab National Bank and Puducherry answer only inside India,** so on the live site their pages come through Vercel in Mumbai. If you host the dashboard in another region, these two will not answer.
- **Karnataka and Bihar are not read directly.** Both ask a visitor for a CAPTCHA before showing their tenders.
- **Winning prices are not collected automatically.** The results pages ask for a CAPTCHA, so a person adds them.
- **The company data is a fictional demo** (Demo Furniture Works). Put the real record in under Company profile before using this for real bids.
