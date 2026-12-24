# The gate suite runs capped, on the current Node LTS

The gate suite's one runner, `gates/tests/run.mjs`, always passes `--test-concurrency=4`, and [gate tests](../agents/gate-tests.md) says to run the tests on Node 24.15 or later.

- **The cap.** Four test files at once. The default on the owner's PC was about 31 files at once.
- **The limit.** The cap reaches runs through the runner only ([ADR 0030](0030-the-gate-suite-runs-through-one-runner-in-named-tiers.md)). A bare `node --test` still runs at the default. Revisit if a session or a lens is seen running the suite uncapped.
- **The Node floor.** The install itself refuses anything below Node 24.15, and CI's `gate`, `gate-macos` and `gate-windows` jobs run on the newest Node 24.
- **How Node is installed** is the person's choice: the docs ask for Node 24.15 or later and name no way to get it. See [ADR 0199](0199-the-pact-is-not-designed-around-mise.md).

## Why

- **The suite made the owner's PC unresponsive.** Measured on a quiet machine, a cap of 4 cut the peak count of node processes from 73 to 30 and cost about 60 s (436 s to 498 s). A cap of 2 cost about 230 s more. Two suites at cap 4 together peaked at 66.
- **Node cannot set it any other way.** The flag is not accepted in `NODE_OPTIONS`, so the runner puts it on the command line.
- **The LTS choice is the owner's:** "we can install newer node versions with Volta, we should definitely be on Lts" (relayed word for word).

## How this was decided

- **2026-10-08** in mephistopheles4/the-pact#133. The owner's spec call was "go with recommendations on 133"; the cap of 4 is the spec's default, taken because the owner did not pick 2.
- **2026-12-23.** PACT-401: the page says where the cap and the Node version sit now, and names no way to install Node. PACT-403: it names CI's jobs, and drops the flag's own Node floor, which Node 24 is well past.
- **2026-12-24.** PACT-409: the floor is 24.15, not 24.
