# One folder for the type check and the two linters

PACT-395. The owner asked why the type check, ESLint and the Markdown linter sat in three folders at the root, and said yes to one.

- `checks/` replaces `typecheck/`, `eslint/` and `mdlint/`: one `package.json`, one `package-lock.json` and a subfolder per tool. The merged lock file holds the same packages, by version and hash.
- CI's `gate` job fetches once, after the suite, then runs the three checks in the order they had. `workflow.test.mjs` holds the new steps; its case for the Markdown linter fetched before the suite is gone, since the one fetch has that case.
- `gate/audit.mjs` reads `checks/package-lock.json` in place of three lock files.
- A bad release of one tool can now fake all three checks. [ADR 0229](../adr/0229-the-three-checks-share-one-folder-and-one-package-list.md) and the threat model say so.

## Record

- Issue: PACT-395, which holds the plan. Its Test round, with the four lens reports, and the Test record are comments there.
