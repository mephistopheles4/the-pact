# 2026-12-21: one direct Node start runs both hooks (`PACT-361`)

The hand-off hook and the usage hook each started Node on every tool call and every prompt, through whatever `node` the PATH held. On the owner's machine that is a version manager's launcher, and the two together took 246 ms a call.

- **One entry an event.** `run.mjs` reads the input once and runs each hook whose arguments are in the entry. Both texts go out as one JSON object, the hand-off's first, and what each hook must remember is written after the print, so a hang can't mark an unseen warning as told.
- **Each switch still stands alone.** The install leaves out the arguments of a hook that is off, and an entry left with none.
- **The Node by its path.** `installNode` in `gate/install-core.mjs` replaces `hookNodeOnPath` and gives two paths. The hook entries take a name that outlives an upgrade when a link leads to the installing Node. Codex's rules file for the cleaner (`PACT-350`) takes the real path, since Codex compares paths as text.
- **What it replaces.** The owner kept bare `node` for these entries in [ADR 0140](../adr/0140-a-session-keeps-its-place-through-auto-compaction.md); this takes that choice back for them.
- **The cost taken.** When the recorded Node goes, both hooks stop, and only the next dry run says so.
- **Codex and Antigravity** read the entry as a shell line, where a quoted first word breaks in PowerShell. The path goes bare, or plain `node` stands in when a shell could misread it.
- **Left as they were:** the status line, which may wrap the owner's own command, and the guard. Both still start plain `node`.
- **Not tested:** a real session in Codex or Antigravity, and a real upgrade through a version manager.

## Record

- Issue: `PACT-361`. Its document holds the spec, and its comments the approval and the reviews.
