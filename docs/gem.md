# GeM

How bids from the Government e-Marketplace get in, and how an approved bid goes out.

## Collecting from GeM

The agent has its own GeM search: it looks up your keywords, downloads each bid PDF with its attachments, and scores them like any other tender. Whether it can run depends on GeM, not on this project:

| Where the project runs | GeM search |
|---|---|
| Your own computer, 19 Dec 2026 | worked: 370 listings in one run |
| Your own computer, 26 Dec 2026 | GeM shows a CAPTCHA |
| Render | GeM refuses the connection |

The agent never solves or gets around a CAPTCHA, so the search is switched off and a person uploads the PDFs. To try it again, run the project on your own computer ([Quickstart](setup.md#run-it-on-your-computer)), switch on GeM under Settings, Portals, and press Run now. If GeM still asks for a CAPTCHA, the run says so and carries on with the other portals.

**Adding GeM bids needs no program on your computer.** Open Add a tender on the website, on a computer or a phone, and drop any number of GeM bid PDFs. Each becomes its own tender: the server reads the number, buyer and closing date from the PDF, then scores it. A bid that is already there, has closed, or isn't a GeM bid is not added, and the page says why.

**The watched folder** is optional, for someone who downloads many bids on one computer and wants to skip the website. On the computer where you download the bids, put `TENDER_DESK_URL` (the Render address) and `HELPER_TOKEN` (the same long random text as on Render) in `.env`, then:

```bash
npm run watch
```

Save GeM bid PDFs in the `Tender PDFs` folder in your home folder (or set `TENDER_FOLDER`). Within about 20 seconds each one is added the same way, and the terminal says what happened. It looks only in that folder and never moves or deletes a file.

## Bidding on GeM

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
> This is tested against a [made-up bid form](../fixtures/portals/mock-bid.html), not GeM's real signed-in pages. The text of the pages it works on goes to Claude, but not what you type into their boxes. It knows the final button by its name. A submitted bid is binding, so watch the first few.
