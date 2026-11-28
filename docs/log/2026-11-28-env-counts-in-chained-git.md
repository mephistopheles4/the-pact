# The session's git config counts in chained commands

**2026-11-28.** PACT-133 asked how to cut the git refusals agent sessions hit. Of its two fixes, the first was already in place: the installer sets `GIT_CONFIG_GLOBAL` in the harness settings `env`. The owner dropped the second, a one-git-per-call rule, and agreed to try trusting that environment in chained commands instead. This is the sensitive route, since the identity guard decides which account a session's git write uses. The owner then chose a light first version, to evolve from.

## What was found

The session records modified that day held 145 `identity-git` refusals, all in worktree sessions. Replayed through the guard:
- 61 pass today's guard;
- 84 are still refused;
- 43 of the 84 pass under spec 0015 (35 Bash, 8 PowerShell);
- 12 more are PowerShell calls refused only for the inline prefix the old reason asked for.

Allowing for Claude Code's worktree isolation, which can refuse the same command, that is about 44% of the 84 on the first day and about 58% once sessions stop adding the prefix. The replayed commands stayed on the machine.

## What was built

- **The guard.** In a command with a pipe, background job, subshell, block or Bash command substitution, the environment's expected `GIT_CONFIG_GLOBAL` now counts when a whole-text scan passes. The scan fails on either of these:
  - a git config variable named other than as a plain read;
  - a `-c` override on a key in `GIT_CONFIG_OVERRIDE_KEY_RE`, or `--config-env`.

  It skips the bodies of literal here-documents and here-strings. Every existing disqualifier and taint stays, so a chained command that passes the scan gets the answer a plain one gets. A Bash `$(...)` stays refused, since the guard's PowerShell reading of the same text sees a subexpression; the build found this, and the spec was corrected to match. Hidden forms such as `eval`, a nested shell or a built name pass there, as they already do in a plain command. Spec 0015 S5 lists them, for the owner's step-5 sign-off.
- **The refusal.** When the environment already holds the app's gitconfig, the `identity-git` reason names no prefix and no path. It says what to drop instead, and that the git write can run alone.
- **Docs.** Spec 0010 S3, the threat model's guard paragraph and `agent-identity.md` say the same.
- **Tests: +6 −0.** C1/C4, C2, C3, C6, C7 and C9 of spec 0015; C5 rests on the existing tests. PACT-130's C6 hook test now checks that the chained forms pass and that a chained unset refuses. The claude rows of its C2/C3 test run with no gitconfig in the environment. Spec 0010's C5 test now checks that its two boundary cases pass and that a chained unset refuses.
- **Test round 1.** The four lenses found no high. The fixes: a literal body that never closes now fails the scan, and a `@'` counts as an opener only after whitespace or an operator; a quoted `-c` and a PowerShell `foreach ($env:NAME in ...)` count; the env-holds reason needs no askpass or config-count variable in the environment; the threat model names the residuals at the outbound boundary and under Who counts as you.

## Not done here

- The C8 count on the first full day after the install, and the live check after the install (spec 0015 S3).
- The isolation refusals are Claude Code's, and this change leaves them as they are.
