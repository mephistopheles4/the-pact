# The cleaner removes package links and shows git's reason

The cleaner takes a worktree that holds package links, and prints one line of git's own words when git refuses. How it works today is in [the cleaner](../cleaner.md#what-it-keeps). PACT-170.

## Decision

- **A package link doesn't keep its worktree** in the default mode. A package link sits below a `node_modules` folder, has no `.git` part in its path, and its target leads inside the worktree, judged both by the target's text and by the cleaner's own link walk. `remove` unlinks each one before git runs. Any other link keeps the worktree, and with `--recoverable` every link does.
- **A submodule git would refuse keeps its worktree at `show`**, judged by git's own test, with the hand removal printed, since a tag would only meet git's refusal. The exception is when, in the default mode, every submodule in it is settled ([ADR 0189](0189-the-cleaner-forces-git-past-a-settled-submodule.md)).
- **When git refuses to remove a worktree or delete a branch, `remove` prints one line of git's reason**: the last `fatal:` line, else the last `error:` line, else the first line with text, with paths made relative, URL credentials dropped, a cut, an escape, and quotes. It goes to chat only. The cleaner prints none of git's other output.

## Why

- With pnpm, every finished worktree has links. Keeping them all made the owner clean up by hand after each session, and a hand cleanup is where a recursive delete through a link happens.
- The threat that the keep stops is a link aimed at a share or outside the worktree. Such a link fails the target test. The test reads only listings and link targets, never a stat or a real-path call, so `show` never contacts a host.
- "git refused it" with no reason left the owner looking for a process that held the folder, when git had refused for a submodule.

## What each check stops

A guard names its attacker, so read this before changing one.

- **The attacker is outside input:** a link a clone commits, or one pnpm builds from a package's own metadata (`link:`, `file:`, aliases, `bin` names). Aimed at a share, it would send the Windows sign-in. Aimed outside the worktree, it would delete there.
- **Never a package link:** one named `.git`, since git reads files behind it as pointers, and a reparse point found only by the real-path test, since its target was never read.
- **Never a recursive delete through a link:** the cleaner unlinks the link itself.

## What was weighed

- **Package links outside `node_modules`,** such as a Python `.venv`. Not taken: they are kept as any link is.
- **An override for a worktree with a submodule** (#523). Not taken: forcing deletes the submodule's repository, which no list names.
- **A total budget over one worktree's links.** Not built, and accepted: crafted chains can slow `show`. Each walk stops at 40 hops and 4,096 steps.

## How this was decided

- **2026-12-05.** PACT-170, by [spec 0025](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0025-cleaner-package-links.md), which has the bad cases and is no longer in the repo. It loosened a keep on every link (#442, #454). PACT-175, the same day, let a settled submodule go.
- **2026-12-23.** PACT-407 rewrote the page to say what holds. It said the cleaner never forces, and gave git's line for a refused worktree only.
