# The ground for TypeScript

PACT-210, the first of seven pull requests. It renames nothing. It makes the gate take scripts and tests named `.mts` beside `.mjs`, and stops new ones arriving in the old format.

- **The list.** `gates/tests/old-scripts.txt` names the 182 tracked scripts still in the old format. `old-scripts.test.mts` fails on a new one, on a line whose script is gone, and on a `.ts` or `.cts` file.
- **The runner** takes `.test.mts` and `.test.mjs`, finds the install harness and the smoke set under either ending, and refuses a test-like name it does not take.
- **The test lint** reads both endings. ESLint's own parser gets the text with its types blanked out, so no package was added. The canary is linted under both endings.
- **The type check** covers tests in TypeScript. `gates/typecheck/unchecked-tests.txt`, empty today, will name those that move with old complaints.
- **`gates/typecheck/same-code.mts`** compares a renamed script with its old version. The last pull request deletes it.
- **Two workflows.** `codeql.yml` leaves `.test.mts` files out of the scan as it does `.test.mjs`, and `clef-pins.yml` finds clef under either ending.
- **The three new tests are `.mts`,** so every CI job runs TypeScript from this change on.

The decision is [ADR 0234](../adr/0234-scripts-are-typescript-that-node-runs-as-it-is.md).

## Record

- Issue: PACT-210, which holds the plan (a document), its spec round and the Test record.
