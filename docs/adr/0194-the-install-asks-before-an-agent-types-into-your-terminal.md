# The install asks before an agent types into your terminal

The pact sets this ask rule beside the cleaner's two ([ADR 0151](0151-the-cleaner-overrides-a-soft-risk-only-on-the-owners-tag.md)), and no others. [ADR 0063](0063-the-pact-defers-to-the-harness-for-prompts.md) says why it sets so few.

## Decision

- **One ask rule, `mcp__terminal__run_in_terminal`,** in `permissions.ask` of Claude Code's `settings.json`, so Claude Code asks before each call of Claude Desktop's tool that types a line into the owner's own terminal tab.
- **On while Claude Code is in,** behind no switch. A rule for a tool a harness doesn't have costs nothing.
- **Recorded as the cleaner's ask rules are,** in the install record's `entries`, and planned the same way (`terminalAskPlan`, `denyPlan` over `TERMINAL_ASK`). The install adds it when it is missing and records only what it added. Taking Claude Code out removes only a recorded copy, so an identical rule the owner wrote stays. Both plans read one record, each filtering it by its own list.
- **A `settings.json` that isn't strict JSON** is left untouched as before, and the dry run's `WARN:` line names the rule it did not add.

## Why

The tool types into the owner's PowerShell, so what it runs, runs as the owner, with the owner's `gh` login, outside the agent identity. The pact's guard hook matches `Bash|PowerShell|Agent` and the repo's athanor guard `Bash|PowerShell`, and every deny rule names `Bash(...)` or `PowerShell(...)`: none of them sees the tool. A session in Claude Desktop ran two `gh api` commands through it, and only Claude Code's own prompt stood in the way (PACT-240). The owner chose this fix: "an always ask rule is going to be a cheap fix here and it's probably good enough. Let's do it." Claude Code's docs say an ask rule beats an allow rule and that auto mode's classifier can't approve an action an ask rule matches, so the prompt holds whatever the owner allowed before.

## What it costs

- **Unmeasured:** whether Claude Desktop routes this tool through `settings.json` permissions. The docs are silent. The prompts the owner already saw suggest it does. The first call after the install shows it.
- **Narrow by name.** A Desktop that renames the tool, or another tool that types into a terminal, gets past it. A broader `mcp__terminal` rule would cover the server's other tools, which nobody has listed.
- **A prompt each time,** where the owner may have allowed the tool before. That is the point.

## Not chosen

- **A hook that sees the tool** (probing Desktop's hook dispatch, then a guard branch judging the typed line). The owner chose not now.
- **A switch.** The owner asked for an "always ask" rule.
- **The overlay.** Seam A refuses an overlay `permissions.ask` (ADR 0063), and an overlay rule could not tell the owner's copy from the pact's.

## How this was decided

- **2026-12-07** on PACT-240, standard tier: the owner chose the ask rule over the other options, relayed by the lead session. Placement and recording were this session's picks.
