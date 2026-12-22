# Easy asks are removed from the rules file

PACT-373. Supersedes [0212](0212-easy-asks-are-a-closed-list.md).

## Decision

The `Easy asks` bullet is removed from [`pact/rules.md`](../../pact/rules.md), with nothing put in its place. The `Checkpoints` bullet stays as plain guidance for any kind of work, without the secret sentence already covered by `Secrets through signet`. It also reverses PACT-275's wording: a skill's request for approval waits unless the owner told the session to go on without them (by a goal, Turbo mode, or in words).

## Why

The rules file installs into every repo and every kind of work (development, marketing, workflows). The `Easy asks` bullet only described two pact-maintenance steps — adding an opt-in pact tool and rebuilding Scriptorium — and did not define what makes an ask easy in general. Removing it keeps the rules file free of instructions about maintaining the pact itself.

## What was weighed

- **Keeping a shorter `Easy asks` list.** Not taken: the rules file is for any kind of work, and pact-maintenance rules belong in this repo's docs, not in the global payload.
- **Rewriting `Easy asks` as general tests.** Not taken: ADR 0212 already showed open tests let risky steps through, and `Checkpoints` already handles pact decisions without adding a stop of its own.
