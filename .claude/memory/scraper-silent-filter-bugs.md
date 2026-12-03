---
name: scraper-silent-filter-bugs
description: Four filters meant to reject junk silently dropped real Amazon data (order-ID shape, footer links, 200-character titles, titles containing Total/Tax/Shipping); how to diagnose the next one -- read before touching extraction
metadata:
  type: project
---

All four are fixed; this is the pattern, for the next one.

| Found | What was lost | Cause | Fixed |
| --- | --- | --- | --- |
| 2026-09 | Every digital order (Kindle, Audible: IDs like `D01-...`) | Order-ID regexes assumed digits only, in two places (capture and validator) | patterns now `[A-Za-z0-9]{2,4}-\d{7}-\d{7}`; a link falls back to its href |
| 2026-09 | Nothing lost; the site footer's card ads exported as items on every order | the all-`/dp/`-links fallback read the footer | links inside `ORDER_DETAIL_PAGE.pageChrome` skipped |
| 2026-10 | Items whose title is exactly 200 characters | `MAX_TEXT_LENGTH` (200) applied to product links; Amazon's title limit is 200 | 2.2.0: `MAX_ITEM_TITLE_LENGTH` (500) for product links |
| 2026-10 | Any item whose title contains "Total", "Tax", "Shipping" | `EXCLUDED_KEYWORDS` (summary-row labels) matched anywhere in a link | 2.4.0: only plain lines are checked |

**How to diagnose the next one:**

- Look for the tell in the saved exports first (e.g. no title of 200+
  characters while many were 195-199).
- Read the `🧾 Order accounting` console table after an export
  (`logOrderAccounting()` in `content.js`): each collected order ID and its
  outcome, plus the candidate IDs validation rejected.
- Reproduce against the real page before theorising: the owner saves it
  into `htmlReferences/` and it is run through the parser the way
  `tests/orderDetailLongTitles.test.mjs` does.
- Check every regex and filter in the stage against a real example of every
  kind of legitimate data, not only the suspect.

**Known and left alone:** no item quantities in the Amazon export (an item
bought twice exports once); digital orders' payment method lacks a space
("Mastercardending in ..."); `Order Total` goes negative on points orders.
`core/constants.js` has CRLF line endings: check `git diff --stat` after
editing it.

**Why:** each bug was silent: the export looked complete and the loss only
showed later as unmatched charges in financeAgent.

**How to apply:** when adding a filter, ask what real data it could match;
when an export looks short, use the steps above before changing code.
Related: [[scraper-testing]], [[scraper-public-repo]].
