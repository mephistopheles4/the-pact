# The test-hygiene lint runs on Oxlint, and TypeScript is 7.1.2

PACT-471. The owner asked for the compiler and the test lint to move in every repository now.

- **TypeScript** goes from 7.0.2 to 7.1.2. The type check finds no complaint, as before.
- **The lint** goes from ESLint 10.16.0 to Oxlint 1.98.0 with `oxlint-plugin-eslint` 1.98.0, and from `gates/eslint/` to `gates/testlint/`. The parser that blanked types out is gone. [ADR 0242](../adr/0242-the-test-hygiene-lint-runs-on-oxlint.md) has the decisions.
- **What a straight swap would have lost.** Old and new were run on one file of typed lines, each a way to write what the lint refuses. With the old selectors, Oxlint missed 32 of ESLint's findings, each a watched name under a cast, and the 7 comments that set ESLint without disabling a line. The new selectors and the check's own search find them all. The new lint reports one thing more: `import type` from a timers module.
- **The canary** is five `.mts` files. The check used to make a typed copy of each `.mjs` one as it ran.
- **Speed.** A first form of the selectors, built on `:has`, took 10 s over the 125 files. The final one takes about 2 s.
