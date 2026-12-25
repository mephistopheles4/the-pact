# Gate modules split into a core and a thin wrapper

Each of four gate modules (the renderer, seam A, the project install and the review output) is two files: `gates/<m>-core.mts`, which holds the check, and `gates/<m>.mts`, a thin wrapper that runs it from a command line. The renderer's core is still `gates/render-core.mjs`. The install calls the cores in its own process ([ADR 0039](0039-the-install-is-a-node-bootstrap-and-a-staged-runner.md)), and so do the gate's tests.

- **The core** exports one function, `check(argv)`. It returns `{ lines, failed }`: the report's lines with the `RESULT:` line last, and whether it failed. Any throw inside it is a failure, never a pass.
- **The wrapper** is four statements: import `check`, call it with `process.argv.slice(2)`, write the lines to stdout, and set the exit code.
- **A core does nothing when imported.** It touches no file, starts no process, and reads neither the environment nor the OS user until `check()` is called. It never prints or exits. Each core's header says so; no test holds it.
- **A missing core fails closed.** The install refuses when a core is missing or won't load. A test installs without seam A's core and sees it refuse.
- **Tests find a module's text in its own files.** A test that reads or plants a module's text looks in `<m>.mts` and `<m>-core.mts` and asserts its target occurs exactly once across the two; for the install's decisions it looks in every `gates/install-*.mts` (`moduleFiles`, `moduleFileHolding` and `plantModule` in `gates/tests/gate-files.mts`). A test that copies the gate copies every file in it outside the tests.
- **The tests call the cores in-process.** `gates/tests/gate-run.mts` runs a core's `check` in the test process and returns what a child run of its wrapper gives. It catches anything written to stdout or stderr while a check runs, as a child run would show it.

## What an in-process caller must keep

A check run in-process loses five controls that a separate child process gave it. An installer that calls a core must keep each one or rebuild it. The code cites them by these numbers. The bootstrap, `gates/install.mjs`, and the runner it starts, `gates/install-run.mts`, hold them between them:

1. **Committed code only.** The bootstrap stages HEAD's files and starts the runner from that stage, with the stage as the working folder, never from the clone's working tree.
2. **No inherited preloads.** The bootstrap starts the runner with no Node options and an allow-listed environment, which leaves `NODE_OPTIONS` out, so nothing preloaded in the owner's shell can patch file reads under a check. A process can't drop a preload it started with, so a caller with no such parent must refuse to run a check when it was started with one.
3. **A time limit.** The bootstrap stops a runner that has not finished its checks in 300 seconds, and refuses.
4. **A two-part verdict.** A check passes only when `failed` is false and its last line is `RESULT: pass`. The bootstrap holds the runner to the same: exit code 0 and that last line.
5. **Only the check's own lines are shown, and not all of them.** No load error's text is printed, since it would name the module's full local path. The runner drops the project check's `ROOT` line, the project's real path, before it shows anything, and the bootstrap never shows the runner's stderr.

The controls bind an installer, not a test. [ADR 0217](0217-the-install-runner-is-callable-but-only-spawned.md) says what another caller of the runner must keep.

## Why

- **Every gate-module test started a node process.** About 45 ms per case, 180 ms for a seam A case. At the owner's "5k of them", child runs alone would cost about a minute. In-process, a case without files takes under a millisecond.
- **A separate file, not an entry-point test in one file.** Deciding "am I the entry point" compares paths. On Windows those can differ by case, short names or links, and a wrong answer prints nothing. A separate core file has no such test.
- **A test that planted into a module could go hollow.** Several hook tests used a plain `replace`, which does nothing when the marker isn't there. After a split they would have planted nothing and passed for the wrong reason. Finding each target in the module's own files, exactly once, makes a moved or missing target fail the test instead.

## How this was decided

- **2026-10-08** in mephistopheles4/the-pact#140, spec revision 10, signed off by the owner. The owner chose "Cores now" (D2), after the session's estimate that in-process rows save about 10 s of `fast` and need a security-route change to gate code. Built in #155 (T9), on the security route.
- **2026-12-23.** PACT-403: the page follows the Node install, which runs the cores in-process and keeps the five controls. The tests that held a core quiet on import, a wrapper to its four statements and the two ways of running equal went with PACT-114 (2026-11-26), so the page no longer claims them. Control 2 is the allow-listed environment: the bootstrap no longer refuses when `NODE_OPTIONS` is set, as ADR 0039 says it does.
- **2026-12-24.** PACT-450: `moduleMatch` is gone, with the last test that compared two copies.
- **2026-12-24.** PACT-451: the installer's decisions are in several modules, and a test looks for a text of theirs in all of them ([ADR 0239](0239-the-installers-decisions-are-cut-by-job.md)).
