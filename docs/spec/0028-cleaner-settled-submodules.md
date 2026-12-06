# Spec: the cleaner removes a worktree whose submodules are settled

Status: draft 3 (Standard tier, `PACT-175`), one pull request, stacked on
PACT-183's. Draft 2 took spec round 1's findings (executability-lens F1 to
F7, unstated-lens H1, M1, M2, L1, L2); draft 3 takes round 2's
(adversarial-lens F1 to F7). A delta on
[0025](0025-cleaner-package-links.md) S5 and on
[ADR 0151](../adr/0151-the-cleaner-forces-only-on-an-override-tag.md): a
worktree that holds a submodule is still kept, unless every submodule in it
is settled (S2). A settled worktree gets a yes tag, and `remove` runs git's
own `--force` on it, once. Every other keep, tag, override and refusal stays
as it is. The spec counts once it is on `main`.

- **Intent:** a finished worktree of a repository with a submodule goes the
  way any finished worktree goes, through `show`, a yes and `remove`, when
  removing it loses nothing that git or a remote doesn't hold.
- **Business driver:** the owner's time. Every worktree of a site repository
  holds its styles submodule, so the cleaner keeps them all and hands the
  owner a `git worktree remove --force` to run by hand; sessions may never
  force a removal, so finished worktrees pile up. The driver is the issue's;
  the project names none of its own.
- **Trade-off: reliability (finished worktrees go) against the rule that a
  forced removal needs the owner's override (ADR 0151).** The cleaner passes
  `--force` on a yes, but only after its own reads show that the force
  deletes nothing git's own check would have protected (S2), and it reads the
  worktree once more just before (S4). Anything the cleaner can't show
  settled stays kept, as now.
- **Trade-off: performance for the check.** `show` walks each populated
  submodule's git folder and runs five git reads in it, for each worktree
  that reaches the check. No budget is set; the walk lists the git folder's
  files once, and the status collapses untracked and ignored folders.
- **The lead's narrowing (PACT-175):** `--force` covers only what the
  submodule case needs. A locked worktree is never removed by it, and neither
  is anything the existing checks keep (C3, C7). The lead confirmed the
  reading: the lock Claude Code writes for a stopped background session is
  lifted as today; every other lock keeps the worktree, with no tag.

<!-- toc -->

