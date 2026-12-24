# Review is lenses in pairs

The pact's reviewers are eight lenses. A lens is a reviewer agent that asks one question from one angle. They work in four pairs:

- **The QA pair:** `behaviour-lens` runs the change against the claims; `integrity-lens` asks whether the tests behind a pass can fail, and whether each earns its place.
- **The spec pair:** `executability-lens` asks whether the spec, built as written, would run end to end; `unstated-lens` asks what need nobody wrote down ([ADR 0080](0080-the-spec-pair-is-executability-lens-and-unstated-lens.md)).
- **The standards pair:** `conventions-lens` checks the diff against the repo's written rules; `reader-lens` checks the next reader can act on it ([ADR 0044](0044-the-standards-pair-judges-written-rules-and-named-tells.md)).
- **The security pair:** `adversarial-lens` lists the attack paths no control stops; `data-lens` finds where the data can leak ([ADR 0024](0024-the-data-lens-checks-encryption-and-approved-flows.md)).

Each playbook's stage table says when a lens is offered, and [ADR 0065](0065-lenses-are-offers-and-the-sensitive-route-is-recommended.md) why it is an offer.

How they run:

- **Each lens runs fresh and alone.** It never sees another lens's report.
- **Where the two lenses of a pair meet is the signal.** Both reporting on one place is shown first: an attack path that reaches sensitive data, a claimed pass on a check that cannot fail, a rule break that also loses the reader. The session finds these by judgment, with no script ([ADR 0064](0064-review-crossings-by-template-and-judgment.md)).
- **The lenses read; they do not build.** Each holds the tools its question needs, and only `behaviour-lens` holds a shell ([ADR 0135](0135-each-lens-is-its-question-and-report-shape.md#what-a-lens-may-use)).

## Why

- **Two angles are more independent than two runs.** Two runs of one reviewer share its blind spots. The N-version studies found that independently built checks still fail together, and that deliberately different methods can do better. A lens pair gets its independence from asking different questions, so one run of each is enough.
- **A lens finds misfits.** A reviewer can rarely prove work right, but can often prove it wrong. A crossing is two different misfits meeting at one place, which is where the owner should look first.
- **The owner leads from reports.** Narrow questions give short reports with one subject each.
- **The roster is a hypothesis, selected by use.** The owner chose to try it on real work rather than run a selection experiment, since a lens can be deleted at any time.

## What use showed

The owner reviewed the roster three times on real work, and kept every lens then in use:

- **2026-10-06, the QA pair:** 3 real reports from each lens.
- **2026-10-07, five lenses:** 12 more real reviews across four repos. No sign that a lens might not pay showed up.
- **2026-10-08, the security pair:** 4 real reviews, with 22 and 14 findings and 4 crossings.

The standards pair arrived after the last one. One lens has gone since, `good-enough-lens`, once a count showed it had found no real defect ([ADR 0080](0080-the-spec-pair-is-executability-lens-and-unstated-lens.md)).

## How this was decided

- **2026-10-01.** Raised by the owner in mephistopheles4/the-pact#35, and grilled into the roster the same day.
- **2026-10-04.** The owner chose use over a selection experiment, and signed off revision 7 of the spec. It was built by 2026-10-10 as #44 to #47 and #99 to #102, with nine lenses, replacing four reviewers.
- **2026-10-11.** The script that joined a pair's reports went ([ADR 0064](0064-review-crossings-by-template-and-judgment.md)).
- **2026-10-17.** `good-enough-lens` retired, and `unstated-lens`, which had run alone, took its place in the spec pair ([ADR 0080](0080-the-spec-pair-is-executability-lens-and-unstated-lens.md)).
- **2026-12-23.** PACT-405 rewrote the page to say what holds, and renamed its file, which named the script.
