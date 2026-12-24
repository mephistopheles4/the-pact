# Doubt in a security review gets a second look

PACT-434. A finding someone was only unsure about went to the owner as an Owner's call. The owner changed that: the reviewer looks again, what is still unclear is an ordinary checkpoint, and only a new risk or a weakened protection reaches the owner. [ADR 0154](../adr/0154-threat-models-are-boundaries-first.md) holds the rule.

- **Changed:** steps 2 and 5 of `pact/references/threat-model.md` and the `auto` rule in `pact/review.md`.
- **Unchanged:** a finding sorted as security and rated `medium`, `high` or ungraded, or whose path stays open, still goes to the owner, and so does any step-5 trigger.
- **The placement question** now has the wording and cutoff that did best in PACT-431: 88% on findings the model hadn't seen, against 70% with a plain cutoff. The model gets the finding alone, as in that test, and no longer the threat model. The cutoff was learned on the Clef-Flash variant only.
- **The eval case `security-auto`** now tests a confirmed finding, since a doubtful one may be `auto`. It also names `pact/review.md` in a `with.txt`, so the run sees the rule. It was not run.

**Rolling back:** revert the merge commit and install.

## Record

- PACT-434: the owner's decision and the review round. PACT-431: the experiment.
