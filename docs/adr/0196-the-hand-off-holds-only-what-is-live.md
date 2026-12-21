# The hand-off holds only what is live

Amended by [ADR 0219](0219-8-kb-is-the-hand-offs-only-cap.md): 8 KB is the only cap.

Amends [ADR 0193](0193-the-hand-off-keeps-the-owners-standing-yeses-first.md) and [ADR 0195](0195-the-hand-off-keeps-the-skills-invoked.md).

## Decision

- **Live work only.** The nudge says the hand-off holds only what is live: it is the current state, not a log. At each rewrite, a standing yes, a skill, a state line, a pull request, a session or a question leaves the file when its work is done (merged, closed or finished) or the owner's newer words superseded it. What leaves goes to the archive beside the file, or is dropped.
- **The leave rule widens from "merged" to "done".** A yes or an owner's skill also leaves when the owner withdraws it. Each live yes is still copied word for word.
- **A rewrite in full is a rebuild.** Past 6 KB the file is rewritten in full from what is live; cutting lines to fit is not a rewrite.
- Unchanged: the two skills sections, the 3 KB, 512-byte and 8 KB caps, what comes back after compaction, and no secrets in the file.

## Why

The owner saw a lead keep yeses and state for finished work in its hand-off, and trim lines when the file ran over size instead of rewriting it. Work that closed or finished without a merge never met the old leave rule, so it stayed. The owner asked for the hand-off "to not keep what's already done and superseded".

## What it costs

A session now judges "done" for itself, so a yes can leave early if a session misreads its work as finished. The archive keeps what left, so the owner can find it again.
