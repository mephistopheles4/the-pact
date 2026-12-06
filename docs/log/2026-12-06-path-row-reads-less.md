# 2026-12-06: the PATH row stops reading `PATH=` in a text program's quoted text (`PACT-195`)

The identity row `identity-env-path` refuses a call that sets `PATH` unless the new value keeps `$PATH`. It read `NAME=` anywhere in a segment's quote-stripped words, so a `path=` in a `node -e` script or a commit message read as an assignment. PACT-187's replay counted 289 such misfires in the owner's sessions. This change loosens the row for `PATH` alone, and only for hits of the `NAME=` reading; every other row and name reads as before.

- **When a hit is dropped.** A `PATH=` hit is dropped only when the call passes E0 and one of two exemptions holds. E1: it sits inside the text of a known text program, not at its word's start. E2: its word starts quoted and is an argument of a known text program.
- **E0.** Each word of each segment, in both readings, is split on whitespace and `;`, `|`, `&`, `(`, `)`, the backtick, `=`, `{`, `}` and `:`. A piece that is a shell, an evaluator or a program that runs text it reads (`sh`, `bash`, `pwsh`, `cmd`, `eval`, `iex`, `xargs`, `make`, `crontab`, `at`, `sudo` and the others), or a variable that names a shell (`$SHELL`, `$0`, `%COMSPEC%`), keeps today's reading for the whole call. So does a `.` token that isn't its segment's last, a first word built at run time (one holding `$`, `%`, `*`, `?`, `[`, `{` or `+`, but not a PowerShell variable assignment), PowerShell's call operator `&` as a first word, and a function or alias defined in the call and named like a text program, or any `Set-Alias` or `New-Alias`.
- **The text programs.** `node`, `deno`, `bun`, `python`, `python3`, `py`, `perl`, `ruby`, `printf`, `echo`, `jq`, `grep`, `rg`, `curl` and the PowerShell writers, read as the segment's literal first word after its assignments and redirections (a redirection operator standing alone takes its target with it). `git` and `gh` count only for the word after `-m`, `--message`, `--body`, `-b`, `--title`, `-t` or `--notes`. `awk` and `sed` are left off, since each can run shell text.
- **What the loosening lets through,** when E0 holds: an interpreter script that sets `PATH` itself (the polyglot class ADR 0175 already leaves outside the guard), `PATH=` text that `printf` or `echo` writes to a file a shell reads in the same call or a later one (its heredoc spelling already passed), and `PATH=` in a message, which sets nothing.
- **Still refused:** a setter or wrapper in front (`export`, `env`, `sudo`, `time`), a keyword, an unknown program, an escaped start, and any other program's text. A PowerShell hashtable key and a here-string keep today's reading: exemptions for them were built and dropped, since on the replay they relieved no misfire once Test round 1's fixes were in.

**Rolling back:** revert the merge, then dry run and apply at the reverted head.

## Record

- Issue: `PACT-195`, ahead of `PACT-187` T4b
- Spec rev 2.1, its rev 2.2 delta (Test round 1) and the lead's trim (d312), the review rounds, the mutation record and the replay counts: comments on `PACT-195`
