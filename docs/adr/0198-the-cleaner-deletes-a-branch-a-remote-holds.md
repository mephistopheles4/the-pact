# The cleaner deletes a branch a remote holds

PACT-267. Amends [ADR 0124](0124-the-cleaner-removes-worktrees-with-fixed-commands.md), under which only `git branch -d` deleted a branch and any session status file kept a worktree. [Spec 0037](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0037-cleaner-stranded-branches.md) has the checks.

## Decision

- **When `git branch -d` refuses, the branch still goes if a remote-tracking ref holds its tip** and no worktree, rebase or bisect uses it. `git update-ref -d` takes it with the tip that was read, so git refuses one that moved since. `-D` is still never passed.
- **A removed folder counts as removed,** and the report says why its branch stays when it does.
- **A `worktree-*` branch left with no worktree is offered by tag** when a remote-tracking ref holds its tip; any other is listed as kept.
- **A session status file whose process is gone holds nothing,** when its `pidDomain` is the cleaner's own. Any doubt keeps the worktree.

## Why

git compares a branch with its upstream or the main worktree's `HEAD`, so a checkout nobody pulled made it refuse branches already on `origin/main`. Their worktrees were gone by then, the report said "left", and no later run offered them. Claude Code's status file outlives a stopped process, so finished worktrees read as in use until another session started.

## What it costs

- A remote-tracking ref is the last fetch's word. Where the remote branch is already gone, the ref may be the last thing holding the commits, and a later prune drops it.
- `update-ref` has none of git's own checks on a branch in use, so the cleaner makes them itself, and another way git comes to hold a branch would go unseen.
- Claude Code documents no `pidDomain`. If its form changes, worktrees stay in use as before.
- On macOS `pidDomain` is only `darwin`, so where two Macs share a home folder, a session running on the other one can read as gone.

## Added from spec 0037: what was weighed

PACT-267. The spec file is gone (PACT-269); these are its reasons.

- **`-D` (`--delete --force`).** Not taken: it would delete a branch that moved after the read.
- **A stranded branch merged only into local `main`.** Kept: only a remote outlives the machine.
- **Branches not named `worktree-*`.** Not offered: the cleaner can't tell whose they are.
- **Telling a reused pid from its first owner.** Not tried: a reused pid just keeps the worktree.
