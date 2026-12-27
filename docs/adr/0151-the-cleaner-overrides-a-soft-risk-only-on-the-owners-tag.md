# The cleaner overrides a soft risk only on the owner's tag

When only a **soft risk** stands in the way of a removal, `remove --override <folder>=<tag>[,<folder>=<tag>]` takes the worktree, after `show` named everything that would be lost. The session passes it only on the owner's own words. [Overriding a keep](../cleaner.md#overriding-a-keep) has the details.

The cleaner passes `git worktree remove --force` at most once for a worktree: here, when there are changed or untracked files to delete, and for a worktree whose submodules are settled, which needs no override ([ADR 0189](0189-the-cleaner-forces-git-past-a-settled-submodule.md)). It never passes `-f`, `-D` or `--delete`, and never touches a stash.

## What it covers

- **Soft risks,** each with an override tag: changed or untracked files; a lock that is not a stopped session's.
- **Not a risk: commits found nowhere else, on a branch.** The removal takes only the folder, and the branch stays with every commit, so a yes is enough when nothing else is in the way. `show` and `remove` both print the undo command. With a soft risk beside them the worktree needs the override; with a submodule, edits git is told not to check or a failed read, it is kept with no tag. `--recoverable` allows this kind too, since the flag already keeps ignored files and the undo command restores the rest.
- **Hard keeps,** which get no override tag, for the reason given:
  - **In use:** the folder would go from under a live process.
  - **A link other than a package link, a `.git` entry below the root, or a pointer that names elsewhere:** the warning can't say what a forced removal would delete or which host it would touch.
  - **Submodule data** (a gitlink in the index, or a `modules` folder in the admin folder): forcing deletes a submodule's repository, which no list names. ADR 0189 takes a settled one another way.
  - **Edits git is told not to check** (assume-unchanged, skip-worktree): the cleaner can't list what those files hold. This one keeps its yes tag, unless its branch holds commits found nowhere else: in the default mode a plain yes removes the worktree and deletes those edits.
  - **A name the cleaner doesn't read, or a read that failed:** it can't safely say what it would delete.
  - **Commits found nowhere else on a detached head:** after the folder goes nothing names them.
  - **Every keep `--recoverable` adds:** the flag asks to keep whatever can't be recovered.
- **The override tag** is 16 hex over the worktree's full facts, listed files' sizes, change times and inode included, so a change after `show` printed it makes it stale. It is valid across runs while the facts hold, and only when it is in the file `show` saves its full list to.
- **The block** counts the changed and untracked files the override deletes and lists every one, uncapped; ignored files, lost too, are named by folder. It carries an undo line, run from the repository root, which reads `undo: none` when files are deleted and names what is not restored. `remove`'s lines go to chat only.
- **The last read.** Before it lifts a lock or forces anything, `remove` reads the folder again, and leaves it if any fact differs or if the folder, `.claude/worktrees` or `.claude` is a link. Nothing is checked between that read and git's call, since only another program on the machine could swap the folder then, and those are trusted ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)). So a file made in between is lost unnamed, and a link swapped in there could send git's forced delete outside the worktree.
- **Who may pass it:** the session that runs `remove`, only on the owner's own words in its chat, after it showed the block. It is a step kept for the owner: never on a lead's pick, a relayed message, a start prompt or a goal. `show` and `remove` both print the rule. The printed rule is a reminder, not a control.
- **Two ask rules** (`CLEANER_ASK`): `Bash(*cleaner.mjs*remove*--override*)` and its `PowerShell(...)` twin, in Claude Code's `permissions.ask` while the cleaner is on. They are recorded, and only a recorded one is removed. They make Claude Code ask before the override runs, in auto mode too. If `settings.json` is not strict JSON the install leaves it untouched and warns. The guard hook holds the same rule for the other harnesses: Antigravity prompts, and Codex denies. [ADR 0063](0063-the-pact-defers-to-the-harness-for-prompts.md) lists every ask rule the pact sets.

## Why

The refusals git gives (changed files, an untracked file, a lock) are right for a session's own work and wrong for a worktree the owner has decided to discard. Without a route, the owner gets the less careful one: `rm -rf`, a raw forced `git worktree remove`, or `claude rm`. A tool that names every file it will delete, binds the removal to the facts it named, and prompts, loses less than those.

