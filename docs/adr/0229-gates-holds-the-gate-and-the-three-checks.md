# `gates/` holds the gate and the three checks

PACT-395. Supersedes in part [ADR 0184](0184-the-type-check-holds-todays-complaints-as-a-baseline.md) (its packages live in `typecheck/`, and the type check runs last) and [ADR 0214](0214-packages-are-the-default.md) (each CI-only tool in a folder of its own). Records and logs from before it name the gate's folder `gate/`; it is `gates/` now, with the same files.

## Decision

- **`gates/` replaces `gate/`,** with everything it held.
- **`gates/checks/` holds the type check, the Markdown lint and the test-hygiene lint:** `gates/checks/typecheck/`, `gates/checks/mdlint/` and `gates/checks/eslint/`, each with its own script and the files only it uses. The two linters each have a canary.
- **One `package.json` and one `package-lock.json`,** in `gates/checks/`. The move changed no package's version or hash.
- **One fetch in CI's `gate` job,** `npm ci --ignore-scripts --no-bin-links`, after the dry run and the suite. The three checks then run in the order they had.
- **The install leaves out `gates/checks/`,** as it does `gates/tests/`: it neither stages nor records a file there.
- **The launcher installs releases from both sides of the move.** It runs `gates/install.mjs`, or `gate/install.mjs` in a release with no `gates/`, such as 1.1.0. It looks for `launch-builder.mjs` only in `gates/`, since no release was published with it in `gate/`.
- **Unchanged:** CI's job names (`gate`, `gate-macos`, `gate-windows`), which `main`'s ruleset names, and the install record's `gate` key, which older installers read.
- **`tsconfig.json` and `.markdownlint-cli2.jsonc` stay at the root,** where editors and the tools look for them.

## Why

- The owner found three folders at the root for three checks odd, then a `checks/` beside a `gate/` as well, and asked for one folder, `gates/`.
- One install step and one lock file are less to keep than three.
- The launcher was not yet on npm. A published copy would look only in `gate/`, so later this move would have needed a file left behind there.

## What it costs

- **One control goes.** Each tool used to be fetched after the one before had run, so a bad release could fake only its own check and those after it. Now a bad release of one can fake all three. As before, it can also reach the package signature check, which runs after them in the `gate` job. The owner was told that a bad release could fake the others before saying yes.
- **What stays:** the packages are not on disk while the dry run and the suite run, so they can fake neither. The job's token is read-only and it holds no secret.
- **The first install across the move, either way, reports the gate as changed,** with every file added and removed, since the record holds paths. That one report can't show which gate files changed in substance.

## Not taken

- **The root `package.json`.** `npx` reads it and ignores its lock file, and a gate test keeps it free of dependencies. Packages at the root could also hide one missing from `pact/deps`.
- **One folder with three package lists.** It would keep the control, and the three installs with it.
- **A `gate/install.mjs` left behind** that hands on to the new one. Nothing published needs it.
