# 2026-12-05: the cleaner takes a removed worktree's session off the list (`PACT-36`)

After a cleanup, every finished background session still showed in `claude agents` and Desktop's sidebar, and each had to be taken off by hand.

- **The session goes with its worktree:** after `remove` counts a worktree removed, it runs `claude rm` on the one background session whose own job record names that folder. The conversation stays in `claude --resume`. [Spec 0027](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0027-cleaner-archives-sessions.md).
- **One show, one answer:** the job joins the worktree's tag, so the yes that removes the worktree also takes its session off. A session whose worktree is already gone gets its own `gone worktree` block and tag.
- **Doubt leaves it:** two jobs for one folder, records that disagree, a session not `done` or `stopped`, something back at the folder, no `claude`, or a jobs folder that can't be read for sure leaves the session on the list, with the reason. A `SESSIONS:` line above `RESULT:` counts them; the exit code doesn't change.
- **For the owner:** Desktop's own sessions are not touched. PACT-177 removes the pact's deny on a session's direct `claude rm`; this change neither relies on that deny nor changes it.

**Rolling back:** revert the merge and install. A session already taken off stays off, and `claude --resume` still lists it.

## Record

- Issue: `PACT-36`
- Spec, its review rounds and the Test record: comments on `PACT-36`
