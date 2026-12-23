# The gate and the three checks in `gates/`

PACT-395. The owner asked why the type check, ESLint and the Markdown linter sat in three folders at the root, then why a new `checks/` sat beside `gate/`, and settled on one folder, `gates/`, with each check directly in it.

- `gates/` replaces `gate/`, and `gates/typecheck/`, `gates/mdlint/` and `gates/eslint/` replace the three folders at the root, with one `package.json` and one `package-lock.json` in `gates/`. The merged lock file holds the same packages, by version and hash.
- CI's `gate` job fetches once, after the suite, then runs the three checks in the order they had. `workflow.test.mjs` holds the new steps; its case for the Markdown linter fetched before the suite is gone, since the one fetch has that case.
- `gates/audit.mjs` reads `gates/package-lock.json` in place of three lock files.
- The install stages neither the checks nor their package list. The next install writes the builder kit's gate files to `~/.pact/builder/gates/` and deletes the old ones by its record; a rollback does the reverse.
- The launcher falls back to `gate/install.mjs` for a release from before the move, and never to a `gate/launch-builder.mjs`.
- The rollback steps take a commit with either path.
- A bad release of one tool can now fake all three checks. [ADR 0229](../adr/0229-gates-holds-the-gate-and-the-three-checks.md) and the threat model say so.

## Record

- Issue: PACT-395, which holds the plan and the list of what named the old path. Its Test rounds and Test records are comments there.
