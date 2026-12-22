# Antigravity guard: deny chained `gh` and `git` GitHub commands again

When `PACT-287` replaced `gh-app.mjs` with `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>` and `git -c "include.path=<home>/.pact/gh-app-antigravity.gitconfig" <args>`, it removed `gh-app.mjs` from `ANTIGRAVITY_UNCHAINED_TOOLS` in `pact/guard/guard.mjs` without adding the new forms. Only chained `poster.mjs` calls remained covered, so chained GitHub commands in Antigravity stopped matching the single-command allow rules and prompted the owner.

## What changed

- Extended the Antigravity-only `antigravity-chained-tool` check in `pact/guard/guard.mjs` (`answerCall()`) to deny a compound shell command (any `;`, `&&`, `||`, `|`, `&`, subshell, or newline) that holds the `gh` form (`isGhForm`) or the `git` form (`startsWithIncludeForm`) for `fetch`, `pull` or `push` (`ANTIGRAVITY_UNCHAINED_GIT_SUBS`). Single commands in either form and local `git` (`status`, `add`, `commit`) in a chain still pass.
- Updated `CHAINED_TOOL_REASON` to mention `poster.mjs`, `gh app-auth exec`, and `git fetch/pull/push` with a `NEXT:` line telling the session to run each call unchained.
- Added PowerShell and POSIX test coverage in `gate/tests/guard.test.mjs` for both forms, single commands, local `git` chains, other harnesses, and precedence.
- Updated `docs/agent-identity.md` and `docs/install.md` to describe what holds now.

## Record

- Issue: `PACT-369` (Linear, team `PACT`, project `the-pact`).
