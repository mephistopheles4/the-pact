# 2026-12-31: the note before a compaction asks the summary to keep only live work (`PACT-515`)

A long chat's summary kept finished work. The hand-off file already drops what is done at each rewrite, but the hook's note before a compaction asked nothing like it of the summary, so each summary carried the one before it along. [ADR 0196](../adr/0196-the-hand-off-holds-only-what-is-live.md) holds the decision.

- **The note** (`pact/hooks/compact-handoff.mts`, on `PreCompact`) now also asks the summary to drop what is done or superseded, with the limits that were only for that work. The owner's latest words, what is still open, each limit that holds beyond a single ticket and any limit that may still hold stay.
- **Claude Code only.** Codex reads `systemMessage` from a `PreCompact` hook, which it shows as a warning, and has no field that reaches the summary (`codex-rs/hooks/src/events/compact.rs` in `openai/codex`). Antigravity's [hooks page](https://antigravity.google/docs/hooks) lists no compaction event. Both were read on 2026-12-31.
- **Unchanged:** when the note comes, the nudge, what comes back after compaction, and every hook entry, setting and cap.
- **What is checked:** that the note is sent, word for word. No test or eval shows that a summary follows it.

## Record

- Issue: `PACT-515`. The spec and the Test round are on it.
