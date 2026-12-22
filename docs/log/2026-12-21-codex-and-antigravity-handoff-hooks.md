# 2026-12-21 — Hand-off hook across Codex and Antigravity (PACT-360)

Extended `pact/hooks/compact-handoff.mjs`, `pact/hooks/run.mjs`, and the
installer (`gate/install-core.mjs`, `gate/install-run.mjs`) so Codex and
Antigravity carry a main session through compaction as Claude Code does.

## Pre-build probes

- **Antigravity (`agy 1.6.1`, Windows 11):**
  - `P5` (manual `/compact` and automatic compaction `f739d01a`): both write
    `{"source":"SYSTEM","type":"CHECKPOINT","status":"DONE","step_index":...}`
    to `transcript.jsonl`. `SessionStart` does not fire again after `/compact`;
    `PreInvocation` fires on the next turn with the `CHECKPOINT` step on disk.
  - `P6`: main conversations have `conversationId === rootConversationId`;
    subagents have `rootConversationId !== conversationId`.
  - `P7` (Antigravity half): `write_file` wrote outside the workspace in
    `--mode auto` with exit 0 and no prompt.
- **Codex (`codex-cli 0.173.0`, Windows 11, `codex exec`):**
  - `P1` / `P2`: automatic compaction fires `PreCompact` → `PostCompact` →
    `SessionStart` (`source: "compact"`) → `UserPromptSubmit` → `Stop`. Only
    `SessionStart` injects `additionalContext`; `PreCompact` and `PostCompact`
    drop it.
  - `P3`: `payload.info.last_token_usage.input_tokens` includes
    `cached_input_tokens`. The first `token_count` after compaction has
    `input_tokens: 0` and `total_tokens: 20806`, so the reader uses
    `input_tokens > 0 ? input_tokens : total_tokens` and clamps the threshold to
    `min(window, Math.floor(model_context_window * 0.9))` (floor `100000`).
  - `P4`: `Stop` returned cleanly on empty stdout and exit 0.
  - Windows resume paths: `transcript_path` can begin with `\\?\`.
  - `P7` (Codex half): `workspace-write` (`windows.sandbox = "mxc"`) refused
    writes outside the project. Approved Option (a) adds only
    `~/.pact/handoffs` (never `~/.pact`) to
    `[sandbox_workspace_write].writable_roots` in `~/.codex/config.toml`.

## What changed

- `pact/hooks/compact-handoff.mjs`: detects Antigravity (`hookEventName`),
  Codex (`turn_id` alone, never `trigger`), and Claude Code (including
  `turn_id`-absent Codex `SessionStart`). Reads Codex `token_count` and
  Antigravity `PLANNER_RESPONSE` token counts, ignores
  `CLAUDE_CODE_AUTO_COMPACT_WINDOW` outside Claude Code, and restores
  Antigravity hand-offs once per `SYSTEM` `CHECKPOINT` `step_index` via
  `<sid>.restored` and `injectSteps`.
- `pact/hooks/run.mjs`: merges multiple Antigravity `injectSteps` outputs into
  one object with hand-off text first.
- `gate/install-core.mjs` and `gate/install-run.mjs`: enables `window` for any
  taken harness with hooks, adds `session.*` entries ahead of legacy drop-only
  `usage.*` entries in `HOOK_SHAPES`, replaces `usageHookCommand` with
  `hooksFileCommand`, adds `codexHandoffsPlan` for `~/.pact/handoffs` in
  `[sandbox_workspace_write].writable_roots` (preserving user entries and
  refusing unsupported TOML shapes with `NEXT:`), generalizes dry-run/drift/trust
  and `HOOK_NODE_NOTE` labels, and places changed hook scripts before
  `hooksEarly`.
- `docs/install.md`: documents Codex and Antigravity hand-off hooks, the
  `~/.pact/handoffs` writable root, and rollback steps.
