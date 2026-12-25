# The install names a linked file it leaves

PACT-473. With `agent-identity` off, the install takes out Codex's rules file for it, but never one it reaches through a link. The dry run and the apply now name that file in a `WARN:` line that says to delete it by hand, on each install until it is gone. The cleaner's rules file already had such a line. The `WARN:` for an Antigravity `config.json` the install can't change now says what to do too. What an install removes or refuses is unchanged.

## Record

- PACT-473: the plan, the review round and the Test record.
