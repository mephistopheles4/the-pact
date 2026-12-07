# Spec: prefix-matchable GitHub identity commands in Antigravity

Status: draft 3 (Thorough tier, sensitive route, `PACT-215`). Draft 2 took
Design round 1's findings (`executability-lens` F1–F8, `unstated-lens` F1–F2,
`adversarial-lens` F1–F5, `data-lens` F1–F3); draft 3 takes round 2 (final)'s
findings (`executability-lens` N1, `adversarial-lens` F1–F2, `data-lens` F1).
A delta on
[0010](0010-agent-identity-guard.md) (S2, S3, S4, S5, S6) and
[0012](0012-app-wherever-installed.md). The spec counts once it is on `main`.

- **Intent:** Antigravity sessions invoke every GitHub App identity command
  (`git` writes, `gh` writes, `status`, and `poster.mjs`) as a single,
  prefix-matchable command with no environment-variable prefix and no shell
  variable expansion, so Antigravity's own allow rules match cleanly without
  widening permissions beyond the identity tool itself and without weakening
  any guard check.
- **Business driver:** the owner's time. In Antigravity on Windows
  (PowerShell), every `git` write prefixed with `$env:GIT_CONFIG_GLOBAL = ...;
  $env:GIT_TERMINAL_PROMPT = '0';` and every `gh-app.mjs`/`poster.mjs` call
  using `"$HOME/..."` disables Antigravity's prefix matching and prompts on
  every invocation (and plain `git` writes hit `force_ask`). Unanswered prompts
  time out as denials in Brigade. The driver is the issue's; the project names
  none of its own.
- **Trade-off 1: backward compatibility vs single path.** `guard.mjs` keeps
  accepting explicit `GIT_CONFIG_GLOBAL` prefixes (for Codex and any session
  still using them) while adding `gh-app.mjs git` and switching Antigravity's
  rendered guidance, deny advice, and fallback rewrite to `gh-app.mjs git` with
  literal tool paths. We keep compatibility so Codex and in-flight sessions do
  not break.
- **Trade-off 2: fixing the command shape at the source vs writing Antigravity
  `permissions.allow` in `install.mjs`.** Antigravity keeps allow rules in
  two separate files (`~/.gemini/antigravity-cli/settings.json` for CLI and
  `~/.gemini/config/config.json` for App/IDE), neither managed by `the-pact`
  today, and writing allow rules at install time would loosen permission
  defaults unasked. Fixing the command shape at the source makes a single
  **Always Allow** click cover `gh-app.mjs` / `poster.mjs` cleanly without
  widening to raw `git` or arbitrary `node` scripts, and leaves optional
  installer allow-list wiring as a clean V2 if the owner asks for it.
- **Trade-off 3: literal home path in `~/.gemini/AGENTS.md` vs `$HOME`
  portability.** Embedding the literal home path in Antigravity's global rules
  file puts the owner's OS username into text every Antigravity session loads
  (which could be quoted in public posts), but is required for Antigravity
  prefix matching on Windows PowerShell. `harness-render.mjs` emits a dry-run
  warning (without printing the path) whenever it writes a literal home path,
  and `docs/threat-model.md` records the exposure.

<!-- toc -->

