# Spec: enable the cleaner in Codex and Antigravity

Status: draft 2 (Standard tier, `PACT-245`). Draft 2 addresses Design round 1
findings (`executability-lens` F1–F5, `unstated-lens` F1–F3). A delta on
[0007](0007-harness-agnostic-pact.md) (S5, S7, S21) and
[0032](0032-antigravity-identity-invocation.md) (S4.3). The spec counts once it
is on `main`.

- **Intent:** Enable the pact cleaner (`pact/tools/cleaner.mjs`) in Codex and
  Antigravity — rendering the cleaner rule bullet into both harnesses when
  `cleaner` is on, formatting Antigravity's cleaner invocation with a
  prefix-matchable literal tool path, verifying non-Claude execution and guard
  parity, and bringing docs and Scriptorium copy in line with what holds now.
- **Business driver:** the owner's time and harness parity. When `cleaner` is
  on, the installer already deploys `~/.pact/tools/cleaner.mjs` and writes the
  8 cleaner deny rules plus the `cleaner-override` ask rule into
  `~/.pact/guard/rules.json`, wired through Codex's (`~/.codex/hooks.json`) and
  Antigravity's (`~/.gemini/config/hooks.json`) guard hooks (matching Claude
  Code's sixteen `Bash`/`PowerShell` `settings.json` deny rules and two ask
  rules). Withholding the cleaner bullet from their
  `AGENTS.md` leaves sessions blocked from raw `git worktree remove` and
  `git branch -d` while never telling them the cleaner exists (and blocking
  orchestrators such as `/head-chef` that check user-level rules for a named
  cleaner). In Antigravity on Windows (PowerShell), `"$HOME/.pact/tools/..."`
  also disables prefix matching on allow rules. The driver is the issue's; the
  project names none of its own.
