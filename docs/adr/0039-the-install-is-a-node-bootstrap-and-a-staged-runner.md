# The install is a Node bootstrap and a staged runner, with the checks in-process

`node gates/install.mjs` installs the pact. It needs no PowerShell, and each of its own decisions is a function with table tests.

- **Two processes.**
  - **The bootstrap, `gates/install.mjs`,** is the only file that runs from the working tree. It imports only `node:` built-ins and is kept small, though no test holds its size.
    - It refuses any git variable that redirects the repository.
    - It reads HEAD once and stages that commit's files through one batched `git cat-file`, checking each blob's id.
    - It starts the runner from the stage, with an allow-listed environment and a time limit.
    - It never runs `git status`, because status can run a clean filter. It counts dirty paths itself.
    - It never reads a remote address, and refuses a partial clone, which could fetch.
    - It refuses unless it is the file at `gates/install.mjs` in its clone, by real path, so a copy elsewhere in the clone never runs.
    - After an apply with `agent-identity` on, it runs the identity step from the stage, with the owner's own environment less gh's token, host and config keys.
  - **The runner, `gates/install-run.mts`,** runs from the stage only, so every line of it is committed code. It does everything after staging but the identity step: the checks, the plan, the backup, apply, record and verify.
- **The checks run in-process.** The runner calls the render, seam A, project and review cores through their `check()`, keeping [ADR 0032](0032-gate-modules-split-into-a-core-and-a-thin-wrapper.md)'s five controls. The one time limit covers the checks, and stops at `CHECKS DONE`, before the apply's writes to the install. The review output and the backup are written before it.
- **The decisions are apart from the reads and writes.** `gates/install-core.mts` and the modules beside it, one for each job ([ADR 0239](0239-the-installers-decisions-are-cut-by-job.md)), hold the decisions, each refusal a `Refusal` with one rule id, and `gates/install-io.mts` the reads and writes. `install-core.test.mts` tests the decisions in-process.
- **The command line is strict.** Options are spelled exactly, with no prefix matching and no `--name=value` form, and nothing is read from the environment to set one.
  - Every `--apply` is bound to the commit its dry run printed.
  - A folder option accepts only a full path in safe characters, never a network or device path.
- **The record of an install is `~/.pact/install.json`.** A run can also install a release instead of HEAD, and fetch the packages it needs.
- **The dry run prints the apply command,** runnable as typed.
- **The Node floor is 24.15,** in the current LTS line. Node 24 has `context.source` and `JSON.rawJSON`, which the settings merge uses to keep an owner's numbers exact.

## Why

- **No PowerShell dependency.** The old installer was the last thing that needed PowerShell 7 on Linux and macOS.
- **Most of an install's time was git, not PowerShell.** The old script started one `git cat-file` per blob. The bootstrap's single batch brought a dry run from about 8.7 s to about 1.8 s, both measured under load on the owner's machine.
- **Two processes keep the controls.** A process can't drop a preload it was started with, and a script run from the working tree isn't committed code. Starting the runner from the stage meets both, at the cost of one Node start.
- **Decisions apart from reads are cheap to test.** A refusal is a table row at under 1 ms, not a whole install.

## Known limits

- **Two installs at once** are not guarded.
- **Leftover work folders.** A hard stop leaves its `pact-install-*` work folder in the temp folder, holding the rendered rules. The dry run counts other such folders and never deletes them, since one could belong to a running install.
- **How `settings.json` is written,** what a kill in the middle of a write leaves, and how to delete leftover work folders are in [the install guide](../install.md).
- **A mapped drive, or a link to a share,** passes the path checks. Only a path typed as a network or device path refuses.
- **A preload already inside the bootstrap's own process** could fake what it sees. That is the same class as a deliberately altered install script.

## How this was decided

- **2026-10-09.** #153's spec revision 6, signed off by the owner. Built in #166 (PR #201, then the PR that folded in #167's cutover), replacing `scripts/install.ps1`.
- **2026-11-26.** The install stopped refusing `NODE_OPTIONS`, and dropped its checks against other accounts on the machine ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
- **2026-12-23.** PACT-408 rewrote the page to say what holds. It now names the install record, releases and package fetches. CI runs the install on macOS, which the page had called untested. The test that held the bootstrap under 250 lines is gone.
- **2026-12-24.** PACT-451: the decisions are cut into one module for each job. The page also names the files as they are now, and the floor the bootstrap checks.
