# Local gate runs go through athanor by default

Local runs of the gate's tests go through athanor by default (#369): `athanor run changed` while building, and `athanor run`, the full suite, after a rebase or merge that brought in other work and after a final change set. How athanor runs them is in [ADR 0096](0096-the-gates-tests-run-locally-through-athanor.md).

## Why

- **Sessions skipped it.** With the host named as the default, sessions ran `changed` on the host and reached for athanor only when asked.
- **The owner wants it used by default** (in chat, 2026-10-23).

## What stays on the host

Nothing while Docker answers. With Docker down, one test file, with a reason given ([ADR 0104](0104-a-hook-holds-local-gate-runs-to-athanor.md)). When athanor can't run, CI runs the suite ([ADR 0245](0245-with-docker-down-no-whole-suite-runs-on-the-machine.md)).

Test evidence is CI's three jobs ([ADR 0170](0170-test-evidence-and-installs-rely-on-three-ci-jobs.md)), and nothing from athanor is posted.

## How this was decided

- **2026-10-23.** #369, by the owner in chat.
- **2026-12-23.** PACT-406: `changed` runs through athanor too, and no run on the host is due before an install. The page said otherwise.
- **2026-12-27.** PACT-497: a run that ends 124 or 137 is run smaller or given more time or memory, and no longer goes to the host.
- **2027-01-01.** PACT-516: `fast` and `full` no longer run on the host either.
- **2027-01-01.** PACT-524: one test file runs on the host only with Docker down.
