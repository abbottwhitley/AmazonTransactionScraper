# CLAUDE.md

Always-loaded context for AI agents working in this repository.

A Chrome extension that exports Amazon orders and Sam's Club receipts to CSV
for the owner's financeAgent project. Usage, CSV formats and code layout are
in [README.md](README.md).

**Read [.claude/memory/MEMORY.md](.claude/memory/MEMORY.md) first.** The rules
that matter most:

- **This repo is public.** No real names, order or receipt numbers, card
  digits or addresses in commits, fixtures, docs or memory. Saved real pages
  stay in the untracked `htmlReferences/`. Never `git push --all`.
- **Bump `manifest.json`'s version on every extension change** (major if an
  export's meaning changes, else minor).
- **No automation.** Exports start from the owner's click; stop at the first
  bot check or block and never work around it.
- **A CSV layout change goes with financeAgent's parser**, in the same piece
  of work.

Update `.claude/memory/` when a durable, non-obvious fact changes, and add its
one-line pointer to `MEMORY.md`.
