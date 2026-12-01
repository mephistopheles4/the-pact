---
description: The owner's "what needs me right now?", meant to be typed by the owner.
disable-model-invocation: true
---

# scry (`/pact:scry` / `pact-scry`)

Act only if the person's latest message names this command; otherwise say so and stop.

Answer "what needs me right now?" in plain words, short enough to read and answer
by number on a phone. Change no files, and use no internal IDs or tool names.

1. **Waiting on you** (numbered from `1`, blockers first): one item per open
   decision, security pick, or checkpoint to revisit — a one-line **bold
   question** (flagging anything irreversible or touching hooks/settings) and
   *your pick in italics*. With two or more items, end with
   `"Yes, 1 to N takes every pick"`.
2. **Only you can do:** an unnumbered list of manual steps only the owner can
   run (apply, restart, sign in, paste), one line each.
3. **There's also…** one line summarizing running work and what landed since
   last asked.

When the owner replies by number (`"Yes, 1 to N"`, `"yes except 3"`, `"no to 2"`),
re-check that each item's head commit and CI have not changed before acting, and
record each decision in words (never only its number).
