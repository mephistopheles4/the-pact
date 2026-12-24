# Usage figures come from the harness, and only inform

PACT-152. This gathers the reasons and the rejected options of [spec 0030](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0030-usage-pause-hooks.md), which the repo no longer holds (PACT-269). How it works today is in [The usage hook](../install.md#the-usage-hook).

## Decision

- **The figures come from the harness:** a status line's input in Claude Code and Antigravity, the session's own transcript in Codex. When Claude Code's or Antigravity's are old, the hook also runs the app's own usage command ([ADR 0233](0233-the-pact-runs-the-apps-own-usage-command.md)).
- **It tells, and never stops a turn.** Cutting work over usage is the owner's call.
- **It wraps the owner's status line and doesn't replace it.** The original sits inside the wrapped command, so no side file can drift.
- **It has its own switch,** apart from the auto-compact window.

## What was weighed

- **Codex's App Server call for its limits, and a harness's undocumented caches.** Not taken: figures come only from what each harness itself hands a hook or a status line, or from the app's own usage command.
- **A network call by the pact itself.** Not taken; no reason was recorded.

## How this was decided

- **2026-12-23.** PACT-364: the hook may also run the app's own usage command, where before it used only what the harness handed it. The reasons are in ADR 0233.
