# The hand-off keeps the skills invoked

Amends [ADR 0193](0193-the-hand-off-keeps-the-owners-standing-yeses-first.md).

## Decision

- **A fixed second section.** A hand-off file's second section is `## Skills`, in two lists in this order: `### Invoked by the owner`, each skill the owner typed or asked for, then `### Invoked by the agent`, each skill the session invoked on its own, each entry with when and what it was for. The nudge says a rewrite keeps both lists and adds new entries, and that an entry leaves only when the work it served has merged.
- **The hook puts it back second.** At SessionStart after compaction, the hook finds the section wherever it sits and puts it back right after the Standing yeses, or first when there are none, within 1.5 KB. The rest of the file fills what is left of the 8 KB. A line ahead of the notes says what the section holds. PreCompact tells the summary to leave the Skills to the file. The hook still only reads the file.
- **The owner's skills first.** A skill the owner invoked is the owner's call about how the work runs; one the agent invoked is the session's own pick. The order keeps that line visible, as the owner asked.

## Why

The owner asked by voice, through the lead, for an official skills section in the hand-off, kept through compaction. A skill's instructions sit in context once loaded, and compaction can drop both the instructions and the fact that the skill was in use, so a session can stop following a skill the owner typed. Naming the skills in a section the hook lifts lets the session see, after compaction, which skills were in play and whose call each was, and load one again where it still fits.

## What it costs

- Up to 1.5 KB more of the 8 KB goes to lifted sections, 4.5 KB at most with the Standing yeses full, leaving less room for state.
- The section is the session's own text, like the Standing yeses: a session steered by text in scope could list a skill as the owner's that the owner never invoked. Each entry names when it was invoked, so it can be checked. This sits within "Text steers a session" in the threat model.
