# Spec: the session's git config counts in chained commands

Status: draft 3, after two review rounds (the spec pair and the security
pair). The second round was declared final. The owner chose a light first
version: refuse a chained command that writes a git config variable or passes
a `-c` override in plain sight, accept the rest as residuals, and tighten
later where the counts show a need. A delta on
[0010](0010-agent-identity-guard.md) S3: the rule that a pipe, a background
job, a subshell, a block or a Bash command substitution stops the
environment's `GIT_CONFIG_GLOBAL` from counting. Everything else in 0010 and
[0012](0012-app-wherever-installed.md) holds. The spec counts once it is on
`main`.

## What the count says

The session records modified on 2026-11-28 (242 files under the Claude
projects folder) hold 145 `identity-git` refusals, all in worktree-isolated
sessions: 99 Bash, 46 PowerShell. Each was replayed through the guard's own
`answerCall`, with the settings' `GIT_CONFIG_GLOBAL` and
`GIT_TERMINAL_PROMPT=0` in the environment. S1.1's scan was prototyped and
run over the same calls. The replayed commands and the prototype stay on the
machine.

| | Refusals |
| --- | --- |
| Refused on the day | 145 |
| Pass today's guard, which PRs 708 and 709 changed that morning | 61 |
| Still refused by today's guard | 84 |
| Pass once the environment counts in chained forms, with no scan | 55 of the 84 |
| Of those, pass S1.1's scan | 43 (35 Bash, 8 PowerShell) |
| Of those, refused only for the inline prefix the old refusal asked for | 12, all PowerShell |
| Still refused after the change: they set a git config variable or pass `-c` | 29 |

Claude Code's worktree isolation can still refuse a command the guard passes.
The records don't show which of the two checks runs first, so the estimate
below is a rate, not a count. It takes the lower case, from isolation's own
record that day. Isolation passed 89% of the 1,347 worktree Bash calls that
named git (by shape: 303 of 342 with only a pipe), and refused none of the 550
PowerShell calls that named git. Applied shape by shape:

- **On the first day:** about 37 of the 84 refusals go (29 Bash, 8
  PowerShell), 44%.
- **Once sessions stop adding the prefix** (S1.2): about 49 of the 84 go,
  58%.

The issue counts 226 worktree isolation refusals over its 35 background
sessions; the 242 files here include interactive ones. Those refusals are
Claude Code's, and this change leaves them as they are. The owner's decision
dropped the one-git-per-call rule that was aimed at them.

**Recommendation: build it.** It removes an estimated 44% to 58% of the
identity refusals today's guard still gives. The cost is a small scan, a
changed starting value in one function, a message and their tests.

- **Business driver:** the owner agreed to try trusting the expected
  `GIT_CONFIG_GLOBAL` from the environment in chained commands while nothing
  in the command changes git's config variables, and then chose a light first
  version to evolve from. Where nothing else decides, take the option that is
  cheaper to reverse.
