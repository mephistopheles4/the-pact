# The Claude workflow

Read this before you change [`claude.yml`](../../.github/workflows/claude.yml) or start a Claude run on GitHub. [ADR 0209](../adr/0209-one-claude-workflow-runs-on-request.md) has the reasons, and the [threat model](../threat-model.md) says what a run can leak.

## Starting a run

`claude.yml` is the one way to ask Claude for work on GitHub. It starts on `@claude` in:
- an issue or pull request comment;
- a review, or a comment on a diff line;
- the title or body of an issue, when it is opened or assigned.

The author must be an owner, member or collaborator, or one of the owner's three agent apps. Nothing runs on a push or on opening a pull request. Any comment by an allowed author that holds `@claude` starts a run, even one that only mentions it.

## Caps

Each run uses one fixed model, at most 60 turns, $5 by Claude Code's own estimate, and 30 minutes. Runs queue per issue or pull request, and none is cancelled while it runs. GitHub keeps only one waiting, so a third ask replaces the second.

## Changing the file

- [`workflow.test.mjs`](../../gate/tests/workflow.test.mjs) holds every key and value of `claude.yml`, so change both in one pull request.
- The checkout's pinned commit must equal `gate.yml`'s.
- `fetch-depth` stays 0, since a review's `git diff` needs a merge base.
- A workflow named `claude-code-review` is refused.

## Never publish a transcript

Never re-run the `claude` job with debug logging, and never upload the action's `execution_file`. Either one publishes the run's whole transcript, unredacted, in a public repo. The gate refuses an upload. Only this rule stops a debug re-run.

## The Console side

The federation rule lives in the Claude Console, where no test here can read it. It should:
- pin the repository ID, the four event names and the workflow: `claude.yml` on `main`, or on a pull request's merge ref for the two review events;
- target a CI workspace with a monthly limit and the scope `workspace:inference`.

## Stopping runs

Any one of these stops them, and each is the owner's to do:
- run `gh workflow disable claude`;
- archive the federation rule;
- set the workspace's limit low;
- take this repo off the Claude GitHub app.
