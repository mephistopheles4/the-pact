# The cleaner

The cleaner (`pact/tools/cleaner.mts`) removes leftover worktrees
under `.claude/worktrees/` and their local branches with its own fixed git
commands. It is a pact tool, off by default; turn it on by listing
`cleaner` in the `tools` key of `~/.pact/config.json`. ADR 0124 says
why it works this way, and ADR 0198 how it deletes a branch.

<!-- toc -->

- [Use](#use)
- [What it keeps](#what-it-keeps)
- [Commits that stay on the branch](#commits-that-stay-on-the-branch)
- [Overriding a keep](#overriding-a-keep)
- [With `--recoverable`](#with---recoverable)
- [The branch](#the-branch)
- [A stopped session's lock](#a-stopped-sessions-lock)
- [A finished session](#a-finished-session)
- [The session](#the-session)
- [What it never does](#what-it-never-does)
- [Exit codes](#exit-codes)
- [Deny rules](#deny-rules)
- [When it leaves something](#when-it-leaves-something)
- [Rolling back](#rolling-back)

<!-- /toc -->

## Use

```text
node ~/.pact/tools/cleaner.mjs show   [--recoverable] [--repo <dir>] [--worktree <name>]...
node ~/.pact/tools/cleaner.mjs remove [--recoverable] [--repo <dir>] [--worktree <name>]... [--yes <tag>[,<tag>]...] [--override <folder>=<tag>[,...]]
```

`remove` needs `--yes`, `--override` or both. In PowerShell, write the path as
`"$HOME/.pact/tools/cleaner.mjs"`, and give `--override` with
`--repo`: `node "$HOME/.pact/tools/cleaner.mjs" remove --repo <dir> --override <folder>=<tag>`.
In Antigravity, the rendered rules file names the cleaner by its literal path
(`node <home>/.pact/tools/cleaner.mjs show`) so commands stay prefix-matchable
without `$HOME` expansion. The dry run warns once that the rules file then holds
your literal home path, however many tools it names. A home path with characters
the install can't quote falls back to `"$HOME/.pact/tools/cleaner.mjs"`, which
Antigravity can't match by prefix.

**In Codex,** `show` can't run inside the sandbox, which keeps your home folder
read-only: the cleaner makes its run folders and writes its show list there. So
while the cleaner is on and Codex is installed to, the install writes
`~/.codex/rules/pact-cleaner.rules`, which lets Codex run `show`, with any
options after it, outside its sandbox with no prompt. `remove` has no rule, so
Codex asks first. Codex's rules match no path written with `~` or `$HOME`, so
the rule and the rendered rules file both name the cleaner by its literal path,
with the same dry-run warning. A home path the install can't quote, or a rules
file that is a link, gets no rule: the dry run warns, and Codex asks before
`show` too. Run `show` as its own command: chained to one no rule allows, it
stays in the sandbox. The rules file also names the Node that ran the install
as the only one Codex takes by its path ([install.md](install.md)). `show` can start a program a repository's own config
names, such as a filter, so there that program runs outside the sandbox too
([threat model](threat-model.md)).

The ask rule on the override matches any text that holds `cleaner.mjs` or `cleaner.mts`,
`remove` and `--override` in that order, unsplit (see
[Overriding a keep](#overriding-a-keep)).

- `--repo` is any folder in the repository; the default is the current
  folder.
- `--worktree` narrows the run to the folder names given: letters and
  digits in any script, combining marks, `.`, `_`, `-`, `+` and `@`,
  starting with a letter, a digit or `_`.
- `show` names back each linked worktree directly under
  `<main>/.claude/worktrees/` (whether created by Claude Code or an
  orchestrator across harnesses): its branch and tip; its changed, untracked and
  ignored files (20 names each, then a count); a lock; a folder already gone;
  the stash entries made on its branch, by ref. Linked worktrees outside
  `<main>/.claude/worktrees/` (such as Antigravity's
  `~/.gemini/antigravity/worktrees/` or Codex's `.codex/worktrees/`) are left
  untouched; remove those through the harness UI or in your own terminal. Each
  block ends with a tag. A block with a soft risk also prints an override tag,
  a warning and an undo line (see [Overriding a keep](#overriding-a-keep)).
  When candidates exist, `show` opens with a `SUMMARY:` line giving counts by
  kind (removable, kept with reasons, needs override), prints every kept and
  override block in full, and prints a sample of at most 5 removable blocks
  (`and <N> more removable` when capped, with how many of those hold ignored files). It writes the complete list of blocks,
  override pairs and tags to a per-repo file under the home folder
  (`~/.pact-cleaner-show-<12-hex>.txt`, mode `0600`, refusing symlinks) and
  prints `LIST: ~/.pact-cleaner-show-<12-hex>.txt`. When more than 5 removable
  candidates exist, stdout's `RESULT: shown <n>` omits the inline tag list; with
  0 candidates, `show` writes `RESULT: shown 0` to clear stale tags.
- `remove --yes` takes tags from `show` (from stdout or its list file). It
  checks each tag against the per-repo show list file (refusing symlinks), reads
  everything again and removes a worktree only when its fresh tag is among them,
  then deletes its branch ([The branch](#the-branch)), only when git exited 0
  and the folder is gone. It deletes a stranded branch the same way. Any tag
  not in the show list file (or when the file is missing) is not removed and
  counts toward `changed`.
- `remove --override` takes a folder and its 16-hex override tag, as
  `<folder>=<tag>`, comma between pairs, checked against the per-repo show list
  file the same way. It is the only way past a
  refusal to remove a worktree, but for [settled submodules](#what-it-never-does).
- `--recoverable` keeps more, so that only what can be recovered goes (see
  [With `--recoverable`](#with---recoverable)). Give it to both commands: a
  tag from a run without it never passes a run with it.

The cleaner needs no Claude Code. With no `~/.claude` folder and no `claude` on
`PATH`, `show` and `remove --yes` still work, also when run from a worktree
outside `.claude/worktrees/`.

The rules file's cleaner line names `show` and `remove`; `show`'s own
last lines tell the rest: show you the summary, kept and override blocks, and
sample as printed, in a fenced code block, in chat only, so no name's marks can
restyle it, give a record only the result line's counts, never the tags or the
blocks, and run `remove --yes` with tags from that show run (from the output or
its list file), `--recoverable` or not, as a checkpoint; with an override tag,
a third line, a step kept for the owner, says who may pass it.

## What it keeps

- **In use:** a worktree that is, or holds, the `cwd` of a Claude Code
  session status file (`~/.claude/sessions/*.json`, on the system the cleaner
  runs on), or the cleaner's own cwd, compared both as written and by real
  path, so a link either way still keeps it. A path written with two leading
  separators or under `/net` (in any case on macOS, where `/Network/Servers`
  counts too; not on Windows), or one that reaches such a path through a link
  or a chain of links, through a link whose target is not a plain local path
  (on Windows, a path from a drive letter or a relative one with no drive;
  elsewhere, any path without two leading separators), or through more than 40
  links, or one the cleaner can't walk with certainty (a folder it can't list,
  a link it can't read, names that differ only in case), is compared as
  written and never resolved on disk; a device prefix before a drive letter
  counts as the plain drive path. A sessions folder that can't be listed, or a
  status file that doesn't read as JSON with a string `cwd`, makes the run
  unavailable; a link in either place is read through. A Windows
  run doesn't see WSL sessions, or the other way. Live Codex or Antigravity
  sessions in other processes are not detected as in use. Finished sessions:
  [below](#a-finished-session).
- **Not in use: a status file whose process is gone.** The file outlives a
  stopped process, so it holds nothing once all of these are true: it is named
  for its `pid`, no such process runs, and its `pidDomain` is the cleaner's
  own (the host name on Windows; the machine id and the pid namespace on Linux;
  only `darwin` on macOS). A live or reused pid, no `pidDomain`, or one from
  another machine, container, sandbox or WSL start keeps the worktree; the next
  Claude Code start there clears the file. The macOS value names no machine, so
  with a home folder shared between two Macs, a session running on the other Mac
  can read as gone here. Its uncommitted files still stop a
  yes, but a clean worktree can go from under it, with its ignored
  files, even when that session has locked it. Don't run the cleaner while the
  other Mac has sessions open.
- **Commits found nowhere else, on a detached HEAD:** a worktree whose
  detached HEAD has commits on no branch and no remote. After the folder
  goes, nothing would name them. On a branch the same commits don't keep the
  worktree ([Commits that stay on the branch](#commits-that-stay-on-the-branch)).
- **A branch name outside** letters and digits in any script, combining
  marks and `. _ / - + @`, starting with a letter, a digit, `.` or `_`: the
  cleaner can't read its commits safely, so it keeps the worktree and the
  branch.
- **A folder that is a link, or a folder name outside** the `--worktree`
  set: it would be read through the link, or its name, with a space, a
  control, format or direction character or other punctuation, could pass
  for the cleaner's own words.
- **The default branch:** `origin/HEAD`'s target, or `main` and `master` when
  that is not known. Its worktree goes; the branch stays.
- **A link anywhere inside, in every run**: "holds a link: remove the
  link itself first, never with a recursive delete, then the folder by hand".
  Package links are the exception in the default mode: a link
  with a `node_modules` folder in its path, no part of the path named `.git`,
  that the listing showed as a link, and whose target, read as text and by
  the cleaner's own link walk (listings and link reads only, never a stat or
  a real-path call), leads to a place inside the worktree other than its
  root. When every link is one, the block says "package links: `<n>` inside
  node_modules; remove deletes each link itself, never what it points to",
  and `remove` deletes each link with one unlink before git runs. One link
  that is not, a `node_modules` folder that is itself a link, or
  `--recoverable` keeps the worktree as above.
- **A submodule git would refuse, in every run**: "holds a submodule, which
  git will not remove without --force". The test is git's own: a `modules`
  folder in the worktree's admin folder, or a gitlink in its index whose
  folder holds a `.git` entry. A record whose folder is gone is kept for a
  `modules` entry in its admin folder too, read with no git run, so a
  submodule's git folder there is never deleted unread. The block lists the
  submodules and the hand removal: run git status in it and in each
  submodule first, since `--force`
  deletes their changed and untracked files; then, from the repository root,
  unlock it when locked, and run its `worktree remove --force` line.
  **A settled submodule is the exception** in the default mode:
  when every populated submodule is settled, the worktree gets a yes tag, its
  block says "submodules, clean, every commit on a remote; remove passes
  --force once for them", lists the submodules' ignored files, and `remove`
  runs `git worktree remove --force` once. Settled means, checked in this
  order, the first failure named on a `not settled:` line under the kept line:
  - no lock but a stopped session's;
  - no files in a gitlink folder that isn't populated;
  - each submodule's git folder sits in the admin folder's `modules`, and
    `modules` holds nothing else;
  - each git folder, walked before any git call reads it, holds no link,
    `.git` entry, `commondir`, alternates or grafts file, and no `modules` or
    `worktrees` folder; its config, read as a file, has no include, no value
    naming a network path, and no `core.worktree` but the submodule's folder;
  - no changed or untracked file in the worktree, by a status that no
    `.gitmodules` setting can make skip a submodule;
  - in each submodule: git reads that folder (no `core.worktree` elsewhere),
    it has a remote-tracking ref, every commit in it (branches, tags,
    stashes, HEAD's reflog) is on one, no edits are hidden from git, no
    gitlink of its own that isn't populated holds files, and its own status
    lists no changed or untracked file. A submodule's remote-tracking refs
    come from the host its `.gitmodules` names, which may not be the
    owner's.

  Every read in a submodule runs with `-c protocol.allow=never`, so none can
  fetch. Just before git runs, `remove` reads the folder once more and leaves
  it, "left, it changed since the read", if anything differs.
- **A `.git` file that doesn't name its own folder, in every run**: "its
  .git file names another git folder". The worktree's root `.git` file must
  name its own folder under `<main>/.git/worktrees/`, whose `gitdir` names it
  back and whose `commondir` names the main repository's `.git`, read with no
  git run and only from small regular files. The check runs before any git
  call in the worktree, since git's setup probes the folder the file names, so
  a file naming a share would send your sign-in there.
- **Config that points git's first read elsewhere, in every run**: "its git
  config includes another file, names a network path, or is a link", or, for
  any `core.worktree`, "its config points git at another folder". git loads
  the repository's `config` and the worktree's own `config.worktree` at its
  first call in the worktree, includes and all, so the cleaner reads both
  first, as files with no includes, from the main worktree. A network path
  here is a value opening with two slashes or `\??\` (no drive after it),
  or under an autofs root. The repository's config is loaded by git's own
  reads in the main worktree before this check, which covers only the
  linked worktrees.
- **A `.git` entry below its root, in every run**: "holds a .git entry
  below its root, which git does not see". A file or folder named `.git` in any
  letter case that is not a populated submodule's `.git` as git sees it: a
  gitlink in the index with a `.git` file naming a folder under the main
  repository's `.git` (no part of the way there a link). Any other entry, a
  git folder inside the worktree included, keeps the worktree. Listed under
  ".git entries". The keep is decided from the index alone, before `git
  status` runs, because status probes the folder a nested pointer
  names; so the block names the entries and not the changed or untracked
  files. Each one is a repository or a stray folder whose history and files go
  with the folder if it is removed by hand.
- **A walk that fails** keeps that worktree alone, in either mode: "a read
  failed, so it is kept".
A kept worktree has no tag, so `remove` can't take it.

## Commits that stay on the branch

A worktree whose branch holds commits found nowhere else, on no other branch
and no remote, goes on a plain yes. `remove` deletes the folder, never with
`--force`, and leaves the branch where it was. The block says `branch <b> stays
with its <n> commits, found nowhere else`, and the report `removed; branch <b>
kept with <n> commits`. Both print the [undo line](#overriding-a-keep), which
adds the worktree again.

- **With a soft risk beside the commits** (a changed or untracked file, or a
  lock that is not a stopped session's), it has no yes tag and needs the
  override.
- **With a submodule, edits git is told not to check, or a failed override
  read,** it is kept with no tag, and the block says why. For a submodule, push
  the branch, then run `show` again.
- **With `--recoverable`** it goes the same way: the flag keeps a worktree with
  ignored files, so the undo line restores all but the worktree's own reflog,
  refs and config.
- **What the cleaner can't see:** a live Codex or Antigravity session in the
  folder, a Claude Code session in WSL, a container or on another Mac, or any
  session whose own folder is elsewhere. A yes takes a clean folder from under
  it, ignored files included.

The branch needs nothing more. When its name starts with `worktree-`, later
runs list it as a [stranded branch](#the-branch), kept and with no tag, so there is
nothing to answer.

## Overriding a keep

`remove --override` removes a worktree git would refuse, after `show` named
everything that goes. It is never on by default, and a yes alone is never an
override.

**The soft risks.** Each gets a warning and an override tag:

- changed or untracked files (every one, listed, no folder collapsed);
- a lock that is not a stopped session's (the override lifts it).

**The hard keeps.** A worktree holding one gets no override tag:

- **In use:** removing it pulls the folder from under a live process. Stop
  the session first.
- **A link, a link or `.git` entry in the walk, or a pointer naming
  elsewhere:** the warning can't say what a forced removal would delete or
  which host it would touch.
- **Submodule data:** a gitlink in the index, or a `modules` folder in its
  admin folder. Forcing past git's own check deletes a submodule's
  repository, which no list names. A settled one goes on a yes instead (see
  What it keeps).
- **Edits git is told not to check** (an assume-unchanged or skip-worktree
  entry): the cleaner can't list what they hold. The block says `no override:`
  and names the files, since a yes deletes those edits too. The worktree keeps
  its yes tag but gets no override tag, unless its branch holds commits found
  nowhere else: then it is kept with no tag.
- **A folder or branch name the cleaner doesn't read, or a read that
  failed:** it can't say what it would delete. A failed override read
  withholds the override tag, and a plain yes goes on as before, unless the
  branch holds commits found nowhere else.
- **Commits found nowhere else on a detached head:** no branch would hold
  them after the folder goes.
- **Every keep `--recoverable` adds.** The flag asks to keep what can't be
  recovered, so those worktrees get no override tag. A lock still can.

**The block.** For an item with an override tag, `show` prints, after the
branch line: a `WARNING:` line with the counts (`the override deletes <c>
changed and <u> untracked file(s) git holds no copy of`, and `the override
removes the folder; branch <b> keeps its <n> commits`), the lock line, the two
lists titled `lost if overridden (<n>)` with every changed and untracked name
and no cut, an undo line, the yes tag line (`a yes alone leaves it, git
refuses`; absent when the branch holds commits found nowhere else) and the override tag line, which repeats the counts so that a cut
display still states the loss. Ignored files are named by folder as before,
and are lost too. A lock the override does not lift prints `locked, git will
refuse`; one it lifts prints `locked, its holder is not named: the override
lifts the lock`.

**The undo line.** It names a command to run from the repository root, with
full hashes. With changed or untracked files it says `undo: none; the files
above are gone for good`, then what is not restored. Otherwise it is `git worktree add` on the branch
that stays, `git worktree add -b <branch> ...` when the branch is to be
deleted, or `--detach` on a detached head. Each says what it does not
restore: ignored files, the worktree's reflog, refs and config, the branch's
reflog and upstream (the `-b` form) and the lock. The undo command runs the
repository's own hooks and checkout filters. Nothing brings back a deleted
changed or untracked file: a backup would run a `git add` or `git stash
create`, and with it any filter a session set, so there is none.

**Who may pass it.** The owner, in their own words in the chat of the session
that runs `remove`, saying to remove it anyway, after that session showed the
block: never a lead's pick, a relayed or quoted message, a start prompt or a goal. `show`
prints that rule with any override tag, and `remove` prints it first whenever
`--override` is given; by then the run is already going, so that is a
reminder, not a control. An override tag stays valid across runs while every
fact holds, including each listed file's size, change times and inode; on FAT
and exFAT drives it binds size and modified time only. Give `--repo <dir>`
with `--override`, so the permission prompt shows the repository.

**The ask rule.** In Claude Code, the install adds a permission ask rule on `remove
--override`, in `Bash(...)` and `PowerShell(...)` forms, to `permissions.ask` so Claude Code asks
you before the command runs, even in auto mode. In Codex and Antigravity, the
install writes the same rules, `cleaner-override` and `cleaner-override-mts`, into the cross-harness guard
hook (`~/.pact/guard/rules.json`), where Antigravity prompts (`force_ask`) and
Codex denies (telling the session to ask you to run it in a terminal). It is a
speed bump, not a boundary: in Claude Code an
installed mod or permission-prompt tool can approve the call past it with no
prompt unless managed settings or a Team or Enterprise login is in place, and a
spelling outside its pattern gets past it.

**The last read.** Before it lifts a lock or forces anything, `remove` reads
the folder once more, from a fresh worktree list and fresh sessions, in the
order the first read ran. A hard keep that now holds, or any fact that
differs, leaves the worktree: `left, it changed since the read`. That read
also stops the removal when the folder, `.claude/worktrees` or `.claude` is a
link. Nothing is checked between it and the forced call, since the machine's own
programs are trusted ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)):
a file made in that window is lost unnamed, and a link swapped in within it
can make git's forced delete reach outside the worktree.

**`remove`'s lines go to chat only.** A record gets the RESULT counts, never
the tags or the lines.

**What a forced removal does.** `git worktree unlock` for any lock, then `git
worktree remove --force` when there are listed files, or a plain `git
worktree remove` otherwise; `--force` is never given twice, so git's own lock
check still holds at removal time. For a settled worktree, `remove` lifts
only a stopped session's lock and passes `--force` once. On a refusal, the lock is put back with its
old reason and the report says `some listed files may already be gone` when
files were listed. The branch then goes or stays as
[The branch](#the-branch) says.

## With `--recoverable`

With the flag, a worktree is also kept, with no tag, when it holds any of
these. Its block gives the reason and lists the names (20, then a count):

- **Changed or untracked files**: "holds changed or untracked files". git
  refuses these too, but its own check can trust a cache in the worktree's
  index, which a session can write.
- **Ignored files**, such as `.env`, which are not in git:
  "holds ignored files, which are not in git".
- **A program a session could have set**: a `filter.`, `lfs.` or `hook.` key
  of `local` or `worktree` scope in the worktree's config or the main
  worktree's (where `git branch -d` runs), a file that config includes
  counting as its includer's scope; a config read that fails; or a populated
  submodule, a gitlink in the worktree's index with a `.git` entry at its
  path. "a filter program could run". No `status` runs for such a
  worktree, and no git call runs inside a submodule. A key set in global,
  system or command scope doesn't keep it: a writer there already reaches
  every git call you run.
- **A submodule path that goes through a link**, read without following it:
  "a submodule path goes through a link". **A submodule folder that isn't
  populated but holds files**, which git reads nothing of: "a submodule
  folder holds files git does not see".
- **Edits git is told not to check**: an assume-unchanged or skip-worktree
  entry. "hides edits from git".
- **A work tree set in its config**, a `core.worktree` key of `local` or
  `worktree` scope, which would point the cleaner's reads at another folder:
  "its config points git at another folder". (The `.git` file check runs in
  every run now; see above.)
- **A read that fails** for that worktree, or a record git calls prunable
  over a folder still there: "a read failed, so it is kept". The rest of the
  run goes on.

A program or work tree the main worktree's config names keeps every
worktree, a folder already gone included, since `git branch -d` runs there.

Every git call then also carries `GIT_NO_LAZY_FETCH=1`, so git fetches no
missing object. (The three pins, `-c status.showUntrackedFiles=normal`,
`-c core.checkStat=default` and `-c core.trustctime=true`, are on in every run.) The flag needs git 2.45 or later; below it, the run is
unavailable.

The walk for links and `.git` entries runs before these keeps, and before any
git call in the worktree, so a worktree that holds a link is kept for it
without git reading it. Then come the main worktree's config keep (it reads
nothing in the folder), the `.git` file check, and the `.git` entry keep,
which reads the index alone; only after those does `git status` run, so a
block kept for changed or ignored files names those files and no link or
`.git` entry.

What "recoverable" can't see: a link or `.git` entry made after the cleaner's
read and before git's removal, and whether git's removal walks into a junction,
which is unconfirmed on Windows (a junction to an empty folder, which git lists
nothing for, is now kept by the cleaner's own walk in every run); it trusts the local remote-tracking refs, so a
stale ref, or one a session wrote, can make unpushed commits read as pushed;
a commit reachable only through a reflog or a per-worktree ref goes with
the worktree; and index stat data a session forged, or `core.ignoreCase` on
a case-sensitive file system, can still make an edit or a file read as
clean.

## The branch

`remove` deletes the branch of each worktree it removes, and each stranded
branch named in `--yes`: a local `worktree-<folder>` with nothing at
`.claude/worktrees/<folder>` and nothing using it. `show` lists those last, as
`stranded branch <name> at <tip>: its worktree is gone`, with a tag when every
commit is on a remote. `--worktree <folder>` narrows to one.

A branch a worktree, rebase or bisect uses stays, in any letter case where the
file system folds case. Then `git branch -d` runs. It refuses a branch that
isn't merged into its upstream or the main worktree's `HEAD`, so a local `main` behind its remote
makes it refuse a branch already pushed. Then the branch still goes, by `git
update-ref -d` with the tip that was read, when a remote-tracking ref holds the
tip and no worktree, rebase or bisect uses it. The report gives the full tip:
`git branch <name> <tip>` brings it back while a remote-tracking ref holds it.
The branch's settings (`branch.<name>` in the repository's config) go too, as
they do with `git branch -d`, so `git branch <name> <tip>` brings back
the commits, not the upstream.

Otherwise the branch stays, and the worktree still counts as removed. The line
says why:

| Reason | What to do |
| --- | --- |
| `it holds commits on no remote`, with or without `and git does not count it as merged` | Nothing: the branch is safe where it is. To have the cleaner delete it, push it, then run `show` again. If nobody wants the commits, the owner deletes it by hand. |
| `it moved since the read` | Run `show` again. |
| `another worktree, a rebase or a bisect uses it` | Finish that first, then run `show` again. It also prints when git's state couldn't be read: if you find none of these, run `show` again. |
| `whether a remote holds its commits could not be read`, or `git refused it` | Run `show` again; git's line, when there is one, says more. |

`show` offers the branch again only when its name starts with `worktree-`; the
owner checks any other and deletes it by hand. In a submodule, or a repository
whose `.git` is not a folder, the cleaner can't tell what uses a branch, so
every stranded branch is kept and only `git branch -d` deletes one. The
cleaner trusts the local remote-tracking refs: one whose remote branch is gone
counts as a remote until a prune. With `--recoverable`, a main worktree whose
config names a program keeps every stranded branch. A gone worktree's session
stays on the list while its branch is there, and gets its tag from the next
`show`.

## A stopped session's lock

`claude --bg -w <name>` locks the worktree it makes, with the reason `claude
session <name> (pid <digits>)`. The cleaner calls a lock a *session lock* only
when its reason is exactly that, with the worktree's own folder name; any other
reason, or none, is an *other lock*. A session still running is kept as "in
use" before any lock is read, since its status file names the worktree as its
cwd, so a session lock here is a stopped session's, or a finished one's.

`show` says `locked by a stopped session; remove unlocks it` for a session lock (not a finished session's)
and, for any other, `locked, its holder is not named: the override lifts the
lock` when the block has an override tag (a soft risk, see
[Overriding a keep](#overriding-a-keep)), else `locked, git will refuse`; a yes
alone leaves it, git refuses. The tag covers the lock's reason,
so a lock added, dropped or changed after `show` reads as changed. `remove`
runs `git worktree unlock`, then the same unforced `git worktree remove`. If
git refuses, the cleaner locks the worktree again with the same reason, and
says `the lock was not put back` if that fails too. Neither the reason nor the
pid is ever printed.

## A finished session

A background session is **finished** when its status file, named `<pid>.json`,
says kind `bg`, status `idle`, an 8-hex `jobId` that opens its `sessionId`, and
a positive whole `pid`. Anything else is live.

A worktree is read on as free, its tag covering the jobId and pid,
when one finished session holds it, its lock carries that pid, and no other
status file carries its jobId or sessionId. It says `in use by a finished
background session; remove stops it first`. Otherwise it stays in use; with no `claude`
(from an absolute `PATH` entry), a line says so. On Windows, with no
`claude.exe` there, npm's `claude.cmd` counts when the
`@anthropic-ai/claude-code` package beside it names, in `bin.claude`, a `.js`, `.cjs`, `.mjs` or `.exe` file inside itself:
the cleaner runs that entry with its own Node, never the `.cmd`.

A plant must also rewrite the victim's status file and the lock, which any
owner process can; the tie stops only one that leaves them as written.

`remove`, in order:

1. On a yes, changed or untracked files: `left, git would refuse, so the
   session was not stopped`.
2. It reads the session again; a difference is `left, it changed since the read`.
3. `claude stop <jobId>` by absolute path, no shell, 30 s; a failure is `left, the session did
   not stop`.
4. It waits up to 15 s until no status file names the folder and the pid is
   gone (a failed read counts as held), else `left, the session stopped but
   still holds the folder; run show again`.
5. It reads the folder once more; a difference is `left, it changed since the
   read`. Then the removal. One change it can miss: an edit made meanwhile that
   git is told not to check, in a folder whose commits are all pushed.

The report line starts `session stopped, `.

## The session

After it removes a worktree, the cleaner takes the background session that
ran there off Claude Code's session list, the one `claude agents` and
Desktop's sidebar show, with `claude rm`. The conversation stays: `claude
--resume` lists it, and `claude --bg --resume <id>` continues it. Sessions
Desktop started itself are left alone. [ADR 0201](adr/0201-the-cleaner-takes-a-removed-worktrees-session-off-the-list.md)
has the reasons.

**The match.** Claude Code keeps a folder per background session,
`~/.claude/jobs/<short>/state.json`, naming the worktree it made. A worktree's
session is the one job whose `worktreePath` names that folder, compared as a
session's `cwd` is, while the folder is still there. Its `worktreeBranch` and,
for a finished session, the status file's `jobId` must agree. The job joins
the tag, so a job that appears, goes or changes since `show` leaves the
worktree as changed. A jobs folder, job folder or `state.json` that is a link
or the wrong kind, one over 64 KiB, or one that doesn't parse leaves every
session on the list; the run goes on.

Claude Code documents neither that file nor its fields, and points scripts to
`claude agents --json` instead. That list can't make the match: it names no
worktree and no branch, and a job's `cwd` there is the folder it was started
from, the repository's. So the cleaner reads the file for the match alone, and
takes the session's state from `claude agents --json --all`. The cleaner takes a job
only when its folder name is 8 hex digits equal to `daemonShort`, its `template`
is `bg` and its `sessionId` starts with those digits. If the form changes,
sessions stay on the list and worktrees still go.

**`show`** says, after the branch line, `its background session leaves the
session list after removal; its conversation stays in claude --resume`, or
`its session stays in the list: <reason>`.

**When a session stays,** these reasons need a word more:

- `more than one session names it`: two background sessions recorded the same
  worktree, so neither is taken off.
- `the session records disagree`: the branch the session recorded, or the
  finished session's id, isn't this worktree's.
- `it may still be running`: also printed when `claude agents` lists no such
  session.

To clear one by hand, check its worktree yourself, then run `claude rm <id>`.

**A session whose worktree is already gone** gets its own block: `gone
worktree <name>`, with a tag. A job counts when its path, normalised, is a
folder directly under this repository's `.claude/worktrees/`, nothing is at
that path, and git lists no worktree there. `remove --yes` with its tag takes
the session off and removes nothing else. While git still lists the job's
branch, the block says `its session stays in the list: its branch is still
there` and has no tag.

**`remove`,** after every removal, and only for a worktree it counts as
removed:

1. It runs `claude agents --json --all` once, by absolute path, no shell,
   30 s. The job's entry must carry the same `sessionId` and say `done` or
   `stopped`; else `it may still be running`. If its output can't be read:
   `the session list could not be read`.
2. It checks that git lists no local branch of the job's branch name; else
   `its branch is still there`, since that branch may hold work `claude rm`
   could take with it. A gone worktree's job that names no branch stays:
   `the session records disagree`.
3. It checks, without following a link, that nothing is at the worktree's
   path; else `something is at its folder again`.
4. It runs `claude rm <short>`, by absolute path, no shell, its output
   discarded, 30 s; a non-zero exit or a timeout is `claude rm refused it`.

Each removed worktree's report gains `session taken off the list` or `session
stays in the list: <reason>`. When any session matched, `SESSIONS: taken off
<t> stayed <s>` comes just above the `RESULT:` line. A session that stays
never changes the exit code. With no `claude` found, every session stays:
`claude was not found`.

What it can't close: a folder made at the same path between the check in step
3 and `claude rm`'s own check could be deleted by `claude rm`, if its own check
lets it.

## What it never does

It forces only on a fresh override pair, or on a yes for a worktree whose
submodules are settled, and passes `--force` at most once, in a `git
worktree remove`, so git still refuses a locked worktree; it never passes `-f`, `-D` or `--delete`, never
pushes or prunes, never touches a stash, and never removes anything its
name-back didn't name with the same facts. It runs `claude rm` only on one
sure match, only once the folder is gone (removed by git in that run, or
already gone for a gone-worktree block), its branch is gone, and nothing is
there again. It
asks no remote for anything, and
lets git fetch nothing: in a partial clone, a worktree whose read needs a
missing object is kept, "a read failed, so it is kept". It never stops a live session. It unlocks a session lock, and lifts any other lock only for an
override. Without an override, git's refusal to remove a worktree stands: one with
changed or untracked files, another lock or a submodule that isn't settled is
left. A branch git refuses goes only as [The branch](#the-branch) says. Without
`--recoverable`, a worktree's ignored files, such as `.env`, go with its
folder; the name-back says so.

It runs git by an absolute path from `PATH`, from an empty folder, with an
empty hooks folder and `--no-optional-locks -c core.fsmonitor=false -c
log.showSignature=false`, then the three pins, and without `GIT_DIR`, `GIT_WORK_TREE`,
`GIT_INDEX_FILE` and `GIT_COMMON_DIR`. Its output is fixed words and relative
names, every name escaped and every file name in quotes; it never prints an absolute path, a session or job id, a pid,
file contents, a stash subject or git's own output, but for one line. When
git refuses to remove a worktree or delete a branch, `remove` prints `git said:` and git's last `fatal:`
line (else its last `error:` line, else its first line), with the worktree's
path, the repository's and your home folder made relative, any
`user:password@` dropped, cut to 300 characters, escaped (non-ASCII characters too) and in quotes. It
can carry a file name, a lock's reason (a session's lock names its pid), and
a path git writes in a form not made relative, such as a short name or
another drive; a token in a URL's query is not dropped. It goes to chat only,
never to a record.

## Exit codes

| Exit | Last line | Means |
| --- | --- | --- |
| 0 | `RESULT: shown <n> <tags>` or `RESULT: removed <r> left 0 changed 0` | done |
| 1 | `RESULT: removed <r> left <l> changed <c>`, a worktree or stranded branch each counting one | something named in `--yes` or `--override` was left, or changed or gone since the name-back |
| 2 | `RESULT: refused <count>` | a usage fault; nothing ran. A `NEXT:` line of fixed words, above the result, says what to do instead, once for each rule refused |
| 4 | `RESULT: unavailable` | git missing or older than 2.36 (2.45 with `--recoverable`), `.claude` or `.claude/worktrees` a link, the sessions check failed (including a sessions folder that can't be listed or a status file that doesn't read), a read failed, or the home folder can't be written, as inside Codex's sandbox: a `NEXT:` line above the result then says to run it outside. Also a repository on a network path, or whose `.git` file, `commondir` or worktree records name one, and a git folder that is bare, empty or broken: each refused before git runs, with its own `NEXT:` line. This covers the plain forms; a hand-made or damaged `.git` folder can still send git to a share, so don't run the cleaner in one you don't trust. One worktree record on a network path, or one whose missing folder has a name like `NAME~1` on Windows, refuses the whole repository |

After `remove`, a `SESSIONS: taken off <t> stayed <s>` line sits above
`RESULT:` when any session matched ([The session](#the-session)); it never
sets the exit code.

It needs Node 24.15 or later and git 2.36 or later (2.45 with `--recoverable`), and runs on Windows, Linux, WSL and
macOS.

## Deny rules

With the cleaner on, the install adds sixteen deny rules on raw
`git worktree remove`, `git branch -d`, `-D` and `--delete`, each as a
`Bash(...)` and a `PowerShell(...)` rule, to Claude Code's `settings.json`, and
writes the same deny rules into the cross-harness guard hook
(`~/.pact/guard/rules.json`) for Codex and Antigravity.
It records the ones it added in `install.json`'s `entries`, and
turning the cleaner off removes only those; a rule you wrote yourself stays.

The install also adds four ask rules, `Bash(*cleaner.mjs*remove*--override*)` and the same for
`cleaner.mts`, each with a `PowerShell(...)` twin, to Claude Code's `permissions.ask`, recorded there too and removed the same way,
and writes the matching `cleaner-override` and `cleaner-override-mts` rules into `~/.pact/guard/rules.json` for Codex and Antigravity
(prompting via `force_ask` in Antigravity and denying in Codex).
They make Claude Code and Antigravity ask before a `remove --override` runs. They are a speed bump: a spelling that
splits the tool's name, `remove` or `--override` apart, or runs the tool through a wrapper that hides
them, gets past. If `settings.json` is not strict JSON the install leaves it alone and warns.

They are a speed bump with the classifier behind them, not a gate: other
spellings of the same commands get past them (a flag before the subcommand, a
path-qualified or wrapped call). They don't see git run by a child process,
so the cleaner itself is not denied. The classifier doesn't stand behind them
in one case: without managed settings or a Team or Enterprise login, an
installed mod can approve a call a deny rule refuses, and in auto mode that
call skips the classifier.

**`claude rm`.** The pact sets no rule on it, for you or a session
([ADR 0188](adr/0188-claude-rm-is-not-denied.md)). `claude rm <id>` deletes the
session's worktree with everything left in it, including what the cleaner
kept: run it only after the cleaner has removed the worktree, or after you
have checked the worktree yourself. An install drops the two `claude rm` deny
rules an older pact added, where its record lists them.

## When it leaves something

- **"git refused: ..."**, followed by `git said:` and git's own reason: git
  would not remove the worktree. If package links were deleted first, the
  report says so; `pnpm install` makes them again.
- **"a package link did not come off (`<code>`)"**: one unlink failed, so git
  was never asked. Remove that link itself, never with a recursive delete:
  from the worktree, `rmdir "<link>"` in Command Prompt, `rm "<link>"`
  elsewhere; then run `show` again.

- **"the folder stays: remove it by hand"**: git dropped its record but the
  folder is still there. If the report adds "it is a link" or "it holds a
  link", remove the link itself first, never with a recursive delete, so
  nothing outside the worktree is deleted through it.
  This also happens when a forced removal fails part way, such as on a file held
  open on Windows. The next `show` may not list the folder, or may keep it for
  its submodule.
- **"branch ... kept"** or **"stranded branch ... left"**: [The branch](#the-branch)
  says what to do for each reason.
- **Exit 4 from the sessions check**: a file in `~/.claude/sessions/` did not
  read as JSON with a string `cwd`, or the folder could not be listed. Never list
  or open the sessions folder itself first: if it is a link, that follows it,
  and a link to a share sends your Windows sign-in (your name, and a reply made
  from your password) to that host. List its parent with a listing that doesn't
  follow links (in Command Prompt `dir /AL "%USERPROFILE%\.claude"`; in
  PowerShell `Get-ChildItem -Force "$HOME\.claude" | Where-Object LinkType`;
  elsewhere `ls -l ~/.claude`), and look inside only once `sessions` shows as
  no link. Check that no Claude Code session is running before you remove a
  folder link. Remove one in Command Prompt with
  `rmdir "<link>"` (no `/S`); from PowerShell run that same line as
  `cmd /c rmdir "<link>"`, since PowerShell's own `rmdir` is `Remove-Item`,
  which may list the target first. Elsewhere `rm <link>` with no trailing
  slash. Never `del` or a recursive delete. A stale
  status file the cleaner can't tell is stale keeps its worktree until Claude
  Code next starts, or you remove the file, after checking no session runs
  there.

## Rolling back

Turn the cleaner off and apply first: that removes its recorded deny rules and
ask rules from `settings.json`, its rules from the cross-harness guard hook,
the tool and Codex's `~/.codex/rules/pact-cleaner.rules`. An older installer refuses a
configuration that names `cleaner`, and would leave the rules in place, that file included.
