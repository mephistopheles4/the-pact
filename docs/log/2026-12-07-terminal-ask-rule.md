# 2026-12-07: the install asks before an agent types into your terminal (`PACT-240`)

A session in Claude Desktop ran two `gh api` commands through `mcp__terminal__run_in_terminal`, the tool that types a line into the owner's own PowerShell tab. It runs there as the owner. None of the pact's hooks or deny rules matched the tool. Of the options researched, the owner chose an always-ask rule (ADR 0194).

- **The rule** (`gate/install-core.mjs`): `TERMINAL_ASK` holds `mcp__terminal__run_in_terminal`. `terminalAskPlan` is `denyPlan` over the ask list, on while Claude Code is in. `joinPlans` hands it and the cleaner's ask plan to the merge as one plan. Both are recorded under `permissions.ask` in the install record, and each plan filters that record by its own list.
- **The install** (`gate/install-run.mjs`) adds it with Claude Code in and removes only a recorded copy when Claude Code goes. A removal that empties the ask list takes the empty list out too (found by the QA pair). A `settings.json` left untouched draws a `WARN:` line naming it.
- **Tests:** the plan's add, keep and drop in `install-core.test.mjs`. End to end in `settings-install.test.mjs`: recorded, kept on a second install, taken out with Claude Code, and the owner's own copy kept. The cleaner's and the retired-rules tests now expect the rule beside theirs.
- **Docs:** ADR 0194, partly superseding ADR 0063. Also `rule-reasons.md`, `install.md` and `docs/agents/install.md`.
- **Unmeasured:** whether Claude Desktop routes this tool through `settings.json` permissions. The first call after the install shows it.

## Record

- Issue: `PACT-240`. The research, the owner's pick (relayed by the lead), the checkpoints and the Test round are on it.
