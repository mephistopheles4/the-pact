# The usage hook says when it can't see usage

**2026-12-21.** PACT-364. The pick is the lead's (decision 693); the owner said not to pause the work for usage (694).

- **Cause.** Claude Code runs the status line, the only writer of its usage figures, in terminal and background sessions and not in the desktop app's mode or `-p`. There the usage hook had nothing to compare with the line and stayed silent.
- **Change.** With a line set and no figures under an hour old, the hook tells the session once that the pact can't see usage. It waits a minute from the first tool result that finds none (on Antigravity, a later model call), and starts again when the figures file changes, because a status line first has figures after a reply. Recent figures that lack the window a line is set for count as none and never restart it.
- **Not taken.** A small `claude -p` call that fetches the figures: it spends usage and makes a network call, which [ADR 0211](../adr/0211-usage-figures-come-from-the-harness-and-only-inform.md) rules out.
- **Still open on PACT-364.** The pause itself doesn't work in the desktop app.
