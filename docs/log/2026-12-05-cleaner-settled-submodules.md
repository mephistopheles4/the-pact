# 2026-12-05: the cleaner removes worktrees whose submodules are settled (`PACT-175`)

Every worktree of the owner's site holds its styles submodule, so the cleaner kept them all and handed the owner a `git worktree remove --force` to run by hand.

- **Settled submodules:** when every populated submodule in a worktree is clean, with every commit on a remote-tracking ref, and its git folder sits in the worktree's admin folder with nothing that points git elsewhere, `show` gives the worktree a tag and `remove` passes git's `--force` once. Anything else is kept as before, with a `not settled:` line saying why. [Spec 0028](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0028-cleaner-settled-submodules.md), [ADR 0189](../adr/0189-the-cleaner-forces-git-past-a-settled-submodule.md).
- **Locks:** a stopped session's lock is lifted as before; any other lock keeps the worktree, and one `--force` can't remove a locked worktree anyway.
- **Also in this stack:** `claude rm`'s output is no longer kept, so a loud one never reads as refused (`PACT-184`); why a session stays on the list is one field (`PACT-183`).
- **For the owner:** after the install, run `show` on the stuck worktrees of the owner's site. A settled one gets a tag; an unsettled one names what to check first.

**Rolling back:** revert the merge and install. No state is kept, and a worktree it removed is gone either way.

## Record

- Issue: `PACT-175`
- Spec review rounds and the Test record: comments on `PACT-175`