- **Trade-off: fewer refusals against a wider pass.** A chained command now
  passes where it was refused. The guard's job is to catch a session's
  mistakes in ordinary commands
  ([ADR 0175](../adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
  A write to a git config variable in plain sight, anywhere in the command,
  still refuses. Hidden forms (`eval`, a nested shell, a built name) pass,
  as they already do in a plain command. The owner took this side for now
  (S5).
- **Trade-off: `$(...)` stays refused.** The owner's words named `$(...)`.
  The guard reads every command as both Bash and PowerShell, and in the
  PowerShell reading `$(...)` is a subexpression, one of the disqualifiers
  that today stop the environment counting in every form. So a Bash `$(...)`
  stays refused too, quoted or not; a backtick substitution passes. Those
  disqualifiers also decide how the guard reads `HOME` and `USERPROFILE` in a
  prefix. Replayed without them, not one more of the day's refusals passes.
  The lead approved keeping them, flagged as the owner's call at sign-off.

<!-- toc -->

- [What the count says](#what-the-count-says)
- [S1 What changes](#s1-what-changes)
- [S2 Acceptance claims](#s2-acceptance-claims)
- [S3 Route, ticket, timing and boundaries](#s3-route-ticket-timing-and-boundaries)
- [S4 Rollback and stop conditions](#s4-rollback-and-stop-conditions)
- [S5 What this leaves open](#s5-what-this-leaves-open)

<!-- /toc -->

## S1 What changes

1. **The environment counts in chained forms.** Today the environment's
   `GIT_CONFIG_GLOBAL` counts for a git write only when the command has no
   pipe, background job, subshell, block or Bash `$(...)` or backtick
   substitution. Only the starting value of `envGitConfigOk` in
   `analyzeMode` changes. `envVarAllowed` stays as it is, and so does the
   `GH_REPO` handling it feeds. In a command with one of those forms, the
   environment now counts for every git write when all of these hold:
   - the environment's `GIT_CONFIG_GLOBAL` names the expected gitconfig, and
     `GIT_TERMINAL_PROMPT` is unset or `0`, as today;
   - no disqualifier that today stops the environment counting in every form
     applies. These stay: a `"$(...)"` inside double quotes, a PowerShell
     `$(...)`, an expandable here-string holding `$`, `${env:...}`,
     `[Environment]::` or `[System.Environment]::`, a deep backtick, and a
     segment the guard can't split;
   - every taint and disqualifier the guard applies today stays, with the
     answer it gives a plain command. A `GIT_CONFIG_SYSTEM`,
     `GIT_CONFIG_COUNT`, `GIT_CONFIG_PARAMETERS`, `GIT_ASKPASS` or
     `SSH_ASKPASS` already in the environment refuses; so do `-c` on the keys
     in `GIT_CONFIG_OVERRIDE_KEY_RE`, `--config-env`, and an `env` that clears
     or unsets (`env -i`, `env -`, `--ignore-environment`, `-u`, `-S`). A
     `GIT_DIR`, `GIT_CONFIG` or `GIT_COMMON_DIR` in the environment, or
     `--git-dir`, changes which repo the guard checks, not git's identity
     config, and passes as it does in a plain command;
   - **the scan passes** (below).

   A command with none of those forms is judged exactly as today. A chained
   command that passes the scan gets the answer the same git write gets in a
   plain command.

   **The scan** reads the command's raw text, comments included. It skips
   only the bodies of literal here-documents: a Bash here-document whose
   delimiter is quoted (`<<'EOF'`, `<<"EOF"`, `<<\EOF`) and a PowerShell
   `@'...'@` here-string. It reads every other body, unquoted Bash
   here-documents included, since the shell expands them. A `@'` counts as an
   opener only at the end of a line, after whitespace, the line's start or
   one of `= ( , | ;`. A literal body that never closes makes the scan fail.
   It fails
   on either of these:
   - **A git config variable named other than as a plain read.** The names
     are the guard's `GUARDED_ENV_NAMES`, any name starting `GIT_CONFIG`,
     `GIT_AUTHOR_` or `GIT_COMMITTER_`, and `HOMEDRIVE`, `HOMEPATH`,
     `GIT_EXEC_PATH`, `GIT_SSH`, `GIT_SSH_COMMAND` and `XDG_CONFIG_HOME`. A
     name matches as a whole word, with `_` part of the word.
     - Bash syntax, case as written: the plain reads are `$NAME`, `${NAME}`
       and `$env:NAME`, each with no assignment operator (`=`, `+=`, `-=`,
       `*=`, `/=`, `%=`, `??=`), `,`, `++` or `--` after it. Every other
       mention counts as a write: an assignment or inline prefix, `unset`,
       `export`, `env NAME=`, `read NAME`, `${NAME:=...}`, or a name in a
       commit message.
     - PowerShell syntax, any case: `$env:NAME` followed by an assignment
       operator, `,`, `++`, `--` or `in` (a `foreach` loop variable), or
       preceded by `++` or `--`, is a write.
       So is any `env:` path not written as `$env:`, whatever name follows,
       as in `Remove-Item Env:NAME`.
   - **A config override:** `-c`, quoted or not, in an array or not, with
     its key on the next line after a `\` or backtick or not, followed by a
     key that
     `GIT_CONFIG_OVERRIDE_KEY_RE` matches, or `--config-env`, anywhere in the
     text. That covers a `-c` the per-segment check doesn't reach, such as one
     in a function body, when the call also holds a guarded git write.

   If the scan throws, the environment doesn't count. The scan reads the text
   once with a fixed set of patterns, so its time is linear in the command's
   length. C9 bounds it: a hook that times out lets the call through.
2. **The refusal says the environment already counts.** When the environment
   holds the expected gitconfig, with prompts off and no `GIT_ASKPASS`,
   `SSH_ASKPASS`, `GIT_CONFIG_SYSTEM`, `GIT_CONFIG_COUNT` or
   `GIT_CONFIG_PARAMETERS` set, and a git write is still refused, the
   `identity-git` reason stops asking for a prefix. It keeps today's opening,
   `Plain git writes are blocked while agent-identity is on for <provider>.`,
   so a count can find both texts. It then says the session's environment
   already points `GIT_CONFIG_GLOBAL` at the app's gitconfig, and that it
   counts unless the command changes git's config. It tells the session to
   drop three things and run the command again with no prefix:
   - any git config variable it sets, unsets or names other than as `$NAME`
     or `$env:NAME` (as in a commit message);
   - any git `-c` or `--config-env`;
   - any `$(...)`, in either shell, quoted or not. Write a commit
     message to a new file with a unique name in the system's temp folder
     (`mktemp`, `New-TemporaryFile`) and pass `-F <file>` instead.

   Its last clause says that if the session can't tell what is refused, it
   can run the git write alone, in a call of its own. The reason is fixed
   text: it names the provider and nothing else, with no path and nothing
   from the call or the pin. When the environment does not hold the expected
   gitconfig, the reason is today's, word for word.
3. **Docs.** 0010 S3's disqualifier line (lines ~473-478) and its refusal
   text (lines ~585-602) name this spec. The threat model's guard paragraph
   under "Text into a session" (lines ~99-131) and `agent-identity.md`
   (lines ~88-100) say the environment counts in chained commands under
   S1.1's condition. The residuals in S5 go beside "Who counts as you". A
   dated log records the change and the count, as counts and shapes only: no
   command text, path, repo name or session id. Tests use made-up commands,
   never replayed ones.

The change is in the shared guard, so it applies to every provider. It makes
a difference wherever the shell's environment holds the expected gitconfig:
in Claude Code, through the settings' `env`; in Codex and Antigravity, only
where a session or the owner has set it.

## S2 Acceptance claims

- **C1:** with the environment holding the expected gitconfig, a git write
  passes in each chained form. In Bash: a pipe, a background job, a subshell,
  a `{ }` block, and a backtick substitution. In PowerShell: a pipe, a `( )` group, a `& { }` script block, an
  `if` block and a `foreach` block. Each also passes with `cd "$HOME/x"` or
  `$env:USERPROFILE` read in it. Today's guard refuses each. One Bash pipe
  and one PowerShell pipe case also run through the installed hook
  (`runHook`), on each of CI's three jobs.
- **C2:** in a chained form, a write to each name S1.1 lists refuses. One
  table-driven test covers every listed name, with an assignment in Bash and
  a `$env:` assignment in PowerShell. A second table covers each write form
  S1.1 names, on `GIT_CONFIG_GLOBAL`, placed before and after the git write.
- **C3:** in a chained form, one case per kept family refuses: `-c
  credential.helper=...` (also in a function body), `--config-env`,
  `env -i`, `GIT_ASKPASS`, `GIT_CONFIG_COUNT` and `GIT_CONFIG_SYSTEM` already
  in the environment, a Bash `$(...)` quoted or not, a PowerShell `$(...)`
  and `[Environment]::`.
- **C4:** with the environment's `GIT_CONFIG_GLOBAL` missing or naming
  another file, or `GIT_TERMINAL_PROMPT=1` in the environment, each chained
  form in C1 refuses as today.
- **C5:** a command with no chained form gets the same answer as today; the
  existing guard tests show it, `;` and `&&` chains included, so it adds no
  test of its own. Three tests in
  `guard.test.mjs` change, each of which asserted that a chained form refuses
  with the environment set: 0010's C5 (its two boundary cases now pass, and a
  chained unset refuses), PACT-130's C6 and the claude rows of PACT-130's
  C2/C3. Their claude rows move to C1 and C7; their codex and antigravity
  rows and the no-`HOME` hook case stay.
- **C6:** a chained git write that names a git config variable only in a
  quoted-delimiter here-document body, or a PowerShell `@'...'@` body,
  passes. One that names it in a quoted commit message on the command line,
  or in an unquoted here-document body, refuses.
- **C7:** with the environment holding the expected gitconfig, the
  `identity-git` reason keeps the opening, names no prefix and no path, and
  holds the three removals, the unique temp file and the run-it-alone clause.
  Without it, the reason is today's text for each shell.
- **C8 (measured, not a test):** count the first full day after the install
  with the method in "What the count says", which is on PACT-133. Find a
  refusal by the reason's fixed opening, which both texts keep. It passes
  when `identity-git` refusals are at most 2.7% of the Bash and PowerShell
  calls that name git (on 2026-11-28 it was 84 of 1,897, 4.4%). It also needs
  none of them to be a chained command that meets every S1.1 condition.
  Record it on PACT-133 as counts and shapes only.
- **C9:** with the expected gitconfig in the environment and a chained form,
  `answerCall` stays inside the existing timing budget on commands at the
  guard's size limit. They are built from repeated quoted here-document
  openers, `@'` openers, `$env:HOME` reads, `-c` and `unset $`.

## S3 Route, ticket, timing and boundaries

- **Route:** the sensitive route: the guard decides which identity a git
  write uses. Thorough, one ticket, with the security pair on this spec and
  on the diff.
- **T1:** `claude/guard/guard.mjs` (the scan, `envGitConfigOk`'s starting
  value in `analyzeMode`, and `buildGitDenyReason` with an "environment
  holds" input at its two call sites), `gate/tests/guard.test.mjs` (C1 to C7,
  and the two PACT-130 tests), 0010 S3, the threat model's paragraph,
  `agent-identity.md`, and a dated log.
- **Boundary:** an install or update brings the new guard onto the machine.
  The guard holds the outbound boundary: a git push from a session to GitHub
  goes out as the app. This change loosens that control, so it comes to the
  owner under the threat model's step 5.
- **Timing:**
  - The owner amends the issue's "Done when" to C8 when approving this spec,
    before Build.
  - The owner's step-5 sign-off goes on the PR, after the security pair's
    verdict on the diff and CI's three jobs passing on the reviewed head, and
    before the merge.
  - The install follows the merge on the owner's go-ahead, with its dry run
    first (AGENTS.md, Installing).
  - C8 counts the first full day after the install.
  - One live check follows the install, on a throwaway branch in a worktree.
    A chained `git commit ... | cat` and `git push ... | cat` pass, the
    commit's author is the app, and so is the push's actor on GitHub. If
    worktree isolation refuses the pipe, use `( ... )`.

## S4 Rollback and stop conditions

- **Rollback:** revert the merge, then install as AGENTS.md says: the dry run
  first, the owner's go-ahead, and the four checks in
  [Roll back to an older version](../install.md#roll-back-to-an-older-version)
  when rolling back to an older release. The guard holds no state, and
  nothing else reads its answers.
- **Stop at Build:** if a C2 or C3 case can't refuse without reworking the
  guard's parse, go back to Design. If the change makes a plain-form test
  change its answer, stop and bring it to the owner.
- **Revert after the install:** when a commit or push from a session lands
  under the owner's account on a repo the app covers. On C8's day, the count
  also lists the commits the owner authored on those repos and checks each
  against the day's session calls. A revert PR names no repo, commit, path or
  session id.

## S5 What this leaves open

The forms below are refused today in a chained command, because a pipe,
block, subshell, background job or Bash `$(...)` stops the environment
counting; there they passed only with the prefix. After this change they pass
with no prefix. ADR 0175 keeps them out of the guard's reach, under "Who
counts as you". The owner chose to accept them for now and tighten later
where the counts show a need.

- **Already passing in a plain or `;` command today:**
  - Hidden code: `eval`, `source`, `.`, `exec`, `Invoke-Expression`, a nested
    `bash -c`, `pwsh` or `cmd /c`, an expansion used as a command word, a
    `trap` with a variable action, and PowerShell `& $sb`, `.Invoke()` or
    `[scriptblock]::Create(...)`.
  - A name the scan can't read: one built at run time
    (`x=IG_GLOBAL; unset GIT_CONF$x`), quoted (`unset "$v"`, as in a loop
    over `env | grep GIT_`), split by quotes (`unset GIT_CONF''IG_GLOBAL`),
    or matched by pattern (`unset "${!GIT@}"`, zsh `unset -m`).
  - A PowerShell path to the variable that isn't `env:`
    (`Remove-Item Environment::git_config_global`, a drive made with
    `New-PSDrive` on the Environment provider).
  - A PowerShell alias for git, or a function defined in an earlier call.
  - A script the command runs as a program rather than sources.
  - An environment that differs from the hook's: a long-running terminal in
    Codex or Antigravity, or Claude Code's shell snapshot or
    `CLAUDE_ENV_FILE`, after an earlier call with no git write changed it.
  - A remote URL that carries the owner's token
    (`https://x:$(gh auth token)@github.com/...`).
  - A command that rewrites the gitconfig itself (`git config --global`, or a
    shell redirect into `"$GIT_CONFIG_GLOBAL"`), already accepted.
- **With no plain-form equivalent today:**
  - A function defined in the same call (it needs `()` or `{}`), with a
    write placed after the git write in the text.
  - A spoofed literal-body opener: text the scan reads as a quoted
    here-document or a `@'` body, which a shell runs as code. That is an
    opener written in the other shell's syntax, or one inside a Bash string
    or comment (`echo "<<'E'"`), with its closing line later in the command.
    It matters only where the run order differs from the text order, such as
    a function called after the write. A body that never closes fails the
    scan. The fix, if the counts ever show a need, is to skip a body only
    where that shell's own tokenizer found one.
  - A PowerShell write spelled with a backtick line break or an inline
    `<# #>` comment before the operator, `,` or `in`, or between a `++` or
    `--` and the name, placed after the git write in a block that runs
    again. This one is new with the Test round 1 fixes, for the owner's
    step-5 sign-off.
- **Loops, traps and functions in a plain command.** Today's guard lets the
  environment count there, in the text's order, and the shell may run it in
  another. This change leaves them as they are.
- **Case folding in Bash on Windows.** The scan matches Bash names as
  written. `export home=...` in Git Bash may reach a Windows program as
  `HOME`. ADR 0175 counts that a shell trick, not a mistake.
