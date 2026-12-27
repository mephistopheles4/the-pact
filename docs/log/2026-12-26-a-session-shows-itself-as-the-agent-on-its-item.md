# 2026-12-26: a session shows itself as the agent on its item (`PACT-495`)

Some of the owner's tickets showed the owner as assignee but no agent. The rule to set one sat only in a project's own tracker guide, tied to taking the item, so a session handed an item already assigned or in progress skipped it, and a project with no guide had no rule. An agent's identity is the pact's concern, and the pact reaches sessions no lead starts, so the rule is now in the pact text.

- **The work file** (`pact/rules.md`, below its `pact:work` line) gains "Show who is on it": where a tracker item has a field for its agent, a session puts itself in that field as it starts, leaves the person assigned as they are, and says so and goes on when it can't. It names no tracker, and holds with agent-identity on or off, on every harness.
- **Why the work file.** It is read when work starts. `posting.md` is read at the first post, which can come after the work.
- **This repo's tracker guide** (`docs/agents/issue-tracker.md`): the delegate rule covers an item that is already assigned or in progress, and a session assigns the owner only when nobody is assigned.
- **Docs.** `docs/rule-reasons.md`, `docs/reference.md`.

## Record

- Issue: `PACT-495`. The spec is a document on it.
- Pull request 1134 holds the Test round.
