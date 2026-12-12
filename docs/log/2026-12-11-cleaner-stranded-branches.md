# 2026-12-11: the cleaner finishes what it removes (`PACT-267`)

After removing a worktree, the cleaner often said "left": git wouldn't delete the branch because local `main` was behind. No later run offered that branch, and a stopped session's worktree stayed "in use". 185 such branches had piled up on the owner's machine.

- **Branches:** when `git branch -d` refuses, the branch still goes if a remote-tracking ref holds its tip and nothing uses it. Otherwise it stays, and the report says why. A removed folder counts as removed either way. [Spec 0037](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0037-cleaner-stranded-branches.md), [ADR 0198](../adr/0198-the-cleaner-deletes-a-branch-a-remote-holds.md).
- **Leftover branches:** `show` lists each `worktree-*` branch with no worktree, with a tag when every commit is on a remote.
- **Stopped sessions:** a status file whose process is provably gone no longer keeps its worktree. Any doubt still does.
- **Not confirmed:** the form Claude Code's status files take on macOS. If it isn't the one expected, worktrees there stay in use as before.
- **For the owner:** after the install, a session runs `show` in the repository with the leftovers, then `remove --yes` with its tags, as a checkpoint. About 183 branches should get a tag.

**Rolling back:** revert the merge and install. A deleted branch comes back with `git branch <name> <tip>`, the tip being in `remove`'s report, while a remote-tracking ref still holds it.

## Record

- Issue: `PACT-267`
- Spec review round and the Test record: comments on `PACT-267`
