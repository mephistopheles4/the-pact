# 2026-12-04: a lens keeps its own model (PACT-139)

Claude Code lets an `Agent` call's `model` override the one in the agent's file. 70 of 4,027 recorded lens runs went to Sonnet that way, each because the caller asked for it.

- **The refusal.** `pact/guard/claude.mjs` refuses an `Agent` call to an agent whose name ends in `-lens` when it names any `model`, and says to make the call again without it. Every other `Agent` call, `scout`'s included, gets no answer.
- **No new hook.** The pact's one Claude Code `PreToolUse` hook now matches `Bash|PowerShell|Agent`. It is installed only while `agent-identity` is on, so with that off nothing refuses the call.
- **Not taken.** A `permissions.deny` rule such as `Agent(model:*)` matches one parameter, so it would stop every agent's model choice. Dropping `model` through the hook's `updatedInput` can be denied in auto mode, or needs `allow`, which skips the permission prompt.
- **Not covered.** A lens started another way, such as by a workflow script that names a model.

### Record

- `PACT-139`
