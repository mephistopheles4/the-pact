# Prefix-matchable GitHub identity commands in Antigravity

**2026-12-06.** `PACT-215` (spec [0032](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0032-antigravity-identity-invocation.md)) fixes repeated permission prompts for GitHub identity commands in Antigravity sessions on Windows (PowerShell) without widening Antigravity's allow rules beyond the identity tools.

## What was built

- **`gh-app.mjs git` mode (`pact/tools/gh-app.mjs`):** runs `PATH`-resolved `git` (via `realpath`, never from `cwd`) with `GIT_CONFIG_GLOBAL` pinned to the provider's regular non-symlink gitconfig and `GIT_TERMINAL_PROMPT=0`, starting from `cleanEnv(io.env)` and stripping Git override, trace, execution, `SSH_ASKPASS`, `NODE_OPTIONS`, and fallback variables. Enforces defense-in-depth refusals (`git/override`) on `--config-env`, `--exec-path`, unknown leading options, `--` before the subcommand, guarded `-c` keys (identity, remote/branch/alias, and execution hooks), `credential`/`credential-*` subcommands, and non-read-only `git config` calls.
- **Guard unwrapping and Antigravity literal paths (`pact/guard/guard.mjs`):** unwraps `node ... gh-app.mjs git ... -- <gitArgs>` unconditionally in Loop 1 so cleaner table rules and `gitConfigRows` can never be bypassed; fails closed in `identityAnswer()` on Node flags before `<script>`, planted script paths, mismatched providers, tainted `HOME`/`USERPROFILE`/cleared environments, config overrides, `credential`/`credential-*`, and non-read-only `git config` calls. Clean `gh-app.mjs git` calls pass with `null` (no `force_ask`, no rewrite). Antigravity's fallback `overwrite_ask` rewrite and deny messages use literal tool paths (strict safe-character allow-list, single-quoted when spaces/parens/Unicode appear, falling back to `deny` / `"$HOME/..."` otherwise).
- **Rendered Antigravity guidance (`gate/harness-render.mjs`, `gate/install-run.mjs`):** `renderHarnesses` accepts optional `home` and `platform`, rendering Antigravity's `Use your pinned GitHub App` rule with literal tool paths for `gh-app.mjs git`, `poster.mjs`, and `gh-app.mjs gh` and emitting a dry-run warning (without printing the path) when a literal home path is embedded.
- **Docs and threat model:** updated `docs/agent-identity.md`, `docs/threat-model.md`, `AGENTS.md`, `docs/agents/agent-apps.md`, `pact/review.md`, `docs/rule-reasons.md`, `docs/spec/README.md`, and rebuilt `builder/scriptorium.html`.

## Record

On `PACT-215`, by comment id:

- Plan & Design checkpoints: `c7d331fc`
- Design round 1: `b12c26b1`
- Design round 2 (final): `e22fea88`
- Test round 1: `a8cd4584`
