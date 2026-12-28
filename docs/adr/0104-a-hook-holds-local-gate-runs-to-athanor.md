# A hook holds local gate runs to athanor

**Replaced on 2026-12-27 by the pact's own athanor hook** ([athanor.md](../athanor.md#the-reminder)). What follows is how this repo's copy worked.

A PreToolUse hook refuses a host run of the gate's tests while `athanor --version` works, and says how to run them through athanor instead. It enforces [ADR 0099](0099-local-gate-runs-go-through-athanor-by-default.md).

- **What it refuses:** `gates/tests/run.mjs` at `fast`, `full` or `changed`, and a `node --test` that names files under `gates/tests`.
- **The way through:** `--host-fallback=<reason>` on the same command, for when athanor can't run. On `fast` and `full` the runner checks and prints the reason; on `node --test` the hook only looks for one. `changed` has no fallback, since `athanor run changed` runs it.
- **What passes:** `--list`, which runs nothing.

## Why

- **The written rule was skipped.** On 2026-10-24 two sessions ran on the host without a reason, and nothing showed it.
- **The owner wants it enforced** (relayed, 2026-10-24), as grimoire's issue 377 did for its own check.

## How

- **A nudge, not a control.** It fails open on any error, gives no explicit allow, and is silent wherever athanor is missing, cloud sessions and CI included. Its refusal is fixed text that says the way out.
- **The fallback is named, not detected.** The probe checks only that `athanor --version` answers, so it can't tell an old copy or a stopped Docker from a working one. The session names its reason instead, quoted so PowerShell keeps it one argument, and says in its report that it used the fallback.
- **The reason is plain words.** It can reach a posted record, so the runner takes at most 80 letters, digits, spaces and basic punctuation, no word over 24, and refuses anything else without echoing it.
- **The hook is code that runs on load.** A checkout, pull, merge or rebase that changes its script or a file that starts it takes effect on the next shell call, before the permission check. So the checkout rule names it, and a session reads every change to `.claude/settings.json`, `.claude/hooks/` or `.agents/` closely.
- **It lives outside `gates/`,** which the install stages, so the hook never installs.
- **One tracked settings file.** `.gitignore` ignores every `settings.json` to keep keys out of the repo; it lets out `/.claude/settings.json` alone, and a gate test holds that file to the `hooks` key.
- **One shared script.** `.claude/settings.json` (Claude Code) and `.agents/hooks.json` (Antigravity) run the same `.claude/hooks/athanor-guard.mjs`. A second copy of the guard per harness was rejected.

## Limits

- A `node --test` that names nothing under `gates/tests` passes, and runs without the runner's cap ([ADR 0029](0029-the-gate-suite-runs-capped-on-the-current-node-lts.md)).
- Codex isn't wired. `.codex/hooks.json` needs a trusted project and a trust step by hand for each hook's hash.
- It adds a Node start, about a tenth of a second on the Windows host, to every shell call in this repo.
- **Accepted:** the command starts a bare `node`, so a valid `NODE_OPTIONS` preload still loads. Standard input has no size cap, so a call of many MB can reach the 15 s timeout.

## How this was decided

- **2026-10-24.** #383, with the limits on the reason and the close read coming from the security pair's read at Test.
- **PACT-146** wired Antigravity to the same script.
- **2026-12-23.** PACT-403: the page adds `changed` and `node --test` to what is refused. It drops the host `full` run before an install, which [ADR 0141](0141-an-install-relies-on-ci-not-a-host-full-run.md) ended, and a push's wait for the security pair.
- **2026-12-27.** PACT-497: this repo's copy is deleted, since the pact now installs a hook for every repo with athanor settings, Codex included. Three things go with it: the check on text typed into a running program in Antigravity, any reminder on a machine without the athanor tool, and the match on other spellings of a run, such as a flag before the tier. `changed --list` on the host is now refused.
