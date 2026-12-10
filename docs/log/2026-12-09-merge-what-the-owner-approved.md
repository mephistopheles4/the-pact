# Merge what the owner approved

PACT-249. The rules line "Pin a merge to its reviewed head." sent every merge from main and every test-only fix back for re-approval. The owner's approval is the judgment, so the line now reads: "The owner's approval is the judgment: merge what they approved, and ask again only when the change they reviewed has itself changed." The same sentence goes into grimoire's head-chef skill.

## What changed

- `pact/rules.md`'s Checkpoints bullet carries the new sentence; `builder/scriptorium.html` is rebuilt from it.
- `pact/review.md`, `docs/agents/issue-tracker.md` and `docs/agents/agent-apps.md` still pin the merge call's `sha` to the pull request's head, which stops a race, and check that the head holds the change the owner approved, not that it is the head they saw.
- `docs/rule-reasons.md` and `docs/threat-model.md` say the same.
- `gate/tests/builder-install.test.mjs` checks for the new sentence. `gate/tests/fixtures/claude-bytes/` is left as it is: it holds what an older installer wrote.
