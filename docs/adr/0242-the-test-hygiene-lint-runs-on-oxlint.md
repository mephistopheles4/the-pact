# The test-hygiene lint runs on Oxlint

PACT-471. The lint over `gates/tests/` runs on Oxlint, and refuses what it refused under ESLint.

## Decision

- **Oxlint runs the lint, with ESLint's own rules.** All four `no-restricted-*` rules come from the `oxlint-plugin-eslint` package. Oxlint has three of them built in, but not `no-restricted-syntax`, and the built-in ones put our message in another field.
- **The folder is `gates/testlint/`,** named for its job, as `mdlint/` and `typecheck/` are, so the next change of tool moves nothing.
- **Types hide nothing.** Oxlint reads TypeScript itself, and keeps what Node drops: a cast such as `(globalThis as any).setTimeout`, and a type that takes a timer's name, such as `declare const setTimeout`. The selectors look through up to two casts, and refuse such a type.
- **The check refuses what Oxlint would obey:** its own disable comments, by a search of each file's text, and an `oxlint-suppressions.json` at the repo root.
- **The check names every file itself,** those whose name starts with a dot too. It refuses when there is no `.mts` test, when Oxlint read another number of files, and when a second `gates/tests/` in a path would take an exemption.
- **One run reads the canary and the tests.** The canary sits under a `gates/tests/` of its own, so the patterns that hold the real tests are the ones it tries.

## Why

- The owner wants one TypeScript and one linter across the repositories, with fewer workarounds.
- ESLint reads no types, so the lint carried a parser of its own on Node's experimental `stripTypeScriptTypes`. It is gone.

## What it costs

- **Oxlint's JavaScript plugins are in alpha.** Both packages are pinned to one exact version, and the canary catches a rule that stops reporting.
- **Oxlint is a prebuilt library that Node loads,** and no one here reads its source.
- **A cast more than two deep is a blind spot.** So is any other way of writing a watched name that the selectors don't list.
- **A string that holds a disable comment's words is refused.** Split the string.
- **Two things ESLint let by are refused:** `import type` from a timers module, though it runs nothing, and `Date.now()` less an optional read such as `run?.started`.

## Not taken

- **Oxlint's built-in rules for three of the four.** Two sources of rules, and two places to read the message from.
- **A plugin rule that reports disable comments.** The comment can switch that rule off too.
- **Blanking the types out before Oxlint reads a file.** It would close the blind spot, and keep the workaround this change removes.
