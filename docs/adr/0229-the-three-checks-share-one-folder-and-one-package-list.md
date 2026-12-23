# The three checks share one folder and one package list

PACT-395. Supersedes in part [ADR 0184](0184-the-type-check-holds-todays-complaints-as-a-baseline.md) (its packages live in `typecheck/`, and the type check runs last) and [ADR 0214](0214-packages-are-the-default.md) (each CI-only tool in a folder of its own).

## Decision

- **`checks/` holds the type check, the Markdown lint and the test-hygiene lint:** `checks/typecheck/`, `checks/mdlint/` and `checks/eslint/`, each with its own script and the files only it uses. The two linters each have a canary.
- **One `package.json` and one `package-lock.json`,** in `checks/`. The move changed no package's version or hash.
- **One fetch in CI's `gate` job,** `npm ci --ignore-scripts --no-bin-links`, after the dry run and the suite. The three checks then run in the order they had.
- **`tsconfig.json` and `.markdownlint-cli2.jsonc` stay at the root,** where editors and the tools look for them.

## Why

- The owner found three folders at the root for three checks odd, and expected one.
- One install step and one lock file are less to keep than three.

## What it costs

- **One control goes.** Each tool used to be fetched after the one before had run, so a bad release could fake only its own check and those after it. Now a bad release of one can fake all three. As before, it can also reach the package signature check, which runs after them in the `gate` job. The owner was told that a bad release could fake the others before saying yes.
- **What stays:** the packages are not on disk while the dry run and the suite run, so they can fake neither. The job's token is read-only and it holds no secret.

## Not taken

- **The root `package.json`.** `npx` reads it and ignores its lock file, and a gate test keeps it free of dependencies. Packages at the root could also hide one missing from `pact/deps`.
- **One folder with three package lists.** It would keep the control, and the three installs with it.
