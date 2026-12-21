# 2026-12-21: 8 KB is the hand-off's only cap (`PACT-359`)

A lead session's Standing yeses had grown to 5.7 KB, and five came back from compaction missing or cut, though the whole file was within 8 KB. The owner asked for 8 KB to be the only cap (ADR 0219).

- **The hook** (`pact/hooks/compact-handoff.mjs`) drops the 3 KB and 512-byte caps. The Standing yeses, the agent's skills and the rest fill 8 KB in that order, with one mark at the end when anything was cut.
- **Skills.** When the skills that come back list any, a line says they are not loaded and to load one again before going on with work it serves.
- **The nudge** says a cut at 8 KB reaches the owner's skills last.
- **Unchanged:** the 8 KB, the full rewrite past 6 KB, the size warning, the PreCompact text and what the sections hold.
- **Docs.** `docs/install.md` ("What the hook does").

## Record

- Issue: `PACT-359`. The spec and the Test round are on it.
