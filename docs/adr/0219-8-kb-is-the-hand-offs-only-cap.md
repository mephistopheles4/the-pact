# 8 KB is the hand-off's only cap

What the hand-off holds is in [ADR 0193](0193-the-hand-off-keeps-the-owners-standing-yeses-first.md), [ADR 0195](0195-the-hand-off-keeps-the-skills-invoked.md) and [ADR 0196](0196-the-hand-off-holds-only-what-is-live.md).

## Decision

- **One cap.** After compaction, a hand-off file of 8 KB or less comes back whole. The 3 KB cap on the Standing yeses and the 512-byte cap on the agent's skills are gone, with their cut marks.
- **The order decides what a cut takes.** The Standing yeses, the agent's skills and the rest of the file fill the 8 KB in that order. Past 8 KB, the rest is cut first, then the agent's skills, and the yeses last. One mark, `[cut at 8 KB]`, ends the text, and nothing comes after it.
- **Skills are named, not loaded.** When what comes back names any skill, the hook adds a line: those skills are not loaded, load one again before going on with work it serves, and don't repeat steps already done. A list that opens with "None" doesn't count.
- Unchanged: what the sections hold, the full rewrite past 6 KB, the size warning past 8 KB, and that the hook only reads the file.

## Why

The owner asked: "If the whole file is 8 kilobytes, then let's just make that the only cap, no?" The inner caps were the hook's own, set to leave room for the rest of the file. They cut long yeses even when the whole file fit: on 2026-12-21, 6 of 325 local hand-off files had yeses over 3 KB, and all 6 files were within 8 KB. The owner also saw that keeping the skills' names does not put the skills back in context.

## What it costs

Once a file is past 8 KB, long yeses can crowd out the state and the next step. The nudge says the file's size then, and asks for a full rewrite past 6 KB.
