# The test-hygiene lint runs on Oxlint

PACT-471. Supersedes in part [ADR 0229](0229-gates-holds-the-gate-and-the-three-checks.md): the lint's folder is `gates/testlint/`, not `gates/eslint/`.

## Decision

- **Oxlint runs the lint, with ESLint's own rules.** All four `no-restricted-*` rules come from `oxlint-plugin-eslint`. Oxlint has three of them built in, but not `no-restricted-syntax`, and the built-in ones put our message in another field.
- **The folder is named for its job,** as `mdlint/` and `typecheck/` are, so the next change of tool moves nothing.
- **The selectors look through casts.** Oxlint reads TypeScript itself and keeps a cast as a node. The ESLint setup blanked the types out first, so `(globalThis as any).setTimeout` was caught there with no extra work.
- **The check refuses what Oxlint would obey:** its own disable comments, by a search of each file's text, and an `oxlint-suppressions.json` at the repo root.
- **One run reads the canary and the tests,** and the check refuses unless Oxlint read as many files as it was given.

## Why

- The owner wants one TypeScript and one linter across the repositories, with fewer workarounds.
- ESLint reads no types, so the lint carried a parser of its own on Node's experimental `stripTypeScriptTypes`. It is gone.

## What it costs

- **Oxlint's JavaScript plugins are in alpha.** Both packages are pinned to one exact version, and the canary catches a rule that stops reporting.
- **Oxlint is a prebuilt program,** which no one here reads as source, as TypeScript is.
- **A string that holds a disable comment's words is refused.** Split the string.
- **`import type` from a timers module is refused.** The ESLint setup had blanked it out.

## Not taken

- **Oxlint's built-in rules for three of the four.** Two sources of rules, and two places to read the message from.
- **A plugin rule that reports disable comments.** The comment can switch that rule off too.
