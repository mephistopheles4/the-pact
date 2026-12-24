# The standards pair judges written rules and named tells, not taste

The standards pair, `conventions-lens` and `reader-lens`, reads the diff. It is offered at Test, at the standard tier and above. Each lens may report only against something it can point to.

- **`conventions-lens` reads written rules only.** It lists the repo's written rules that apply to the change, quoted, with where each is written. It reports each place the change breaks one, including a copy of a rule that no longer matches its source. A habit the code merely shows is not a rule. In a repo with no written rules, it says it could not review the change.
- **`reader-lens` reads against the twelve tells it carries.** It walks the actions the next reader must take, and reports where a tell would make them misread or stall. No tell, no finding. Each finding names its tell.
- **Both hold `Read`, `Glob` and `Grep` only.**

## Why

- **They are the owner's words for the two questions.** For `conventions-lens`: "Making sure that things were done the same way the team usually expects to do things, by upholding the written rules in the code and the way the code is written and broken down into modules." The owner chose written rules only. For `reader-lens`: "[It] look[s] at if everything makes sense together, kind of like a proofreader would read something", and "Can we frame this more around cohesion and understanding? For example, something similar to the humanizer skill for code."
- **A finding needs a source the owner can check.** A rule quoted with its place, or a named tell, lets the owner judge a finding without trusting the lens's taste. Taste would turn every review into an argument about preference.
- **Copies of a rule do go stale.** A risk rule's wording was widened in #15, and the copy a reviewer carried stayed behind until #17.
- **A broken rule can also lose the reader.** So where both lenses report the same lines, that place comes first in the round's comment.

## What the tells weighed

- **Staging and inflation in prose (tell 11) counts on one sighting. Rhythm and format (tell 12) counts only in a cluster,** since one dash or one passive clause is ordinary writing.
- **A Keep list protects real uses.** Words such as "gate" and "robust" are terms here, rules open with bold labels on purpose, and trace comments back a claim.
- **Tests that pin the lens's wording.** Not taken: a test checks behaviour, and the evals are what shows a lens's ([ADR 0136](0136-an-eval-round-is-evidence-the-owner-weighs.md)).

## How this was decided

- **2026-10-08.** Decided in mephistopheles4/the-pact#101, at the contract interviews. The owner's answers are in comment 6054282378. `reader-lens` carried ten tells.
- **2026-12-01.** PACT-144 took the tells to twelve, adding the signs of AI prose and of comments that go stale, and the Keep list. Its reasons were in [spec 0016](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0016-reader-lens-humanizer-and-stale-comments.md), which the repo no longer holds.
- **2026-12-23.** PACT-405 rewrote the page to say what holds. The lenses' effort is in [ADR 0228](0228-the-lenses-go-back-to-medium-and-the-security-pair-to-high.md).
