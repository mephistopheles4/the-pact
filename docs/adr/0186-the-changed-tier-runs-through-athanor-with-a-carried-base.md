# The changed tier runs through athanor with a carried base

The gate's `changed` tier had no local route (PACT-171). The hook refuses a host `changed` run, and `athanor.json` had no command for it, since athanor's snapshot was one synthetic commit with no history to diff against. athanor 0.2.0 and later carries a named base: the history from the merge base of the base and HEAD onward, with the base's ref pointing at its tip inside the container.

[ADR 0096](0096-the-gates-tests-run-locally-through-athanor.md) holds the rest of what `athanor.json` does.

## Decisions

- **A `changed` command in `athanor.json`.** It runs the runner's `changed` tier with `--base origin/main`, carries `origin/main` as its `base`, and takes arguments, so `athanor run changed -- --list` lists the pick. Another base is `athanor run changed --base <ref> -- --base <ref>`: athanor carries the ref, and the runner takes the last `--base` it is given.
- **`origin/main`, not `main`.** A command's `base` may name only a remote-tracking branch or a tag. athanor never fetches, so a stale `origin/main` gives a bigger changed set: more tests, never fewer.
- **athanor 0.2.0 or later.** An older copy refuses the `changed` command's object form, so it stops reading `athanor.json` for every command. From 0.2.0 on, the version tells builds apart, so the rule names the version, not a commit.
- **The hook's refusal names the route.** A host `changed` run is still refused, with no fallback; the refusal names `athanor run changed`. When athanor can't run, CI runs the suite ([ADR 0245](0245-with-docker-down-no-whole-suite-runs-on-the-machine.md)).
- **Still never Test evidence.** The run tests the working tree, as every athanor run does; Test evidence stays CI's three jobs.

## Checked

- A guard test holds the refusal's text and the command's shape: `base` a remote-tracking branch or a tag, the same ref as the runner's `--base`, and `args` on. A mismatch would fail only on first use, with the runner's "does not resolve to a commit".

## How this was decided

- **2027-01-01.** PACT-516: `fast` on the host no longer stands in when athanor can't run.
