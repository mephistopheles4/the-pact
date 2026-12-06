# The cleaner removes package links and shows git's reason

Amended by [ADR 0189](0189-the-cleaner-forces-git-past-a-settled-submodule.md) (2026-12-05): a submodule that is settled no longer keeps its worktree.

PACT-170. It loosens the "holds a link" keep (#442, #454) for package links, and makes one exception to "git's own output is never printed". [Spec 0025](../spec/0025-cleaner-package-links.md) has the details and the bad cases.

## Decision

- **A package link doesn't keep its worktree** in the default mode. A package link sits below a `node_modules` folder, has no `.git` part in its path, and its target leads inside the worktree, judged both by the target's text and by the cleaner's own link walk. `remove` unlinks each one before git runs. Any other link keeps the worktree as before, and so does `--recoverable`.
- **A submodule git would refuse keeps its worktree at `show`**, judged by git's own test, with the hand removal printed. A tag would only meet git's refusal.
- **When git refuses a removal, `remove` prints one line of git's reason**: the last `fatal:` line, with paths made relative, URL credentials dropped, a cut, an escape, and quotes. It goes to chat only.

## Why

- With pnpm, every finished worktree has links. The keep made the owner clean up by hand after each session, and a hand cleanup is where a recursive delete through a link happens.
- The threat that the keep stops is a link aimed at a share or outside the worktree. Such a link fails the target test. The test reads only listings and link targets, never a stat or a real-path call, so `show` never contacts a host.
- "git refused it" with no reason left the owner looking for a process that held the folder, when git had refused for a submodule.

## What stays

A link outside `node_modules`, a reparse point found only by the real-path test, and a `.git` link all keep their worktree. The cleaner still never forces, never deletes recursively through a link, and never prints git's other output.
