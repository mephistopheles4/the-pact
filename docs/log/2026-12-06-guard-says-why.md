# 2026-12-06: every guard refusal says why it blocked and what to do instead (`PACT-202`)

A table row's refusal read only "The pact's guard blocks this command (rule `<id>`)." A session that ran `pass-cli` directly wasn't told to use signet, and one that ran `git worktree remove` wasn't told to use the cleaner.

- **Each row of `GUARD_RULES`** (`gate/install-core.mjs`) carries a `why`: fixed text, why it blocks and what to run instead. The install writes it into `rules.json` with the row.
- **The shared guard** reads `why` as an optional field: 1 to 400 characters with no control character; any other value makes the guard refuse every call with its `table` failure, closed. `answerCall` returns it with a table row's answer; `judge` and `answer` keep `{ decision, id }`.
- **Each wrapper** shows it after the rule's id, in a deny and in an ask; Codex's ask names the rule and its why too. A row with no `why` answers as before.
- **No rule matches more or less** than before: the change is to the text alone.
- **Left as a note:** with only the cleaner on, Claude Code has no hook, so its permission deny rules give Claude Code's own text, which a permission rule can't change.

## Record

- Issue: `PACT-202`; its spec, lens reports and Test record are comments on it.