## What was weighed

- **One flag per run, not one flag per risk.** Not taken: a pair per worktree names what goes, in the command and in its permission prompt.
- **A backup before discarding.** Not taken: it would copy files the owner chose to lose, and be the new place the data lives.
- **A detached head made soft.** Not taken: nothing would hold its commits afterwards. On a branch they need no override, since the branch stays and names them.
- **Text-only authorisation, with no ask rule.** Not taken: the rule is text a session can ignore; the ask rule is the one control outside the session's own judgment.
- **A tag that expires.** Not taken: the facts bind it, and a clock would add a second way for a stale tag to look fresh.
- **`disableBypassPermissionsMode`.** Not taken: it is the owner's own setting, not the pact's to set.
- **Mods approving past ask rules.** Accepted: an installed mod or a permission-prompt tool can approve past an ask rule with no prompt and no classifier, unless managed settings or a Team or Enterprise login is in place. The threat model says a mod can.

## What the ask rule misses

As ADR 0063 says of any rule on a command's text, the ask rule is a speed bump, not a boundary. It misses:

- a path held in a variable or a splat;
- `Cleaner.mjs` under the Bash tool, where the match is case-sensitive;
- a wrapper script that holds the words, or a copy, hard link or link of the tool under another name;
- possibly a backslash-newline split, or a quote that splits one of the three words;
- a shell glob in the path, a Windows 8.3 short name, arguments fed through `$(...)` or `xargs`, and `node -e` importing the tool's code.

The list is not complete. The threat model counts an explicit ask rule as holding under `bypassPermissions`.

It will also prompt on any command whose text names those three words in that order, a commit message for example. That is accepted: in an ask rule a match it shouldn't make only prompts.

## What it costs

Where commits stay on a branch, a clean folder goes as a clean, pushed one does. The commits stay, but its ignored files, such as `.env`, go for good, and:

- **No ask rule stands before it.** The rules match `--override` alone, so what is left is the session's own checkpoint and the harness's own approvals. Codex, which refuses an override, treats it as any other command.
- **It can go from under a session the cleaner can't see:** a live Codex or Antigravity session, a Claude Code session in WSL or a container, one on another Mac that shares the home folder, or any session whose own folder is elsewhere.
- **A commit only the worktree's reflog names goes too,** such as one made on a detached head before a switch back to the branch. The undo line says that the reflog isn't restored.
- **It can stop an idle background session.** One Claude Code marks as finished is stopped first, though it may only be waiting for an answer. `remove` then reads the folder again, and leaves it if anything changed.

## Left open

- **No ask rule behind a `settings.json` that is not strict JSON.** The cleaner does not check at run time that the rules are installed.
- **A live subagent's worktree may read as a soft risk.** Its lock may not take the `claude session <name> (pid N)` form, and the in-use check reads only session status files. Unconfirmed, with no probe made; the block says the lock's holder is not named.
- **A name git's text decodes differently** (a non-UTF-8 name on Linux or WSL, a trailing dot or space on Windows) is not bound by the tag: a name that can't be found and that the index does not hold withholds the override tag.

## Rolling back

An installer from before the override leaves the two rules in `settings.json`, where they look like the owner's. Turn the cleaner off and apply at the newer commit before reverting.

## How this was decided

- **2026-11-11.** Built on mephistopheles4/the-pact#523, spec revision 5, thorough tier. The sensitive route was declined by the owner through the lead. It reversed the first cleaner's rule that it never forces, and it widened an accepted threat class.
- **2026-11-26.** PACT-105 dropped the check, right before the forced call, that the folder was no link and was still the one read ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
- **2026-12-05.** PACT-175: a worktree whose submodules are settled is forced with no override.
- **2026-12-23.** PACT-407 rewrote the page to say what holds. It still said the cleaner never forces but on an override, and counted `bypassPermissions` among the ask rule's misses, which the threat model doesn't. The file is renamed to match.
- **2026-12-26.** PACT-494: commits found nowhere else on a branch were a soft risk until then. The owner had said yes to every such removal, and nothing was lost by them.