- [S1 What causes the prompts](#s1-what-causes-the-prompts)
- [S2 `gh-app.mjs git` mode](#s2-gh-appmjs-git-mode)
- [S3 Guard integration (`pact/guard/guard.mjs`)](#s3-guard-integration-pactguardguardmjs)
- [S4 Rendered Antigravity guidance (`gate/harness-render.mjs`, `gate/install-run.mjs`)](#s4-rendered-antigravity-guidance-gateharness-rendermjs-gateinstall-runmjs)
- [S5 Docs and threat model](#s5-docs-and-threat-model)
- [S6 Acceptance claims](#s6-acceptance-claims)
- [S7 Rollback and stop conditions](#s7-rollback-and-stop-conditions)
- [Needs a human](#needs-a-human)
- [Left out](#left-out)

<!-- /toc -->

## S1 What causes the prompts

Antigravity has no `settings.json` shell `env` injection (`settings-env`), so
three things compound on Windows (PowerShell), especially in git worktrees
where `.git` points outside the worktree sandbox:

1. `gate/render-core.mjs` (`tool-gh-app`) and `pact/guard/guard.mjs`
   (`buildGitDenyReason`) tell Antigravity sessions to prefix every `git` write
   with `$env:GIT_CONFIG_GLOBAL = ...; $env:GIT_TERMINAL_PROMPT = '0'; git ...`.
   PowerShell statement separators (`;`), variable assignments, and variable
   expansions (`$env:USERPROFILE`, `$HOME`) miss `command(git)` and disable
   Antigravity's prefix matching, forcing an exact character-for-character
   match on every invocation.
2. When a session runs plain `git commit ...` or `git push ...`,
   `pact/guard/antigravity.mjs` rewrites `CommandLine` with that same prefix
   and returns `decision: "force_ask"`, which ignores all cached and configured
   allow rules.
3. `gh-app.mjs` and `poster.mjs` invocations in `AGENTS.md`,
   `docs/agents/agent-apps.md`, `pact/review.md`, and guard messages use
   `"$HOME/.pact/tools/..."`, whose `$HOME` variable expansion also disables
   Antigravity's prefix matching.

## S2 `gh-app.mjs git` mode

Add a `git` mode to `pact/tools/gh-app.mjs`:

```text
node <path>/gh-app.mjs git --provider <p> -- <git args>
```

1. **Argument parsing (`parseArgs`):**
   - `FLAGS.git = ['--provider']`.
   - `--` ends `gh-app.mjs` options (as in `mode === 'gh'`); everything after
     `--` is passed as `after`.
   - Missing `--`, empty `after`, unknown flags, or invalid `--provider` refuse
     with `usage` or `provider` (exit 2).
2. **Pre-flight checks (before spawning `git`):**
   - `needPlatform(io)` (Windows, macOS, Linux only).
   - `readPin(io)` and verify `Object.hasOwn(pin.apps, provider)` (refuses
     `pin/missing` or `pin/unpinned`, exit 1).
   - Verify `<home>/.pact/gh-app-<provider>.gitconfig` exists as a regular
     non-symlink file via `io.fs.lstatSync` (`!st.isSymbolicLink() &&
     st.isFile()`; refuses `gitconfig`, exit 1).
   - Refuse `tls` (exit 1) if `GIT_SSL_NO_VERIFY` is set or
     `sslVerifyOffByEnv(io.env)` is true.
   - **Defense-in-depth config-override, credential, and execution check on
     `after`:** walk leading `git` global options before the subcommand using
     closed tables matching `guard.mjs` (`parseGitSegment`):
     - Value-taking leading options (separate next token or attached `=` /
       `-C<dir>` / `-c<k>=<v>`): `-C`, `-c`, `--git-dir`, `--work-tree`,
       `--namespace`, `--super-prefix`, `--list-cmds`, `--attr-source`.
     - No-argument leading flags: `-p`, `--paginate`, `-P`, `--no-pager`,
       `--bare`, `--no-replace-objects`, `--no-lazy-fetch`,
       `--no-optional-locks`, `--no-advice`, `--literal-pathspecs`,
       `--glob-pathspecs`, `--noglob-pathspecs`, `--icase-pathspecs`,
       `--version`, `-v`, `--help`, `-h`, `--html-path`, `--man-path`,
       `--info-path`.
     - **Refuse `git/override` (exit 1) on:**
       - `--config-env`, `--config-env=*`, `--exec-path`, `--exec-path=*`;
       - any unknown leading option or `--` before the subcommand (fail closed);
       - `-c <k>=<v>` or `-c<k>=<v>` with no `=`, empty key, or key matching
         `/^(?:credential|user|author|committer|include|includeif|http|url|remote|branch|alias|pager|gpg|filter|difftool|mergetool)(?:\.|$)|^core\.(?:askpass|sshcommand|fsmonitor|hookspath|pager|editor|gitproxy)$|^diff\.external$|^diff\..*\.(?:textconv|command)$|^merge\..*\.driver$|^sequence\.editor$|^protocol\..*\.allow$/i`;
       - subcommand `credential` or any subcommand starting with `credential-`
         (case-insensitive), matching `GH_FORBIDDEN_FIRST`'s `auth` ban so an
         Always-Allowed `gh-app.mjs git` prefix can never dump raw app or owner
         tokens to stdout;
       - `git config` unless it is a pure read-only query: scanning stops at
         `--`, `get`/`list` are accepted only as the first argument immediately
         after `config` (before any option or `<name>`), at least one read-only
         query (`--get`, `--get-all`, `--get-regexp`, `--get-urlmatch`,
         `--list`, `-l`, `--help`, `-h`, or leading `get`/`list`) is present
         before `--`, AND zero write/edit/unset/replace/add/rename/remove flags
         or subcommands (`--add`, `--unset`, `--unset-all`, `--replace-all`,
         `--rename-section`, `--remove-section`, `--edit`, `-e`,
         `--fixed-value`, or leading `set`, `unset`, `rename-section`,
         `remove-section`, `edit`) appear before `--`.
3. **Safe `git` lookup (`findGit(io)`):**
   - Search `io.env.PATH` for `git.exe` (Windows) or `git` (POSIX), skipping
     empty entries, relative entries, and any folder inside `io.cwd`
     (`insideHere(io, dir)`).
   - For each candidate `p`, check `statSync(p).isFile()` (and `X_OK` on
     POSIX), resolve `real = realpath(io, p)` (so symlinked `git` such as
     Homebrew on macOS works), and then verify `!insideHere(io, dirname(real))`,
     `lstatSync(real)` is a regular non-symlink file, and `.exe` suffix on
     Windows — matching `findGh(io)`. Refuse `git` (exit 1) if none is found.
4. **Child environment and execution:**
   - Start from `cleanEnv(io.env)` (stripping `GH_TOKEN`, `GITHUB_TOKEN`,
     `GH_ENTERPRISE_TOKEN`, `GITHUB_ENTERPRISE_TOKEN`, `GH_HOST`, `GH_DEBUG`,
     `DEBUG`, etc.), then strip (case-insensitively on Windows, exact +
     case-insensitive for `GIT_*`) `GIT_CONFIG_COUNT`, `GIT_CONFIG_PARAMETERS`,
     `GIT_CONFIG_SYSTEM`, `GIT_CONFIG`, `GIT_ASKPASS`, `SSH_ASKPASS`,
     `GIT_SSH_COMMAND`, `GIT_SSH`, `GIT_CONFIG_GLOBAL`, `GIT_TERMINAL_PROMPT`,
     `GIT_EXEC_PATH`, `GIT_PAGER`, `GIT_EDITOR`, `GIT_SEQUENCE_EDITOR`,
     `GIT_EXTERNAL_DIFF`, `GIT_CURL_VERBOSE`, `GIT_TRACE_CURL`,
     `GIT_TRACE_REDACT`, `NODE_OPTIONS`, and `PACT_GH_APP_OWNER_FALLBACK`.
   - Set `GIT_CONFIG_GLOBAL` to the slash-normalized absolute path of
     `<home>/.pact/gh-app-<provider>.gitconfig` and `GIT_TERMINAL_PROMPT` to
     `'0'`.
   - Spawn the resolved `git` with `args = after`, `{ cwd: io.cwd, env, shell:
     false, stdio: 'inherit', windowsHide: true }`.
   - If `r?.error`, refuse `git` (exit 1). Otherwise return `typeof r.status
     === 'number' ? r.status : 1`, preserving `git`'s exact exit code.
5. **Refusals (`REASONS`, `NEXT`) and header comment:**
   - Add `'git/override'` to both `REASONS` and `NEXT` (holding
     `gate/tests/refusal-next.test.mjs`).
   - Update `NEXT.mode` and the header usage comment of `pact/tools/gh-app.mjs`
     to include `git`.

## S3 Guard integration (`pact/guard/guard.mjs`)

1. **Unwrapping `gh-app.mjs git` (fail-closed, no rule bypass):**
   - **Loop 1 (table rules — runs unconditionally, even when `identityEnabled`
     is false or provider is unpinned):** whenever `programName(tokens[at]) ===
     'node'` and any token after `node` has basename `gh-app.mjs` (case-
     insensitive) followed by `git` and `-- <gitArgs>`, evaluate all table
     rules (`denyRulesByWord`, `askRulesByWord`, `gitConfigRows`) against the
     unwrapped synthetic tokens `['git', ...gitArgs]` as well. Cleaner deny and
     ask rules (`git worktree remove`, `git branch -D`) and Claude Code
     `gitConfigRows` can never be bypassed through `gh-app.mjs git`.
   - **Candidate gate (`hasCandidate`):** whenever `identityEnabled` is true
     and a segment has `prog === 'node'` with any token referencing `gh-app.mjs`
     (basename `gh-app.mjs`, or `-e`/`--eval` referencing `gh-app.mjs`), set
     `hasCandidate = true` so `identityAnswer()` always executes.
   - **Identity checks in `identityAnswer()` on any `node` segment referencing
     `gh-app.mjs` in `git` mode (or with Node flags before `gh-app.mjs`):**
     - Fail closed (`deny`, `identity-git`, regardless of git subcommand) if:
       - any Node flag precedes `<script>` (e.g. `-r`, `--import`, `-e`,
         `--no-warnings`, `--`);
       - `<script>` does not resolve to `<pactDir>/tools/gh-app.mjs` (planted
         path in repo or elsewhere). Accept literal `<pactDir>/tools/gh-app.mjs`
         (slash-normalized, case-folded on Windows), `"$HOME/.pact/tools/gh-app.mjs"`
         (when `HOME` is untainted and matches `homeDir`), or
         `"$env:USERPROFILE/.pact/tools/gh-app.mjs"` (in `psMode` only when
         `shell !== 'bash'` and `USERPROFILE` is untainted and matches
         `homeDir`); handle Windows backslashes via cross-mode agreement as
         `evalGitConfigRhs`/`canCrossExempt` do;
       - `--provider <p>` is missing or `<p> !== provider`, or `--` is missing,
         or `<gitArgs>` is empty;
       - `homeTainted`, `userProfileTainted`, `segEnvCleared`, or any
         inline/preceding `HOME` or `USERPROFILE` assignment/unset is active
         (even when `<script>` is a literal path, so a steered session cannot
         redirect `os.homedir()` to a fake pin/gitconfig);
       - `gitDirTainted`, `gitCountOrParamsTainted`, `gitConfigOverrideInSeg`,
         or any `git -c` override / `--config-env` / `credential` subcommand /
         non-read-only `git config` call appears in `<gitArgs>`;
       - `verifyGitconfig()` fails (`identity-gitconfig`).
     - When every check passes, the segment is satisfied and returns `null`
       (no `overwrite_ask`, no `force_ask`).
2. **Literal tool paths in Antigravity guard messages and rewrites:**
   - Shared safe-literal rule (`formatLiteralTool(pactDir, toolName, platform)`):
     slash-normalize `${pactDir}/tools/${toolName}`; emit the literal path
     ONLY when it matches `/^[A-Za-z0-9_./: -]+$/` (Windows, also rejecting
     `WIN_PATH_BAD`) or `/^[A-Za-z0-9_./ -]+$/` (POSIX), single-quoting only
     when it contains spaces; otherwise return `{ text: '"$HOME/.pact/tools/'
     + toolName + '"', isLiteral: false }`.
   - `buildGhReason` and `buildGitconfigReason`: for `provider ===
     'antigravity'`, use `formatLiteralTool` for `gh-app.mjs` and `poster.mjs`
     (no `$HOME` expansion). Keep `"$HOME/..."` for `claude` and `codex`.
   - `buildGitDenyReason`: for `provider === 'antigravity'` when
     `!envHoldsGitconfig`, direct the session to
     `node <literal-gh-app> git --provider antigravity -- <git args>`.
   - Antigravity `overwrite_ask` (single simple plain `git` write):
     require `formatLiteralTool(...).isLiteral === true` in
     `isOverwriteEligible` (falling back to `deny` if not safe literal);
     extract `<git args>` via
     `command.slice(bashStates[0].tokenOffsets[0] + bashStates[0].rawTokens[0].length).trimStart()`
     and rewrite `CommandLine` to
     `node <literal-gh-app> git --provider antigravity -- <git args>`.
     `pact/guard/antigravity.mjs` still emits `decision: "force_ask"` (never
     `allow`), preserving spec 0010's security invariant.
3. **Backward compatibility:**
   - Explicit `$env:GIT_CONFIG_GLOBAL = ...; git ...` and
     `GIT_CONFIG_GLOBAL=... git ...` commands remain accepted by `guard.mjs`
     for Codex and any session that still runs them.

## S4 Rendered Antigravity guidance (`gate/harness-render.mjs`, `gate/install-run.mjs`)

1. `renderHarnesses` in `gate/harness-render.mjs` accepts optional
   `home = null` and `platform = process.platform` parameters (defaults keep
   existing callers and unit tests unchanged, and let POSIX CI tests exercise
   Windows `C:\...` paths directly).
2. `gate/install-run.mjs` passes `home` into `writeRenders({ stage, staged,
   taken, home })` -> `renderHarnesses({ ..., home })`.
3. In `rulesFor(rules, h, warn, home)`: when `h.id === 'antigravity'` and the
   rendered rules contain the `tool-gh-app` line, format literal tool paths
   using the exact same safe-literal rule as S3.2 (slash-normalize `home`,
   strict character allow-list, single-quote if spaces, else fall back to
   `"$HOME/.pact/tools/..."`), and rewrite that line to:
   ```markdown
   - **Use your pinned GitHub App:** run git writes through `node <gh-app> git --provider antigravity -- <git args>`, and run GitHub writes through `node <poster>` (when on) or `node <gh-app> gh --provider antigravity`.
   ```
   When a literal `home` path is embedded, emit one dry-run warning via `warn`
   (without printing the path itself, matching lines 242–243):
   `'its rules hold your literal home path for prefix-matched tool commands; sessions read that file and may quote it.'`
4. Claude Code and Codex rendered rules are unchanged, and
   `builder/default-config/` remains machine-independent (`agent-identity` is
   off in the default config).

## S5 Docs and threat model

- Update `docs/agent-identity.md` to document `gh-app.mjs git --provider <p> --
  <git args>` and Antigravity's updated command shape and rewrite behavior.
- Update `docs/threat-model.md` (`Agent-identity guard`, `Antigravity git
  rewrite behavior`, and `What leaves the machine`) to record `gh-app.mjs git`,
  its `PATH`-only `realpath` `git` lookup, its config/credential/execution-key
  refusals, `guard.mjs` unwrapping it for table rules, the literal home path
  in rendered Antigravity rules, and that Always-Allowing `gh-app.mjs git`
  still carries `git`'s subcommand execution reach (`rebase -x`, `bisect run`,
  `submodule foreach`).
- Update `AGENTS.md`, `docs/agents/agent-apps.md`, and `pact/review.md` so
  PowerShell examples direct Antigravity sessions to use the literal tool paths
  from their rules file instead of `"$HOME/.pact/tools/..."` (keeping
  `"$HOME/..."` for harnesses without literal paths).
- Update `docs/rule-reasons.md` if the `Use your pinned GitHub App` entry
  refers to the old Antigravity prefix wording.
- `docs/spec/README.md` lists `0030-antigravity-identity-invocation`. Run
  `node docs/toc.mjs` if any heading changes in a doc over 100 lines.

## S6 Acceptance claims

- **C1 (`gh-app.mjs git` happy path):** `gh-app.mjs git --provider antigravity
  -- <args>` checks pin and regular non-symlink gitconfig, builds child env
  from `cleanEnv(io.env)` stripping `GIT_*`, `SSH_ASKPASS`, and
  `PACT_GH_APP_OWNER_FALLBACK`, sets `GIT_CONFIG_GLOBAL` and
  `GIT_TERMINAL_PROMPT=0`, spawns `PATH`-resolved `git` (via `realpath`, never
  from `cwd`) with `shell: false` and `stdio: 'inherit'`, and returns `git`'s
  exact exit code.
- **C2 (`gh-app.mjs git` refusals):** refuses with exit 2 on missing `--`,
  empty `<git args>`, or bad `--provider`; refuses with exit 1 on `pin/missing`,
  `pin/unpinned`, missing/symlinked `gitconfig`, `tls` (`GIT_SSL_NO_VERIFY`),
  or `git/override` (`-c credential.*`/`user.*`/`author.*`/`committer.*`,
  execution-hook keys `core.fsmonitor`/`core.hookspath`/`core.pager`/`core.editor`/
  `diff.external`/`sequence.editor`/`protocol.*.allow`, `--config-env`,
  `--exec-path`, unknown leading options, `credential`/`credential-*`
  subcommands, and non-read-only `git config` calls). Every refusal has a
  `NEXT:` line (`refusal-next.test.mjs`).
- **C3 (`guard.mjs` unwrapping — fail-closed, no bypass):** `gh-app.mjs git`
  cannot bypass cleaner table rules (`git worktree remove`, `git branch -D`)
  even when `agent-identity` is off/unpinned; `node <flags> <gh-app> git ...`
  is explicitly denied; mismatched `--provider`, planted `./gh-app.mjs`,
  tainted `HOME`/`USERPROFILE`/`env -i`, and config overrides are denied.
- **C4 (`guard.mjs` clean pass):** a valid `node <literal-gh-app> git
  --provider antigravity -- commit -m "msg"` (and `push`, `tag`, `merge`,
  `rebase`) returns `null` from `answerCall` (no `force_ask`, no rewrite).
- **C5 (Antigravity fallback rewrite and messages):** plain `git commit -m
  "msg"` in Antigravity still returns `overwrite_ask` (`antigravity.mjs` emits
  `force_ask`, never `allow`), rewriting `CommandLine` to `node
  <literal-gh-app> git --provider antigravity -- commit -m "msg"` (and falls
  back to `deny` when `pactDir` is not safe literal); compound `git` denies and
  `gh` denies use literal paths (no `$HOME`).
- **C6 (Backward compatibility):** explicit `$env:GIT_CONFIG_GLOBAL = ...; git
  ...` and `GIT_CONFIG_GLOBAL=... git ...` commands still pass `guard.mjs`;
  Claude Code and Codex behavior is unchanged.
- **C7 (Rendered Antigravity rules):** `renderHarnesses(..., { home })` renders
  Antigravity's `Use your pinned GitHub App` rule with `gh-app.mjs git` and
  literal tool paths (no `$env:GIT_CONFIG_GLOBAL`, no `;`, no `$HOME` /
  `$env:USERPROFILE`), single-quoting paths with spaces, falling back on unsafe
  chars, and emitting the dry-run warning.
- **C8 (No widened permissions):** `install.mjs` writes nothing to
  `~/.gemini/antigravity-cli/settings.json` or `~/.gemini/config/config.json`
  and adds no `permissions.allow` entries.
- **C9 (Type check and CI):** `node typecheck/check.mjs` passes with no
  baseline increase; CI's three jobs (`gate`, `gate-macos`, `gate-windows`)
  pass on the reviewed head.
- **C10 (Live Antigravity verification on Windows PowerShell):** after owner
  install apply, in a live Antigravity Windows worktree session, clicking
  **Always Allow** once on a `node <literal-gh-app> git --provider antigravity
  -- ...` call lets a second distinct `git` write run without prompting, and
  the stored allow rule stays scoped to `gh-app.mjs` (not bare `node`).

## S7 Rollback and stop conditions

- **Rollback:** revert the PR commit and run the pact's dry run and apply. No
  files are written to `~/.gemini/antigravity-cli/settings.json` or
  `~/.gemini/config/config.json`, and `rules.json` schema is unchanged, so
  rollback requires no extra cleanup step.
- **Target environment vs dev/CI:** dev/CI tests run `gh-app.mjs`, `guard.mjs`,
  and `harness-render.mjs` directly under Node without Antigravity's own
  permission matcher; C10 covers the live Windows PowerShell Antigravity
  matcher.
- **Stop conditions:** stop and escalate to the owner if (1) live Antigravity
  testing (C10) still prompts on a second distinct `gh-app.mjs git` call after
  **Always Allow**, or if **Always Allow** widens to bare `command(node)`; or
  (2) existing `guard.test.mjs`, `gh-app.test.mjs`, or `refusal-next.test.mjs`
  tests regress in a way that conflicts with spec 0010/0012.

## Needs a human

1. **Install apply (after CI passes on the reviewed head):** the owner reviews
   the dry run (confirming the new literal-path warning and rendered
   Antigravity rules) and runs `--apply` in their own terminal. Done-criteria:
   apply exits 0 and `~/.gemini/AGENTS.md` contains the literal `gh-app.mjs
   git` / `gh-app.mjs gh` / `poster.mjs` paths.
2. **Live Antigravity verification (C10, right after apply, before closing
   `PACT-215`):** in an Antigravity Windows worktree session, run two distinct
   `gh-app.mjs git --provider antigravity -- ...` writes, clicking **Always
   Allow** on the first. Done-criteria: the second runs without prompting, and
   `/permissions` confirms the saved rule is scoped to `gh-app.mjs` (not bare
   `command(node)`).

## Left out

- **Installer-managed Antigravity `permissions.allow` entries:** deferred to a
  follow-up if the owner wants `install.mjs` to pre-populate exact
  `command(node <literal>/.pact/tools/gh-app.mjs ...)` rules in
  `~/.gemini/antigravity-cli/settings.json` / `~/.gemini/config/config.json`.
- **Migrating Codex to `gh-app.mjs git`:** `gh-app.mjs git` supports all three
  providers (`claude`, `codex`, `antigravity`), so Codex can adopt it later if
  needed, but Codex's rendered `AGENTS.md` and deny messages stay unchanged in
  this change.
