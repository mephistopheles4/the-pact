# 2026-12-07: the hand-off keeps the owner's standing yeses first (`PACT-230`)

PACT-207's top finding was that the lead kept asking the owner for calls the owner had already made, because those calls were lost when the hand-off was rewritten or ran past 8 KB. The owner asked for "a section in the handoff" (ADR 0193).

- **The nudge** (`pact/hooks/compact-handoff.mjs`) names the file's first section, `## Standing yeses`. It says a rewrite copies the section word for word and adds new entries, and that an entry leaves only on a withdrawal, newer owner words or a merge. It also says to rewrite the file in full past 6 KB.
- **After compaction** the hook puts the section back first, from wherever it sits in the file, within 3 KB, and the rest of the file fills the remainder of the 8 KB. The line ahead of the notes says a question one of the yeses answers is already answered, and that at Turbo a checkpoint never waits on one. A file with no such section comes back as before.
- **PreCompact** tells the summary to leave the Standing yeses to the file.
- **Docs.** `install.md` ("What the hook does") and the field check in `docs/agents/install.md`.
- **Research.** Before building, we compared this with public practice on hand-offs and compaction memory. The research and the counts behind the shape are on PACT-230.

## Record

- Issue: `PACT-230`. The research, the shape, the lead's go and the probe are comments on it.
