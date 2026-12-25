# One layer per test file

A gate test file holds install cases, or cases that never install, never both. The runner puts a whole file in the install tier when it imports the install harness ([ADR 0030](0030-the-gate-suite-runs-through-one-runner-in-named-tiers.md)), so a case that never installs, written in such a file, waits on the installs around it and drops out of `fast`.

- **Where a case goes.** A case that runs the install, or reads the install the harness shares between a file's tests, goes in a file that imports `install-harness.mts`. Every other case goes in a file that doesn't.
- **Building a repo is not an install.** A test that builds a repo without the harness, and never runs the install, belongs in a file that never installs.
- **Reading the install's code is not running it.** A test of the install's decisions imports the module that holds the decision (`gates/install-*.mts`) from a file that never installs. The test-hygiene lint refuses most tests that match shipped code as text.
- **The harness refuses a call that isn't an install.** `spawnNodeInstall` and its async form throw unless an argument names the install script.
- **Review holds the rule.** No test checks it.

The rule for someone writing a test is in [gate tests](../agents/gate-tests.md#writing-a-gate-test).

## Why

- **The cases that never install belong in `fast`.** When the rule was made, four mixed files held about 266 such cases, 74 seconds of summed time. In `fast`, a session checks them without waiting on installs.
- **The runner sorts whole files, not cases.** One rule per file keeps the tiers honest without a second classifier.

## Not chosen

- **Teaching the runner which cases install.** A second classifier could pick too few tests. A file that is one layer or the other needs none.
- **A list of exceptions for text-only tests in install files.** Such a test has a home in `fast`.

## Limits

- **A stray case is seen only in review.** A case that never installs, added beside installs, makes `fast` check less and fails nothing.
- **The harness checks a name, not a run.** A call whose arguments merely mention the install script gets through.
- **A helper that starts the install by itself,** without the harness, would leave the tests that import it in `fast`.

## How this was decided

- **2026-10-08** in mephistopheles4/the-pact#140: four files that mixed the two layers were split. A guard in the harness failed a test that neither installed nor skipped.
- **2026-11-26.** PACT-114 cut that guard, because it failed a test that only reads a shared install. Review holds the rule since.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
- **2026-12-24.** PACT-451: the install's decisions are in several modules ([ADR 0239](0239-the-installers-decisions-are-cut-by-job.md)).
