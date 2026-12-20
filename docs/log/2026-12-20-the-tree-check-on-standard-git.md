# The tree check runs on standard git

PACT-337, the first ticket of PACT-336. The tree check around a Codex lens or `scout` pass was a 60-line `node -e` script that hashed every file, ignored ones included, git's hooks, `info`, config keys that run programs, this work tree's refs, and a shared record of what other work trees change. Put through the keep-ours test, most of that guarded only against a hostile agent, which ADR 0175 puts out of scope.

- **What it sees now:** what a commit would take. Tracked, staged and untracked files, `HEAD`, the branch and a half-done merge or rebase, through `git status --porcelain=v2`, both diffs and the untracked files' content. Ignored files, git's hooks, config and other refs, the shared record and the fetch block are gone.
- **Two forms, run as printed:** POSIX, and PowerShell 7.4 or later, which passes git's bytes on unchanged; an older PowerShell runs the POSIX form in Git Bash. Each prints four hashes, then any error. The pass stands only when both runs print the same four hashes and nothing else. On a difference, the session compares the two saved status files, which name each path whose status changed.
- **The tree's own programs stay off:** git runs with the file monitor, diff drivers, text converters, and the clean filter for untracked files, off. A clean filter still runs on tracked files in `git status` and `git diff`; the threat model accepts that as the project's own setup.
- **Reach unchanged.** The spec's pick was to run the check around `behaviour-lens` on every harness too. The lead reversed it (decision 494), so the check still runs only where the harness can't hold an agent to its tools.
- **The test** runs both forms on all three CI OSes and fails, not skips, when a shell is missing. It checks each change a commit would take, a no-op pass, an ignored write, a textconv driver and a clean filter that print something new each run, no commit, a forced git error, the path a difference names, both forms agreeing byte for byte, and the run time on this repo (about half a second; the budget is 10 s).

## Record

- PACT-336 (Linear): the spec document, revision 3, its two Design rounds and the approval are on the item.
- PACT-337 (Linear): the scope change, the Build record and the Test record are comments on the item.
