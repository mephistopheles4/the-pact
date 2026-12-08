# Antigravity `hooks.json`: write `pact-usage` `PreInvocation` as a flat handler

Antigravity's `hooks.json` schema uses grouped entries (`[{ "matcher": "...", "hooks": [...] }]`) for `PreToolUse` and `PostToolUse`, and flat handler entries (`[{ "type": "command", "command": "...", "timeout": 15 }]`, without a `hooks` wrapper) for `PreInvocation`, `PostInvocation`, `SessionStart`, and `Stop`. Wrapping `pact-usage.PreInvocation` in `{ "hooks": [...] }` caused Antigravity to reject `~/.gemini/config/hooks.json`, silently dropping every global hook in that file (including `pact-guard`).

## What changed

- Marked `usage.antigravity.PreInvocation` with `flat: true` in `HOOK_SHAPES` (`gate/install-core.mjs`) and updated `hookGroup()` to emit a flat handler object when `flat` is set.
- Updated `guardMerge()` and `guardDrift()` to handle flat hook entries cleanly: pre-migration installs with a legacy wrapped record report zero drift and migrate in place to the flat handler (preserving sibling hooks), while newly recorded flat entries detect drift and remove cleanly.
- Updated `gate/tests/usage-install.test.mjs` and added unit, migration, drift, look-alike, removal, and bad-case coverage in `gate/tests/guard.test.mjs`.

## Record

- Issue: `PACT-247` (Linear, team `PACT`, project `the-pact`) — Quick-tier plan, Test round 1, and status comments.
