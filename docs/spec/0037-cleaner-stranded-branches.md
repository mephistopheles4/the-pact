# Spec: the cleaner finishes what it removes

Status: draft 3 (Standard tier, `PACT-267`), one pull request. Draft 2 took
spec round 1's findings, draft 3 Test round 1's (a submodule, S2). A delta on
[ADR 0124](../adr/0124-the-cleaner-removes-worktrees-with-fixed-commands-and-never-forces.md),
which lets only `git branch -d` delete a branch, and on the cleaner's "in use"
check. Every keep, tag and refusal not named here stays as it is. The spec
counts once it is on `main`.

- **Intent:** a finished worktree goes with its branch in one run, the report
  says what happened, and what earlier runs left behind can be cleaned up.
- **Business driver:** the owner's time. 185 `worktree-*` branches with no
  worktree sit on one machine; 183 hold nothing that isn't on a remote.
- **Trade-off: reliability (leftovers go) against safety (nothing is lost).**
  Safety wins each tie: a branch goes only when git would delete it or its tip
  is on a remote-tracking ref, and a session counts as gone only when its
  process provably is.

<!-- toc -->

- [S1 What was seen](#s1-what-was-seen)
- [S2 Deleting a branch](#s2-deleting-a-branch)
- [S3 Stranded branches](#s3-stranded-branches)
- [S4 A status file whose process is gone](#s4-a-status-file-whose-process-is-gone)
- [S5 Acceptance claims](#s5-acceptance-claims)
- [S6 Docs, rollout, rollback](#s6-docs-rollout-rollback)
- [Left out](#left-out)

<!-- /toc -->

## S1 What was seen

1. `git branch -d` compares a branch with its upstream, or with the main
   worktree's `HEAD` when it has none. With local `main` behind `origin/main`, a branch whose
   tip is on `origin/main` is refused. The folder is gone by then, and the
   item counts as left.
2. The cleaner lists worktrees, so a branch with no worktree is never offered.
3. Claude Code's status file, `~/.claude/sessions/<pid>.json`, outlives a
   stopped process until a later start clears it.
4. The file's `pidDomain` says where its pid means something:
   `win32:<host name, lower case>` on Windows, `linux:<machine id>:<namespace>` on
   Linux, from `/etc/machine-id`, trimmed, and the `/proc/self/ns/pid` link. Inside a sandbox with its own pid
   namespace, every pid outside reads as gone while the link differs.

## S2 Deleting a branch

One function deletes a branch, for a removed worktree, an overridden one and a
stranded branch (S3).

1. Its ref must still be at the tip the run read.
2. `git branch -d <branch>`, as today. If git deletes it, done.
3. If git refuses, the branch still goes when all of these hold:
   - at least one remote-tracking ref holds that tip: `rev-list
     --max-count=1 --not --remotes --not <tip>` succeeds and prints nothing;
   - no worktree has it checked out, by a fresh `git worktree list`, and no
     rebase or bisect in the main worktree or a linked one names it: the full
     ref in `rebase-merge/head-name`, `rebase-apply/head-name` or
     `rebase-merge/update-refs` (the branches `git rebase --update-refs` will
     move), or the short name in `BISECT_START`. A read that fails counts as
     held, and so does a main worktree whose `.git` is no folder (a submodule):
     its state sits elsewhere, so every stranded branch there is kept.

   Then `git update-ref --no-deref -d refs/heads/<branch> <tip>` runs: git
   deletes the ref only if it is still at `<tip>`. `git config --local
   --remove-section branch.<branch>` follows, as `branch -d` would do, its
   result ignored.
4. Otherwise the branch stays, with the first reason that holds:
   - `it moved since the read` (a ref that can't be read included)
   - `whether a remote holds its commits could not be read`
   - `it holds commits on no remote, and git does not count it as merged`
   - `another worktree, a rebase or a bisect uses it`
   - `git refused it`, with git's `git said:` line under it, as today

`-D` and `--delete` are still never passed: they would delete a branch that
moved after the read.

**The count.** A worktree whose folder and record went counts as removed,
whatever its branch did. When step 3 deleted the branch, its line reads
`worktree <name>: removed; branch <branch> was at <full tip>`. When the branch
stays, it reads `worktree <name>: removed; branch
<branch> kept: <reason>`, and an override's line gains the same words. The
exit is then 0 when nothing else was left. Its session stays on the list while
the branch does, as today.

## S3 Stranded branches

`show` lists, after the worktrees and gone sessions, each local branch named
`worktree-<folder>`, `<folder>` a name the cleaner reads, when nothing is at
`.claude/worktrees/<folder>`, git lists no worktree there, S2's check finds
nothing using the branch, and it isn't the default branch or a symbolic ref.
`--worktree <folder>` narrows to it.

- Tip on a remote-tracking ref:
  `stranded branch <branch> at <short tip>: its worktree is gone, every commit is on a remote`
  then `  tag <tag>`.
- Otherwise the same head, then `  kept: it holds commits on no remote`, with no tag and no
  override.

The tag covers the repository, the branch and its full tip. `remove --yes`
with it reads again and deletes the branch by S2: `stranded branch <branch>:
deleted; it was at <full tip>`, counted as removed, or `stranded branch
<branch>: left: <reason>`, counted as left.

With `--recoverable`, a main worktree whose config names a program keeps every
stranded branch, as it keeps every worktree: the block ends `  kept: <that
reason>`, with no tag. The flag joins the tag.

A gone worktree's session stays on the list while its branch is there, so it
gets its own tag from the next `show`, after the branch went.

`show` reads every branch in two git calls and looks for what uses them once;
`remove` looks again before each delete. Budget: `remove` of 185 branches in
under two minutes on the owner's machine. Each delete stands alone, so a run
cut short leaves the rest for the next one.

## S4 A status file whose process is gone

The sessions read drops a status file when all of these hold:

- its `pid` is a positive whole number and the file is named `<pid>.json`;
- its `pidDomain` equals the cleaner's own, built as S1.4 says, with
  `<platform>:<host name, lower case>` on macOS; when a part of it is empty or
  can't be read, no file is dropped;
- signal 0 to the pid fails with `ESRCH`.

Anything else is as today: a live or reused pid, no `pidDomain` (an older
Claude Code), another machine, container, sandbox or an earlier boot's
namespace, or a check that fails for another reason all keep the worktree.
The wait after a stop uses the same read. macOS's form is not confirmed, so
there C6 proves the code and not the form: if it differs, worktrees stay in
use, as today. An issue filed when this merges asks for one real value from a
Mac.

## S5 Acceptance claims

- **C1** With local `main` behind and the tip on `origin/main`, `remove
  --yes` removes the worktree and its branch, prints the branch's full tip and
  exits 0.
- **C2** A branch with a commit on no remote that git refuses stays; the
  worktree counts as removed, the line says why, and the exit is 0. The same
  on the override path.
- **C3** The fallback deletes nothing when the branch moved, when another
  worktree, a rebase (`--update-refs` included) or a bisect uses it, or when
  there is no remote.
- **C4** `show` offers a stranded branch by tag and `remove` deletes it. A
  moved tip reads as changed. One holding commits on no remote gets no tag.
- **C5** A `worktree-*` branch that is checked out anywhere, whose folder is
  still there, or that is the default branch is not offered, nor is any in a
  submodule.
- **C6** A status file with a gone pid and the cleaner's own domain no longer
  keeps its worktree.
- **C7** Each doubt in S4 still keeps it.
- **C8** No call passes `-D` or `--delete`.
- **C9** With `--recoverable`, a tag from a run without it deletes no stranded
  branch, and a main worktree whose config names a program keeps them all.

Each claim has its test in `gate/tests/cleaner.test.mjs`, run on Linux, macOS
and Windows by CI's three jobs.

## S6 Docs, rollout, rollback

`docs/cleaner.md` (with what to do about each kept branch), the threat model's
cleaner line and `docs/reference.md` change with it, and ADR 0198 amends
0124's "only `git branch -d`". The change reaches a machine with the next
install, the owner's go-ahead; until then the installed cleaner is as before.
After it, a session runs `show` in the repository the driver names and, as a
checkpoint, `remove --yes` with its tags: about 183 branches offered and 2 kept. Rolling back is installing the
version before. A deleted branch comes back with `git branch <branch> <tip>`
while a remote-tracking ref still holds the tip.

## Left out

- A stranded branch merged into local `main` and on no remote: it is kept, since
  only a remote outlives the machine.
- Branches not named `worktree-*`: the cleaner can't tell whose they are.
- The tip of a remote-tracking ref whose remote branch is gone: it counts as
  on a remote until a prune, as the cleaner's commit check already counts it.
- Grimoire's own cause, a refused start that leaves its worktree: GRIM-358.
- Telling a reused pid from its first owner: it keeps the worktree.
