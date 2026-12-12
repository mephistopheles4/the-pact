# The cleaner takes a removed worktree's session off the list

PACT-36. This gathers the reasons and the rejected options of [spec 0027](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0027-cleaner-archives-sessions.md), which the repo no longer holds (PACT-269). How it works today is in [The session](../cleaner.md#the-session).

## Decision

After `remove` takes a worktree away, it runs `claude rm` on the one background session that worktree belonged to.

- **Only when nothing is left to lose.** git's removal exited 0, the folder is checked gone, the branch is gone, the session's entry says `done` or `stopped`, and nothing is back at the folder. `claude rm` deletes a session's worktree with whatever is in it.
- **One exact match, or the session stays.**
- **A session whose worktree is already gone** is offered by its own tag.
- **One yes covers both.** The session is part of the worktree's tag, so a change to it since `show` leaves the worktree too.

## Why

The owner wants finished sessions gone "without having to confirm five million times". The conversation isn't lost: `claude --resume` still lists it.

## What was weighed

- **Writing Claude Desktop's own session store,** to archive sessions Desktop started. Not taken: the store is private, and the app changes it while it runs.
- **Acting on a doubtful match.** Not taken: a wrong match could delete another session's worktree.
- **Taking a session off while its branch is still there.** Not taken: `claude rm` could take work with it.
- **A count in the `RESULT:` line.** Not taken: that line stays stable, so `SESSIONS:` sits above it.
- **Calling the run unavailable when the job records can't be read.** Not taken: the worktrees can still go.

## What it costs

- A few sessions stay on the list for you to clear by hand.
- A folder made at the same path just before the call could be deleted by `claude rm`.
- Claude Code documents neither the job record nor its fields. If the form changes, sessions stay on the list and worktrees still go.
