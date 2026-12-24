# The tracker rule lives in the repo, not the pact

A repo's own tracker rule lives in that repo's `docs/agents/issue-tracker.md`. The pact carries no general rule on whose text counts on a tracker, and doesn't name the owner's workspace. `/pact:augur` has a narrow one, for its own report item. For this repo, [that doc](../agents/issue-tracker.md#linear) says what counts in the owner's private tracker, how sessions read and post there, how items, pull requests and signatures are named, and what a cloud session may do. [ADR 0160](0160-linear-counts-as-the-owners-private-record.md) says why Linear counts as the owner's private record.

The pact does say how to write a post. `pact/posting.md` gives the form of a fold and of the owner's words on Linear as well as on GitHub, and the poster takes the signer `pr-<KEY>-<n>` beside `pr-<n>`. Neither says which tracker a repo uses.

## Why

The choice of tracker is the owner's for their own repos, not the pact's, and the pact installs into every user's home. A per-repo rule already has a home.

## How this was decided

- **#574.** It reversed the placement in ADRs 0159, now deleted, and 0160, which had put the rule in the payload as `claude/tracker.md`.
- **2026-12-23.** PACT-413: the tracker doc no longer says when GitHub issue text turns to data. The owner chose to say nothing about GitHub issues.
- **2026-12-23.** PACT-408: the page said the pact names no tracker product. Its posting guide now gives Linear's forms.
