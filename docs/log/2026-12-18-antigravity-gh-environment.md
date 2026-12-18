# 2026-12-18 — The gh environment for Antigravity (`PACT-281`)

Closed the Antigravity gap from `PACT-261` / `PACT-265` and `GRIM-281` finding N5 so plain `gh` in an Antigravity session with a pinned `antigravity` app runs as that app on Windows, macOS, and Linux, including overriding an inherited `PACT_GH_PROVIDER=claude`.

## What changed

- **Gate G1 & G1-5 live probes (`agy` `cli-1.5.31`, Windows):** Confirmed `PreToolUse` `decision: "allow"` + `overwrite` passes through to Antigravity's permission checks across `;`-separated segments (prompting in `accept-edits`, enforcing `deny: [command(cmd)]` after `$env:...;`, and not letting `allow: [command($env:...)]` auto-allow `cmd`), while running without prompting in `auto` mode. `decision: "auto_approve"` skipped the `accept-edits` prompt as positive control.
- **Installer (`gate/install-core.mjs`, `gate/install-run.mjs`, `gate/install.mjs`):** Added `antigravity` to `GH_ENV_PROVIDERS` and `GH_ENV_REWRITE`, extended `GH_REFRESH_RE` / `REFRESH_RE` to include `antigravity`, wrote the shared `.pact/gh-config` and `.pact/gh-shim` files when `antigravity` is pinned, and recorded `ghEnvRewrite: { antigravity: true }` in `rules.json` (never in `ghEnv` or `ghEnvState`).
- **Guard hook (`pact/guard/guard.mjs`, `pact/guard/antigravity.mjs`):** Added `ghEnvRewrite` table validation, a narrowed `gh`-invocation trigger, locked 5-step evaluation precedence (table `deny` -> `identity-git` -> `antigravity-chained-tool` -> fail-closed state checks including non-empty `GH_HOST`, intact `hosts.yml`, shim files + POSIX execute bit, valid `antigravity` pin, and shell-safe path -> `overwrite` prepending the 7 gh env vars with `PACT_GH_PROVIDER='antigravity'`), and `allow` (or `force_ask` on `tableAsk`, never `auto_approve`) handling in `antigravity.mjs`.
- **Status (`pact/tools/gh-app.mjs`):** Updated `ghEnvLines()` to report `gh environment: installed (hook rewrite)` when `ghEnvRewrite.antigravity` is set.
- **Docs & ADR:** Updated `docs/agent-identity.md`, `docs/threat-model.md`, `docs/adr/0197-the-gh-environment-holds-on-every-cell.md`, `docs/agents/agent-apps.md`, and `docs/agents/issue-tracker.md`.

## Record

- Linear item `PACT-281`: spec rev 3 (`updatedAt`: `2026-12-18T15:00:53.301Z`), Design round 1 security pair (`adversarial-lens`, `data-lens`) verbatim reports and dispositions, and Test round 1 QA + security pair reports and CI evidence.
