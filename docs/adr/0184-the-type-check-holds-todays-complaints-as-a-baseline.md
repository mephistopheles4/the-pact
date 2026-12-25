# The type check holds today's complaints as a baseline

TypeScript checks the repo's scripts as they are, with nothing renamed, edited or built (PACT-153, step 1). `gates/typecheck/check.mts` counts its complaints by file and error code and compares them with `gates/typecheck/baseline.json`. Any difference fails. The check runs in CI's `gate` job, after the suite.

## Why

- **Mistakes a check would have caught reached running code:** a removed property still read, a name used outside its block, a property one caller left out.
- **A baseline let the check start before every complaint was fixed.** There were 244 outside the tests, in 28 files. They are fixed, so the baseline is empty and any new complaint fails.

## The decision

- **Counts, and a lower one fails too.** So a fixed complaint can't come back unseen. `--lower` never raises a count; a raise is an edit a reviewer sees.
- **`noImplicitAny` is on, and its own complaints are skipped by code.** Without the option, TypeScript lets any property be read from a plain object in a JavaScript file, so a removed one passed when planted. With it come about 3,400 complaints that a type isn't written down, which is the later steps' work.
- **The packages live in `gates/package.json`,** which the two linters share, pinned by hash in one lock file ([ADR 0229](0229-gates-holds-the-gate-and-the-three-checks.md)). The root `package.json` is what `npx` reads, and a gate test keeps it free of dependencies.
- **In the `gate` job, after the suite.** That job is already required, so the ruleset doesn't change, and no fetched package is on disk while the dry run and the suite run.

## What it costs

- **npm's registry is now needed for a merge.** When it is down, `gate` fails until it is run again.
- **The repo's first npm packages,** which the threat model's `What you install and CI run` now names.
- **A swap passes:** one complaint fixed and another of the same code added in the same file.
- **New code can't build an object by adding properties to `{}`** without a JSDoc type.

## Not taken

- **Messages in place of counts.** They carry long inferred types that change with unrelated edits.
- **`@ts-check` file by file.** Most files would stay unchecked, and each needs an edit.
- **A check of a file in `gates/tests/` still in `.mjs`.** CI runs those files anyway, and the test runner, `run.mjs`, is the only one left. Every test in TypeScript is checked ([ADR 0234](0234-scripts-are-typescript-that-node-runs-as-it-is.md)).
- **A job of its own.** It would need the owner to change the ruleset before it was required.

## How this was decided

- **2026-12-23.** PACT-401: the check's folder, its packages' place and its step in the job are written as PACT-395 left them.
- **2026-12-24.** PACT-210: tests in TypeScript are checked, since new ones are written that way.
- **2026-12-24.** PACT-409: the baseline is empty now, and the page says so.
- **2026-12-24.** PACT-458: the tests that moved with old complaints are fixed, and the list that left them out is gone.
