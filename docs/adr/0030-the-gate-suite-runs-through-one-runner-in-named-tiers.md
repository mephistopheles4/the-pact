# The gate suite runs through one runner, in named tiers

Every run of a tier of the gate's tests goes through one command, `node gates/tests/run.mjs <tier>`. The runner picks the tier's files, runs at most four at once, and never reports a pass it didn't earn. How to start it, and through what, is in [gate tests](../agents/gate-tests.md).

## The tiers

Only top-level test files in `gates/tests/` count. Nothing under `fixtures/` is a test file.

- **`full`:** every top-level test file. This is "the full suite".
- **The install tier:** every test file whose imports reach `install-harness.mjs`, directly or through a helper. It is worked out from the sources on every run, never kept as a list.
- **`fast`:** `full` without the install tier.
- **`changed`:** the everyday run while building. It is `fast` plus the tests the changed paths can reach, with the reason for each file.

**The smoke file,** `install-smoke.test.mjs`, holds the install's happy path: a clean dry run, an apply checked byte for byte, and a quiet next dry run. It is in the install tier, and `changed` runs it for every change to a payload file: one the install reads, outside `gates/` (`gates/tests/copy-list.mjs` lists them).

## What `changed` picks

- **The changed paths:** what differs from the merge base of HEAD and `--base`, in the working tree or the index, plus untracked files git doesn't ignore. A deletion or a rename counts by both paths.
- **The base:** with no `--base`, it is the branch `refs/heads/main`, so a tag named `main` can't stand in. It is resolved to a commit before any other git call.
- **The repo:** git runs without inherited `GIT_` variables. The runner refuses unless it sits at the top of its own repo: paths read from an enclosing repo would carry a prefix, and a change to the gate's code would stop selecting `full`.
- **The picks:**
  - a changed test file runs itself;
  - a changed module in the tests folder runs every test that imports it, through any chain, and every test that names its file;
  - a change to the gate's code, the install script included, runs `full`;
  - a payload file runs the smoke file and every test that names it;
  - any other path runs the tests that name it. A test names a path when its source, or a helper it imports, holds the path's file name or a run of two or more of its segments.
- **An unmapped path,** one no rule maps, runs `fast`, plus the smoke file when it is a payload file, and is printed as unmapped.
- **A bound:** more than 2,000 changed paths select every test.
- **`fast` is always in it.** The spec's rule was to include it if it ran in 60 seconds or less on a quiet machine. It took 50.1.

## How it starts Node

- **The same Node that runs it,** with `--test`, the cap of four files ([ADR 0029](0029-the-gate-suite-runs-capped-on-the-current-node-lts.md)), a five-minute limit on each test, and a file list written out in full. There is no shell and no glob, so it works the same everywhere.
- **`NODE_OPTIONS` and `NODE_TEST_CONTEXT` are cleared** for that Node, so an inherited filter or preload can't narrow the run. Clearing them for the child can't reach the runner's own process, so `AGENTS.md` gives the command in a PowerShell and a POSIX form that clear `NODE_OPTIONS` first.
- **The packages come first.** The runner refuses while `node_modules` in `pact/deps` or in `docs/toc` doesn't match its lockfile.

## It fails closed

- **Exit 2, and no test starts:** an empty pick, a test file name outside a plain set, an unknown tier or option, packages that don't match, or a record path inside the repo.
- **Exit 1:** Node exits non-zero, is killed or doesn't start, or the skips differ from the list `--skips` names.
- **Exit 3:** the record can't be written.
- **A pass** is exit 0 together with the runner's last line ending in `pass`. An exit 0 with no result line is not one. The runner compares its own path and the one it was started by as real paths, so a start through a link or a short name still runs.
- **The runner's own lines go to stderr,** so Node's report on stdout stays clean. The last one names the tier, the file count and the result.

## Record mode

`--record <file>` writes everything printed, with the result line, as printed, to a file outside the repo ([ADR 0145](0145-record-mode-writes-the-output-as-printed.md)). Test output is posted only from a record, so a post never carries a hand-picked excerpt.

## When each tier runs

- **`changed`** while building, through athanor ([ADR 0186](0186-the-changed-tier-runs-through-athanor-with-a-carried-base.md)).
- **`full`** at Test, by CI's three jobs ([ADR 0170](0170-test-evidence-and-installs-rely-on-three-ci-jobs.md)); and locally, through athanor, after a rebase or merge that brought in other work and after a final change set. An install relies on CI's jobs and needs no local run ([ADR 0141](0141-an-install-relies-on-ci-not-a-host-full-run.md)).
- A run of fewer files than `full` is never Test evidence.

## Why

- **Sessions waited minutes on tests they didn't need.** The full suite took 1,794 seconds under load and 714 quiet when the tiers were made. The owner wants fast sessions without cutting a test that has value: "write 5k of them if they actually have value but I also want my session to go fast".
- **One definition of "the full suite".** There were four before, one for each shell and Node version. Each could drift, and none failed closed. A file list made by one module has no glob to get wrong.
- **A pass must mean the suite ran.** Two full runs once ended with Node's exit -1 and no summary. A runner that only looks for "no failures" can report a pass for a run that never finished.

## Limits

- **Some everyday changes cost about a full suite.** A path that a shared helper names picks every test that imports the helper, and nearly every test reads `pact/rules.md`. The rule picks too many, never too few. Splitting the helpers by what they touch keeps the cost down for agent files ([ADR 0034](0034-test-helpers-split-by-what-they-touch.md)).
- **The runner is ordinary test code,** with no proof of its own beyond review and use ([ADR 0045](0045-agent-and-rule-changes-are-proved-by-review-not-by-probe.md)). Narrowing a tier would shrink what Test checks without a failure, so the QA pair reads every change to it.

## How this was decided

- **2026-10-08** in mephistopheles4/the-pact#140 (spec revision 4, signed off by the owner), built in #144. #145 built `changed`, re-timed `fast` and chose its shape by the 60-second rule.
- **2026-10-10.** #189: the runner is ordinary test code.
- **2026-10-11.** #242: the install tier is found from imports alone. A rule that also counted a file naming the old install script went.
- **2026-11-08.** #507: a record holds the output as printed. It used to replace this machine's paths and names, and refused passing runs over them.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
- **2026-12-24.** PACT-457 added the check of `docs/toc`, whose script the tests run.
