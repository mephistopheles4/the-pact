# The agent-facing docs keep no history

The repo's agent-facing docs say what holds now. `AGENTS.md`, "Reviewing a change here", lists them, and a new doc a session must read is added there. How a rule came to be (issue and ADR cites as history, "since X", "was retired", dated decision trails) goes on the issue, or in an ADR or a dated log when one is owed, not in them.

A rule has one home. Rollback, for example, lives in `docs/install.md` alone.

## Why

The docs had grown by accretion: each change added its issue number and a line on what it replaced, so a session read how a rule was reached before what to do. Both are cheaper to find in an ADR or a log, which already hold them.

## What was weighed

- **A test that fails on history phrases.** Not taken: the phrases are many and the cost of a false hit falls on every later edit. A review reads for it.
- **Folding the history into one file in the docs.** Not taken: the ADRs and logs are that file.
- **Leaving rollback in both install docs.** Not taken: a rollback step in two places drifts.

## How this was decided

- **2026-11-12.** The owner asked, in a lead session's chat and relayed into #548, for one cleanup session per repo for this. The reading of what counts as history and this ADR were the build session's own picks. Built by build-548.
- **2026-12-23.** PACT-403: the page drops the word budget on each doc and its test, which PACT-114 cut (2026-11-26), and its file is renamed to match.
