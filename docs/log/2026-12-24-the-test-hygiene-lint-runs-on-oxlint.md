# The test-hygiene lint runs on Oxlint, and TypeScript is 7.1.2

PACT-471. The owner asked for the compiler and the test lint to move in every repository now.

- **TypeScript** goes from 7.0.2 to 7.1.2. The type check finds no complaint, as before.
- **The lint** goes from ESLint 10.16.0 to Oxlint 1.98.0 with `oxlint-plugin-eslint` 1.98.0, and from `gates/eslint/` to `gates/testlint/`. The parser that blanked types out is gone. [ADR 0243](../adr/0243-the-test-hygiene-lint-runs-on-oxlint.md) has the decisions.
- **What a straight swap would have lost.** Old and new were run on files of typed lines, each a way to write what the lint refuses. With the old selectors, Oxlint missed 32 of ESLint's findings, each a watched name under a cast. The review then found nine more: a timer's name taken by a `declare`, a destructured one too, or by a type-only import, and a property named by a cast, a quoted key or a template. It also found files whose name starts with a dot left out, and the refusal of a run with no `.mts` test gone. All of these are refused now; a name under three or more casts is not. A lint comment is refused by the check's own search.
- **What is refused that wasn't:** `import type` from a timers module, `Date.now()` less an optional read, and a disable comment's words in a string. No test had any of them.
- **The canary** is five `.mts` files. The check used to make a typed copy of each `.mjs` one as it ran.
- **Speed.** A first form of the selectors, built on `:has`, took 10 s over the tests. The final one takes about 3 s.

## Record

- PACT-471: the plan, the review and the Test record.
