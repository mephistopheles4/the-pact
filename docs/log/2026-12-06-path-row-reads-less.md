# 2026-12-06: the PATH row stops reading `PATH=` in quoted text, hashtables and here-strings (`PACT-195`)

The identity row `identity-env-path` refuses a call that sets `PATH` unless the new value keeps `$PATH`. It read `NAME=` anywhere in a segment's quote-stripped words, so a `path=` in a `node -e` script, a commit message or a PowerShell hashtable read as an assignment. PACT-187's replay counted 289 such misfires in the owner's sessions. This change loosens the row for `PATH` alone, and only for hits of the `NAME=` reading; every other row and name reads as before.

- **When a hit is dropped.** A `PATH=` hit is dropped only when the call holds no shell or evaluator (E0) and one of three exemptions holds: it sits inside the text of a known text program, or of a PowerShell here-string, and not at its word's start (E1); its word starts quoted and is an argument of a known text program (E2); or, in a PowerShell call with no `env` text, its word lies inside a top-level `@{ … }` (E3).
- **E0.** Each word of each segment, in both readings, is split on whitespace and `;`, `|`, `&`, `(`, `)` and the backtick. A piece that is a shell or an evaluator (`sh`, `bash`, `pwsh`, `cmd`, `eval`, `iex`, `xargs` and the others), or a variable that names one (`$SHELL`, `$0`, `%COMSPEC%`), keeps today's reading for the whole call, and so does a segment whose first word is `.`.
- **The text programs.** `node`, `deno`, `bun`, `python`, `python3`, `py`, `perl`, `ruby`, `printf`, `echo`, `jq`, `grep`, `rg`, `curl` and the PowerShell writers, read as the segment's literal first word after its assignments and redirections. `git` and `gh` count only for the word after `-m`, `--message`, `--body`, `-b`, `--title`, `-t` or `--notes`. `awk` and `sed` are left off, since each can run shell text.
- **What the loosening lets through,** when E0 holds: an interpreter script that sets `PATH` itself (the polyglot class ADR 0175 already leaves outside the guard), `PATH=` text that `printf` or `echo` writes to a file a later shell reads (its heredoc spelling already passed), and `PATH=` in a message or a hashtable key, which sets nothing.
- **Still refused:** a setter or wrapper in front (`export`, `env`, `sudo`, `time`), a keyword, an unknown program, an escaped start, any `@{` in Bash, and a PowerShell hashtable in a call with `env` text, `Start-Process -Environment` included.
- **The tokenizer** tags the segments a nested tokenize adds (backtick bodies and here-string `$( )` bodies) as `nested`, so E3 never reads their offsets as the call's.

**Rolling back:** revert the merge, then dry run and apply at the reverted head.

## Record

- Issue: `PACT-195`, ahead of `PACT-187` T4b
- Spec rev 2.1, its two review rounds, the mutation record and the replay counts: comments on `PACT-195`
