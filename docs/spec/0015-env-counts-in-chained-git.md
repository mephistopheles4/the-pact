# Spec: the session's git config counts in chained commands

Status: draft 2, after the spec's first review round (the spec pair and the
security pair), with their findings folded in. A delta on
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
run over the same calls.

| | Refusals |
| --- | --- |
| Refused on the day | 145 |
| Pass today's guard, which PRs 708 and 709 changed that morning | 61 |
| Still refused by today's guard | 84 |
| Pass once the environment counts in chained forms, with no scan | 55 of the 84 |
| Of those, pass S1.1's scan | 43 (35 Bash, 8 PowerShell) |
| Of those, refused only for the inline prefix the old refusal asked for | 12, all PowerShell |
| Still refused after the change: they set a git config variable or pass `-c` | 29 |

The scan also runs on loops, traps and functions (S1.1), where today's guard
lets the environment count. It would have refused none of the day's 36 such
calls that named git and passed.

Claude Code's worktree isolation can still refuse a command the guard passes.
The records don't show which of the two checks runs first. If isolation
runs first, every one of those refusals had passed it already; if the hook
runs first, its verdict on them is unseen. The estimate below takes the
second case, the lower one, from isolation's own record that day. It passed
89% of the 1,347 worktree Bash calls that named git (by shape: 303 of 342
with only a pipe), and refused none of the 550 PowerShell calls that named
git. Applied shape by shape:

- **On the first day:** about 37 of the 84 refusals go (29 Bash, 8
  PowerShell), 44%.
- **Once sessions stop adding the prefix** (S1.2): about 49 of the 84 go,
  58%, and with them some of the 10 isolation refusals that day for a command
  that "sets GIT_CONFIG_GLOBAL".

The issue's count of 226 worktree isolation refusals is over its 35
background sessions; the 242 files here include interactive ones. Those
refusals are Claude Code's, and this change leaves them as they are. The
owner's decision dropped the one-git-per-call rule that was aimed at them.

**Recommendation: build it.** It removes 44% to 58% of the identity refusals
today's guard still gives. The cost is a scan in one function, a flag on one
starting value, a message, and their tests.

- **Business driver:** the owner's decision, relayed by the lead, to try
  trusting the expected `GIT_CONFIG_GLOBAL` from the environment in chained
  commands while nothing in the command changes git's config variables. Where
  nothing else decides, take the option that is cheaper to reverse.
- **Trade-off: fewer refusals against a wider pass.** A chained command now
  passes where it was refused. S1.1 keeps the guard's reach on what it is for
  ([ADR 0175](../adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)):
  a session's mistake in an ordinary command shape. Any write to a git config
  variable it can name, anywhere in the command, still refuses. So do the
  hidden-code forms a session would reach for: `eval`, `source`, a nested
  shell.
- **Trade-off: a text scan against the guard's parse.** The parse tracks
  writes in the order a plain command runs them. In a pipe, a loop or a
  function, the order the shell runs things in is not the order of the text,
  and the parse misses forms such as `read`, `printf -v`, `local`,
  `${NAME:=...}` and `HOME=`. So S1.1 scans the whole text. It sometimes
  refuses prose that names a variable. Such a command is refused today as
  well, so nothing passes that should not.
- **Trade-off: PowerShell `$(...)` and Bash `"$(...)"` stay refused.** The
  owner's words named `$(...)`. Bash `$(...)` outside double quotes now
  counts. The two forms above stay among the disqualifiers that today stop
  the environment counting in every form. Those disqualifiers also decide how
  the guard reads `HOME` and `USERPROFILE` in a prefix, which this change
  doesn't touch. The count shows the cost is small: replayed without them,
  not one more of the day's refusals passes.

