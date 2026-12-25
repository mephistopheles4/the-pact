# The Claude workflow is retired

PACT-284. Replaces ADR 0209, under which one workflow ran Claude on request.

## Decision

- **No workflow runs Claude.** `.github/workflows/claude.yml` is gone, with its allow-list and tests in `gates/tests/workflow.test.mts`, and its agent doc, `docs/agents/claude-workflow.md`.
- **The review workflow stays refused:** `folderProblems` still refuses a `claude-code-review.yml` by name. That workflow reviewed every push: it cost money each time and posted nothing.
- **The threat model drops the Claude workflow's control and its accepted risk,** since nothing runs it.

## Why

The owner's call: the workflow is unused, and it kept an `id-token: write` job, a federation rule and an accepted risk alive for nothing.

## What it costs

- Asking `@claude` on an issue or pull request does nothing.
- The Anthropic Console's federation rule and the Claude GitHub App's install outlive the file until the owner revokes them; with no workflow left, nothing of the repo's can use them.
