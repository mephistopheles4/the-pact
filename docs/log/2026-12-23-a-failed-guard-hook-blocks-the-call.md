# A failed guard hook blocks the call

PACT-356. The guard's hook entry in Claude Code and Codex now sets `"onFailure": "block"`. What that changes depends on the OS:

- **Windows.** The launcher already blocked the call when the guard's script was missing, when it crashed and when `node` was not on the `PATH`. New: a missing launcher file and a hook that runs past its 15 seconds block too.
- **macOS and Linux.** There is no launcher. The script the hook starts missing, a hard crash, `node` not on the `PATH` and the timeout all let the call through before, and block now.
- **Every OS.** An error the guard catches itself was blocked before, and so were its inner files missing or damaged.

- **What it costs.** In those cases every shell call in both now stops, and the session can't repair it. `docs/install.md` has the way out, "When the guard blocks every call".
- **Codex needs its trust again.** The entry changed, so Codex skips the guard until the owner trusts `pact-guard` in `/hooks`.
- **Tried, with a hook whose script is missing:**
  - Claude Code 2.1.354 blocked the call with the field and ran it without.
  - Claude Code 2.1.290, older than the field, ignored it, and still ran a working hook that sets it.
  - Codex 0.173.0, in a throwaway `CODEX_HOME` with a stand-in model and trust bypassed, blocked the call with the field and went on without it.
- **Read or run outside the apps:** what Windows already blocked was run on copies of the guard, through its launcher and with plain `node`. Nothing was run on a real macOS or Linux machine.
- **Not tried:** a hook that times out or crashes in either app, and the repair by installing again.
- **Rolling back.** 1.2.0's installer doesn't recognise the new Claude Code entry, so `docs/install.md` gives the order: turn the guard off at the newer version first.
- **Antigravity has no such field.** What is open there is PACT-416.

## Record

- PACT-356: the check against main and the Test record.
- PACT-416: Antigravity's hook when it fails.