<!-- toc -->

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
   `GH_REPO` handling it feeds. The environment now also counts in those
   forms, for every git write in the command, when all of these hold:
   - the environment's `GIT_CONFIG_GLOBAL` names the expected gitconfig, and
     `GIT_TERMINAL_PROMPT` is unset or `0`, as today;
   - no disqualifier that today stops the environment counting in every form
     applies. These stay: a `"$(...)"` inside double quotes, a PowerShell
     `$(...)`, an expandable here-string holding `$`, `${env:...}`,
     `[Environment]::` or `[System.Environment]::`, a deep backtick, and a
     segment the guard can't split;
   - every disqualifier the guard applies to a git segment today stays. These
     are `-c` on the keys 0010 lists, `--config-env`, `--git-dir`, an active
     `GIT_CONFIG_COUNT` or `GIT_CONFIG_PARAMETERS`, and an `env` that clears or
     unsets (`env -i`, `env -`, `--ignore-environment`, `-u`, `-S`);
   - **S1.1's scan passes** (below).

   The scan also runs on a command that has a loop (`for`, `while`, `until`,
   `foreach`), a `trap`, or a function definition, chained or not. On those,
   when it fails, the environment doesn't count. Today's guard lets the
   environment count there in the text's order, and the shell runs it in
   another. Any other command is judged exactly as today.

   **The scan** reads the command's raw text, comments included. It skips
   only the bodies of literal here-documents: a Bash here-document whose
   delimiter is quoted (`<<'EOF'`, `<<"EOF"`, `<<\EOF`) and a PowerShell
   `@'...'@` here-string. It reads every other body, unquoted Bash
   here-documents included, since the shell expands them. It fails on any of
   these:
   - **A git config variable named other than as a plain read.** The names are
     the guard's `GUARDED_ENV_NAMES` (`GIT_CONFIG_GLOBAL`,
     `GIT_TERMINAL_PROMPT`, `GH_REPO`, `HOME`, `USERPROFILE`, `GIT_DIR`,
     `GIT_CONFIG`, `GIT_COMMON_DIR`, `GIT_CONFIG_SYSTEM`, `GIT_CONFIG_COUNT`,
     `GIT_CONFIG_PARAMETERS`, `GIT_ASKPASS`, `SSH_ASKPASS`), any name starting
     `GIT_CONFIG`, `GIT_AUTHOR_` or `GIT_COMMITTER_`, and `HOMEDRIVE`,
     `HOMEPATH`, `GIT_EXEC_PATH`, `GIT_SSH`, `GIT_SSH_COMMAND` and
     `XDG_CONFIG_HOME`. A name matches as a whole word, with `_` part of the
     word.
     - Bash syntax, case as written: the plain reads are `$NAME`, `${NAME}`
       and `$env:NAME`, each with no assignment operator (`=`, `+=`, `-=`,
       `*=`, `/=`, `%=`, `??=`), `,`, `++` or `--` after it. Every other
       mention is a write: an assignment or inline prefix, `+=`,
       `env NAME=`, `env -u NAME`, an operand of `unset`, `export`,
       `declare`, `typeset`, `local`, `readonly`, `read`, `mapfile`,
       `readarray` or `printf -v`, and `${NAME=...}`, `${NAME:=...}` or any
       other expansion with an operator.
     - PowerShell syntax, any case: `$env:NAME` followed by an assignment
       operator, `,`, `++` or `--`, or preceded by `++` or `--`, is a write.
       So is any `env:` path not written as `$env:`, whatever name follows,
       as in `Remove-Item Env:NAME` or `(Get-Item Env:NAME).Value = ...`.
       PowerShell sets an environment variable no other way that names it.
   - **Hidden code.** As a command: `eval`, `source`, `.`, `exec`,
     `Invoke-Expression`, `iex`, `Invoke-Command` or `icm`; a shell run with
     `-c` (`sh`, `bash`, `zsh`, `dash`, `ksh`); `pwsh` or `powershell`; or
     `cmd` with `/c`, `/k` or `/d`. Also a built name: `unset`, `export`,
     `declare`, `typeset`, `local`, `readonly`, `read`, `mapfile`,
     `readarray` or `printf -v` whose first operand starts with `$`.
   - **A config override anywhere in the text:** `-c` followed by a key 0010
     lists (`credential.`, `user.`, `author.`, `committer.`,
     `core.askPass`, `include.`, `includeIf.`, `http.`, `url.`, any case),
     or `--config-env`. That covers a git write whose subcommand is a
     variable or a function's `"$@"`, which the per-segment check doesn't
     reach.

   If the scan throws, the environment doesn't count, and the command is
   judged as today. The scan reads the text once with a fixed set of
   patterns, so its time is linear in the command's length. The existing
   `answerCall` timing test bounds it.
