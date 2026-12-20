# A guard holds the gate's tests to waiting for events

PACT-319, under PACT-303. Before this, nothing stopped a test from naming a timer, timing a step or racing its own deadline. Such a test passes or fails depending on how busy the runner is. The first pull request, #916, rewrote the worst of them. This one keeps them out.

- **The guard.** `gate/tests/test-hygiene.test.mjs` scans the code of every `gate/tests/*.mjs` file. It refuses:
  - a timer;
  - a stopwatch;
  - a clock read that is compared;
  - a spawn or test timeout under 60 s;
  - a local copy of `until`;
  - shipped code read as text.

  Each refusal names its `NEXT:`. Only `gate/tests/wait.mjs` is exempt. The count is held at zero, with no exceptions.
- **The blind spot.** Program text that a test writes for a child process is not scanned, and the guard's header says so.
- **The masker.** The guard blanks comments, strings, template text and regex literals by hand. No JavaScript parser is in `pact/deps`, which ships into every install.
- **Source pins.** `gate/tests/source-pins.test.mjs` is the one file allowed to read shipped code as text. It holds three pins:
  1. clef's server table has one row per platform key.
  2. clef forks its keeper with the right options.
  3. The in-process harness's copy of the bootstrap's constants.

  Each pin needs a `// Pin:` reason just above it, or the guard refuses it. The owner approves each pin.
- **`wait.mjs`.** It gains three helpers:
  - `timersNow()`, for a page's own clock;
  - `afterImmediates()`, which waits for an order rather than a time;
  - `ratioToLinear()`, the guard hook's linear-time measure, moved here from `guard.test.mjs`.
- **The gate's code.** `gate/seam-a-core.mjs` exports `PACT_HOOKS`, so a test compares the value rather than the text.
- **The first run** found 22 hits in 11 files. Each one is rewritten, and #921's body lists each one with its fix. Two kinds of hit were not what the rule is after: hook timeouts written as settings data, and reads of a test's own repo copy. The rules no longer count them.

## Record

- PACT-319 (Linear): the spec is comment c801ce10. The lead's decisions 396, 397, 439 and 441, and the Test record, are comments on the issue. The change is pull requests #916 and #921.
