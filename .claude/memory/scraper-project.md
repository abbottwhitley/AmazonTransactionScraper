---
name: scraper-project
description: What the extension is, who consumes its CSVs (financeAgent), and that every export starts from the owner's click
metadata:
  type: project
---

A Chrome extension (Manifest V3, loaded unpacked) that exports purchase
history to CSV:

- **Amazon** (since 1.x): the payments Transactions page plus each order's
  detail page, as the Simplifi or the Detailed CSV (items, ASINs, prices).
- **Sam's Club** (since 2.8.0, optional permission): receipts from Purchase
  History, one row per item line ([[scraper-sams-club]]).

Its main consumer is the owner's **financeAgent** repo (private, a sibling
checkout at `../financeAgent`), whose `finance_toolkit.enrichment.amazon` and
`finance_toolkit.enrichment.samsclub` parse these CSVs to split card charges
by item and category. **The CSV layouts are a contract:** change a column
here and the parser there in the same piece of work, and say so in both
READMEs.

Every export is started by the owner clicking in their own everyday Chrome.
There is no scheduled or driven run ([[scraper-no-automation]]).

**Why:** the extension exists to feed financeAgent; a silently changed or
dropped column shows up there as wrong budget totals, not as an error here.

**How to apply:** before changing what an export writes, read the matching
parser in financeAgent and its tests; treat a column change as a version
bump that may be major ([[scraper-versioning]]).
