# 2026-12-10: the hand-off holds only what is live (`PACT-263`)

The owner saw a lead keep yeses and state for finished work in its hand-off, and trim lines when it ran over size. The owner asked, through the head-chef lead, for the hand-off rules "to not keep what's already done and superseded" (ADR 0196).

- **The nudge** (`pact/hooks/compact-handoff.mjs`) says the file holds only what is live, the current state and not a log. At each rewrite a yes, a skill, a state line, a pull request, a session or a question leaves for the archive once its work is done (merged, closed or finished) or the owner's newer words superseded it. Past 6 KB the file is rewritten in full from what is live, and cutting lines to fit is not a rewrite.
- **Unchanged:** live yeses copied word for word, the two skills sections, the caps, what comes back after compaction, and no secrets.
- **Docs.** `docs/install.md` ("What the hook does").

## Record

- Issue: `PACT-263`. The spec and the Test round are on it.
