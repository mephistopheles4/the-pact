# One project settings file, read by every harness

PACT-443. A project install writes one file, `.claude/rules/pact-project.md`, with a record beside it. It holds a project's lower usage lines and its own Qualities and Cost limits tables. Claude Code loads it by itself; Codex and Antigravity don't.

## Decision

- **The work file sends every session to it.** Every harness already reads `~/.pact/work.md` before it changes or produces something, and the settings change only what that file says. One line there names the settings file and says what in it counts.
- **Usage lines only go down.** Where several settings files lie on the way to the repository's root, the lowest lines hold, and the nearest tables do.
- **Lenses get the rows as they stood at the base,** so a branch that edits the file doesn't set the terms of its own review. A file git doesn't track has no base, so its rows go as they are, and the record says so.
- **The pact writes nothing into files the team owns:** not `AGENTS.md`, not `.codex/`, not `.agents/`.

## What it costs

- **A session has to follow the line.** No app but Claude Code loads the file for it. Nobody has seen a Codex or Antigravity session follow it.
- **A cloned repository can carry such a file,** and the person's own rules now send Codex and Antigravity to it. It can lower the usage lines, drop or weaken the quality checks, or put its own text in front of a session. The session says what changes and, where the harness doesn't load the file by itself, skips one that is a link, which an install never writes; nothing enforces either. The owner accepted this by approving PACT-443's pull request; the [threat model](../threat-model.md) holds it under "The pact gets loosened".
- **The usage hook reads only the home figure,** in every harness, so it says nothing at a project's lower line.

## Considered options

- **A marked block in the project's `AGENTS.md`.** Codex loads that file, trusted or not, and Antigravity's docs say it does too. Rejected: each change of a pact setting would change a file the team reviews, two people on different pact versions could fight over the block, and a teammate without the pact would load rules that speak of theirs. It is the way back if a session is seen to read the work file and skip the settings.
- **`developer_instructions` in `.codex/config.toml`.** Rejected: it works in trusted projects only, may replace the person's own value, and edits a file the pact doesn't own.
- **A copy in `.agents/rules/`.** Rejected: a second copy, for Antigravity alone.
- **A check that an install wrote the file.** Rejected: a team that shares the file by committing it would fail the check.
