# The hand-off keeps the owner's standing yeses first

Amended by [ADR 0219](0219-8-kb-is-the-hand-offs-only-cap.md): 8 KB is the only cap.

Amends [ADR 0140](0140-a-session-keeps-its-place-through-auto-compaction.md).

## Decision

- **A fixed section.** A hand-off file's first section is `## Standing yeses`: each standing yes and narrowing in the owner's own words, with when and where it was given and what it applies to. The nudge says a rewrite copies it word for word and adds the owner's new ones. An entry leaves it, for the archive, only when the owner withdraws it, the owner's newer words replace it, or the work it names has merged. Past 6 KB the file is rewritten in full.
- **The hook puts it back first.** At SessionStart after compaction, the hook finds the section wherever it sits in the file and puts it back ahead of the rest. The section gets up to 3 KB, and the rest of the file fills what is left of the 8 KB. A line ahead of the notes says that a question to the owner that one of the yeses answers is already answered, and that at Turbo a checkpoint never waits on one. PreCompact tells the summary to leave the yeses to the file instead of restating them. The hook still only reads the file.
- **A section, not a file of its own.** The owner asked for "a section in the handoff". A separate `<session id>.yeses.md` would keep the yeses apart from rewrites altogether, but it would be a second file to keep current and a new kind of local copy. It stays the fallback if the probe shows sessions losing entries.

## Why

The lead kept asking the owner for calls the owner had already made (PACT-207). Those calls were lost when a hand-off was rewritten or ran past the 8 KB that comes back after compaction. On 2026-12-07, 30 of 200 local hand-off files were over 8 KB, and 32 had grown by appended update blocks rather than rewrites, so a section the session is only asked to keep could still fall past the cut. Lifting it in the hook means it comes back whatever the file's size or order. Public practice says the same: summaries drop the user's instructions, and the fix is to put the user's words back as they were written, not to trust the summary.

## What it costs

- The section is the session's own text. A session that text in scope has steered could write a "yes" the owner never gave, and the hook would put it first, under a line saying it answers questions. Each entry names where the owner gave it, so it can be checked. This sits within "Text steers a session" in the threat model. A local actor editing the file was already in the accepted class "A compromised machine or sandbox".
- Up to 3 KB of the 8 KB now goes to the section, leaving less room for state when the section is full.
