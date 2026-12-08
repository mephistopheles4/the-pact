# 2026-12-07: enable the cleaner in Codex and Antigravity (`PACT-245`)

When `cleaner` was turned on in `~/.pact/config.json`, the installer already deployed `~/.pact/tools/cleaner.mjs` and wrote the 8 cleaner deny rules plus `cleaner-override` into `~/.pact/guard/rules.json`, wired through Codex's and Antigravity's guard hooks (matching Claude Code's sixteen `Bash`/`PowerShell` `settings.json` deny rules and two ask rules), while `harnesses/known.json` withheld the `cleaner` capability from both harnesses. Sessions in Codex and Antigravity were blocked from raw `git worktree remove` and `git branch -d` without ever receiving the cleaner bullet in `AGENTS.md`, and Antigravity's `"$HOME/.pact/tools/cleaner.mjs"` path disabled prefix matching on allow rules.

- **Capabilities (`harnesses/known.json`).** Added `"cleaner"` to `codex` and `antigravity` while keeping `"cleaner"` in `CAPABILITIES` so custom `harnesses.own` entries still opt in or out cleanly and Claude Code's rendered bytes stay unchanged.
- **Antigravity literal path (`gate/harness-render.mjs`).** Rewrote Antigravity's `tool-cleaner` bullet with `literalToolPath(home, 'cleaner.mjs', platform)` (matching Spec 0032 S4.3 for `gh-app.mjs` and `poster.mjs`), falling back to `"$HOME/.pact/tools/cleaner.mjs"` when `home` is null or unsafe and deduplicating the literal-home-path dry-run warning across `gh-app` and `cleaner`.
- **Non-Claude execution (`gate/tests/`).** Pinned capability updates, per-harness rendering and byte caps, literal-path warning deduplication, three-harness install and `cleaner-override` `force_ask` matching, Scriptorium `receives` previews, and end-to-end `cleaner.mjs show` / `remove --yes` with no `~/.claude` folder and no `claude` binary on `PATH` from an external linked worktree.
- **Docs and Scriptorium.** Updated `docs/cleaner.md`, `docs/reference.md`, `docs/install.md`, and `builder/scriptorium.mjs` in present tense, rebuilt `builder/scriptorium.html`, and added `docs/spec/0036-cleaner-in-codex-and-antigravity.md`. Native Antigravity and Codex desktop worktrees outside `<main>/.claude/worktrees/` stay out of V1 because neither harness publishes an on-disk active-session cwd file.

## Record

- Issue: `PACT-245`. The spec draft, Design round 1, Test round 1, CI evidence, and status comments live on it.
