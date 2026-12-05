---
name: scraper-sams-club
description: How the Sam's Club export works (opens each receipt by its View details button, reads it in the tab), the CSV contract with financeAgent, and what real pages and exports showed
metadata:
  type: project
---

Built for financeAgent issue #18 (design note `docs/specs/002-sams-club-receipts.md`
there). Shipped as 2.8.0; opening receipts by their "View details"
buttons is 2.9.0.

**How it runs.** On by default since 2.12.0 (the owner's call,
2026-12-04): `samsclub.com` is a required host permission and the script is
a manifest content script. Before that it was opt-in through an options
page that registered the script at run time; `background.js` now only
removes that old registration, and `run.js` guards against loading twice.
On Purchase History, the panel's
**Export receipts** clicks each receipt card's **View details** button,
reads the receipt in the tab, goes back, and opens the next. Purchase
History shows ten receipts a page; since 2.13.0 the run clicks **Next page**
(`data-automation-id="next-pages-button"`, the only way to page 2: no page
link or address) when a page is read and the start date isn't reached, and
after each receipt clicks it again until the wanted receipt is listed,
since coming back may land on page 1. Whether paging changes the address
was not known when this was built; if it does, the run returns to that
address directly.

**One step at a time** (2.14.0). The site is a single-page app, so
`run.js` watches the address and starts a step whenever it changes.
Clicking Next page changed the address too, and in 2.13.0 that started a
second step beside the first: the first opened receipt 11, the second,
now on that receipt, found no Next page button and stopped the run ("no
longer listed"). Steps now run through `oneStep()` (a `busy` flag; the
watcher waits while a step runs and handles a change it saw afterwards),
the Export button included, and a step that finds the tab has left
Purchase History ends quietly. With 2.14.0 a member's July to December
(49 receipts over five pages) exported in one run.

**Purchase History has no receipt links.** Each card's button carries the
receipt number in `data-automation-id="view-order-details-link-<number>"`,
and a receipt page's address needs a `groupId` the list doesn't show, so
receipts can only be opened by their buttons. The first live run found "no
receipts" for that reason. Receipt numbers are 20 or 21 digits (a leading
zero is significant: keep them as strings). Receipt pages are filled in by
Sam's Club's scripts after load, so they are read from the rendered tab.

**File name** (2.10.0): `sams-club-receipts-<first name>-YYYY-MM-DD.csv`,
the first name read at the start of a run from the header greeting
(`data-testid="logged-in-account-button-name"`, "Hi, <name>"), because the
household's receipts are split across two members' accounts and each is
exported under its own sign-in. Without a greeting the name is left out.
financeAgent does not read the file name.

**CSV contract** (financeAgent `finance_toolkit/enrichment/samsclub.py`):
`Receipt ID,Date,Channel,Club,Payments,Subtotal,Savings,Tax,Total,Item Number,Item Name,Quantity,Line Price,Receipt URL`.
One row per item line, receipt columns repeated. `Payments` is
`<last four>=<amount>` joined by `|`. `Line Price` is the line's price as
the receipt shows it: after a saving printed on the item, so usually line
prices + `Tax` = `Total`; when a saving shows only in the totals, line
prices - `Savings` + `Tax` = `Total` (see below). financeAgent sets aside
(lists as "not used", the rest of the file still used) a receipt that
adds up neither way, has a line with no price, or wasn't paid by exactly
one card; it refuses the whole file only for a wrong header, an unreadable
amount or date, or a Receipt URL that isn't that receipt's page.
`Receipt URL` (2.11.0) is the receipt page with only `groupId` and
`storePurchase` kept; it is the only place `groupId` is found, and
financeAgent puts it in the note so the receipt opens from Actual.

**What real exports showed (2026-12-03, the first working run):**

- In-club receipts carry full item names, item numbers, quantities and line
  prices, and reconcile to the cent.
- A fuel receipt is one line, `UNLEAD GASOLINE`, with no item number and no
  club name.
- The same product name can appear with two different item numbers on one
  receipt.
- Instant savings show two ways. Usually on the item ("$6.00 from savings",
  "Was $19.98"), and the line price is already after it. Sometimes only in
  the totals ("Savings -$5.00", tied to no item): the line prices then add
  up to the subtotal before savings, and financeAgent accepts the receipt
  when lines - savings + tax = total, spreading the saving like tax.
- A line cancelled at the register shows as a tile with the item's name and
  "Voided" and no price. It is skipped (2.15.0); before that it was exported
  with a blank price.
- Purchase History is per member sign-in: a household with two members'
  cards has two histories, and each member exports their own (hence the
  member's name in the file name, 2.11.0).
- A member with more than ten receipts gets a **Next page** button; before
  2.13.0 the run read only the first ten.
- Saved real pages for diagnosis (untracked, `htmlReferences/sams/`):
  Purchase History with one and with several pages, a receipt with a
  per-item saving, and one with a voided line and a totals-only saving.
- An export opened and saved in a spreadsheet loses its Receipt IDs
  (`6.16772E+19`); financeAgent refuses it. Edit in a text editor or
  re-export.

**Why:** the button-only navigation and the CSV arithmetic are the two
things a future change is most likely to break without an error.

**How to apply:** keep `scrapers/samsClub/receiptPage.js` pure (page in,
receipt out) and test it on `tests/fixtures/samsReceipt.html` /
`samsPurchaseHistory.html` (invented data); any CSV change goes with the
financeAgent parser ([[scraper-project]]), and the stop rules in
[[scraper-no-automation]] stay.
