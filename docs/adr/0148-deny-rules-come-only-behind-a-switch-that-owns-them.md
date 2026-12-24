# Deny rules come only behind a switch that owns them and records them

The pact adds a deny rule to `permissions.deny` in Claude Code's `settings.json` only behind a switch that owns it. It records each rule it adds, so turning the switch off removes only those.

- **Three switches own deny rules,** each recorded under a key of its own in the install record (`DENY_KEYS` in `gates/install-core.mjs`): the cleaner, signet and the agent identity. The cleaner's are sixteen, on raw git commands that remove a worktree or a branch ([ADR 0124](0124-the-cleaner-removes-worktrees-with-fixed-commands.md)). Signet's are eight, on direct `pass-cli` and `op` calls. The agent identity's list is empty: its rows are the guard hook's alone.
- **On,** the install adds each rule that is missing and records it.
- **Off,** it removes only a rule that is both recorded and on that switch's fixed list. A rule the owner wrote stays, and one switch never touches another's rules. A rule two switches share stays until both are off.
- **A rule the pact drops** stays on a list of retired ones (`RETIRED_DENY`), so the next install takes a recorded copy out ([ADR 0176](0176-the-stop-switch-is-removed.md), [ADR 0188](0188-claude-rm-is-not-denied.md)).
- **A `settings.json` that isn't strict JSON** is left alone.
- **A `*` in the middle of a rule** matches any text, spaces included, so a rule holds one only where catching too much is acceptable. `claude * stop *`, for one, would catch a session start whose prompt holds the word "stop".

## Why

- **A switch, because a rule costs something.** A deny rule that blocks a tool's raw command, for someone who doesn't use the pact's own way to do it, is a cost with no gain. The installer can't tell who does; the switch says so.
- **Recorded, so removal is exact.** Without the record, turning the switch off would either leave the rules or take the owner's identical rule with them.

## The limit

A deny rule is a speed bump, not a gate. A flag before the subcommand, a path-qualified or wrapped call and other spellings get past it, with auto mode's classifier behind them, which an installed mod can bypass. [ADR 0063](0063-the-pact-defers-to-the-harness-for-prompts.md) says what matching command text can't do.

## Not chosen

- **The rules in the settings overlay.** Every install would carry them, whichever tools it uses.
- **Rules that are always on.** For an owner who doesn't use the tool they cost something and gain nothing.

## How this was decided

- **2026-11-08.** Decided on #439, spec revision 3, standard tier, the security pair on the spec and again at Test. The placement and the rule shape were the lead's picks, not the owner's words. It also added rules on `claude rm` to the cleaner's switch, and a switch for the commands that stop a session.
- **2026-11-26.** PACT-116 removed the stop switch and its rules, which the owner had never asked for.
- **2026-12-05.** PACT-177 removed the rules on `claude rm`.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
- **2026-12-24.** PACT-427 took out the rules on signet's names and the installed key store, which can't tell a use from a mention. The guard hook holds those.