2. **The refusal says the environment already counts.** When the environment
   holds the expected gitconfig (S1.1's first condition) and a git write is
   still refused, the `identity-git` reason stops asking for a prefix. It
   keeps today's opening, `Plain git writes are blocked while agent-identity
   is on for <provider>.`, so a count can find both texts. It then says the
   session's environment already points `GIT_CONFIG_GLOBAL` at the app's
   gitconfig, and that it counts unless the command changes git's config. It
   tells the session to remove three things and run the command again with
   no prefix:
   - any git config variable it sets, unsets or names other than as `$NAME`
     or `$env:NAME` (as in a commit message);
   - any git `-c`, `--config-env`, `eval`, `source` or nested shell;
   - any `"$(...)"` in double quotes or PowerShell `$(...)`, writing a commit
     message to a file in the system's temp folder and passing `-F <file>`
     instead.

   Its last clause says that if the session can't tell what is refused, it
   can run the git write alone, in a call of its own. The reason stays fixed
   text: it names the provider and nothing else, with no path and nothing
   from the call or the pin. When the environment does not hold the expected
   gitconfig, the reason is today's, word for word.
3. **Docs.** 0010 S3's disqualifier line (lines ~473-478) and its refusal
   text (lines ~585-602) name this spec. Two places describe the guard as
   refusing a compound command: the threat model's guard paragraph under
   "Text into a session" (lines ~99-131) and its agent-app paragraph under
   "What leaves the machine" (lines ~368-380). Both say the environment counts
   in chained commands under S1.1's condition, and the residual this change
   adds goes beside "Who counts as you". `agent-identity.md` (lines ~88-100)
   says the same. A dated log records the change and the count, as counts and
   shapes only: no command text, path, repo name or session id.

The change is in the shared guard, so it applies to every provider. It makes
a difference wherever the shell's environment holds the expected gitconfig:
in Claude Code, through the settings' `env`; in Codex and Antigravity, only
where a session or the owner has set it, since their rules file tells
sessions to use the prefix.

## S2 Acceptance claims

- **C1:** with the environment holding the expected gitconfig, a git write
  passes in each chained form. In Bash: a pipe, a background job, a subshell,
  a `{ }` block, and a `$(...)` and backtick substitution outside double
  quotes. In PowerShell: a pipe, a `( )` group, a `& { }` script block, an
  `if` block and a `foreach` block. Each also passes with `cd "$HOME/x"` or
  `$env:USERPROFILE` read in it. Today's guard refuses each. One Bash pipe
  and one PowerShell pipe case also run through the installed hook
  (`runHook`), on each of CI's three jobs.
- **C2:** in a chained form, a write to each name S1.1 lists refuses. One
  table-driven test covers every listed name, with an assignment in Bash and
  a `$env:` assignment in PowerShell. A second covers each write form, on
  `GIT_CONFIG_GLOBAL` and `HOME`:
  - Bash: an inline prefix, `+=`, `env NAME=`, `env -u`, `unset`, `export`,
    `declare`, `typeset`, `local`, `readonly`, `read`, `mapfile`,
    `readarray`, `printf -v` and `${NAME:=...}`;
  - PowerShell: `+=`, `,` (a list assignment), `++`, `Remove-Item Env:` and
    `(Get-Item Env:...).Value =`.

  Each write refuses whether it comes before or after the git write in the
  text, and inside a loop, a function body, a subshell or an unquoted
  here-document body.
- **C3:** in a chained form, each of these refuses:
  - `eval`, `source`, `.`, `Invoke-Expression`, `bash -c`, `pwsh` and
    `cmd /c`;
  - an `unset` or `export` with a built name;
  - `git -c credential.helper=...` (also behind a variable subcommand),
    `--config-env` and `--git-dir`;
  - `env -i git push`, an exported `GIT_CONFIG_COUNT`, a `"$(...)"` in double
    quotes, a PowerShell `$(...)` and `[Environment]::`.
- **C4:** with the environment's `GIT_CONFIG_GLOBAL` missing or naming
  another file, or `GIT_TERMINAL_PROMPT=1` in the environment, each chained
  form in C1 refuses as today.
- **C5:** a command with no chained form, loop, trap or function gets the
  same answer as today. The existing guard tests show it, except two. The
  PACT-130 C6 test (`guard.test.mjs` ~1887) asserted that `(git commit -m x)`
  and `git commit -m x | cat` refuse with the environment set; it is rewritten
  to C1's pass, keeping its case for a hook environment with no `HOME`. Any
  test of a loop, trap or function that today passes with a write in it
  moves to C2.
- **C6:** a chained git write that names a git config variable only in a
  quoted-delimiter here-document body, or a PowerShell `@'...'@` body,
  passes. One that names it in a quoted commit message on the command line,
  or in an unquoted here-document body, refuses, as today.
- **C7:** with the environment holding the expected gitconfig, the
  `identity-git` reason keeps the opening, names no prefix and no path, and
  holds the three removals and the run-it-alone clause. Without it, the
  reason is today's text for each shell.
- **C8 (measured, not a test):** count the first full day after the install
  with the method in "What the count says", which is on PACT-133. Find a
  refusal by the reason's fixed opening, which both texts keep. It passes when
  `identity-git` refusals per session are at most 60% of the 2026-11-28 rate
  under today's guard (84 over that day's sessions), and none refuses a
  chained command that S1.1's scan passes. Revert (S4) if a push or commit
  from a session lands under the owner's account on a repo the app covers,
  where today's guard would have refused it. The issue's "Done when" is
  amended to this, by the owner.

## S3 Route, ticket, timing and boundaries

- **Route:** the sensitive route: the guard decides which identity a git
  write uses. Thorough, one ticket, with the security pair on this spec and
  on the diff.
- **T1:** `claude/guard/guard.mjs` (the scan, `envGitConfigOk`'s starting
  value in `analyzeMode`, and `buildGitDenyReason` with an "environment
  holds" input at its two call sites), `gate/tests/guard.test.mjs` (C1 to C7,
  and the PACT-130 C6 test rewritten), 0010 S3, the threat model's two
  paragraphs, `agent-identity.md`, and a dated log.
- **Boundary:** an install or update brings the new guard onto the machine.
  The guard holds the outbound boundary: a git push from a session to GitHub
  goes out as the app. This change loosens that control, so it comes to the
  owner under the threat model's step 5.
- **Timing:** the owner's step-5 sign-off goes on the PR, after the security
  pair's verdict on the diff and CI's three jobs passing on the reviewed head,
  and before the merge. The install follows the merge on the owner's go-ahead,
  with its dry run first (AGENTS.md, Installing). C8 counts the first full day
  after it. One live check follows the install: a chained
  `git commit ... | cat` in a worktree passes, and the commit's author is the
  app.

## S4 Rollback and stop conditions

- **Rollback:** revert the merge, then install as AGENTS.md says: the dry run
  first, the owner's go-ahead, and the four checks in
  [Roll back to an older version](../install.md#roll-back-to-an-older-version)
  when rolling back to an older release. The guard holds no state, and
  nothing else reads its answers.
- **Stop at Build:** if a C2 or C3 case can't refuse without reworking the
  guard's parse, go back to Design. If the scan makes an existing plain-form
  test change its answer, stop and bring it to the owner.
- **Revert after the install:** on C8's revert trigger.

## S5 What this leaves open

- **What newly passes.** The forms below are refused today in a chained
  command, because a pipe, block, subshell or background job stops the
  environment counting. After this change they pass there. They already pass
  today in a plain or `;` command. ADR 0175 keeps them out of the guard's
  reach, under "Who counts as you".
  - A name built by string joining that S1.1's built-name check doesn't see
    (`n=GIT_CONFIG; unset ${n}_GLOBAL`, or a PowerShell path built from
    strings).
  - A function or alias standing in for git with no `-c` in its text.
  - A script the command runs as a program rather than sources.
  - An environment that differs from the hook's: a long-running terminal in
    Codex or Antigravity after an earlier call unset the variable.
  - A command that rewrites the gitconfig itself (`git config --global`),
    already accepted.
- **Case folding in Bash on Windows.** The scan matches Bash names as
  written. `export home=...` in Git Bash may reach a Windows program as
  `HOME`. ADR 0175 counts that a shell trick, not a mistake.
