# The Claude workflow is retired

PACT-284. The owner never used the Claude Code GitHub workflow, and it kept an `id-token: write` job, a federation rule and an accepted risk alive.

- `.github/workflows/claude.yml` is gone, and so is its exact allow-list in `gate/tests/workflow.test.mjs` with its two tests. A `claude.yml` added later meets the common lockdown, which is stricter. The review-workflow refusal stays.
- `docs/agents/claude-workflow.md` and the threat model's lines on the workflow are gone. [ADR 0213](../adr/0213-the-claude-workflow-is-retired.md) supersedes ADR 0209.
- The owner revokes the Anthropic Console federation rule and the Claude GitHub App install outside the repo.

**Rolling back:** revert the merge commit; nothing installs from this change.

## Record

- PACT-284: the item, its spec comment, the lead's approval reply and the Test record.
