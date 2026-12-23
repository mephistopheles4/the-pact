# Easy asks are removed from the rules file

PACT-373. Replaces ADR 0212, which let two named steps go ahead unasked.

## Decision

The `Easy asks` bullet is removed from [`pact/rules.md`](../../pact/rules.md), with nothing put in its place. The `Checkpoints` bullet covers every ask: a session takes the pick it would recommend, logs it and goes on. Its wording, and the few stops the rules add, are [ADR 0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md)'s.

A skill's request for approval waits, which reverses PACT-275's wording. A skill that makes the session more autonomous, or the owner's word to go on without them, changes that for the session. `pact/posting.md` keeps the log's flag and has the result list the checkpoints taken.

## Why

The rules file installs into every repo and every kind of work (development, marketing, workflows). The `Easy asks` bullet only described two pact-maintenance steps — adding an opt-in pact tool and rebuilding Scriptorium — and did not define what makes an ask easy in general. Removing it keeps the rules file free of instructions about maintaining the pact itself.

A skill's request for approval holds because a user running the pact with a skill that asks to stop — without a more autonomous mode like Turbo on top — would otherwise skip a stop the skill expects. Going on without the owner stays a choice made by the skill or by the owner.

## What was weighed

- **Keeping a shorter `Easy asks` list.** Not taken: the rules file is for any kind of work, and pact-maintenance rules belong in this repo's docs, not in the global payload.
- **Rewriting `Easy asks` as general tests.** Not taken: three open tests were tried first, and they let in steps that switch off a guard, send off the machine or trust a clone's configuration ([log](../log/2026-11-28-easy-asks.md)). And `Checkpoints` already handles pact decisions.

## How this was decided

- **2026-12-23.** PACT-401: the page quoted the `Checkpoints` text of the day before, which ADR 0225 had replaced. It now says what the bullet does and leaves the wording to 0225.
