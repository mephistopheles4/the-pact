# The cleaner forces git past a settled submodule

PACT-175. Amends [ADR 0151](0151-the-cleaner-overrides-a-soft-risk-only-on-the-owners-tag.md), under which the cleaner forced only on the owner's override tag, and [ADR 0187](0187-the-cleaner-removes-package-links-and-shows-gits-reason.md)'s submodule keep. [Spec 0028](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0028-cleaner-settled-submodules.md) has the checks and the bad cases.

## Decision

- **A worktree whose submodules are all settled gets a yes tag** in the default mode, and `remove` runs `git worktree remove --force` once for it, on a yes like any removal. Settled means the cleaner's own reads show the force deletes nothing git or a remote doesn't hold: no lock but a stopped session's, each submodule's git folder in the worktree's admin folder and walked before git reads it, the worktree clean, and in each submodule every commit on a remote-tracking ref, nothing hidden and nothing changed or untracked.
- **`--force` goes once, never twice,** so git still refuses a locked worktree. `remove` reads the folder once more just before, and leaves it if anything changed.
- **Everything else stays as it was:** a submodule that isn't settled keeps its worktree with the hand removal, the override never takes a worktree holding a submodule, and `--recoverable` keeps every populated submodule.

## Why

Every worktree of a repository with a submodule was kept, and sessions may never force a removal, so finished worktrees piled up for the owner to remove by hand. git's refusal guards a submodule's repository, which the removal deletes with the admin folder; when every commit in it is on a remote and nothing in its folder is unsaved, the refusal guards nothing that isn't already on a remote.

## What it costs

- A forced removal no longer always needs the owner's words: a yes, a checkpoint the session takes and logs, is enough for a settled worktree. The override's ask rules don't cover it.
- A remote-tracking ref is the last fetch's word: a commit force-pushed away on the remote since then is still read as held.
- The checks guard against mistakes and against a session steered by outside text; a hostile program on the machine meets no race check (ADR 0175).

## Added from spec 0028: what each check stops

PACT-175. The spec file is gone (PACT-269). Read this before changing a check, since a guard names its attacker.

- **Outside input:** `ignore = all` in a clone's `.gitmodules`; a `.git` pointer or link that names another repository; a partial clone that would fetch from the host `.gitmodules` names.
- **A steered session:** a junction, `commondir`, alternates, grafts, an include or a network path in the submodule's git folder; a `core.worktree` that points elsewhere.
- **Mistakes, with no attacker:** unpushed commits and stashes, a git folder left by `deinit`, nested submodules, a submodule's own worktrees, hidden edits, unseen files, a lock, and work written after `remove`'s first read, which its last read catches.
- **Not guarded:** a session's own excludes file that makes an untracked file in the submodule read as ignored.
- **Rejected:** an override for an unsettled submodule (#523); settling nested submodules; a fetch to check a remote; a new ask rule for a settled removal.
