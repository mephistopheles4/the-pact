---
description: The owner's "strip AI slop from this diff or draft", meant to be typed by the owner.
argument-hint: "[file-or-diff]"
disable-model-invocation: true
---

# banish (`/pact:banish` / `pact-banish`)

Act only if the person's latest message names this command; otherwise say so and stop.

Act only on the current uncommitted diff, or on the files or diff explicitly
named in the owner's message. Remove AI slop — redundant comments, unnecessary defensive
checks on internal calls, over-abstraction, and AI prose tells — while keeping
all auth, crypto, input-validation, path/symlink, fail-closed, and boundary
checks intact unless backed by a failing test or explicit owner sign-off (flag
those rather than deleting them). Preserve intended behavior, keep existing
tests green (restore or report cleanly if any test fails), and state explicitly
if no tests cover the touched files.
