# 2026-12-23: Copies of the checkpoint rule go, and a check covers the ones that stay (PACT-386)

The rules file alone says what a checkpoint is and what a session waits for. Public pages and tool messages said it again in their own words, and some still said the old rule.

- **Removed.** The install dry run's "checkpoints never wait" note, the compaction hook's line on checkpoints, and the threat model's open gap on trusted accounts, which PACT-2 closed.
- **Reworded.** The README and two of its figures, the website, Scriptorium's 5-hour limit, and the install's warning for a configuration that still sets `checkpoint-stops`, which now points to the rules file.
- **Also corrected.** `/scry` is its two questions everywhere, `/make-it-so` no longer names a numbered `/scry` answer, the reference no longer says the tree check will be replaced, and the release guide approves the held checks instead of closing and reopening the pull request.
- **The check.** `gate/tests/source-pins.test.mjs` reads the README and its figures, the install guide, the website, Scriptorium's sources, the gate's scripts, the bootstrap and the hooks for wording that says a checkpoint waits, or never does. It sits with the source pins because it reads scripts as text, and shares its phrases with the check on the session files. A right use passes only as its exact words in its own file. A phrase list catches known wording only; whether a new sentence is true stays with `conventions-lens`.

## Record

- `PACT-386`: the issue, its spec document and its comments.
