# An install relies on CI, not a host full run

Before an install, no session runs the gate's `full` suite on the host. The install relies on CI's three jobs, `gate`, `gate-macos` and `gate-windows`, passing on the commit it installs, which is a commit on `main` ([ADR 0170](0170-test-evidence-and-installs-rely-on-three-ci-jobs.md)).

## Why

A host run was once asked for because the install runs on the host's system, and a run in athanor's Linux container skips the Windows-only cases. CI's `gate-windows` job runs those cases on every commit of `main`. On 2026-11-07 the host run repeated a green CI run on the same commit and took about 3 minutes.

## What it costs

Nothing in the installer checks that CI passed on the commit being installed, or that the checkout is `main`. The dry run warns only when the checkout is behind the last install. The owner decided not to build a check. #494 lists the risk as a candidate for the threat model's accepted ones.

## How this was decided

- **2026-11-07** on #494: the owner dropped the host run, and chose no check. The install relied on two jobs, `gate` and `gate-windows`.
- **2026-11-23.** PACT-82 added `gate-macos`.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
