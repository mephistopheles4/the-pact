# Codex's hook reads its state

PACT-260's follow-up: C10, the Codex measurement, and PACT-254 S5.2's branch for a hook that can't see the policy's values.

- C10 ran Codex on Windows with the nine keys as `-c` overrides. Its shells see every value, and `gh` resolves to the shim. Codex starts each shell as `pwsh -Command` with no `-NoProfile`, so a PowerShell profile can override them. The probe's own hook never ran, so whether Codex's hook sees the values stays unmeasured, and `GH_ENV_HOOK_LIVE.codex` stays `false`.
- `gate/install-core.mjs`, `gate/install-run.mjs`: the guard table gets `identity.ghEnvState`, naming each provider whose gh environment the install wrote where its hook can't see it: Codex.
- `pact/guard/guard.mjs`: the table parser accepts `ghEnvState`, with providers set true and none that `ghEnv` names. For such a provider, a call holding `gh` or `git` as a word gets the state checks with Codex's state in place of the hook's environment. `~/.codex/config.toml`'s `[shell_environment_policy.set]` must hold the install's values (`stateConfigLost`), the gh config folder the placeholder alone, and the pinned gitconfig must be a file. The refusal names keys, never a value, and says to run the install's dry run and apply. The identity parser stays on in Codex.
- Tests: C8 for Codex in a written cell. The config check refuses a missing key, a changed value, a missing table and a missing file, and the parser still answers. The table refuses a bad `ghEnvState`. An apply's own `config.toml` reads as intact to the installed guard and is refused once a key goes. C8's Claude Code half is dropped; PACT-186 C19 backs it (the owner's call).
- `docs/agent-identity.md`, `docs/threat-model.md` and ADR 0197 say what holds now.

**Record**

- Linear PACT-260: the C10 verdicts, the owner's answers on PR 843, and this change's plan and review.
