# `claude rm` is not denied

The cleaner's two deny rules on a raw `claude rm`, `Bash(claude rm *)` and `PowerShell(claude rm *)`, go with no stand-in (PACT-177). They came with [ADR 0148](0148-deny-rules-come-only-behind-a-switch-that-owns-them.md), as the stop rules did that [ADR 0176](0176-the-stop-switch-is-removed.md) removed. The owner decided it under the trusted-machine class ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)). Their words, as the issue quotes them: "I still want the block gone, pretty insane how you're even twisting the trusted machine class in the threat model with your "models are evil" bias"; and earlier, "you're the lead, it's your job to clean up. think that rule came from drift", and "trusted machine class".

## What changed

- **No rule.** The guard's table loses `session-remove`; the cleaner's deny rules are the sixteen git rules, in the install, the builder page and the threat model's controls. The guard hook in Codex and Antigravity no longer denies a raw `claude rm` either.
- **Old records are cleaned.** The two strings join `RETIRED_DENY`: an install, with the cleaner on or off, drops each one both recorded and still in `permissions.deny`, and records none. One the owner wrote, and so no record lists, stays. A `settings.json` that is not strict JSON is left alone, and the record keeps the rules until an install can read it.
- **The field check** after an apply with the cleaner on is a harmless `git branch -D not-a-real-branch`, refused by permission.

## What stays

- The cleaner's sixteen git deny rules and its two ask rules, behind the cleaner's switch and recorded, as ADR 0148 set them: a deny rule still comes only behind a switch that owns it.
- The cleaner's checked route (PACT-36): `show`, then `remove` with its tags, each removal a checkpoint, and the rules file's line that worktrees are removed only through it.

## What it costs

- A session's raw `claude rm` meets no deny rule of the pact's, in Claude Code or in the guard hook in Codex and Antigravity. In Claude Code its auto-mode classifier is what stands before it (a mod's approval skips that); in Codex under full access and Antigravity under auto-proceed, nothing does. `claude rm <id>` deletes the session's worktree with whatever is left in it, uncommitted and untracked files included. The owner reads ADR 0175's class as covering this; for these two rules the rules file's cleaner line is the guard against a mistake. ADR 0175's other speed bumps, the cleaner's sixteen git rules among them, stay.
- Rolling back to a pact from between #439 and this change with the cleaner on adds the pair again, as that pact's own rule.

## How this was decided

- **2026-12-05.** PACT-177, Standard tier, set by the lead. The owner accepted the removed control; the security pair reads the change at Test, and its findings go to the owner as notes, not as a block on the decision.