- **Trade-off 1 (worktree scope vs live-session safety):** Keep `cleaner.mjs`
  scoped to linked worktrees directly under `<main>/.claude/worktrees/` (used
  by Claude Code and Brigade across all harnesses) and leave native desktop
  worktrees outside that folder (Antigravity's
  `~/.gemini/antigravity/worktrees/` and Codex's `.codex/worktrees/`) out of
  V1. Neither harness publishes a documented on-disk active-session cwd file,
  so scanning their native desktop folders would risk deleting a live
  workspace; Codex also places worktrees outside `$HOME` with colliding
  basenames.
- **Trade-off 2 (`cleaner` capability vs removing `<!-- pact:if cleaner -->`):**
  Keep `"cleaner"` in `CAPABILITIES` and add `"cleaner"` to `codex` and
  `antigravity` in `harnesses/known.json` rather than stripping
  `<!-- pact:if cleaner -->` from `pact/rules.md`. This preserves Claude Code's
  exact rendered bytes, lets custom `harnesses.own` entries opt in or out
  cleanly, and keeps existing conditional-block rendering intact.
- **Trade-off 3 (literal home path in Antigravity `tool-cleaner` vs `$HOME`
  portability):** Render Antigravity's `tool-cleaner` bullet using
  `literalToolPath(home, 'cleaner.mjs', platform)` (matching Spec 0032 S4.3 for
  `gh-app.mjs` and `poster.mjs`), falling back to
  `"$HOME/.pact/tools/cleaner.mjs"` when `home` is null or holds unsafe
  characters, and emitting the existing literal-home-path dry-run warning at
  most once per harness render.

<!-- toc -->

- [S1 Current mismatch](#s1-current-mismatch)
- [S2 Harness capabilities (`harnesses/known.json`)](#s2-harness-capabilities-harnessesknownjson)
- [S3 Antigravity literal-path cleaner bullet (`gate/harness-render.mjs`)](#s3-antigravity-literal-path-cleaner-bullet-gateharness-rendermjs)
- [S4 Non-Claude cleaner execution (`pact/tools/cleaner.mjs`)](#s4-non-claude-cleaner-execution-pacttoolscleanermjs)
- [S5 Docs, Scriptorium copy, and generated files](#s5-docs-scriptorium-copy-and-generated-files)
- [S6 Acceptance claims](#s6-acceptance-claims)
- [Target environment](#target-environment)
- [Readiness](#readiness)
- [Needs a human](#needs-a-human)
- [S7 Out of scope (deferred)](#s7-out-of-scope-deferred)

<!-- /toc -->

## S1 Current mismatch

1. `gate/install-run.mjs` already writes `~/.pact/tools/cleaner.mjs` and emits
   the 8 cleaner deny rules (`worktree-remove`, `branch-d`, `branch-force-d`,
   `branch-delete`, and their four `*-after-options` twins) plus
   `cleaner-override` into `~/.pact/guard/rules.json`, wired through Codex's
   (`~/.codex/hooks.json`) and Antigravity's (`~/.gemini/config/hooks.json`)
   guard hooks whenever `cleaner` is on in `~/.pact/config.json`.
2. `harnesses/known.json` grants `"cleaner"` only to `claude`, so
   `<!-- pact:if cleaner -->` in `pact/rules.md` strips the `tool-cleaner`
   bullet from `~/.codex/AGENTS.md` and `~/.gemini/AGENTS.md`.
3. In Antigravity, `"$HOME/.pact/tools/cleaner.mjs"` uses shell variable
   expansion that disables prefix matching on allow rules, unlike `gh-app.mjs`
   and `poster.mjs` (Spec 0032 S4.3).
4. `docs/cleaner.md`, `docs/reference.md`, `docs/install.md`, and
   `builder/scriptorium.mjs` still describe the cleaner's deny and ask rules as
   Claude Code `settings.json` only.

## S2 Harness capabilities (`harnesses/known.json`)

Add `"cleaner"` to `capabilities` for both `codex` and `antigravity`:

- `codex`: `["subagents", "cleaner", "hook-trust", "explicit-skills"]`
- `antigravity`: `["subagents", "tool-limits", "cleaner", "hook-ask", "explicit-skills", "skill-copies"]`

`claude`'s capabilities remain unchanged, and `CAPABILITIES` in
`gate/harnesses.mjs` retains `"cleaner"` so custom `harnesses.own` entries
control whether they receive the bullet. Update the exact capability-list
assertions for `codex` and `antigravity` in `gate/tests/harnesses.test.mjs`.

## S3 Antigravity literal-path cleaner bullet (`gate/harness-render.mjs`)

In `rulesFor(rules, h, warn, home = null, platform = DEFAULT_PLATFORM)`:

1. Track `warnedLiteral` across all literal-path rewrites for `h.id === 'antigravity'`.
2. Keep the existing `Use your pinned GitHub App` rewrite (`gh-app.mjs` and
   `poster.mjs`) unchanged in output, recording `warnedLiteral = true` when
   `ghApp.isLiteral` is true.
3. Independently of `agent-identity`, when `h.id === 'antigravity'` and
   `blockText` contains a line matching
   `/^- \*\*Remove worktrees only through the cleaner,\*\* .*$/m`, compute
   `cleaner = literalToolPath(home, 'cleaner.mjs', platform)` and replace that
   line with:
   `- **Remove worktrees only through the cleaner,** \`node ${cleaner.text} show\`, then \`remove\` with its tags; it stops a finished session first. Each removal is a checkpoint.`
   Record `warnedLiteral = true` when `cleaner.isLiteral` is true.
4. After both checks, if `warnedLiteral` is true, emit the existing warning
   once:
   `'its rules hold your literal home path for prefix-matched tool commands; sessions read that file and may quote it.'`
5. Codex keeps the standard `tool-cleaner` template (`node ~/.pact/tools/cleaner.mjs show` / PowerShell `node "$HOME/.pact/tools/cleaner.mjs" show`), and Claude Code's rendered rules bytes remain unchanged.

## S4 Non-Claude cleaner execution (`pact/tools/cleaner.mjs`)

`pact/tools/cleaner.mjs` already degrades cleanly without Claude Code:

- Missing `~/.claude` or `~/.claude/sessions` yields `[]` from `sessionCwds`.
- Missing `~/.claude/jobs` yields `[]` from `jobRecords`.
- Missing `claude` on `PATH` yields `null` from `findClaude` (only needed to
  stop a finished Claude background session or take a Claude job off the
  session list).
- Linked worktrees outside `<main>/.claude/worktrees/` are ignored, and running
  from an external linked worktree still resolves `<main>` via
  `git worktree list --porcelain -z`.

No cleaner safety check, hard keep, or guard deny/ask rule is loosened or
removed. Gate tests pin this non-Claude execution path explicitly.

## S5 Docs, Scriptorium copy, and generated files

1. `docs/cleaner.md` (present tense only, no historical trails):
   - Under **Use**, note that Antigravity's rendered rules name the cleaner by
     its literal path (`node <home>/.pact/tools/cleaner.mjs show`) for prefix
     matching, clarify that the cleaner covers linked worktrees directly under
     `<main>/.claude/worktrees/` (whether created by Claude Code or an
     orchestrator) while leaving native desktop worktrees outside that folder
     (such as Antigravity's `~/.gemini/antigravity/worktrees/` or Codex's
     `.codex/worktrees/`) untouched, and note that native desktop worktrees are
     removed through the harness UI or by the owner in a terminal.
   - Under **What it keeps → In use**, note that live Codex or Antigravity
     sessions in other processes are not detected as in use.
   - Under **Overriding a keep → The ask rule**, **Deny rules**, and **Rolling
     back**, describe both Claude Code's `settings.json` rules and the
     cross-harness guard hook in Codex and Antigravity
     (`~/.pact/guard/rules.json`, where `remove --override` prompts via
     `force_ask` in Antigravity and denies in Codex).
2. `docs/reference.md` (Pact tools table, `cleaner` row) and `docs/install.md`
   (Step 5 installed files list, `.pact/tools/cleaner.mjs` bullet): note both
   Claude Code's `settings.json` and Codex/Antigravity's guard hook.
3. `builder/scriptorium.mjs`: update `OPT_TOOLS`'s `cleaner.what` and the two
   cleaner rule fold captions so they reflect Claude Code's `settings.json` and
   the cross-harness guard hook in Codex and Antigravity.
4. Rebuild checked-in generated files: run `node builder/build.mjs` to refresh
   `builder/scriptorium.html` (which embeds `harnesses/known.json`,
   `gate/harness-render.mjs`, and `builder/scriptorium.mjs`), run
   `node builder/default-config.mjs` to confirm `builder/default-config/` stays
   fresh, and run `node docs/toc.mjs` to keep tables of contents in sync.

## S6 Acceptance claims

- **C1 (Functional suitability / Compatibility):** `harnesses/known.json` grants
  `"cleaner"` to `claude`, `codex`, and `antigravity`; `CAPABILITIES` keeps
  `"cleaner"` so custom harnesses without it still omit the bullet;
  `gate/tests/harnesses.test.mjs` pins the updated capability lists.
- **C2 (Functional suitability / Compatibility):** With `tools: ["cleaner"]`,
  `renderHarnesses` renders the cleaner bullet into Claude Code (unchanged
  bytes), Codex (standard POSIX/PowerShell form, within its `32768`-byte
  `sharedCap`), and Antigravity (within its `24000`-byte `cap`), and omits it
  when `cleaner` is off or for a custom harness without `"cleaner"`.
- **C3 (Interaction capability / Safety):** In Antigravity, `renderHarnesses`
  renders `tool-cleaner` with `literalToolPath(home, 'cleaner.mjs', platform)`
  (unquoted for plain paths, single-quoted for spaces,
  `"$HOME/.pact/tools/cleaner.mjs"` fallback when `home` is null or unsafe),
  emits the literal-home-path warning without printing the path whenever a
  literal path is embedded, and emits that warning at most once even when both
  `agent-identity` and `cleaner` are on.
- **C4 (Flexibility / Reliability):** `pact/tools/cleaner.mjs` `show` and
  `remove --yes` exit 0 when `~/.claude` does not exist and `claude` is not on
  `PATH` (including when invoked from a linked worktree outside
  `<main>/.claude/worktrees/`), removing clean worktrees under
  `<main>/.claude/worktrees/` while leaving external linked worktrees
  untouched.
- **C5 (Safety / Maintainability):** Antigravity's literal-path
  `cleaner.mjs remove --override` command still triggers the `cleaner-override`
  guard rule (`force_ask` in Antigravity, `deny` in Codex), and three-harness
  installs write the rendered cleaner guidance into `.gemini/AGENTS.md` and
  `.codex/AGENTS.md` alongside the existing guard hooks.
- **C6 (Maintainability):** `docs/cleaner.md`, `docs/reference.md`,
  `docs/install.md`, and `builder/scriptorium.mjs` describe cross-harness
  cleaner rules and guard hooks accurately in present tense; Scriptorium's
  `receives` preview shows the cleaner bullet for Claude Code, Codex, and
  Antigravity; `node builder/build.mjs --check`, `node docs/toc.mjs`,
  `node typecheck/check.mjs`, and CI's three gate jobs (`gate`, `gate-macos`,
  `gate-windows`) pass; and a dated close-out narrative in `docs/log/` merges
  with the PR.

## Target environment

- **Matrix:** Windows (PowerShell), macOS, Linux, and WSL; Node 24+;
  git >= 2.36 (2.45 for `--recoverable`); harnesses Claude Code, Codex, and
  Antigravity.
- **Dev vs target:** Development runs in a git worktree and tests against
  isolated temp homes in Linux containers via `athanor` (and across Windows,
  macOS, and Linux in CI). The live target is the owner's real home directory
  (`~/.pact/`, `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`,
  `~/.gemini/AGENTS.md`), where Antigravity's literal home path enables
  prefix-matched allow rules.
- **Clean build and lint checks:** `node builder/build.mjs --check`,
  `node docs/toc.mjs`, `node typecheck/check.mjs`, and `athanor run` (full
  suite; CI `gate`, `gate-macos`, `gate-windows` are Test evidence).
- **End-to-end verification:** Three-harness install into a temp home with
  `tools: ["cleaner"]` verifying rendered `.gemini/AGENTS.md` and
  `.codex/AGENTS.md` plus `cleaner-override` guard behavior, and running
  `cleaner.mjs show` / `remove --yes` from an external linked worktree with no
  `~/.claude` directory and no `claude` binary on `PATH`.

## Readiness

- **Prerequisites:** Node 24+, git >= 2.36 (2.45 for `--recoverable`), and
  `athanor` >= 0.2.0 (or `--host-fallback='<reason>'` on `fast`/`full` if
  Docker/athanor is unavailable).
- **Rollback:**
  - *Repository:* `git revert` of the merge commit.
  - *Live install:* either turn `cleaner` off in `~/.pact/config.json` and
    re-apply, or roll back to the previous commit following the four checks in
    `docs/install.md#roll-back-to-an-older-version`.
- **Stop conditions:** Stop and re-plan if `cleaner.mjs` fails without
  `~/.claude` or `claude` on `PATH` and requires altering cleaner safety logic;
  if rendered rules exceed Codex's `32768`-byte `sharedCap` or Antigravity's
  `24000`-byte `cap`; or if `cleaner-override` fails to match a literal-path
  Antigravity command.

## Needs a human

- **Post-merge live install (owner-only):** Merging the PR to `main` with CI's
  three gate jobs green ends the build. Updating the live installed files
  (`~/.pact/`, `~/.codex/AGENTS.md`, `~/.gemini/AGENTS.md`) runs after merge as
  a dry run (`node gate/install.mjs`) followed by the owner's explicit
  go-ahead to apply.
- No build-time scope decisions or irreversible build actions remain.

## S7 Out of scope (deferred)

- Cleaning native Antigravity (`~/.gemini/antigravity/worktrees/`) or Codex
  (`.codex/worktrees/`) desktop worktrees — deferred until those harnesses
  expose a documented on-disk active-session cwd protocol so live workspaces
  cannot be removed out from under open sessions.
- Dynamic literal-path rewriting of `WHY_WORKTREE` / `WHY_BRANCH` in
  `gate/install-core.mjs` (which writes them into `~/.pact/guard/rules.json`) —
  Antigravity already receives the literal cleaner path in `~/.gemini/AGENTS.md`
  on turn 1.
