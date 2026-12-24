# Review bookkeeping keeps only what feeds a decision

The pact's review bookkeeping is cut to what the owner's decisions used:

- **The thorough pick is gone** (#164). The pact no longer asks the owner where they expect the problem before the verdict, at any tier. The cross script's `pick` mode is deleted, with its tests, and its sections and page no longer prompt for a pick.
- **The Lens dispositions table has four columns:** the finding, the lens, the disposition with its `auto` mark, and the rerun. The crossing-real, changed-my-decision, time, model and effort, and configuration columns are gone, and so are the pre-fills and their confirmation round.
- **"When a lens may not pay" and "Totals only" are deleted.** No session proposes a lens review on a signal, and no session collects totals into this repo's tracker. A periodic review is now the owner reading the disposition tables when they choose.
- **No rule covers a review that reads several projects.** This decision had kept one, "Across projects": copy no names, links, titles, paths or quotes from one project into another. It went with the new rules file (`d2cd9156`, 2026-10-11), and [ADR 0060](0060-the-moves-are-the-owners-practices-and-the-pact-leans-on-judgment.md) lists it among what the owner cut and accepted.
- **Escapes and roster gaps are gone too** ([ADR 0134](0134-records-are-written-only-when-due-and-the-push-hold-goes.md)).
- **No review totals go to this repo's tracker,** so the threat model names no such flow.

## Why

- **The pick was skipped or answered "none" each time,** and fed no decision on record (#164).
- **The fold went later.** A review comment opens with its verdict and signal table ([ADR 0117](0117-a-review-comment-opens-with-a-human-layer-and-folds-its-data.md)).
- **The columns cost a round at every review.** Only the dispositions and the `auto` marks fed a decision.
- **The signals never fired.** One periodic review was run (#35, 12 reviews). It kept every lens, no "may not pay" signal fired, and none of 73 auto-takes was reversed.
- **Totals to this repo were a flow out of every project** that used the pact, R18, with nothing on record that needed it.

## Supersedes

- [ADR 0019](0019-recommendations-are-auto-taken-with-a-trail.md), in part: the `auto` mark and the reversal mark stay; the rudder check, its totals and the thorough-pick exception go.

## How this was decided

- **2026-10-10** — Decided in mephistopheles4/the-pact#189, S8 of the spec at revision 3, signed off by the owner in chat (option A). Built in #211, which closes #164.
- **2026-12-24.** PACT-409: the page says what the table and the review comment hold today, and that "Across projects", the fold, escapes and the lens contracts are gone.
