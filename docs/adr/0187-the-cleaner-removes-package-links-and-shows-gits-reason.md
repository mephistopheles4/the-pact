# The cleaner removes package links and shows git's reason

Amended by [ADR 0189](0189-the-cleaner-forces-git-past-a-settled-submodule.md) (2026-12-05): a submodule that is settled no longer keeps its worktree.

PACT-170. It loosens the "holds a link" keep (#442, #454) for package links, and makes one exception to "git's own output is never printed". [Spec 0025](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0025-cleaner-package-links.md) has the details and the bad cases.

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

## Added from spec 0025

PACT-170. The spec file is gone (PACT-269); these are its reasons.

- **The attacker is outside input:** a link a clone commits, or one pnpm builds from a package's own metadata (`link:`, `file:`, aliases, `bin` names). Aimed at a share, it would send the Windows sign-in. Aimed outside the worktree, it would delete there.
- **Never a package link:** one named `.git`, since git reads files behind it as pointers, and a reparse point found only by the real-path test, since its target was never read.
- **Rejected:** package links outside `node_modules`, such as a Python `.venv`, which are kept as any link is; and an override for a worktree with a submodule (#523).
- **Accepted:** there is no total budget over one worktree's links, so crafted chains can slow `show`. Each walk stops at 40 hops and 4,096 steps.
