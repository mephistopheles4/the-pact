# Three small cleaner and guard tickets

One pull request, a commit per ticket, each checked against main first.

- **PACT-268: a branch in use under another letter case.** On Windows and macOS `worktree-foo` and `worktree-FOO` are one branch, but the cleaner compared names exactly, so it offered a checked-out branch and deleted it. It now asks the repository's file system whether it folds case, and checks what uses a branch before `git branch -d`, whose own check misses the other spelling. In a submodule, a branch git lists as checked out is no longer called stranded.
- **PACT-300: the guard's work is counted.** `gates/tests/work.mjs` counts the characters native calls go through and how often the guard's blocks run, from outside, so the guard takes no counter. Twice the input took 1.95 to 2.00 times the work, and the old heredoc scan 4 times. The time ratio of PACT-326 stays: only it can show a regular expression that backtracks.
- **PACT-357: the cleaner keeps reading the job files.** `claude agents --json --all` on 2.1.354 names no worktree and no branch: all 32 jobs that had a worktree showed the repository's folder as `cwd`. So the match can't move to it, and `docs/cleaner.md` says why. Running it woke no other session: over 8 pairs of 2.5-second windows, 47 processes used about as much CPU with it as without.

## Record

- PACT-357, PACT-268, PACT-300: the check against main and the Test record.
