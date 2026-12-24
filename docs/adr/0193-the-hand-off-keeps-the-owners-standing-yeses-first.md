# The hand-off keeps the owner's standing yeses first

A session near the auto-compact window is asked by a hook to update its hand-off file. That request is the nudge. After compaction the same hook puts the file back into context ([ADR 0140](0140-a-session-keeps-its-place-through-auto-compaction.md)).

## Decision

- **A fixed section.** A hand-off file's first section is `## Standing yeses`: each standing yes and narrowing in the owner's own words, with when and where it was given and what it applies to. The nudge says a rewrite copies each live entry word for word and adds the owner's new ones. When an entry leaves is in [ADR 0196](0196-the-hand-off-holds-only-what-is-live.md). The skills the owner invoked sit first in the section ([ADR 0195](0195-the-hand-off-keeps-the-skills-invoked.md)).
- **The hook puts it back first.** After compaction, the hook finds the section wherever it sits in the file and puts it back ahead of the rest, so a cut at 8 KB reaches it last ([ADR 0219](0219-8-kb-is-the-hand-offs-only-cap.md)). A line ahead of the notes says that a question to the owner that one of the yeses answers is already answered. In Claude Code, PreCompact tells the summary to leave the yeses to the file instead of restating them. The hook only reads the file.
- **A section, not a file of its own.** The owner asked for "a section in the handoff". A separate `<session id>.yeses.md` would keep the yeses apart from rewrites altogether, but it would be a second file to keep current and a new kind of local copy. It stays the fallback if sessions are seen losing entries.

## Why

The lead kept asking the owner for calls the owner had already made (PACT-207). Those calls were lost when a hand-off was rewritten or ran past the 8 KB that comes back after compaction. On 2026-12-07, 30 of 200 local hand-off files were over 8 KB, and 32 had grown by appended update blocks rather than rewrites, so a section the session is only asked to keep could still fall past the cut. Lifting it in the hook means it comes back wherever it sits. Public practice says the same: summaries drop the user's instructions, and the fix is to put the user's words back as they were written, not to trust the summary.

## What it costs

- The section is the session's own text. A session that text in scope has steered could write a "yes" the owner never gave, and the hook would put it first, under a line saying it answers questions. Each entry names where the owner gave it, so it can be checked. This sits within "Text steers a session" in the threat model. The threat model leaves changes made on the machine itself out of scope ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
- Long yeses take room from the state when the file is past 8 KB.

## How this was decided

- **2026-12-07.** PACT-230, on [ADR 0140](0140-a-session-keeps-its-place-through-auto-compaction.md)'s hook.
- **2026-12-23.** PACT-408: the page takes in what later pages changed: when an entry leaves (0196) and the end of the section's own 3 KB cap (0219).
