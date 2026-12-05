---
name: scraper-versioning
description: Bump manifest.json's version on every change (major if the CSV's meaning changes, else minor); the extension card's version is how the owner confirms a reload; minor/major go through a PR
metadata:
  type: feedback
---

Every change to the extension bumps `"version"` in `manifest.json` by
semantic versioning: **major** if an export's meaning changes in a way a
consumer must adapt to (not backwards compatible), otherwise **minor**. The
patch number is rarely needed. Note the version in the commit subject, as in
`Export Sam's Club receipts (2.8.0)`.

Minor and major changes go through a GitHub pull request, merged when the
owner says so; a patch-level change may go straight to `main`. The GitHub
token in Claude's sessions cannot open pull requests in this repo
(`createPullRequest` is refused): push the branch and let the owner open
and merge it, or merge into the local `main` when the owner says so, and
push only when told (the owner tests from the local `main` before
pushing). Changes that
don't touch the extension (this memory, README-only fixes) need no bump.

**Why:** the version shows on the extension's card at `chrome://extensions`.
Chrome does not hot-reload content scripts, and stale code has looked like a
failed fix more than once; the card's version is the only quick proof the
owner's browser runs the new code.

**How to apply:** bump in the same commit as the change, and when asking the
owner to test, tell them the version to look for on the card.
