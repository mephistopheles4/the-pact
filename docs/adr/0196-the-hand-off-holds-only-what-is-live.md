# The hand-off holds only what is live

The nudge is the hook's request, near the auto-compact window, that a session update its hand-off file ([ADR 0140](0140-a-session-keeps-its-place-through-auto-compaction.md)).

## Decision

- **Live work only.** The nudge says the hand-off holds only what is live: it is the current state, not a log. At each rewrite, a standing yes, a skill, a state line, a pull request, a session or a question leaves the file when its work is done (merged, closed or finished) or the owner's newer words superseded it. What leaves goes to the archive beside the file, or is dropped.
- **A yes or an owner's skill also leaves when the owner withdraws it.** Each live yes is copied word for word ([ADR 0193](0193-the-hand-off-keeps-the-owners-standing-yeses-first.md)).
- **A rewrite in full is a rebuild.** Past 6 KB the file is rewritten in full from what is live; cutting lines to fit is not a rewrite.
- **No secrets, tokens or personal details in the file.**
- **The compaction summary is asked for the same.** In Claude Code, the hook's note before a compaction asks the summary to keep only what is live: what is done or superseded leaves it, with the limits that were only for that work. The owner's latest words, what is still open and each limit that holds beyond a single ticket stay, and so does a limit that may still hold. Codex passes no text from a `PreCompact` hook to its summary ([source](https://github.com/openai/codex/blob/main/codex-rs/hooks/src/events/compact.rs)), and [Antigravity's hooks](https://antigravity.google/docs/hooks) have no compaction event, so neither gets the note.

What comes back after compaction, and in what order, is in [ADR 0219](0219-8-kb-is-the-hand-offs-only-cap.md).

## Why

The owner saw a lead keep yeses and state for finished work in its hand-off, and trim lines when the file ran over size instead of rewriting it. The rule had been that an entry leaves when its work merges, so work that closed or finished without a merge stayed. The owner asked for the hand-off "to not keep what's already done and superseded".

Each compaction summary is written from the one before it, so finished work that stays in one is carried into the next. A long chat's summary kept finished work, and the limits for it, that way.

## What it costs

A session judges "done" for itself, so a yes can leave early if a session misreads its work as finished. What goes to the archive can be found again; what is dropped can't. The note to the summary is a request to a model: the hook sends it, and nothing checks that the summary follows it.

## How this was decided

- **2026-12-10.** PACT-263 widened the rule from "merged" to "done".
- **2026-12-23.** PACT-408: the page no longer lists the 3 KB and 512-byte caps, which ADR 0219 dropped.
- **2026-12-31.** PACT-515: the compaction summary is asked to keep only live work too ([log](../log/2026-12-31-the-summary-is-asked-to-keep-only-live-work.md)).
