# One neutral home, and one install rendered per harness

PACT-105 and PACT-147. This gathers the reasons and the rejected options of specs [0007](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0007-harness-agnostic-pact.md) and [0018](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0018-move-payload-to-pact.md), which the repo no longer holds (PACT-269). How it works today is in [Where the pact installs](../install.md#where-the-pact-installs). ADRs [0173](0173-the-threat-model-takes-codex-and-antigravity.md) to [0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md) cover the threat model, the page and the trusted machine.

## Decision

- **The pact's own files live in `~/.pact`,** whatever harnesses are in.
- **One rules source, one render per harness.** A harness is a description, which is data: where it keeps each part, in which format, and its models. A person can describe one of their own.
- **One set of commands for every harness,** with no exceptions per harness, as the owner asked.
- **Claude Code keeps its own deny rules,** and the others get one shared guard, made from one table of rules.
- **The payload folder is `pact/`,** renamed from `claude/`. What keeps the name `claude` is Claude Code's own: its id, its formats and its `~/.claude` paths.

## What was weighed

- **Linking each harness to one rules file.** Not taken: each needs other text.
- **Codex's experimental rule that prompts.** Not taken: the pact relies on nothing experimental. Codex's hook can't ask, so an `ask` becomes a deny there.
- **An Antigravity plugin.** Not taken; no reason was recorded.
- **Moving an older install by code.** Not taken: the owner picked a simple installer, and moves the files by hand, once.
- **An environment variable that moves the home.** Not taken. `--home` does it for tests and CI.
- **A link at the old `claude/` path.** Not taken: old logs stay as written.

## How this was decided

- **2026-12-23.** PACT-401: an older ADR no longer stays as written; [ADR 0232](0232-an-adr-says-only-what-holds-now.md) has it edited.
