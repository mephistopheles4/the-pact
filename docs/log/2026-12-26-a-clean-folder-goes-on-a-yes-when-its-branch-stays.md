# A clean folder goes on a yes when its branch stays

PACT-494. The cleaner asked for the owner's override whenever a worktree's branch held commits found nowhere else. The removal takes only the folder, so the owner was asked about a loss that doesn't happen, and said yes each time. Of 48 worktrees that needed an override in two repositories, 33 were there for that reason alone.

- **The change.** Such a worktree now has a yes tag. `remove --yes` takes the folder without `--force`, leaves the branch and prints the undo command. A changed or untracked file, or another lock, still needs the override. With a submodule or an edit git is told not to check there is still no tag, and `show` now says why.
- **What it loosens.** Unpushed commits no longer stop a yes for a folder where a live Codex or Antigravity session works, which the cleaner can't see. No ask rule prompts for these removals either. The commits stay; the folder's ignored files go. [ADR 0151](../adr/0151-the-cleaner-overrides-a-soft-risk-only-on-the-owners-tag.md) has the cost.
- **The review found a loss.** A yes that first stops a finished session didn't read the folder again, so a commit the session made off its branch meanwhile went with the folder. `remove` now reads it again.
- **The cut list names the loss.** `show` prints five removable blocks. The line for the rest now says how many hold ignored files.
- **A wrong line went.** Where the branch stays, `show` promised that the background session would leave the session list, and `remove` then kept it. `show` now says that it stays.
- **Locks are as before.** Brigade unlocks a member's worktree when the member stops, so the lock rule needed no change.

## Record

- PACT-494: the spec, its approval and the Test record.
