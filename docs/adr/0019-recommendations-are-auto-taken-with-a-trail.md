# Recommendations are auto-taken, with an audit trail

After a lens report, a session acts on its own recommendation for each finding and carries on. It marks each one `auto` beside the disposition in the Lens dispositions table, for example `fixed (auto: chose X because Y)`. One the owner reverses is marked `(auto, reversed)`, so the first call stays readable. [`pact/review.md`](../../pact/review.md), under "Lens dispositions", holds the words and the table's form.

**What is never `auto`:** a high security finding, a medium or ungraded one, one that meets a step-5 trigger of the [threat-model reference](../../pact/references/threat-model.md), one whose pick leaves its path open, and any finding of a round run without that reference. One left open, or whose pick leaves its path open, also stays on the owner's count. `pact/review.md` gives the exact cases.

Every other choice a session takes is a checkpoint, logged in the work's record ([ADR 0165](0165-every-checkpoint-is-one-kind.md)). This page covers only the mark on a finding.

## Why

- **The owner leads from reports.** They almost never read diffs, so a session that waits on a choice it already recommended adds a round trip with no information in it.
- **"Help me decide" already said so,** but sessions kept stopping. A named rule is easier to follow than a default stated in passing.
- **A choice needs a trail.** Without the mark, nobody could tell which calls the session made alone, or find one to reverse.

## How this was decided

- **2026-10-06.** Decided in mephistopheles4/the-pact#87. The owner asked for it in chat and approved the spec.
- **2026-12-23.** PACT-404: the page still held a long list of exceptions that waited for the owner, and a count of auto-takes at a periodic review. Checkpoints replaced the first, and [ADR 0051](0051-review-bookkeeping-keeps-only-what-feeds-a-decision.md) dropped the second.
