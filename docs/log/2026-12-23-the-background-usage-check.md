# The background usage check

PACT-364. The usage pause had no figures in Claude Code's desktop app or in Antigravity's app and IDE extension, because none of them runs a status line.

- **The usage hook** (`pact/hooks/usage-pause.mjs`) starts the app's own usage command in the background when the figures are over 30 minutes old, or over 5 once one is past 80%: [ADR 0233](../adr/0233-the-pact-runs-the-apps-own-usage-command.md).
- **The threat model** has a new line: the pact starts a program by itself.
- **Tests.** `usage-hook.test.mjs` runs the hook against a stand-in for each app's program, on all three systems. It no longer sees a real `claude` or `agy` on the machine.

## Record

- PACT-364: the options, the owner's decisions, the proof on three systems and the review rounds.
- Pull request 997, not merged: the mod that this replaces.
