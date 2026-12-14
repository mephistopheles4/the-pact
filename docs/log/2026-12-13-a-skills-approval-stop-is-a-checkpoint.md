# A skill's approval stop is a checkpoint

PACT-275. Some skills tell a session to stop until a person approves: `spec-driven-development` says to end the turn once the spec is saved. The Checkpoints rule named only what the pact's own rules keep for the owner, so a session could follow the skill and wait.

- `pact/rules.md`: the Checkpoints rule now also covers any stop for approval in a skill's own text. The session takes its own pick, logs and flags it, lists it in the result and goes on. The harness's own permission prompts and blocks still stop it.
- `CONTEXT.md` and `docs/rule-reasons.md` say the same, and the Scriptorium page is rebuilt.

It covers every skill's approval stop, one before a step that is hard to undo included, as for any other checkpoint. The lead session settled the wording and that reach as its own pick, flagged to the owner. GRIM-481 is the matching change in the head chef skill.

**Rolling back:** revert the merge commit, then dry run and apply; on drift or the behind warning, stop and ask.

## Record

- PACT-275: the item, and its comment with the checkpoints taken.
