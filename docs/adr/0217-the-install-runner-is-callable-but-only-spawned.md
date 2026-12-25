# The install runner is callable, but the bootstrap only spawns it

PACT-305, ticket 1 of PACT-303. The gate's install tests start about 13 processes for each test install, and on Windows those starts make most of the gate's time. To let the tests call the runner without a process, `gates/install-run.mts` exports `run({ argv, env, write, homedir })`, which returns the exit code. This amends [ADR 0032](0032-gate-modules-split-into-a-core-and-a-thin-wrapper.md).

## Decision

- **The bootstrap keeps spawning the runner.** `gates/install.mjs` starts it as its own node process from the stage, with the allow-listed environment and its clock, as before. `run` has no installer caller. A caller other than the gate's tests keeps these controls or rebuilds them: ADR 0032's five (committed code only, no inherited preloads, a time limit, the two-part verdict, and only the check's own lines shown), and the bootstrap's allow-listed environment (`KEEP` and `NPM_KEEP` in `gates/install.mjs`, with `CLAUDECODE` and `CLAUDE_CODE_REMOTE` passed only as marks).
- **The file's script entry calls `run`** when the file is the process's main module. ADR 0032 avoided that kind of test. Here it fails safe: if it wrongly reads "not main" under the spawn, the runner prints no `RESULT` line, and the bootstrap refuses on the two-part verdict.
- **What `run` keeps itself.** The work-folder check still runs first, with the temp folder read from the OS rather than the caller. It is a misuse check: it binds that the file runs from `<work>/stage/gates/install-run.mts`, under a `pact-install-*` folder in the temp folder with no `.git`. The cores' own real-home checks (`review-core.mts`, `project-core.mts`) keep reading the real home whatever home the caller names.
- **One run at a time in a process.** A second call while one is running throws. Calls in turn share nothing: each resets the runner's state.

## What it costs

The runner has an importable entry, so a later change could call it from the bootstrap in process. That change would lose the controls above; the close read of the gate's code is what holds it.

## How this was decided

- **2026-12-24.** PACT-409: the gate's code is held by a close read, since this repo has no security route of its own ([ADR 0072](0072-this-repo-has-no-security-route-of-its-own.md)).
