# A guard holds the gate's tests to waiting for events

PACT-319, under PACT-303. Before this, nothing stopped a test from naming a timer, timing a step or racing its own deadline. Such a test passes or fails depending on how busy the runner is. The first pull request, #916, rewrote the worst of them. This one keeps them out.

- **The lint.** ESLint 10.16.0, from its own `eslint/` folder, runs in CI's `gate` job after the Markdown lint. `eslint/eslint.config.mjs` sets ESLint's own `no-restricted-*` rules over `gate/tests/`. They refuse:
  - a timer;
  - a stopwatch;
  - a clock read that is compared;
  - a spawn or test timeout under 60 s;
  - a local copy of `until`;
  - shipped code read as text and matched where it is read.

  Each message names its `NEXT:`. `gate/tests/wait.mjs` is exempt from the timer rules, and `gate/tests/source-pins.test.mjs` from the source rule. Inline `eslint-disable` comments are off, so the count is held at zero. `eslint/check.mjs` lints a canary of planted cases first.
- **Why ESLint.** The first build was a hand-written tokenizer and checker that ran inside the suite. The owner sent it back (decision 454): the standard tool comes first. With ESLint, the lint runs in CI only, not in a local athanor run, which has no network to fetch it.
- **The blind spots.** Program text that a test writes for a child process is not code to ESLint. Three things the old checker caught are left to review: shipped code read into a name and matched later, a path to shipped code kept in a name before it is read, and a pin with no `// Pin:` reason. ESLint's selectors see neither a name's value nor a comment.
- **Source pins.** `gate/tests/source-pins.test.mjs` is the one file allowed to read shipped code as text. It holds five pins:
  1. clef's server table has one row per platform key.
  2. clef forks its keeper with the right options.
  3. clef's supervisor binds loopback only, reads no model environment, and logs no token.
  4. The in-process harness's copy of the bootstrap's constants.
  5. The bootstrap's npm keys and its identity-step mark match their sources.

  Each pin has a `// Pin:` reason just above it. The owner approves each pin.
- **`wait.mjs`.** It gains three helpers:
  - `timersNow()`, for a page's own clock;
  - `afterImmediates()`, which waits for an order rather than a time;
  - `ratioToLinear()`, the guard hook's linear-time measure, moved here from `guard.test.mjs`.
- **The gate's code.** `gate/seam-a-core.mjs` exports `PACT_HOOKS`, so a test compares the value rather than the text.
- **The first run** found 22 hits in 11 files. Each one is rewritten, and #921's body lists each one with its fix. Two kinds of hit were not what the rule is after: hook timeouts written as settings data, and reads of a test's own repo copy. The rules no longer count them.

## Record

- PACT-319 (Linear): the spec is comment c801ce10. The lead's decisions 396, 397, 439 and 441, and the Test record, are comments on the issue. The change is pull requests #916 and #921.
