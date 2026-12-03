---
name: scraper-public-repo
description: The repo is public on GitHub -- invented fixtures only, htmlReferences/ stays untracked, two local branches hold real data and must never be pushed
metadata:
  type: feedback
---

`abbottwhitley/AmazonTransactionScraper` is **public**; financeAgent is
private.

- Test fixtures (`tests/fixtures/`) are built by hand with made-up order IDs,
  receipt numbers, card digits and names, shaped like the real page. Never
  copy a saved page into a fixture.
- Saved real pages go in `htmlReferences/`, which is git-ignored: they carry
  the owner's name, address and orders.
- The local-only branches `ledger-export` and `long-item-titles` still hold
  real digits. Never `git push --all`; push one named branch.
- Older public history already contains a few real values; the owner has not
  asked for it to be rewritten, so don't.
- Commit messages, README examples and this memory directory are public too.

**Why:** anything pushed here is readable by anyone and cached even if
removed later.

**How to apply:** before every push, read `git diff origin/main..HEAD` (and
the commit messages) for real data, and ask the owner first if anything
personal is in it.
