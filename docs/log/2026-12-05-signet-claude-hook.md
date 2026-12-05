# 2026-12-05: Claude Code's guard hook judges the rule table, and installs with signet on (`PACT-179`)

In Claude Code, signet's rules used to be held only by Claude Code's permission deny rules. Those match a command's text from its start, so a wrapper (`env pass-cli ...`), a full path or another letter case (`/opt/bin/PASS-CLI`), or a second segment (`echo hi && pass-cli ...`) went around them. The guard hook there checked identity rules alone, and it installed only with `agent-identity` on.

- **The hook judges the whole table in every harness.** `answerCall` no longer skips the table for Claude Code. `claude.mjs` turns a table deny into a `PreToolUse` deny, reason `The pact's guard blocks this command (rule <id>).`, and a table ask into `permissionDecision: "ask"`, reason `The pact's guard asks the owner before this command (rule <id>).` Neither prints the command. `Agent` calls still meet only the lens-model check.
- **An identity deny wins over a table ask.** A table deny still answers first; then an identity deny; then a table ask; then identity's other answers. Before, a table ask answered before identity ran, so one command holding the cleaner's override and an owner `gh` write would have been asked about, not denied. This tightens Antigravity's `force_ask` the same way.
- **The hook installs with `signet` or `agent-identity` on.** The cleaner alone keeps Claude Code to its permission rules. Claude Code's deny rules stay as the fallback when the hook can't run.
- **More refusals in Claude Code:** with the cleaner on and the hook installed, the cleaner's rows refuse wrapped, full-path and second-segment spellings of `git worktree remove` and `git branch -d` there too.

**Rolling back:** revert the merge and apply the install. With signet on and `agent-identity` off, the older install takes the hook group and `~/.pact/guard/` back out of Claude Code; the deny rules stay.

## Record

- Issue: `PACT-179`, T1 of `PACT-178`
- Spec, its review rounds and the Test records: comments on `PACT-179`
