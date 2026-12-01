# Multi-harness `athanor-guard` across `.agents/hooks.json` and `.claude/settings.json` (`PACT-146`)

`the-pact` now runs its repo-local `athanor-guard` nudge in both Claude Code (`.claude/settings.json`) and Antigravity (`.agents/hooks.json`) from one shared [`.claude/hooks/athanor-guard.mjs`](../../.claude/hooks/athanor-guard.mjs) script. Neither `.claude/` nor `.agents/` is staged or installed by `gate/install-core.mjs`.

- **Shared hook logic (`decide` and `main`):** Extended `.claude/hooks/athanor-guard.mjs` so `decide(input, { athanorPresent, platform })` handles both Claude Code (`tool_name` `Bash`/`PowerShell` -> `{ format: 'claude', reason }`) and Antigravity (`toolCall` `run_command` with platform-aware shell parsing, plus `manage_task` `Action: 'send_input'` and `send_command_input` checked against both shells -> `{ format: 'antigravity', reason }`), while exporting `main()` with silent fail-open behavior and preserving the direct-run `import.meta.url` guard.
- **Antigravity workspace wiring (`.agents/hooks.json`):** Added `.agents/hooks.json` under `athanor-guard.PreToolUse` matching `run_command|manage_task|send_command_input` with an inline cross-shell `node -e` loader that resolves `../.claude/hooks/athanor-guard.mjs` only inside `.agents/` (never reading `.agents/.claude/` or climbing past a clone root named `.agents`) and ends with `||exit 0` so missing `node` or failing `NODE_OPTIONS` does not fail closed across Antigravity. Codex continues to use `.codex/hooks.json` with manual `/hooks` trust and is left out of scope for V1.
- **Lock-down, rules, and tests:** Updated `.gitignore` to ignore `hooks.json` / `hooks.local.json` except `!/.agents/hooks.json`, added `.agents/` to `AGENTS.md` (`Read closely:` and the workspace hook notice), `docs/agents/issue-tracker.md`, `docs/agents/gate-tests.md`, `docs/reference.md`, and `docs/threat-model.md`, and added `gate/tests/athanor-guard.test.mjs` (`fast` tier). Remaining owner checkpoints before merge: bare `node` / valid `NODE_OPTIONS` in `.agents/hooks.json`, `Hardening: 0` unbounded `stdin`, and live Antigravity workspace discovery + global `pact-guard` chaining verification (`C5`).

## Record

- Issue: `PACT-146`
- Spec: [`0016-athanor-guard-multi-harness.md`](../spec/0016-athanor-guard-multi-harness.md)
- Plan: `735a844c`
- Design: round 1 `f997a11a`, status `9a2b72dc`, round 2 (final) `5e40a5f4`, status `9c7a2d09`
