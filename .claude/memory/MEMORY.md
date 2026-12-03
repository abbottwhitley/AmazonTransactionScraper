# Memory Index — AmazonTransactionScraper

Structured knowledge base for AI agents working in this repo. One file = one
durable fact, written as it stands now, not a log of sessions (what changed
when is in `git log` and the README). Read the relevant entries before
changing the extension; add a one-line pointer here whenever you add a file.

**This repo is public.** Nothing in this directory may name the owner, a real
order or receipt number, card digits, an address or a store location. See
[scraper-public-repo](scraper-public-repo.md).

Format of each file: YAML frontmatter (`name`, `description`,
`metadata.type` = `user` | `feedback` | `project` | `reference`), then the fact.
`feedback` / `project` entries carry **Why:** and **How to apply:** lines. Link
between entries with `[[name]]`.

## Entries

- [scraper-project](scraper-project.md) — what the extension is, who consumes its CSVs (financeAgent), and that every export is started by the owner's click
- [scraper-public-repo](scraper-public-repo.md) — public on GitHub: invented fixtures only, `htmlReferences/` stays untracked, local branches that must never be pushed
- [scraper-versioning](scraper-versioning.md) — bump `manifest.json` on every change (major if the CSV's meaning changes, else minor); the version on the extension card is how a reload is confirmed
- [scraper-no-automation](scraper-no-automation.md) — no driven browser (Amazon blocked Playwright by name); stop at the first block or check, never work around it; the Sam's Club terms decision
- [scraper-silent-filter-bugs](scraper-silent-filter-bugs.md) — four filters that silently dropped real Amazon data, and how to diagnose the next one
- [scraper-sams-club](scraper-sams-club.md) — how the Sam's Club export works (View details buttons, read in the tab), its CSV contract with financeAgent, and what the real pages showed
- [scraper-testing](scraper-testing.md) — how to run the tests, fixtures, and why only the owner's reload and re-export confirms a fix
