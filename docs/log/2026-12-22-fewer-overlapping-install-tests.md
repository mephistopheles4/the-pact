# Fewer overlapping install tests

PACT-371 asked which of the gate's slow tests each earn their time. The owner approved a list in six steps. Pull request 974 built steps 1 to 3. Pull request 977 converted one file of step 4, and the work stopped there, because it saved much less than the list expected.

- **51 tests went and 10 came.** Each cut was proven first: with the code broken in the way the test guards against, the test and its named replacement both had to fail. For the linked project rules folder only the replacement failed, so nothing was lost there. Checks that only a cut test held moved into a test that stays.
- **One listed cut was not made.** "A long adversarial command is judged in time near one linear pass over it" stays in `guard.test.mjs`. Its listed replacement, C11, passes with a square-time loop planted in the guard.
- **The harness keeps a dry run's hash,** by commit, so the apply after it needs no second dry run. A stale hash still refuses.
- **Only one test lets the installer start the real `icacls`,** in `antigravity-sandbox.test.mjs`, on Windows. Every other install test gets a stand-in's answer.
- **The smoke install runs the real `npm ci` three times,** not four. The last dry run keeps the real npm, because only that shows the installed packages read as unchanged.
- **The project install tests call the installer in process,** all but four, which start the real bootstrap: two check what git and Node are pointed at, one applies from a dirty tree, and one changes the temp folder.

## What it saved

- Steps 1 to 3 save about 200 s of summed Windows test time a run, where the list expected 435 to 540 s. The install tests start 862 installs, down from 1,004.
- The converted project file saves about 7 to 9 s on Windows, measured on one run, where its share of the estimate was 13 to 25 s. On Linux and macOS it takes about half the time.
- The rest of step 4, and steps 5 and 6, are not built. If this is reopened, measure the page builder's repeated renderer starts first: they have the largest single estimate, 110 to 130 s.

Windows runners differ so much that raw seconds mislead: the converted run took 38.5 s against an old median of 64 s, mostly because its runner was fast. Compare a file with tests the change can't touch, in the same run.

## Record

- PACT-371: the approved list, the proof for each cut, the Test records of both pull requests, and the measurements.
