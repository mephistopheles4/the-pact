# Every part a harness gets has a record

PACT-379. CI now fails when the install writes a part into a harness with no recorded check there, or leaves one out with no recorded gap. PACT-247 shipped an Antigravity hook the harness never took, and PACT-360 a hand-off hook for Claude Code alone; the owner found both by hand.

- **The record** is `parts` in `harnesses/verified.json`: ten parts for each harness, each `checked`, `unproved` or `missing`. A `checked` part names a real run and its log. The other two name an issue.
- **The test,** `gates/tests/harness-parts.test.mjs`, installs once into a scratch home with every tool, setting and command on, reads what each harness got, and compares its form with the record. A form is the files, structure, key names and value types.
- **Upkeep:** a new deny rule, another path or limit, or new text changes no form, and an old date fails nothing. A new hook event, key or file does, and the failure prints the new form to paste.
- **A new part or key** that no row of the test's table covers fails too, so it can't be left out unseen.

## What the record says today

| Part | Claude Code | Codex | Antigravity |
| --- | --- | --- | --- |
| `rules` | checked | checked | checked |
| `agents` | unproved | unproved | checked |
| `commands` | unproved | unproved | checked |
| `guard` | unproved | checked | checked |
| `usage` | unproved | unproved | unproved |
| `hand-off` | unproved | unproved | unproved |
| `status-line` | unproved | missing | unproved |
| `allow-rules` | missing | unproved | unproved |
| `github-app` | unproved | unproved | missing |
| `auto-mode` | unproved | missing | missing |

The `checked` entries come from earlier logs, but for Claude Code's `rules`: the session that wrote this, on Claude Code 2.1.354 on Windows, had the text of `~/.claude/CLAUDE.md` in its context from its first turn. No probe was run for the rest.

## Record

- PACT-379: the spec, the review rounds and the Test record.
- PACT-421, PACT-422 and PACT-423: the gaps in Claude Code, Codex and Antigravity. PACT-265: Antigravity's GitHub App environment.
