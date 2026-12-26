# 2026-12-26: the hand-off reminder asks only when the notes are out of date (`PACT-491`)

Past the line (the window minus 80,000 tokens), the hook asked for a hand-off update on every prompt, even minutes after the session had made one. And Claude Code could compact an idle session below the line, before the hook had ever asked. ADR 0140 holds the decision.

- **The hook** (`pact/hooks/compact-handoff.mts`) asks only while the file is missing, over 8 KB, or unchanged while the context grew by 20,000 tokens, still at most once per turn. The whole text comes once per context, then a short one.
- **Early ask, Claude Code only:** once per context, from 20,000 tokens under the idle-compaction size, unless idle compaction is off.
- **State.** `<session id>.turn` holds one line of JSON in place of one word. A file from an older install reads as a fresh start.
- **Unchanged:** the line, what the whole text says the file holds, the PreCompact text and what comes back after compaction.
- **Docs.** `docs/install.md`, `docs/agents/install.md` and ADR 0140.

## Record

- Issue: `PACT-491`. The spec and the Test round are on it.
