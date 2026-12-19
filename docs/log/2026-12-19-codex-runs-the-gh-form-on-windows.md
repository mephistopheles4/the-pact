# Codex runs the gh form on Windows

PACT-309, a follow-up to PACT-287's live checks. On Windows, Codex runs each command as `pwsh -NoProfile -Command '<script>'` and parses that script before it checks its rules. Its parser refuses a bare `--`, so the allow rule for `gh app-auth exec --repo … -- gh …` never matched and the call ran inside the sandbox, where gh finds no extensions.

- **The form the pact teaches** is now `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>`: in the rules text, the guard's refusals, the poster's and the agent docs. Bash, PowerShell and cmd each pass `"--"` to gh-app-auth as `--`, so the call is the same on every harness and OS, and the guard reads it as before. Codex ran it outside its sandbox in a live check; a bare `--` still works where it did.
- **Antigravity's gh grant** takes `--` bare or double-quoted.
- **Open Antigravity sessions** keep the grants they started with, so the install's output now says to restart them after an apply that changes them.
- **The install's warning** about a `GH_APP_` key in its own environment no longer names `GH_APP_AUTH_CONFIG` when the value is the path the install writes for Claude Code or Codex, as it is in a shell those harnesses started. Any other value still warns.

## Record

- PACT-309: the issue, and PACT-287's claim 7 comments, which found the cause.
