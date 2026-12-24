# The cleaner removes worktrees with fixed commands

A pact tool, `pact/tools/cleaner.mjs`, off by default as every pact tool is ([ADR 0074](0074-pact-tools-are-opt-in.md)), removes leftover worktrees under `<repo>/.claude/worktrees/` and their local branches. How it works today is in [the cleaner](../cleaner.md).

- **Fixed commands, and no reading of shell text.** Each removal is one of a few fixed git calls: `git worktree remove` for the folder, `git branch -d` for the branch, and `git update-ref -d` for a branch git refuses but a remote holds ([ADR 0198](0198-the-cleaner-deletes-a-branch-a-remote-holds.md)). git runs by an absolute path, from an empty folder, with an empty hooks folder and fixed flags.
- **A name-back, then a tag.** `show` names each candidate with what it holds and ends its block with a tag over its full facts. `remove --yes <tags>` reads everything again and takes only a candidate whose fresh tag is named. A removal by `--yes` is a checkpoint the session takes and logs.
- **git's refusal to remove a worktree stands, with two exceptions.** One is the owner's override of a soft risk ([ADR 0151](0151-the-cleaner-overrides-a-soft-risk-only-on-the-owners-tag.md)). The other is a worktree whose submodules are settled ([ADR 0189](0189-the-cleaner-forces-git-past-a-settled-submodule.md)). The cleaner lifts a stopped session's own lock first. It never passes `-f`, `-D` or `--delete`, never pushes or prunes, and never touches a stash.
- **What it keeps.** Among others, a worktree in use, one whose detached head has commits found nowhere else, and the default branch. A worktree whose folder stays after git's removal is reported, with its branch left.
- **Its deny rules come and go with it.** While it is on, the install adds sixteen deny rules on raw removal commands to Claude Code's `settings.json`, records those it added, and removes only those when it goes off ([ADR 0148](0148-deny-rules-come-only-behind-a-switch-that-owns-them.md)). The guard hook denies the same commands in Codex and Antigravity.

## Why

Sessions removed worktrees with raw git commands from their own shell, and a gate that reads shell text to tell those commands apart could not be made complete (grimoire PR 470). A tool that runs its own fixed commands needs no such reader. git already guards most of the data, so the tool's own work is the cases git doesn't refuse, the name-back, and binding the removal to what was named.

## What was weighed

- **Every worktree of the repository.** Not taken: only `.claude/worktrees/`, where Claude Code and orchestrators make them. The owner's hand-made worktrees are never candidates.
- **The worktrees Codex's and Antigravity's desktop apps make.** Not taken: neither app documents an on-disk record of which folders its active sessions use, so the cleaner could delete a live workspace. Look again when one publishes such a record.
- **The deny rules in the overlay or in each project.** Not taken: the overlay would deny the commands on installs without the cleaner, and project settings leave most repositories with none.
- **A typed yes** (the owner running `remove` through `!`). Not taken: unprobed. The cleaner can't tell whether the owner agreed, and the deny rules have gaps; the threat model says so.
- **A branch name outside the allowed set.** The build keeps both the worktree and the branch, the safer of two readings.
- **Dropping the `cleaner` capability from the harness descriptions.** Not taken: a harness of your own opts in by it.

## How this was decided

- **2026-10-31.** Decided on mephistopheles4/the-pact#438, spec revision 3, thorough tier on the sensitive route. The proceed was the lead's own pick under the owner's level-3 command, not the owner's words. The scope and where the deny rules live were the lead's picks too. The accepted risk and the name-back staying in chat were the owner's words, relayed by the lead.
- **2026-12-23.** PACT-407 rewrote the page to say what holds. The title said the cleaner never forces, which ADRs 0151 and 0189 had changed, and the page had a removal wait for the owner's yes, which is now a checkpoint. The file is renamed to match.
