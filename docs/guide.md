# Guide

Everything Tender Desk does, page by page, with pictures.

- [What it does](#what-it-does)
- [Using it](#using-it)
- [Pictures](#pictures)

## What it does

### Find and read

- **Collects tenders** from CPPP, Tamil Nadu, Kerala, Maharashtra and Puducherry, every morning or when you press Run now. Between runs it looks at their newest tenders every 2 hours until 21:00. It keeps the ones whose title matches your keywords. It has a GeM search too, but GeM now shows a CAPTCHA, so GeM bids go in as PDFs: drop as many as you like on the website, from any computer or phone ([more](gem.md#collecting-from-gem)).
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
- **Answers questions with a small team of agents.** A lead agent works with 14 tools. To compare tenders it sends a reader to each one at the same time, then writes one answer with the pages cited. It can suggest a reminder, a note, checklist items or having documents read, and nothing happens until you press the button ([how](architecture.md#assistant-the-chat)).

### Bid and follow up

- **Prepares the paperwork** as one PDF: covering letter, bidder's details, compliance sheet, declarations, product sheets, past orders and your certificates. What is missing stays blank, and you sign it.
- **Submits GeM bids you approve.** The agent submits that exact amount and nothing else ([how](gem.md#bidding-on-gem)).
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
- **Works on a phone**, with the main pages in a bar at the bottom, the rest under More, and every menu, form and date in a panel from the bottom that you pull down to close.

### Run it

- **Tracks model cost** for every run, per model. An Assistant answer shows its own cost. Reading a tender's documents on request is counted separately, with its own limit.
- **Says when something breaks.** Faults are kept on one Health page with keys and emails taken out, a missed morning run raises an alert, and GitHub checks the live site from outside during the day.
- **One-file backup.** Download your data from Settings, or with a daily job you set up, and restore it into an empty Postgres with one command.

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

## Pictures

The bids, orders, deposits, costs, past prices, history and the PDFs being added are made up, and so are the competitors' names. The tenders and buyers beside them are real public ones; nothing here says anything about those buyers.

| | |
|---|---|
| ![Design](screenshots/design.webp) | ![Tender page](screenshots/tender.webp) |
| **Design.** The buyer's own drawing beside the closest product you make, every detail linked to its page. | **Tender page.** The score, how eligibility stands, and the reasons, with the page behind each sentence of the write-up. |
| ![Bids](screenshots/bids.webp) | ![A lost bid](screenshots/bid.webp) |
| **Bids.** Every bid from the price to the result, with your win rate. | **A bid.** How far it got, why it was lost, and the winner's price against yours. |
| ![Orders](screenshots/orders.webp) | ![An order](screenshots/order.webp) |
| **Orders.** What to deliver, invoice and collect, the most urgent first. | **An order.** Its progress, items, payments and deposits. |
| ![Assistant](screenshots/ask.webp) | ![Inbox](screenshots/inbox.webp) |
| **Assistant.** Three tenders read at the same time and compared in one table. | **Inbox.** What waits for you, soonest first. |
| ![Terms](screenshots/terms.webp) | ![PDF viewer](screenshots/pdf-viewer.webp) |
| **Terms.** What the agreement demands, by topic. | **PDF viewer.** Click a fact and it jumps to the page and highlights the quote. |
| ![Costs](screenshots/costs.webp) | ![Past prices](screenshots/prices.webp) |
| **Costs.** What the bid costs you, and the lowest safe price. | **Past prices.** What tenders like yours were won with. |
| ![Products](screenshots/products.webp) | ![3D viewer](screenshots/viewer-3d.webp) |
| **Products.** What you make, and how many open tenders ask for it. | **3D view.** Works like Blender's viewport, with the sizes drawn on the model. |
| ![Papers](screenshots/papers.webp) | ![Calendar](screenshots/calendar.webp) |
| **Papers.** The documents for a bid as one PDF, with what is still missing said first. | **Calendar.** Closing dates, openings, deliveries, licences and your reminders. |
| ![Adding GeM bids](screenshots/add.webp) | ![Run log](screenshots/run-log.webp) |
| **Adding GeM bids.** Drop the PDFs; each becomes a tender, named from what GeM printed on it. | **Run log.** A line for each portal and tender, with what came of it and how long it took. It moves along while the run does. |
| ![Sources](screenshots/sources.webp) | ![Settings](screenshots/settings.webp) |
| **Sources.** Government portals and buyers' own sites in groups, each with its own switch. | **Scoring.** Where a tender goes by its score, and how much a run may spend. |
| ![Roles](screenshots/roles.webp) | ![History](screenshots/history.webp) |
| **Roles.** What each role can open and do. | **History.** Who changed what, and what it was before. |

### What opens over a page

| A short task | A long record |
|---|---|
| ![A dialog in the middle: adding a document](screenshots/dialog.webp) | ![A panel from the right: changing an order](screenshots/panel.webp) |
| **Something that is final** | **A quick choice** |
| ![A question: approving the exact price](screenshots/question.webp) | ![A small form at its button: deciding on a tender](screenshots/popover.webp) |

### On a phone

<p align="center">
  <img src="screenshots/phone.webp" alt="On a phone: the tenders, a lost bid, an order and the Assistant" width="100%" />
</p>

<p align="center"><b>On a phone.</b> The tenders, a lost bid, an order and the Assistant.</p>

<p align="center">
  <img src="screenshots/phone-panels.webp" alt="On a phone: adding a document, a payment, a time, and the menu of a tender" width="100%" />
</p>

<p align="center"><b>What opens on a phone.</b> Adding a document, a payment, a time, and the menu of a tender.</p>

More in [`docs/screenshots`](screenshots): activity, a run's cost, company profile, health, sign-in, the compact list and dark mode.