- [S1 What was seen](#s1-what-was-seen)
- [S2 A settled submodule](#s2-a-settled-submodule)
- [S3 show](#s3-show)
- [S4 remove](#s4-remove)
- [S5 What each check stops](#s5-what-each-check-stops)
- [S6 Bad cases each check is seen to catch](#s6-bad-cases-each-check-is-seen-to-catch)
- [S7 Acceptance claims](#s7-acceptance-claims)
- [S8 Docs, rollout, rollback](#s8-docs-rollout-rollback)
- [Left out](#left-out)

<!-- /toc -->

## S1 What was seen

Probed with git 2.39 in the gate's Linux image, on a worktree whose
submodule was initialised inside it:

1. **Where the submodule's history lives.** Its `.git` file names
   `<repo>/.git/worktrees/<name>/modules/<submodule name>`, inside the worktree's admin
   folder. `git worktree remove --force` deletes that admin folder, so a
   removal deletes the submodule's whole repository: every commit, branch,
   stash and reflog in it that no remote holds.
2. **git's refusals.** Without `--force`, git dies "working trees containing
   submodules cannot be moved or removed". With one `--force` it removes the
   worktree. On a locked worktree one `--force` dies "cannot remove a locked
   working tree"; only two remove it (`git help worktree` says the same).
   One `--force` also skips git's check for changed and untracked files.
3. **What the worktree's status shows.** With `--ignore-submodules=none`, a
   submodule holding an untracked file, a changed file or a HEAD other than
   the commit the index records reads ` M <path>`, even with
   `submodule.<name>.ignore=all` and `diff.ignoreSubmodules=all` set. Ignored
   files inside a submodule show only in the submodule's own status.
4. **A commit no ref holds.** A commit made in the submodule on a detached
   HEAD, then left by a checkout, is missing from `rev-list --all` and found
   with `--reflog`.

## S2 A settled submodule

The route starts where 0025 S5 keeps a worktree for a populated submodule (a
gitlink in its index whose path holds a `.git` entry), in a run without
`--recoverable`. Every check before that point in `readAll` has run and kept
nothing: in use, a link (but package links), a folder or branch name the
cleaner does not read, commits found nowhere else on a detached head, the
`.git` pointer, and the nested `.git` check, which already requires each
submodule's `.git` to be an entry the cleaner's walk listed (so no link on
the way to it) whose pointer names a folder under `<main>/.git` with no link
on the way. Commits found nowhere else on a branch still mean no yes tag. A
`modules` folder with no populated submodule (`submodulesOf` returns `[]`)
is kept as today.

Instead of being kept there, the worktree is read on and gets a yes tag only
when all of these hold. The first that fails keeps it, with the S3 line
named in brackets.

**Before any git call reads a submodule** (by listings and small reads
alone; before this change no git call read these git folders, since the
worktree was kept before its status):

1. **Lock** [locked]. No lock, or the lock Claude Code wrote for a stopped
   background session (`isSessionLock`). Any other lock keeps it.
2. **No unseen files** [unseen]. Each gitlink in the index that is not
   populated has an empty or missing folder. git reads nothing in it, and
   `--force` deletes what is there.
3. **Its git folders sit in the admin folder.** Each populated submodule's
   git folder, as its `.git` file names it, is inside `<admin>/modules`
   [outside]. `<admin>/modules` is no link, and no git folder is inside
   another [admin]. Every entry under `<admin>/modules`, read by
   listings alone and never followed, is a folder on the way to one of them
   or one of them [admin]: a git folder there that no populated submodule
   uses, such as one left by `git submodule deinit`, would go with the admin
   folder unread.
4. **Each git folder can be read through** [git folder]. Walked as the
   worktree is (`walkTree`: listings, links never entered, the real-path test
   for reparse points), it holds no link and no `.git` entry, and no
   `commondir`, `objects/info/alternates` or `info/grafts` file, any of which
   would point git's reads, or git's forced delete, somewhere else (#442).
   Its `config` and `config.worktree`, read as files by `git config --file
   <f> --no-includes --list`, hold no include, no value naming a network
   path [git folder], and no `core.worktree` but the submodule's own folder
   [elsewhere].
5. **No submodule or worktree of its own** [nested], [worktrees]. No git
   folder holds a `modules` or a `worktrees` folder.

**The worktree's status** then runs as today, with `--ignore-submodules=none`
added on every run and, when it holds submodules, `-c protocol.allow=never`,
so no read can fetch.

6. **The worktree is clean** [changed]. Its status lists no changed and no
   untracked file. This covers a submodule holding a changed or untracked
   file, a submodule whose HEAD is not the commit the index records, and the
   files `--force` would delete in the worktree itself. The flag changes no
   other worktree's status, since it matters only for a gitlink.

**Then in each submodule**, by git calls through `makeGit`, `-C` the
submodule's folder, each with `-c protocol.allow=never`:

7. **git reads this folder** [elsewhere]. `git rev-parse --show-toplevel` is
   the submodule's own folder: a `core.worktree` in its git folder would
   point every read below at another folder.
8. **A remote** [no remote]. `git for-each-ref --format=%(refname)
   refs/remotes/` prints at least one ref.
9. **Every commit is on a remote** [commits]. `git rev-list --all --reflog
   --not --remotes` prints nothing: every commit a branch, tag, stash, replace
   ref, HEAD or HEAD's reflog holds is on a remote-tracking ref.
10. **No hidden edits** [hidden]. `git ls-files -v` marks no entry
    assume-unchanged or skip-worktree: git can't say what those hold. Each
    gitlink in its own index that is not populated has an empty or missing
    folder [unseen].
11. **Clean by its own status** [sub changed]. `git status --porcelain=v1 -z
    --ignored --untracked-files=normal --no-renames --ignore-submodules=none`
    lists no changed and no untracked entry. Its ignored entries, folders
    collapsed, are listed in the block and covered by the tag.
12. **Each read succeeds** [read]. A listing that throws or a git read that
    fails keeps the worktree; it never makes the run unavailable.

With `--recoverable` nothing changes: a populated submodule keeps its
worktree before any status, as "a filter program could run".

## S3 show

- **Settled.** The facts gain `submodules`, a list sorted by path of
  `{ path, head, ignored }` (head the submodule's full HEAD hash, ignored its
  ignored entries, sorted), only when there are submodules, so every other
  tag is as it was. A commit, checkout or ignored file in a submodule after
  `show` reads as changed. The block gains, after the ignored files:
  `  submodules, clean, every commit on a remote; remove passes --force once for them:`
  with each path quoted, then, when any are,
  `  ignored in submodules, deleted with the folder:` with each as
  `"<submodule path>/<entry>"`.
- **Kept.** The block is today's (`kept: holds a submodule, which git will
  not remove without --force`, the hand removal, the submodules), with one
  line after the kept line naming the first failure:
  - [locked] `  not settled: it is locked, and not by a stopped session`
  - [unseen] `  not settled: submodule folder "<path>" holds files git does not see`
  - [outside] `  not settled: the git folder of submodule "<path>" is outside the worktree's admin folder`
  - [git folder] `  not settled: the git folder of submodule "<path>" holds a link, or a file that points git elsewhere`
  - [admin] `  not settled: its admin folder holds something other than its submodules' git folders`
  - [nested] `  not settled: submodule "<path>" holds a submodule of its own`
  - [worktrees] `  not settled: submodule "<path>" has worktrees of its own`
  - [changed] `  not settled: changed or untracked files, listed below`, and the
    block lists them as `changed files` and `untracked files`
  - [elsewhere] `  not settled: git reads another folder for submodule "<path>"`
  - [no remote] `  not settled: submodule "<path>" has no remote-tracking ref`
  - [commits] `  not settled: submodule "<path>" holds commits found nowhere else`
  - [hidden] `  not settled: submodule "<path>" holds edits git is told not to check`
  - [sub changed] `  not settled: submodule "<path>" holds changed or untracked files`
  - [read] `  not settled: a read failed while checking its submodules`
  It gets no tag and no override tag, as today.

## S4 remove

For a settled worktree whose fresh tag is in `--yes` (remove's own read, as
for every yes), in today's order: a finished session is stopped and its
folder waited on; then, new here, **a last read**: the folder is read once
more, as the override's last read is, and when its tag differs from the one
`remove` read (built without the sessions when one was stopped, as the
override's is) the worktree is left with `left, it changed since the read`
and nothing is unlocked or forced. Then package links are deleted, a stopped
session's own lock is lifted, and `git worktree remove --force <path>` runs,
the flag once, never twice and never `-f`. Then `git branch -d`, as today.
The report lines are today's. If git refuses, the left lines are today's,
with `git said`, and a lifted lock is put back.

- **The switch.** `removeCore` passes `--force` when the facts carry
  `submodules` and the run is not an override, or, as today, when an override
  listed files. An override never reaches a worktree with submodules (#523),
  so the two never meet, and `--force` appears at most once.
- No other worktree gains `--force`.
- A lock that is not a stopped session's keeps the worktree at `show`
  (S2.1). One taken after the last read meets git's own refusal of a single
  `--force` on a locked worktree.
- **A removal that fails part way** (a file held open on Windows) leaves the
  folder: the lines are today's ("the folder stays: remove it by hand"). The
  next `show` reads what is left as any worktree: a submodule `.git` file
  whose admin folder is gone fails the nested `.git` check and keeps it.

## S5 What each check stops

The threat model's scope: outside input (a clone's files) is in scope;
sessions and programs the owner starts are trusted, and a check against their
mistakes need not hold against an attacker (ADR 0175). A session's own git
config in the submodule (an excludes file that reads an untracked file as
ignored, say) is such a mistake, and is not guarded.

| Check | Stops |
| --- | --- |
| Changed or untracked files in the worktree or a submodule keep it | No attacker: a session's unfinished work, which `--force` deletes. |
| `--ignore-submodules=none` on the worktree's status and the submodule's | A clone's `.gitmodules` setting `ignore = all`, which would hide a dirty submodule from the status and let `--force` delete its files. Outside input. |
| A submodule's `.git` listed by the walk, its pointer under `<main>/.git` with no link (kept from #442, #454) | A clone's committed link or pointer that would point `git -C` at another repository, whose clean reads would vouch for a submodule they never read. Outside input. |
| Each git folder in `<admin>/modules`, walked before any git call reads it: no link, no `.git` entry, no `commondir`, alternates or grafts file; its config read as a file: no include, no network path, no `core.worktree` elsewhere | A session steered by outside text planting a junction or a redirect file there: git's reads would send the owner's sign-in to a share (#442), or git's forced delete would follow a junction out of the worktree. In scope. |
| `rev-parse --show-toplevel` is the submodule's own folder | A `core.worktree` in its git folder, a session's mistake or a steered session's, pointing the clean reads at another folder while `--force` deletes this one. |
| `-c protocol.allow=never` on every read of a submodule | A partial clone whose missing object would make a read fetch from the host a clone's `.gitmodules` names. Outside input. |
| A remote, and every commit on it, reflog included | No attacker: a session's commits in the submodule, on a branch, a stash or a detached HEAD, which the removal deletes with the admin folder. |
| The admin folder holds only the populated submodules' git folders, none with a `modules` or `worktrees` folder | No attacker: a git folder left by a `deinit`, a nested submodule's, or a submodule's own worktrees, whose history nothing reads before it goes. |
| Unseen files in a gitlink folder that is not populated, and hidden edits in a submodule, keep it | No attacker: what git does not read, which `--force` deletes. |
| The last read before `--force` | No attacker: work a stopping session writes after `remove`'s read, which git's own check no longer guards once forced. |
| A lock not a stopped session's keeps it; `--force` once | No attacker: a lock someone took to keep the worktree. |
| `--recoverable` keeps a populated submodule as before | No attacker: the owner's choice to keep what git does not hold. |

## S6 Bad cases each check is seen to catch

Each is a gate test on real git that fails if the check it names is taken
out. The fixture is the one the cleaner's tests already use on all three CI
jobs: a second repository as the submodule's source, added and initialised
with `-c protocol.file.allow=always` on those commands only, so the clone's
`refs/remotes/origin/*` hold its commits. Each case keeps the worktree with
its S3 line, gives no tag, and leaves the worktree, its admin folder and its
submodule's commits in place.

- **B1** An untracked file in the submodule [changed].
- **B2** A changed tracked file in the submodule [changed].
- **B3** A commit in the submodule on a new branch, then a checkout back
  [commits].
- **B4** A commit in the submodule on a detached HEAD, then a checkout back
  to the pushed commit: found only through the reflog [commits].
- **B5** A stash in the submodule [commits].
- **B6** `.gitmodules` sets `ignore = all` and the submodule holds an
  untracked file [changed].
- **B7** The worktree locked with a reason that is not a stopped session's
  [locked]; `remove --yes` with every tag `show` gave leaves it in place.
- **B8** A second git folder in the admin folder's `modules` that no
  populated submodule uses [admin].
- **B9** An untracked file in the worktree itself, beside a settled
  submodule [changed].
- **B10** The submodule's remote-tracking refs deleted [no remote].
- **B11** A file written in the submodule when the finished session that
  holds the worktree is stopped: `left, it changed since the read`, no
  unlock, no `git worktree remove` call.
- **B12** A link in the submodule's git folder [git folder] (on Windows a
  junction; skipped locally where no link can be made, never in CI).
- **B13** An `objects/info/alternates` file in it [git folder].
- **B14** `core.worktree` naming a clean checkout of the same commit, with
  an untracked file in the submodule's own folder [elsewhere].
- **B15** A skip-worktree entry with an edit in the submodule [hidden].
- **B16** A worktree of the submodule's own [worktrees].
- **B17** A second gitlink, not populated, whose folder holds a file
  [unseen].
- **B18** A replace ref grafting a pushed commit onto a local one, the
  reflog expired [commits].
- **B19** A submodule whose `.git` names the main checkout's git folder for
  it, outside the admin folder [outside].
- **B20** An `include.path` in the submodule's config, and a config value
  naming a network path [git folder]; `core.worktree` naming a missing
  folder [elsewhere], which git's own reads can't name.
- **B21** A gitlink in the submodule's own index, not populated, whose folder
  holds a file [unseen].

## S7 Acceptance claims

- **C1** A worktree whose submodule is settled: `show` prints the submodules
  line and a tag; `remove` with it removes the worktree, its folder, its
  admin folder and its branch, runs `git worktree remove` once with
  `--force` once, and leaves the submodule's source repository as it was.
  Run on all three CI jobs.
- **C2** Ignored files in the submodule are listed and covered by the tag:
  one added after `show` makes `remove` report the worktree changed and
  remove nothing; so does a commit made in the submodule after `show`.
- **C3** B1 to B21 each hold as S6 says.
- **C4** A worktree locked by a stopped session, its submodule settled: the
  lock is lifted and the worktree removed, as for any worktree.
- **C5** With `--recoverable` a settled worktree is still kept, as today.
- **C6** A worktree with no submodule gets the same tag and block as before
  this change, and no `git worktree remove` call but a settled one's
  carries `--force` without an override.
- **C7** The existing keeps still hold for a settled worktree: one that is
  in use is kept "in use", and one whose branch holds commits found nowhere
  else gets no yes tag.
- **C8** The tests that asserted 0025's keep for a clean, pushed submodule
  (#438 C5 and 0025 B9) assert it now for an unsettled one: their submodule
  holds an untracked file.

## S8 Docs, rollout, rollback

- `docs/cleaner.md`: What it keeps (the submodule bullet), Overriding a keep
  (submodule data stays a hard keep for the override), What it never does
  (`--force` for a settled submodule), and the header comment of
  `cleaner.mjs`. `docs/threat-model.md`'s cleaner line: it keeps what git
  keeps but a settled submodule, and forces either on an override or on a
  settled submodule. One ADR: the cleaner forces git past a settled
  submodule on a yes, amending ADR 0151. One dated log. Then
  `node docs/toc.mjs` and `node typecheck/check.mjs`.
- **Stop condition:** if the single `--force` on a locked worktree, or
  `--ignore-submodules=none` against `ignore = all`, behaves otherwise on a
  CI runner's git, the build stops and the lead and the owner decide.
- **Install:** the owner's, after the merge, once CI's three jobs pass on
  the merge commit, with the dry run first as AGENTS.md says. Then a session
  runs `show` on the stuck worktrees named in the issue and puts the RESULT
  counts in the record; their removal is a checkpoint as always.
- Rollback: revert the pull request and reinstall; submodule worktrees are
  kept again with the hand removal. Nothing is migrated and no state is kept.

## Left out

- An override for a submodule worktree that is not settled: still refused
  (#523). The hand removal stays the way.
- A submodule nested in a submodule: its `.git` entry keeps the worktree, as
  today (nested `.git` check), and a `modules` folder in a submodule's git
  folder keeps it (S2.4).
- Fetching to check a remote: the cleaner asks no remote; a remote-tracking
  ref is the last fetch's word, as for the worktree's own branch.
- No new ask rule: a settled removal goes on a yes, a checkpoint like any
  other removal; the override's two ask rules are unchanged.
