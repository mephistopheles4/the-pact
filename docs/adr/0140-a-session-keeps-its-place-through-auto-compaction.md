# A session keeps its place through auto-compaction

Every install sets Claude Code's auto-compact window to 400000 tokens and installs a hook, `pact/hooks/compact-handoff.mts`, in Claude Code, Codex and Antigravity. Near the window the hook asks the session to update its hand-off file, `~/.pact/handoffs/<session id>.md` (the nudge), and after compaction it puts that file back into context. The `auto-compact-window` setting moves the window or, at `0`, turns all of it off. [The install guide](../install.md#the-auto-compact-window-and-its-hooks) says how it works in each harness.

What the file holds is in ADRs [0193](0193-the-hand-off-keeps-the-owners-standing-yeses-first.md), [0195](0195-the-hand-off-keeps-the-skills-invoked.md) and [0196](0196-the-hand-off-holds-only-what-is-live.md), and how much of it comes back in [0219](0219-8-kb-is-the-hand-offs-only-cap.md).

## The decision

- **The settings overlay carries a hooks block.** `hooks` is not a banned key in seam A or the install. The allow-list holds the pact's block exactly, tokens included, and nothing checks a hook command's shape beyond that.
- **The pact's hooks merge by entry, and leave every other hook alone.** The pact's own entry is updated in place, a missing one is added after the event's others, and a second copy is taken out. Off removes only what the pact added. The dry run warns of a hook the pact did not install, and lists each pact event it adds, updates or removes.
- **One entry an event starts one Node.** `pact/hooks/run.mts` runs this hook and the usage hook in one process.
- **The entries name Node by its full path,** so a call doesn't look `node` up on the PATH. An entry uses plain `node` in two cases: in Codex and Antigravity, when the path holds a character a shell could misread, and in any harness, when the program isn't called `node`. When there is a path that outlives a Node upgrade, the install records that one.

## Why

A session that auto-compacts loses its place. The owner: "remove the ban, hooks are important", and "I think it's important to have it on at 400k at default for all sessions".

Two Node starts on every tool call and every prompt, through whatever `node` the PATH held, took 246 ms a call on the owner's machine. So one entry runs both hooks, by Node's path.

## What it costs

- **A change to the allow-list and the overlay can make every session run any command.** That fits the accepted class "The pact gets loosened".
- **A file goes back into context after compaction.** That fits "Text steers a session". The threat model leaves changes made on the machine itself, to the file, the entries or the script, out of scope ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
- **The hook runs on every tool call.** It reads at most 256 KB of the transcript, writes at most two one-line state files, makes no network call, and on any error exits 0 and says nothing.
- **When the recorded Node goes, both hooks stop,** and only the next dry run says so.

## How this was decided

- **2026-11-07.** #482, standard tier, the owner's decisions relayed by backlog-head-chef. It reversed the part of #34 (2026-10-01) that banned `hooks` in the overlay so that no change to it could make every session run a command. The owner waived the sensitive route for this change; the security pair read the diff at Test.
- **2026-12-21.** `PACT-361`: one entry an event and Node by its path ([log](../log/2026-12-21-one-direct-node-start-runs-both-hooks.md)). The owner had first kept bare `node`.
- **2026-12-23.** PACT-408 rewrote the page to say what holds: it covers three harnesses, and the cloud setup and the threat class it cited are gone.
