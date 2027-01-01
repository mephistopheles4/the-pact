# A hook holds local gate runs to athanor

The pact's own athanor hook ([athanor.md](../athanor.md#the-reminder)) refuses a host run of the gate's tests on a machine where the pact's athanor tool is installed, and says how to run them through athanor instead. This repo tracks no hook of its own. It enforces [ADR 0099](0099-local-gate-runs-go-through-athanor-by-default.md).

- **What it refuses:** the commands in `athanor.json`, which are `gates/tests/run.mjs` at `fast`, `full` or `changed`, with any flags after them, `--list` included; and a `node --test` that names files of the repo, or names nothing. It holds other test runners the same way ([ADR 0245](0245-with-docker-down-no-whole-suite-runs-on-the-machine.md)).
- **The way through, only with Docker down:** ` # host-fallback: <why>` at the end of the command, or `--host-fallback=<reason>`, frees one test file ([ADR 0245](0245-with-docker-down-no-whole-suite-runs-on-the-machine.md)). On `fast` and `full` the runner checks and prints the flag's reason. `changed` has no fallback, since `athanor run changed` runs it; the runner refuses the flag there, and the hook doesn't check the comment.

## Why

- **The written rule was skipped.** On 2026-10-24 two sessions ran on the host without a reason, and nothing showed it.
- **The owner wants it enforced** (relayed, 2026-10-24), as grimoire's issue 377 did for its own check.
- **One hook for every repo.** The pact installs it in Claude Code, Codex and Antigravity, so a copy here would say the same thing twice.

## How

- **A reminder, not a control.** It fails open on any error, and is silent wherever the tool isn't installed, cloud sessions and CI included. Its refusal is fixed text that says the way out.
- **The settings say what is held.** The hook reads `athanor.json`, so a broken setting there would silence it. A test runs the hook on this repo's real file.
- **The runner's reason is plain words.** It can reach a posted record, so the runner takes at most 80 letters, digits, spaces and basic punctuation, no word over 24, and refuses anything else without echoing it.
- **A hook tracked here would be code that runs on load.** A checkout, pull, merge or rebase that brings one takes effect on the next shell call, before the permission check. So the checkout rule names `.claude/`, `.agents/` and `.codex/`, and a session reads every change to them closely.

## Limits

- It matches a command as `athanor.json` writes it, so another spelling of the path, or a flag before the tier, goes ahead. So does a run inside a script or `bash -c`.
- It doesn't read text typed into a running program.
- A `node --test` that names nothing passes after a `cd` in the same command, and runs without the runner's cap ([ADR 0029](0029-the-gate-suite-runs-capped-on-the-current-node-lts.md)).
- It adds a Node start, about a tenth of a second on the Windows host, to every shell call.

## How this was decided

- **2026-10-24.** #383, with the limits on the reason and the close read coming from the security pair's read at Test.
- **PACT-146** wired Antigravity to the same script.
- **2026-12-23.** PACT-403: the page adds `changed` and `node --test` to what is refused. It drops the host `full` run before an install, which [ADR 0141](0141-an-install-relies-on-ci-not-a-host-full-run.md) ended, and a push's wait for the security pair.
- **2026-12-27.** PACT-497: this repo's copy is deleted, since the pact now installs a hook for every repo with athanor settings, Codex included. Three things go with it: the check on text typed into a running program in Antigravity, any reminder on a machine without the athanor tool, and the match on other spellings of a run, such as a flag before the tier. `changed --list` on the host is now refused.
- **2027-01-01.** PACT-516: Docker being down no longer lets a run through.
- **2027-01-01.** PACT-524: with Docker answering, no reason frees a run.
