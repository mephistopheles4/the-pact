# The gh environment holds on every cell

Supersedes [ADR 0192](0192-a-sessions-identity-comes-from-its-environment.md) in part: the gh environment is no longer installed only where it was measured (Claude Code on Windows) and retired per measured harness and OS. It is installed in Claude Code on every OS, and in Codex on every OS where a codex app is pinned. Where the identity parser runs is decided per harness by whether that harness's hook sees the environment. Framed by [ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md). Spec: PACT-254 rev 3, S5 and S7, built under PACT-260.

Amended by `PACT-261` (2026-12-10, the PACT-254 spec's addendum A1): Antigravity gets no gh environment on any OS, and its identity parser stays on. Antigravity has no setting that sets a command's environment. A PreToolUse hook can rewrite `CommandLine` only with a decision. With `ask`, the permission check judges the rewritten command, but every rewritten call goes to the owner, auto mode included. With `allow`, it is untested whether the permission rules still apply: agy 1.5.28's built-in hook docs say `allow` allows the call outright, while Antigravity's web docs say it passes to the next hook and the default policy, and name a separate `auto_approve`. A profile line keyed on `ANTIGRAVITY_AGENT` would mean the install writing the owner's shell profiles, and a sandboxed command can't read the PowerShell profile. `ghEnv` never records `antigravity`. PACT-265 tracks the gap until Antigravity offers a way to set a command's environment.

## Decision

- **Claude Code, every OS.** With `agent-identity` on and a claude app pinned, the install writes the gh environment into `settings.json` `env` on Windows, macOS and Linux alike: the shim first on `PATH`, the placeholder `GH_CONFIG_DIR`, the four token keys empty, `PACT_GH_PROVIDER`, `GIT_CONFIG_GLOBAL` and `GIT_TERMINAL_PROMPT=0`. On macOS and Linux the shim `gh` is written mode 0755. The per-OS gate (`GH_ENV_MEASURED`) is gone.
- **Codex, every OS, where a codex app is pinned.** The install writes the same nine keys, for the codex provider, into `[shell_environment_policy.set]` in `~/.codex/config.toml`. It edits only that table and only those keys, records each with its value, removes on the way off only what it recorded and still finds unchanged, and refuses with a `NEXT:` line where the owner's own settings would clash: one of the keys already set, an `include_only` that would drop one, the table set as dotted keys or inline, a value it can't write safely, a file it can't follow. With no codex app pinned it writes nothing there, since a Codex session has no app of its own to act as.
- **The parser follows the hook, not the install.** `rules.json`'s `ghEnv` records a harness only where its hook compares the session's live environment (`GH_ENV_HOOK_LIVE`): Claude Code. Codex's hook is recorded only once a measurement shows it sees the policy's values (PACT-254 C10); until then the identity parser runs in Codex beside the environment. Antigravity has neither.
- **The refresh names its providers.** The install's line is `REFRESH: <provider>[,<provider>]`, and the bootstrap runs `gh-app.mjs refresh` once for each.
- **`status` reports `gh environment: installed`** for a provider when `ghEnv` names it or the install's record holds that provider's `PATH` entry.

## Why

The measurement ADR 0192 waited for was of one cell at a time, and every cell left out kept the old setup, where a plain `gh` write runs as the owner. The environment is the same mechanism on every OS; what differs is how a login shell's profile treats it, and that is a residual to record (the profile runs last and wins), not a reason to leave the cell on the owner's login. Keeping the parser wherever the hook can't see the environment means installing it on a cell never turns a check off.

## What it costs

- A login shell's profile can undo it: macOS's `path_helper` and Debian's `/etc/profile` rebuild `PATH`, and a profile that exports a token key or `GH_CONFIG_DIR` overrides the install's. In CI, Ubuntu's `bash -l` finds the shim and the test holds it there; macOS's `zsh -l` finds another `gh` first, where the placeholder login is what holds, and the test records it.
- Codex's `PATH` is a snapshot taken at apply, as Claude Code's is, so a later `PATH` change reaches Codex sessions only after the next apply.
- The install now edits a file the owner also edits, `~/.codex/config.toml`, and refuses rather than merge where the two meet.
- Until C10 is measured, Codex runs both the environment and the parser: two setups to keep true there.
- The launcher gap (a launcher that rebuilds the environment, or a program that starts `gh` with its own) stays open; the owner accepted it as a note.

## Amended 2026-12-10: C10 measured Codex's shells, not its hook

C10 ran on Windows. Codex's shells see the nine values, and `gh` resolves to the shim; Codex starts each shell as `pwsh -Command` with no `-NoProfile`, so a PowerShell profile runs after the values and can override them. The probe's hook never ran, so whether Codex's hook sees the values is unmeasured, and Codex stays out of `ghEnv`. The table names it in `ghEnvState` instead, and its hook reads Codex's state, not its own environment: `~/.codex/config.toml`'s policy table, the gh config folder and the pinned gitconfig (PACT-254 S5.2's branch for a hook that can't see the values).

Codex's own source shows its shells are login shells unless the root `allow_login_shell` is `false`, and that PowerShell gets `-NoProfile` only then. So the install writes `allow_login_shell = false` and refuses another value, and the hook checks it too: no login profile runs after the values. Codex's shells then load no login profile of the owner's; that cost is a checkpoint for the owner's review of this change. The source also shows that `shell_environment_policy.filters` is a Codex key whose `"include"` entries act as an `include_only`, applied after `set`, so the install and the hook treat them as one.
