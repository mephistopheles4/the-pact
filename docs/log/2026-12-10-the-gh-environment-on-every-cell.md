# The gh environment on every cell

PACT-260, the fourth ticket of PACT-254. The install wrote the gh environment only for Claude Code on Windows, the one cell measured, so on macOS, on Linux and in Codex a plain `gh` write still ran under the owner's own login. The spec's S5 and S7 put it on every cell where a pinned app can carry it.

- `gate/install-core.mjs`: the per-OS gate (`GH_ENV_MEASURED`, `ghEnvGate`) is gone. `ghEnvProviders` picks each provider that is taken, pinned and not remote: Claude Code on every OS, and Codex where `github.json` pins a codex app. `GH_ENV_HOOK_LIVE` says which of them `ghEnv` records, the harnesses whose hook sees the session's live environment: Claude Code now, Codex once PACT-254 C10 measures it. A new editor, `codexEnvPlan`, writes the nine keys into `[shell_environment_policy.set]` in `~/.codex/config.toml`, touches no other byte, and refuses with a `NEXT:` line when the owner set one of the keys, an `include_only` would drop one, the table or the whole policy is dotted or inline, a value can't be written safely, or the file can't be followed. The refresh line names each provider (`REFRESH: claude,codex`).
- `gate/install-run.mjs`, `gate/install-io.mjs`, `gate/install.mjs`: the plan, the dry run's Codex block (naming, never printing, the values that hold the owner's home or `PATH`), the write and its record, the shim `gh` at 0755 off Windows, and one refresh per provider, the dry run and the refusal naming which. Off Windows, Claude Code's guard hook names the install's Node by full path where the gh environment is written, since its `PATH` is a snapshot and a Node that left it would stop the hook (adversarial lens, A1).
- `pact/tools/gh-app.mjs`: `status` prints `gh environment: installed` when `ghEnv` names the provider or the install's record holds its `PATH` entry.
- Tests: units for the provider pick and the TOML editor; the Codex config written, turned off, refused on a clash and left alone with no codex app; Claude Code's environment on macOS and Linux, where the tests record what a login shell finds (Debian's `/etc/profile` rebuilds `PATH`) and that a profile's token wins; `status` for Codex (C7); the state checks for a table that records Codex as holding (C8). As shipped, Codex isn't recorded until C10, so its state checks don't run and the parser stands in front there.
- `docs/agent-identity.md`, `docs/install.md`, `docs/threat-model.md`, ADR 0192 and the new ADR 0197 say what holds now, with the login-profile residual.
- The spec's `filters` key isn't a Codex key; the editor handles `include_only` only. The launcher gap (a launcher that rebuilds the environment) stays open; the owner accepted it as a note.

**Record**

- Linear PACT-254: the spec (rev 3, attached) and its review rounds.
- Linear PACT-260: the build plan and the Test round comment with each lens report. C10, the Codex measurement, follows in its own change.
