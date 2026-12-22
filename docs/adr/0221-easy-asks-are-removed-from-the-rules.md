# Easy asks are removed from the rules file

PACT-373. Supersedes [0212](0212-easy-asks-are-a-closed-list.md).

## Decision

The `Easy asks` bullet is removed from [`pact/rules.md`](../../pact/rules.md), with nothing put in its place. `Checkpoints` becomes:

> Checkpoints are where we combine our judgment. Take the pick you would recommend, log it in the work's record with your reason, and go on; I weigh in after, and we change what needs changing. The harder a step is to undo, the more care it takes. When a skill asks for my approval, wait for me. When a skill makes you more autonomous, or I've told you to go on without me, follow that and keep me informed. What matters is the right balance between agility and quality.

This reverses PACT-275's wording: a skill's request for approval waits unless a skill or the owner made the session more autonomous. No default wait comes back for pact decisions (ADRs 0157 and 0164). `pact/posting.md` keeps the log's flag and adds listing the checkpoints taken in the result.

## Why

The rules file installs into every repo and every kind of work (development, marketing, workflows). The `Easy asks` bullet only described two pact-maintenance steps — adding an opt-in pact tool and rebuilding Scriptorium — and did not define what makes an ask easy in general. Removing it keeps the rules file free of instructions about maintaining the pact itself.

A skill's request for approval holds because a user running the pact with a skill that asks to stop — without a more autonomous mode like Turbo on top — would otherwise skip a stop the skill expects. Going on without the owner stays a choice made by the skill or by the owner.

## What was weighed

- **Keeping a shorter `Easy asks` list.** Not taken: the rules file is for any kind of work, and pact-maintenance rules belong in this repo's docs, not in the global payload.
- **Rewriting `Easy asks` as general tests.** Not taken: ADR 0212 already showed open tests let risky steps through, and `Checkpoints` already handles pact decisions without adding a stop of its own.
