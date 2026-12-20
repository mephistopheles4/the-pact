---
description: Strip AI slop from this diff or draft. The model may start it for the comments-and-prose half; the code half runs only on the owner's own words.
argument-hint: "[file-or-diff]"
---

# banish (`/pact:banish` / `pact-banish`)

Act only on the current uncommitted diff, or on the files or diff explicitly
named in the owner's message. Preserve intended behavior, keep existing tests
green (restore or report cleanly if any test fails), and state explicitly if no
tests cover the touched files.

**Who runs which half.** The prose half runs on every run. The code half runs
only when the owner's own words in this session ask for it: the owner typed
this command, or said so in chat. A run the session starts itself, or one a
lead or another session relays, does the prose half only, changes no code
logic, and ends with a list of the code half's candidates (file, line, why) for
the session to hand on.

1. **Prose half:** comments and human-facing prose in the diff. Remove what
   the reader-lens agent calls tells 8, 9, 11 and 12
   (leftovers, narration, AI staging and filler cadence). Keep what its step 4
   keeps: "why" comments, trace comments, quotes, fixtures and literal terms.
2. **Code half:** unnecessary defensive checks on internal calls, and
   over-abstraction.

In both halves, keep all auth, crypto, input-validation, path/symlink,
fail-closed, and boundary checks intact unless backed by a failing test or
explicit owner sign-off (flag those rather than deleting them).
