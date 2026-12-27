# The gate's tests run locally through athanor

athanor, the owner's local Docker test runner in its own repo, runs the gate's tests in a fresh Linux container on any Docker host. It holds its runs on the machine to a few shared slots. It is the default way to run them locally ([ADR 0099](0099-local-gate-runs-go-through-athanor-by-default.md)), and a hook holds sessions to it ([ADR 0104](0104-a-hook-holds-local-gate-runs-to-athanor.md)). How to run it is in [gate tests](../agents/gate-tests.md#athanor).

- **The repo's `athanor.json`** names the image and three commands: `test`, athanor's default name, which runs `full`; `fast`; and `changed`, which carries its base with it ([ADR 0186](0186-the-changed-tier-runs-through-athanor-with-a-carried-base.md)). It needs athanor 0.2.0 or later.
- **A file of its own, not a key in `package.json`.** The root `package.json` belongs to the package that `npx` runs, and says nothing about tests.
- **One image.** The repo has a Linux container run of its own, which tests a git bundle of one commit. athanor builds the same Dockerfile, in `gates/tests/fixtures/linux/`, and replaces its `CMD`. So one pin serves both, and the other run is unchanged. `inputs` in `athanor.json` names `pact/deps`'s manifest and lockfile, so the image is built from them and a change to either rebuilds it, with no second copy to keep equal.
- **It tests the tracked working tree,** as one synthetic commit. A new file needs `git add` before a run, or `athanor run --untracked`.
- **What a run counts for.** An athanor `full` is the local `full` that is due after a rebase or merge that brought in other work, and after a final change set. An install needs no local run ([ADR 0141](0141-an-install-relies-on-ci-not-a-host-full-run.md)).
- **Never Test evidence.** The run tests the working tree, not a commit, and no record file comes back from the container. Test evidence is CI's three jobs on the reviewed head ([ADR 0170](0170-test-evidence-and-installs-rely-on-three-ci-jobs.md)), and nothing from an athanor run is posted.
- **Not the container for outsiders' code.** athanor ships the working tree, not a clone checked against a pull request's head commit, so it does not meet [the tracker rule's one exception](../agents/issue-tracker.md#whose-text-counts) for running such code.
- **Its limits:** 4 CPUs, to match the runner's cap of four test files ([ADR 0029](0029-the-gate-suite-runs-capped-on-the-current-node-lts.md)), 4 GB of memory and 10 minutes. On the first runs `full` took 52 seconds and `fast` 20, so the limit ends a hung run early, with room to spare.

## Why

Host runs slow the owner's machine. athanor's slots bound how many run at once, whichever sessions start them.

## Not done

No gate test checks the image, beyond the two files `inputs` names, or the `test` and `fast` commands in `athanor.json`. athanor refuses a file whose Dockerfile is missing or whose command is unknown, with exit 125, before it runs anything. A valid but wrong command, such as the tiers swapped, shows in the runner's result line, which names the tier.

## How this was decided

- **2026-10-22** on #361. The owner said in chat what a run counts for, and that it is not the container for outsiders' code. Running on the host was still the default then.
- **2026-10-23.** #369 made athanor the default.
- **2026-12-05.** PACT-171 added `changed` and the 0.2.0 floor.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
- **2026-12-25.** PACT-485 built the image from `pact/deps` itself. The copy it replaced failed every Dependabot update of those packages, since Dependabot changed `pact/deps` alone.
- **2026-12-27.** ATH-54 took out that the container is offline: since athanor 0.6.0 a run has the network.
