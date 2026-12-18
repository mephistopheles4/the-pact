# 2026-12-18 — The gh environment for Antigravity (`PACT-281`)

Closed the Antigravity gap from `PACT-261` / `PACT-265` and `GRIM-281` finding N5 so plain `gh` in an Antigravity session with a pinned `antigravity` app runs as that app on Windows, macOS, and Linux, including overriding an inherited `PACT_GH_PROVIDER=claude`.

## What changed

- **Gate G1 & G1-5 live probes (`agy` `cli-1.5.31`, Windows):** Confirmed `PreToolUse` `decision: "allow"` + `overwrite` passes through to Antigravity's permission checks across `;`-separated segments (prompting in `accept-edits`, enforcing `deny: [command(cmd)]` after `$env:...;`, and not letting `allow: [command($env:...)]` auto-allow `cmd`), while running without prompting in `auto` mode. `decision: "auto_approve"` skipped the `accept-edits` prompt as positive control.
- **Installer (`gate/install-core.mjs`, `gate/install-run.mjs`, `gate/install.mjs`):** Added `antigravity` to `GH_ENV_PROVIDERS` and `GH_ENV_REWRITE`, extended `GH_REFRESH_RE` / `REFRESH_RE` to include `antigravity`, wrote the shared `.pact/gh-config` and `.pact/gh-shim` files when `antigravity` is pinned, and recorded `ghEnvRewrite: { antigravity: true }` in `rules.json` (never in `ghEnv` or `ghEnvState`).
- **Guard hook (`pact/guard/guard.mjs`, `pact/guard/antigravity.mjs`):** Added `ghEnvRewrite` table validation, a narrowed `gh`/`git`-invocation trigger, locked 4-step evaluation precedence (table `deny` -> `antigravity-chained-tool` -> fail-closed state checks including non-empty `GH_HOST` and `GIT_CONFIG_*`, regular non-symlink `gh-config` + intact `hosts.yml`, regular non-symlink `gh-shim` + files + POSIX execute bit, regular non-symlink `gh-app-antigravity.gitconfig`, valid `antigravity` pin, and shell-safe path -> unified 9-key `overwrite` prepending `GIT_CONFIG_GLOBAL`, `GIT_TERMINAL_PROMPT='0'`, and the 7 `gh` env vars with `PACT_GH_PROVIDER='antigravity'`), and `allow` (or `force_ask` on `tableAsk`, never `auto_approve`) handling in `antigravity.mjs`.
- **Status (`pact/tools/gh-app.mjs`):** Updated `ghEnvLines()` to report `gh environment: installed (hook rewrite)` when `ghEnvRewrite.antigravity` is set.
- **Docs & ADR:** Updated `docs/agent-identity.md`, `docs/threat-model.md`, `docs/adr/0197-the-gh-environment-holds-on-every-cell.md`, `docs/agents/agent-apps.md`, and `docs/agents/issue-tracker.md`.

## Record

- Linear item `PACT-281`: spec rev 4 (`updatedAt`: `2026-12-18T16:08:31.917Z`), Design rounds 1–2 security pair (`adversarial-lens`, `data-lens`) verbatim reports and dispositions, and Test rounds 1–2 QA + security pair reports and CI evidence.
