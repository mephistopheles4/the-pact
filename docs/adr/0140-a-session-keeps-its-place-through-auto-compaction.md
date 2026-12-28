# A session keeps its place through auto-compaction

Every install sets Claude Code's auto-compact window to 400000 tokens and installs a hook, `pact/hooks/compact-handoff.mts`, in Claude Code, Codex and Antigravity. Near the window, while the session's hand-off file, `~/.pact/handoffs/<session id>.md`, is out of date, the hook asks the session to update it (the nudge), and after compaction it puts that file back into context. The `auto-compact-window` setting moves the window or, at `0`, turns all of it off. [The install guide](../install.md#the-auto-compact-window-and-its-hooks) says how it works in each harness.

What the file holds is in ADRs [0193](0193-the-hand-off-keeps-the-owners-standing-yeses-first.md), [0195](0195-the-hand-off-keeps-the-skills-invoked.md) and [0196](0196-the-hand-off-holds-only-what-is-live.md), and how much of it comes back in [0219](0219-8-kb-is-the-hand-offs-only-cap.md).

## The decision

- **The settings overlay carries a hooks block.** `hooks` is not a banned key in seam A or the install. The allow-list holds the pact's block exactly, tokens included, and nothing checks a hook command's shape beyond that.
- **The nudge comes only while the file is out of date:** missing, over 8 KB, or unchanged while the context grew by 20,000 tokens. The hook runs before the model's next request, once after each group of tool calls in Claude Code and after each tool call in Codex, so it sees a write at once and notes the context's size then. The whole text comes once per context, then a short one.
- **Claude Code gets one early nudge per context,** near the size from which it compacts an idle session, when the file is out of date. The hook reads that size from Claude Code's variable, and from its variables and settings whether idle compaction is on. Codex documents no idle compaction and none is known in Antigravity.
- **The pact's hooks merge by entry, and leave every other hook alone.** The pact's own entry is updated in place, a missing one is added after the event's others, and a second copy is taken out. Off removes only what the pact added. The dry run warns of a hook the pact did not install, and lists each pact event it adds, updates or removes.
- **In Claude Code the hook runs once per group of tool calls,** on `PostToolBatch`, which Claude Code has had since 2.1.118; the pact needs 2.1.318. Codex has no such event: its `PreModelRequest` can't add context, so it keeps `PostToolUse`.
- **One entry an event starts one Node.** `pact/hooks/run.mts` runs this hook and the usage hook in one process.
- **The entries name Node by its full path,** so a call doesn't look `node` up on the PATH. An entry uses plain `node` in two cases: in Codex and Antigravity, when the path holds a character a shell could misread, and in any harness, when the program isn't called `node`. When there is a path that outlives a Node upgrade, the install records that one.

## Why

A session that auto-compacts loses its place. The owner: "remove the ban, hooks are important", and "I think it's important to have it on at 400k at default for all sessions".

Two Node starts on every tool call and every prompt, through whatever `node` the PATH held, took 246 ms a call on the owner's machine. So one entry runs both hooks, by Node's path.

The nudge first came on every prompt past the line, so a session that had just updated its file was asked again. Growth in tokens says how much the file can have missed; the clock does not, since a session can sit idle for hours or fill 50,000 tokens in minutes. 20,000 is a quarter of the 80,000 the line leaves before the window, so a busy session is asked a few times before it compacts.

Claude Code compacts a session left idle for about an hour once it holds 200,000 tokens, under the default line of 320,000, so a session could lose its place without ever being asked.

On `PostToolUse`, calls made together each started the hook at the same moment, before any had written that it had asked. A group of four calls past the line put the whole text into context four times. One run per group asks once.

## What it costs

- **What happens within 20,000 tokens of an update can be missing from the file.** The compaction summary has to carry it.
- **An early nudge can come for nothing:** the hook doesn't read managed settings, and can't tell a session that Claude Code never compacts while idle.
- **A change to the allow-list and the overlay can make every session run any command.** That fits the accepted class "The pact gets loosened".
- **A file goes back into context after compaction.** That fits "Text steers a session". The threat model leaves changes made on the machine itself, to the file, the entries or the script, out of scope ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
- **The hook runs on every group of tool calls in Claude Code, on every tool call in Codex and before every model call in Antigravity.** It reads at most 256 KB of the transcript and, once per context, up to three Claude Code settings files, writes at most two one-line state files, makes no network call, and on any error exits 0 and says nothing.
- **When the recorded Node goes, both hooks stop,** and only the next dry run says so.

## How this was decided

- **2026-11-07.** #482, standard tier, the owner's decisions relayed by backlog-head-chef. It reversed the part of #34 (2026-10-01) that banned `hooks` in the overlay so that no change to it could make every session run a command. The owner waived the sensitive route for this change; the security pair read the diff at Test.
- **2026-12-21.** `PACT-361`: one entry an event and Node by its path ([log](../log/2026-12-21-one-direct-node-start-runs-both-hooks.md)). The owner had first kept bare `node`.
- **2026-12-23.** PACT-408 rewrote the page to say what holds: it covers three harnesses, and the cloud setup and the threat class it cited are gone.
- **2026-12-26.** PACT-491: the nudge only while the file is out of date, and the early one. The owner, of asking only then: "I thought that was already the case".
- **2026-12-28.** PACT-509: once per group of tool calls in Claude Code ([log](../log/2026-12-28-the-hooks-run-once-per-group-of-calls.md)). The owner: "Yeah, we should definitely do that and look in into the other harnesses."
