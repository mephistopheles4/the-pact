# `gates/` holds the gate and the three checks

PACT-395. Supersedes in part [ADR 0184](0184-the-type-check-holds-todays-complaints-as-a-baseline.md) (its packages live in `typecheck/`, and the type check runs last) and [ADR 0214](0214-packages-are-the-default.md) (each CI-only tool in a folder of its own). Records and logs from before it name the gate's folder `gate/`; it is `gates/` now, with the same files.

## Decision

- **`gates/` replaces `gate/`,** with everything it held.
- **The three checks sit beside the gate's own files:** the type check in `gates/typecheck/`, the Markdown lint in `gates/mdlint/` and the test-hygiene lint in `gates/testlint/`, each with its own script and the files only it uses. The two linters each have a canary.
- **One `package.json` and one `package-lock.json`,** in `gates/`, where Node finds the packages from each check. The gate's own code loads its packages through `pact/deps-load.mts`, which looks only from `pact/deps`. A bare import there would find these on a machine that has fetched them, and fail in CI, whose suite runs before the fetch. The page's builder refuses any package in the page's script. The move changed no package's version or hash.
- **One fetch in CI's `gate` job,** `npm ci --ignore-scripts --no-bin-links`, after the dry run and the suite. The three checks then run in the order they had.
- **The install leaves out the checks and their package list,** as it does `gates/tests/`. Both of its filters name each one, and a test holds them to every file git tracks in `gates/`, so a new folder there fails until someone decides.
- **The launcher installs releases from both sides of the move.** It runs `gates/install.mjs`, or `gate/install.mjs` in a release with no `gates/`, such as 1.1.0. It looks for `launch-builder.mjs` only in `gates/`, since no release was published with it in `gate/`.
- **Unchanged:** CI's job names (`gate`, `gate-macos`, `gate-windows`), which `main`'s ruleset names, and the install record's `gate` key, which older installers read.
- **`tsconfig.json` and `.markdownlint-cli2.jsonc` stay at the root,** where editors and the tools look for them.

## Why

- The owner found three folders at the root for three checks odd, then a `checks/` beside a `gate/`, then a `gates/checks/`: each check is a gate like the others.
- One install step and one lock file are less to keep than three.
- The launcher was not yet on npm. A published copy would look only in `gate/`, so later this move would have needed a file left behind there.

## What it costs

- **One control goes.** Each tool used to be fetched after the one before had run, so a bad release could fake only its own check and those after it. Now a bad release of one can fake all three. As before, it can also reach the package signature check, which runs after them in the `gate` job. The owner was told that a bad release could fake the others before saying yes.
- **What stays:** the packages are not on disk while the dry run and the suite run, so they can fake neither. The job's token is read-only and it holds no secret.
- **The first install across the move, either way, reports the gate as changed,** with every file added and removed, since the record holds paths. That one report can't show which gate files changed in substance.

## Not taken

- **`gates/checks/`.** One name for the install to leave out, but a level the owner found one too many.
- **The root `package.json`.** `npx` reads it and ignores its lock file, and a gate test keeps it free of dependencies. Packages at the root could also hide one missing from `pact/deps`.
- **One folder with three package lists.** It would keep the control, and the three installs with it.
- **A `gate/install.mjs` left behind** that hands on to the new one. Nothing published needs it.

## How this was decided

- **2026-12-24.** PACT-471: the test-hygiene lint's folder is `testlint/`, named for its job as the other two are. It was `eslint/`, and ESLint is gone ([ADR 0243](0243-the-test-hygiene-lint-runs-on-oxlint.md)).
