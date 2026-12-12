# 2026-12-11 — Plain `gh` 401 and GitHub App routes in rendered rules (PACT-271)

- Removed the `<!-- pact:unless settings-env -->` wrapper around `tool-gh-app` in `pact/rules.md` so Claude Code (`CLAUDE.md`) receives the `Use your pinned GitHub App` rule alongside Codex and Antigravity (`AGENTS.md`) whenever `agent-identity` is on; unknown/custom harnesses without a known provider still strip the line in `gate/harness-render.mjs`.
- Updated the `tool-gh-app` template in `gate/render-core.mjs` and its per-harness variants in `gate/harness-render.mjs` to state up front that plain `gh` failing with 401 is expected while an agent app is pinned (take the app route without asking), and to name all three routes: `gh-app.mjs gh` for GitHub reads and PR work, the app's credential helper for git (pre-wired in `settings.json` for Claude Code, `GIT_CONFIG_GLOBAL` for Codex, literal-path `gh-app.mjs git` for Antigravity), and `poster.mjs` (when on) for posts.
- Updated `docs/rule-reasons.md`, `docs/agent-identity.md`, `builder/default-config/`, `builder/scriptorium.html`, and the render/install tests (`gate/tests/harness-render.test.mjs`, `gate/tests/render-config.test.mjs`, `gate/tests/guard-install.test.mjs`).

## Record

- Linear item: `PACT-271` (spec document `d8386395-080c-4a58-bcdc-ec77bb811d65`, status and lens-report comments `baac3f98-deab-466a-83cc-3f958f364cda` and `38e9343e-aa19-4869-b4fa-91e59860e580`).
- Pull request: `#856`.
