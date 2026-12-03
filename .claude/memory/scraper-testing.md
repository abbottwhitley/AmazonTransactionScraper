---
name: scraper-testing
description: How to run the tests (node .mjs suites, browser-console suites), invented fixtures, and why only the owner's reload and re-export confirms a fix
metadata:
  type: reference
---

- **Node suites**, one file each, no install needed:
  `node tests/samsClubReceipt.test.mjs`, `node tests/orderDetailLongTitles.test.mjs`,
  `node tests/orderDetailTitleWords.test.mjs`, `node tests/orderDetailLabels.test.mjs`,
  `node tests/ledgerRows.test.mjs`, `node tests/transactionsPage2026-10.test.mjs`.
  Each parses a page in `tests/fixtures/` (hand-built, invented data).
- **Browser-console suites** (`runAllTests()` and friends, in
  `tests/runAllTests.js`) run on an Amazon page with `TEST_MODE` on; see the
  README's Testing section.
- **Confirmation is manual.** Only the owner can confirm a change: reload the
  unpacked extension at `chrome://extensions`, check the version on the card
  ([[scraper-versioning]]), hard-refresh the site's tab, and export again.
  No automated run against the real sites ([[scraper-no-automation]]).
- For a bug seen on a real page, the owner saves it to `htmlReferences/`
  (untracked, [[scraper-public-repo]]); reproduce there, then build a new
  invented fixture with the same structure for the test.
