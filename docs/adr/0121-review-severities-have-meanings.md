# Review severities have meanings

`pact/review.md` says what `high`, `medium` and `low` mean, by what happens to the finding (#421):

- **`high`** means the work can't be accepted as it stands. A high finding names its place and evidence.
- **`medium`** is fixed in the change, or brought to the owner.
- **`low`** can wait. After the final round, a new low finding is noted in the record or filed, as the work file's Review rounds cost says.

A high finding blocks when it is `new` or `updated`, or a security or `security?` finding ([ADR 0090](0090-lens-findings-carry-their-state-against-the-base.md)). Each lens's own scale applies these meanings to its question; a lens brought from elsewhere uses them as given.

**Review rules.** A "Review rules" section of a project's instructions goes to every lens with the Qualities rows, and the references it names go as they stood at the base.

## Why

Several changes on 2026-10-25 went two or three Test rounds without settling, each round finding a new layer of low findings. A comparison with Anthropic's guidance for its managed Code Review service, which reads a repo-root `REVIEW.md`, turned up the gaps. The pact doesn't use that file; its ideas fit the lens procedure.

Every lens file already calibrated its own levels, so the shared text gives the meaning and leaves each lens's calibration as the refinement. Restating the per-lens text in the procedure would make two copies of one rule.

## What was weighed

- **Skipping what CI already checks.** Left out. It would cut across `integrity-lens`'s question, whether the checks behind a pass can fail (the lead's pick).

## How this was decided

- **2026-10-25.** Decided on #421, spec revision 2, standard tier. q1 to q5 were answered by the owner ("all a") in the lead's chat and relayed by the lead, head-chef-field-test. q5, noting a new low finding, was the lead's addition, which the owner saw in that list. The CI-checks skip was left out on the lead's pick under the owner's standing instruction. The owner signed off revision 2 and answered q6 to q8 with /make-it-so on the lead's recommendation, relayed: no security pair (q6), the close-read exception and the marked-generator test (q7), and repo rules adding only generated paths with their generator (q8).
- **2026-12-24.** PACT-409: the page says what `pact/review.md` holds. The skip list with its close-read exception, the rule that a high finding without place and evidence doesn't block, and the rule that a low finding never calls for a round on its own, which the title carried, went with the shorter review procedure, whose text the owner approved on [#464](https://github.com/mephistopheles4/the-pact/issues/464) (T2, `63235ce8`, 2026-11-02). No lens skips generated or lock files by rule. The file is renamed to match.
