---
name: scraper-no-automation
description: No driven browser (Amazon blocked Playwright by name); stop at the first bot check or block and never work around it; the owner's decision on Sam's Club's terms
metadata:
  type: project
---

**Amazon.** A Playwright setup (`automation/`) drove the unmodified extension
in a real, headed, signed-in Chromium profile. On its second run (2026-09-15)
Amazon showed: *"Continued access by an unauthorized AI agent violates
Amazon's Conditions of Use."* Work stopped there. The code is kept for
reference with a warning in `automation/README.md`; do not run it against a
real account.

**Sam's Club.** Its terms ("Security and performance") bar navigating the
site with any tool or agent other than a generally available browser, and
bar unreasonable load. The owner read them on 2026-12-02 and decided that an
extension they click, in their own ordinary Chrome, is within that, and
accepted the risk. What follows for the code: it runs only on the owner's
click, reads pages in the tab as shown, calls no API, waits at least 3
seconds between receipts, reads at most 60 per run, and stops at once on any
bot check, sign-in redirect, missing element or unexpected navigation.

**Why:** a block or warning is the site enforcing its terms against a real
personal account; pushing past it risks the account (Amazon, Sam's Club
membership).

**How to apply:** never add stealth, fingerprint or timing tricks, retries
after a check, background fetching of Sam's Club pages, or a scheduled run.
If a run is stopped by the site, report it and stop; the owner exports by
hand.
