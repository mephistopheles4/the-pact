# The stop switch is removed

The `session-stop-deny` setting goes, with no stand-in (PACT-116). Replaces ADR 0169, under which the switch also held back the cleaner's stop. The switch came with [ADR 0148](0148-deny-rules-come-only-behind-a-switch-that-owns-them.md), whose rule on deny rules stands. The owner never asked for it. Their words, in the lead's chat as the issue quotes them: "remove that, that was added by drift i never asked for"; and, relayed by the lead, in the PACT-116 comment "Decision (relayed): no security pair; remove the switch completely": "And I never asked for this tool, so please nuke it hard."

## What changed

- **No setting.** The renderer knows a fixed list of settings; a configuration that still names the removed key is refused like any unknown one. It is not listed as retired, so no file but the history names it. The owner's configuration never set it.
- **No rules.** The eight deny rules on raw `claude stop`, `claude kill`, `claude daemon stop` and `claude respawn` leave the install, the guard's table, the builder page and the threat model's controls.
- **Old records are cleaned.** The eight strings stay as data (`RETIRED_DENY`): an install drops each one both recorded and still in `permissions.deny`, and records none. One the owner wrote, and so no record lists, stays. A `settings.json` that is not strict JSON is left alone, and the record keeps the rules until an install can read it. The list goes with the next change to the install record's format, or on the owner's call.
- **The cleaner's stop answers to no switch.** It stops a finished session before it removes the worktree whenever `claude` is found.

## What stays

- The cleaner's own deny and ask rules, behind the cleaner's switch and recorded, as ADR 0148 set them: a deny rule still comes only behind a switch that owns it.
- The cleaner still stops a finished background session in a worktree it removes, so one ask clears both (PACT-80):
  - **Finished is the status file's word.** Kind `bg`, status `idle`, an 8-hex `jobId` that opens the `sessionId`, a positive whole `pid`, and a file named `<pid>.json`. Anything else is live.
  - **Tied to the folder.** A stop is offered only for one finished session whose pid is the one in the worktree's own lock, `claude session <folder> (pid <n>)`, and whose `jobId` and `sessionId` no other status file carries. Otherwise the worktree stays in use.
  - **The order.** On a yes, `remove` leaves a worktree git would refuse, reads the session again, runs `claude stop <jobId>` by absolute path with no shell, waits up to 15 s for the folder and the pid to let go, then removes.
  - **No `claude` on an absolute `PATH` entry** means no stop.

## Why the stop is tied to the folder

- **The status file is data a session or a planted file can write.** The lock is git's record of the pid that made the worktree. The tie makes it harder to point a stop at another session, and does not rule it out: a plant that also rewrites the victim's own status file and the lock gets past it, since any process of the owner's can write both.
- **Only an idle session is stopped.** A busy or waiting one would lose its turn. Idle stands in for finished, and the session may be waiting on its lead; its conversation stays (`claude attach <id>`).
- **`claude agents --json` was not taken** to tell a finished session: it runs a child process whose output must be read, and the status file is read already.

## What it costs

- A raw stop, kill, supervisor stop or respawn from a session meets no deny rule of the pact's; the harness's own permissions are what stand before it.
- A `claude stop` deny rule the owner writes by hand, or an unreadable `settings.json`, no longer holds the cleaner's stop back. The cleaner's checks before a stop and each removal's checkpoint remain.
- The cleaner's tags no longer cover the switch, so a tag an older cleaner printed reads as changed: run `show` again.

## How this was decided

- **2026-11-26.** PACT-116, Standard tier. The owner ruled out the security pair on the spec, the diff and at Test, and accepted the removed control.
- **2026-12-24.** PACT-409: the page no longer counts the renderer's settings.
