# The setup offer is rules text, not a hook

Superseded by [ADR 0223](0223-the-pact-no-longer-offers-project-setup.md) (2026-12-22): no session offers setup.

PACT-162. This gathers the reasons and the rejected options of [spec 0023](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0023-project-setup-and-guard-audit.md), which the repo no longer holds (PACT-269).

## Decision

A line in the rules file asks a session to offer `/pact:inscribe` once per repository, and `~/.pact/projects.txt` remembers the answer. `/pact:winnow`, the audit of a project's setup, is a command the owner types.

## What was weighed

- **A hook at session start.** Not taken: it needs a script, install code for three hook formats, a program at every start, and one more trust step in Codex. If the offer repeats in use, the hook is the next step.
- **The audit as a lens.** Not taken: a lens reads one change, and the audit reads a whole project, on demand.
- **A project that takes a label off the sensitive-work list.** Not taken: a cloned project's file should not switch a check off, so a project may only add.
- **A schedule or reminder for the audit, rewriting old threat models, and a record a team shares.** Left out.
