# Spec: move neutral multi-harness payload from `claude/` to `pact/`

Status: approved (`PACT-147`, Thorough tier, Sensitive route; target folder `pact/` confirmed by owner; incorporates Design round 1 and Design round 2 final reviews from `executability-lens`, `unstated-lens`, `adversarial-lens`, and `data-lens`). Counts once on `main`.

- **Business driver:** Align the repository's payload folder name with the multi-harness architecture (`docs/spec/0007-harness-agnostic-pact.md`) so contributors and tools do not mistake the shared rules, agents, commands, tools, hooks, and guard for Claude Code-only files, while keeping repo-local Claude Code hooks and live install paths working across upgrades and rollbacks.
- **Trade-off:** Clean single-folder move (`claude/` -> `pact/`) for maintainability and clarity against churn across gate checks, docs, generated scripts, and builder-kit upgrade paths. The side taken: move the `claude/` folder cleanly via `git mv` with no compatibility symlink in the repo, update all active consumers and tests in one change, preserve live `~/.claude/` and `~/.pact/` install paths (only `.pact/builder/claude/*` moves to `.pact/builder/pact/*`), clean empty `.pact/builder/` subdirectories on deletion matching `skillFolders` behavior, and leave historical records (`docs/adr/`, `docs/log/`, specs `0001`–`0017`, and frozen pre-neutral-home test fixtures) untouched.

<!-- toc -->

- [S1 Objective](#s1-objective)
- [S2 Payload Directory Layout and Boundaries](#s2-payload-directory-layout-and-boundaries)
  - [Moved paths (`claude/` to `pact/`)](#moved-paths-claude-to-pact)
  - [Paths that stay `.claude*` or `claude`](#paths-that-stay-claude-or-claude)
- [S3 Installer, Seam Checks, Renderer, and Stage Contract](#s3-installer-seam-checks-renderer-and-stage-contract)
- [S4 Builder, Cloud Sessions, Evals, CI, `docs/toc.mjs`, and Gate Tests](#s4-builder-cloud-sessions-evals-ci-docstocmjs-and-gate-tests)
  - [Gate tests and shared test helpers](#gate-tests-and-shared-test-helpers)
- [S5 Upgrade and Rollback Compatibility](#s5-upgrade-and-rollback-compatibility)
  - [Upgrading from `claude/` to `pact/`](#upgrading-from-claude-to-pact)
  - [Rolling back from `pact/` to `claude/`](#rolling-back-from-pact-to-claude)
- [S6 Documentation and Historical Records](#s6-documentation-and-historical-records)
- [S7 Threat Model and Controls](#s7-threat-model-and-controls)
- [S8 Acceptance Claims](#s8-acceptance-claims)
- [S9 Target Environments and Verification](#s9-target-environments-and-verification)
- [S10 Out of Scope](#s10-out-of-scope)
- [Needs a human](#needs-a-human)

<!-- /toc -->

## S1 Objective

`docs/spec/0007-harness-agnostic-pact.md` moved live shared state into `~/.pact/` while noting in S7 that the source payload folder kept its legacy `claude/` name in V1. Since then, the repository carries neutral multi-harness assets (`review.md`, `review-diagrams.md`, `settings.overlay.json`, `agents/`, `commands/`, `guard/`, `hooks/`, `tools/`, and `CLAUDE.md`) inside `claude/`, alongside a separate repo-local `.claude/` folder holding `settings.json` and `hooks/athanor-guard.mjs`.

This change:
1. Moves `claude/` to `pact/` (`git mv claude pact`) as the neutral multi-harness payload folder, superseding `0007` S7's temporary V1 naming note.
2. Updates every active consumer of the payload path across `gate/`, `builder/`, `cloud-sessions/`, `evals/`, `.github/scripts/clef-smoke.mjs`, `docs/toc.mjs`, current docs, and `gate/tests/` (including shared helpers `copy-list.mjs`, `payload.mjs`, and `gate-run.mjs`).
3. Preserves live install targets (`~/.claude/` and `~/.pact/`), keeps repo-local `.claude/` and `.agents/` untouched and unstaged, and guarantees clean upgrade and rollback handling for `.pact/builder/` kit paths.

## S2 Payload Directory Layout and Boundaries

### Moved paths (`claude/` to `pact/`)

| Current path | New path | Notes |
| --- | --- | --- |
| `claude/CLAUDE.md` | `pact/rules.md` | Rules source (renamed from `CLAUDE.md` to neutral `rules.md`) |
| `claude/review.md` | `pact/review.md` | Review procedure |
| `claude/review-diagrams.md` | `pact/review-diagrams.md` | Review diagram template |
| `claude/settings.overlay.json` | `pact/settings.overlay.json` | Claude Code settings overlay |
| `claude/agents/*.md` | `pact/agents/*.md` | Lens and `scout` agent files |
| `claude/commands/*.md` | `pact/commands/*.md` | Pact command sources |
| `claude/guard/*.mjs` | `pact/guard/*.mjs` | Shared guard and per-harness wrappers |
| `claude/hooks/*.mjs` | `pact/hooks/*.mjs` | Shared hooks (`compact-handoff.mjs`) |
| `claude/tools/*.mjs` | `pact/tools/*.mjs` | Pact tools (`cleaner`, `clef`, `coverage`, `gh-app`, `poster`) |
| `.pact/builder/claude/...` (installed kit) | `.pact/builder/pact/...` | Mirrors repo relative paths under `~/.pact/builder/` |

### Paths that stay `.claude*` or `claude`

1. **Repo-local hook files:** `.claude/settings.json`, `.claude/hooks/athanor-guard.mjs`, `.gitignore` rules for `.claude/`, and `.agents/hooks.json`.
2. **Live harness targets (`harnesses/known.json`, `builder/scriptorium.html`, `gate/install-core.mjs`):** `~/.claude/CLAUDE.md`, `~/.claude/agents/`, `~/.claude/commands/pact/`, `~/.claude/settings.json`, `~/.claude/skills/`, `~/.claude/pact-clef/`, `~/.claude/pact-coverage/`, `~/.claude/sessions/`, and project files `.claude/pact-config.json`, `.claude/rules/pact-project.md`, `.claude/rules/pact-project.record.json`, `.claude/worktrees/`.
3. **Harness, format, provider, and stage-alias identifiers:** Harness ID `'claude'`, hook/guard format `'claude'` (`pact/guard/claude.mjs`, `pact/guard/claude.cmd`), `gh-app` / `poster` provider `'claude'`, and `@claude/` copy-set stage prefixes in `cloud-sessions/gen.mjs`.
4. **Historical records and frozen fixtures:** `docs/adr/`, `docs/log/`, `docs/spec/0001`–`0017`, `docs/research/`, `gate/tests/fixtures/claude-bytes/`, and `gate/tests/fixtures/CLAUDE.pre-33.md`.

## S3 Installer, Seam Checks, Renderer, and Stage Contract

Every gate module reading or staging the payload switches from `claude/` to `pact/`:

1. **`gate/install.mjs`:** Stage file collection uses `/^(builder|pact|familiars|gate|harnesses)\//` (keeping `gate/tests/` excluded).
2. **`gate/shared.mjs` and `gate/install-core.mjs`:**
   - `GUARD_TABLE_REL = 'pact/guard/rules.json'`
   - `KIT_RULES_REL = 'pact/rules.source.md'`
   - `RULES_REL = 'pact/rules.md'`
   - `OVERLAY_REL = 'pact/settings.overlay.json'`
   - `REVIEW_REL = 'pact/review.md'`
   - `REVIEW_DIAGRAMS_REL = 'pact/review-diagrams.md'`
   - `BUILDER_KIT` replaces `'claude/rules.source.md'` with `'pact/rules.source.md'`.
   - `BUILDER_KIT_PATTERNS` replaces `claude/` prefixes with `pact/` (`/^pact\/agents\/[^/]+\.md$/`, `/^pact\/commands\/[^/]+\.md$/`, `/^pact\/review\.md$/`, `/^pact\/settings\.overlay\.json$/`).
   - `isStaged`: matches `pact/` instead of `claude/` (never `.claude/` or `.agents/`).
   - `expectedCopySet`: maps `pact/commands/`, `pact/tools/`, `pact/hooks/`, `pact/guard/`, and `pact/agents/`.
   - `checkOverlay` (`gate/install-core.mjs`): updates its `SETTINGS` line pattern to `/^SETTINGS ([0-9a-f]{64}) pact\/settings\.overlay\.json$/`.
   - `commandsOn`, `commandsBlock`, `toolsBlock`, `checkAgentFile`, `guardLauncherRel`: look up `pact/commands/<name>.md`, `pact/tools/<name>.mjs`, `pact/agents/<name>.md`, and `pact/guard/<format>.cmd`, and `stops.rulesSourceInTree` uses `KIT_RULES_REL` (`the commit holds pact/rules.source.md, a file only the install makes`).
   - Add `kitFolders(deleted)` (mirroring `skillFolders`) returning parent folders under `KIT_DEST` (`.pact/builder/`) for deleted kit files:
     - Reject any entry where `typeof rel !== 'string'` or `!isCanonical(rel)` (which rejects `\`, `.`, `..`, empty `//` segments, leading/trailing slashes, and trailing `.` aliases).
     - Split `const parts = rel.split('/')`; require `parts.length >= 4`, `parts[0].toLowerCase() === '.pact'`, and `parts[1].toLowerCase() === 'builder'` (case-insensitive on those two segments, matching `inTargets`).
     - Emit `parts.slice(0, n).join('/')` for `n` from `parts.length - 1` down to `3` so emitted parent folders are strictly `.pact/builder/<subdir>` or deeper (depth `>= 3`, never `.pact/builder` itself).
     - Deduplicate via a `Set` and sort deepest-first deterministically: `.sort((a, b) => b.split('/').length - a.split('/').length || (a < b ? -1 : a > b ? 1 : 0))`.
3. **`gate/seam-a-core.mjs`:**
   - `OVERLAY`, `REVIEW_FILE`, `REVIEW_DIAGRAMS_FILE`, `walk(root, 'pact', report)`, `!/^(builder|pact)\//`, `seg[0] === 'pact'`.
   - Keeps `rel === 'pact/rules.source.md'` handled as the kit's unrendered rules staged by `install-run.mjs` (never committed in a repo; `install-run.mjs` and `cloud-sessions/gen.mjs` reject committed copies before staging).
   - All `report.fail(...)` messages name `pact/...` (`pact/rules.md`, `pact/commands/...`, `pact/tools/...`, `pact/hooks/...`, `pact/guard/...`).
4. **`gate/render-core.mjs`:** Reports `pact/rules.md` and `pact/agents/${a.name}.md`.
5. **`gate/install-run.mjs`:**
   - Continues enforcing `if (staged.has(core.KIT_RULES_REL)) core.stops.rulesSourceInTree();` before copying `pact/rules.md` to `stage/pact/rules.source.md` for `seamA`.
   - Reads `stagedTexts(stage, staged, 'pact/agents/', '.md')` and `stagedTexts(stage, staged, 'pact/commands/', '.md')`, reads `pact/agents/${name}.md`.
   - After `p.delete`, removes emptied kit subdirectories via `for (const rel of core.kitFolders(p.delete)) io.removeIfEmpty(live(home, rel))`.

## S4 Builder, Cloud Sessions, Evals, CI, `docs/toc.mjs`, and Gate Tests

1. **`builder/build.mjs` and `builder/parts.mjs`:**
   - `RULES_REL = 'pact/rules.md'` and `KIT_RULES_REL = 'pact/rules.source.md'`.
   - Read `pact/commands/`, `pact/agents/`, `pact/review.md`, and `pact/settings.overlay.json`; update error strings and comments to `pact/`.
   - Refresh `builder/default-config/` (`node builder/default-config.mjs`) and `builder/scriptorium.html` (`node builder/build.mjs`).
2. **`cloud-sessions/`:**
   - `cloud-sessions/gen.mjs`: `PAYLOAD = Object.freeze(['pact', 'familiars', 'AGENTS.md'])`, `RULES_SOURCE = 'pact/rules.md'`, `OVERLAY = 'pact/settings.overlay.json'`, `^pact\/agents\/([^/]+)\.md$`, `files.set('pact/agents/${name}.md', ...)`. In `listPayload`, refuse `e.path === 'pact/rules.source.md'` (`cloud/not-plain`) so `cloud-sessions/gen.mjs` independently blocks a committed `pact/rules.source.md` before `seamA`. Keeps `@claude/rules` / `@claude/` copy-set aliases because `claude` there is the Claude harness ID.
   - `cloud-sessions/tpl-config-tail.sh`, `cloud-sessions/test-driver.sh`, `cloud-sessions/test-driver-wrapper.sh`: update `claude/` source paths (`claude/settings.overlay.json`, `claude/agents`, `claude/review.md`) to `pact/`.
   - Refresh generated outputs via `node cloud-sessions/gen.mjs` (`CLAUDE.cloud.md`, `cloud-setup.sh`, `cloud-setup-wrapper.sh`, `test-driver.sh`, `test-driver-wrapper.sh`).
3. **`.github/scripts/clef-smoke.mjs`:** Import from `'../../pact/tools/clef.mjs'` and set `WATCHED = ['pact/tools/clef.mjs', '.github/scripts/clef-smoke.mjs']`.
4. **`docs/toc.mjs`:** Update `EXCLUDED` from `'claude/CLAUDE.md'`, `'claude/agents/'`, `'claude/commands/'` to `'pact/rules.md'`, `'pact/agents/'`, `'pact/commands/'`. Because `docs/toc.mjs` changes, the PR body names each repo in `docs/reference.md`'s vendoring list (`athanor`, `grimoire`, `stacks`) as behind.
5. **`evals/`:** Update `evals/gen.mjs`, `evals/README.md`, and `evals/cases/*/with.txt` from `claude/` to `pact/`.

### Gate tests and shared test helpers

1. **Shared runner and harness helpers:**
   - `gate/tests/copy-list.mjs`: `COPY_DIRS = Object.freeze(['builder', 'pact', 'familiars', 'gate', 'harnesses'])` (also consumed by `gate/tests/run.mjs` `isPayload` for `changed`-tier test selection).
   - `gate/tests/payload.mjs`: update `realPayload`, `realOverlay`, `realHook`, `realAgents`, and `stage` to `pact/` paths.
   - `gate/tests/gate-run.mjs`: update `renderStage` to `join(root, 'pact', 'rules.md')`.
2. **Existing test suites referencing `claude/` source paths or tool imports:**
   - Update path expectations and tool imports across `gate/tests/`: `agent-settings-install.test.mjs`, `agent-settings.test.mjs`, `agents-yours-install.test.mjs`, `builder-harnesses.test.mjs`, `builder-kit-install.test.mjs`, `builder-page.test.mjs`, `cleaner.test.mjs`, `clef-files-list.mjs`, `clef-run.test.mjs`, `clef-smoke.test.mjs`, `clef.test.mjs`, `cloud-sessions.test.mjs`, `commands-install.test.mjs`, `commands.test.mjs`, `coverage.test.mjs`, `evals.test.mjs` (including line 194 existing-directory bad-case `'claude'` -> `'pact'`), `gh-app-gitconfig.test.mjs`, `gh-app-status.test.mjs`, `gh-app-world.mjs`, `gh-app.test.mjs`, `guard-install.test.mjs`, `guard.test.mjs`, `harness-render.test.mjs`, `harnesses.test.mjs`, `install-backup.test.mjs`, `install-core.test.mjs`, `install-smoke.test.mjs`, `install.test.mjs`, `neutral-home.test.mjs`, `neutral-paths.test.mjs`, `pact-marks.test.mjs`, `poster-app.test.mjs`, `poster-doc.test.mjs`, `poster-edit.test.mjs`, `poster-key-signer.test.mjs`, `poster-post.mjs`, `poster-roles.mjs`, `poster.test.mjs`, `preset-set.test.mjs`, `render-config.test.mjs`, `render-edits.test.mjs`, `render-project.test.mjs`, `render.test.mjs`, `retired-agent.test.mjs`, `review.test.mjs`, `seam-a.test.mjs`, `settings.test.mjs`, `threat-entries.test.mjs`, `tools-install.test.mjs`, `tools.test.mjs`, `tracker-authors-app.test.mjs`, `tree-check.test.mjs`, and `workflow.test.mjs` (`sources.has('pact/tools/poster.mjs')`).
   - Add `#PACT-147` backing comments (`C<n>`) above added/modified tests with no file paths or script names in the comment text (`docs/agents/gate-tests.md`).
3. **Target files for new/expanded `#PACT-147` tests:**
   - `gate/tests/install-core.test.mjs`: `kitFolders` unit and boundary tests (`C6`) + `checkOverlay` (`C2`).
   - `gate/tests/builder-kit-install.test.mjs`: end-to-end upgrade `.pact/builder/claude/*` -> `.pact/builder/pact/*`, `/scriptorium`-disabled upgrade, unrecorded user file preservation inside `.pact/builder/claude/`, rollback `pact/` -> `claude/` + re-upgrade to `pact/` (`C5`, `C6`), and `stops.rulesSourceInTree` (`pact/rules.source.md`, `C2`).
   - `gate/tests/cloud-sessions.test.mjs`: bad case verifying `listPayload` refuses a committed `pact/rules.source.md` (`C2`/`C4`).
   - `gate/tests/install-core.test.mjs` (`isStaged`) and `gate/tests/install.test.mjs`: `pact/` stage allow-list and end-to-end unmoved `claude/` path exclusion (`C2`).
   - `gate/tests/run.mjs --changed --list`: verified via CLI check that editing a `pact/` path selects `install-smoke.test.mjs` (`C7`).

## S5 Upgrade and Rollback Compatibility

### Upgrading from `claude/` to `pact/`

1. Live files in `~/.claude/` (`CLAUDE.md`, `agents/`, `commands/pact/`, `settings.json`) and `~/.pact/` outside `.pact/builder/` (`review.md`, `review-diagrams.md`, `tools/`, `hooks/`, `guard/`, `skills/`) keep the same live destinations and ownership, so upgrades write nothing unnecessary and leave user config, backups, and "Yours" files intact.
2. Prior `install.json` records builder-kit files at `.pact/builder/claude/...` with `harness: 'pact'`. Because `inTargets(rel, PACT_ID, targets)` returns `true` for every path under `.pact/` (`NEUTRAL_REL`), `plan()` puts every recorded `.pact/builder/claude/...` file in `p.delete` and installs `.pact/builder/pact/...` when `/scriptorium` is on (or simply deletes `.pact/builder/claude/...` when `/scriptorium` is off).
3. `kitFolders(p.delete)` + `io.removeIfEmpty` removes emptied `.pact/builder/claude/*` folders deepest-first (`.pact/builder/claude/agents`, `.pact/builder/claude/commands`, `.pact/builder/claude`), leaving `~/.pact/builder/` clean.
4. **Non-empty directories and OS errors:** If an unrecorded user-created file exists under `.pact/builder/claude/`, `io.removeIfEmpty` catches `ENOTEMPTY`/`EEXIST` and leaves that user file untouched. Unexpected OS errors on `rmdirSync` (such as `EBUSY`/`EPERM` on a locked directory) keep `removeIfEmpty`'s existing fail-with-backup behavior (matching `skillFolders`), with zero extra error-swallowing hardening.

### Rolling back from `pact/` to `claude/`

1. Pre-neutral-home rollbacks continue to follow the four pre-checkout checks in `docs/install.md#roll-back-to-an-older-version`.
2. Rolling back to a post-neutral-home `claude/` commit runs that commit's `gate/install.mjs` against the checked-out `claude/` folder. Because that commit's `inTargets(rel, PACT_ID, targets)` also returns `true` for every `.pact/` path, its `plan()` deletes `.pact/builder/pact/...` from `install.json` and restores `.pact/builder/claude/...` cleanly with no drift errors.
3. Empty `.pact/builder/pact/` directories left by an older installer without `kitFolders` are harmless, do not block re-upgrading back to `pact/`, and can be removed manually (`docs/install.md` documents this in S6).

## S6 Documentation and Historical Records

Update current contributor, user, and diagram docs to name `pact/`:
- `AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, `README.md`
- `docs/reference.md`, `docs/threat-model.md`, `docs/agent-identity.md`, `docs/cleaner.md`
- `docs/install.md`: update `claude/` references to `pact/` **and** add an explicit note under `## Roll back to an older version` explaining that rolling back to a `claude/` commit may leave harmless empty folders under `~/.pact/builder/pact/` (safe to delete manually or keep until re-upgrading)
- `docs/agents/install.md`, `docs/agents/gate-tests.md`, `docs/agents/triage-labels.md`
- `docs/img/src/fig-01-moves.mjs`, `docs/img/src/fig-02-tiers.mjs`, `docs/img/src/fig-03-lenses.mjs` (source comments)
- `docs/spec/README.md`

Refresh generated docs and figures:
- `node docs/toc.mjs` (updates tables of contents in modified docs over 100 lines)
- `node docs/img/build.mjs` (verified against `docs/img/src/`)
- Add a dated log in `docs/log/2026-12-01-move-payload-to-pact.md`.

Historical records (`docs/adr/`, `docs/log/` prior entries, `docs/spec/0001`–`0017`, `docs/research/`) and historical test fixtures (`gate/tests/fixtures/claude-bytes/`, `gate/tests/fixtures/CLAUDE.pre-33.md`) keep their original paths and text.

## S7 Threat Model and Controls

This change preserves all existing trust boundaries in `docs/threat-model.md`, and under the Sensitive route requires `adversarial-lens` and `data-lens` review on this spec (at Design) and on the PR diff (at Test):
1. **Repo hook boundary:** `.claude/settings.json`, `.claude/hooks/athanor-guard.mjs`, and `.agents/hooks.json` are untouched; `isStaged` continues to exclude `.claude/`, `.agents/`, and `gate/tests/`.
2. **Stage allow-list, `seam-a`, and committed `rules.source.md` refusal:** `gate/install.mjs` and `gate/seam-a-core.mjs` enforce the exact allow-listed `pact/` files and folders and refuse unknown subfolders/files; `gate/install-run.mjs` (`stops.rulesSourceInTree`) and `cloud-sessions/gen.mjs` (`listPayload`) refuse `pact/rules.source.md` in a committed tree before generating the stage snapshot for `seam-a`.
3. **Empty kit folder cleanup (`kitFolders`):** Validates every entry with `isCanonical(rel)` (rejecting `\`, `.`, `..`, empty segments, and trailing `.` aliases), checks `parts.length >= 4` with `parts[0].toLowerCase() === '.pact'` and `parts[1].toLowerCase() === 'builder'`, emits only `.pact/builder/<subdir>` or deeper (`n` down to `3`, never `.pact/builder`), and runs `io.removeIfEmpty` (`rmdirSync`) after `p.delete` (whose entries already passed `skipReason` against symlinks and protected paths).
4. **CI Clef smoke:** `.github/scripts/clef-smoke.mjs` moves both its import and `WATCHED` entry together to `pact/tools/clef.mjs`.

## S8 Acceptance Claims

- **C1 (Payload move and preserved `.claude*` files):** `pact/` contains the full moved payload (`rules.md`, `review.md`, `review-diagrams.md`, `settings.overlay.json`, `agents/`, `commands/`, `guard/`, `hooks/`, `tools/`), top-level `claude/` is absent from the tree, and repo-local `.claude/settings.json`, `.claude/hooks/athanor-guard.mjs`, and `.agents/hooks.json` remain unchanged and unstaged.
- **C2 (Gate, seam-a, renderer, overlay, and bad-case refusal checks):** `gate/install.mjs`, `gate/shared.mjs`, `gate/seam-a-core.mjs`, `gate/render-core.mjs`, `gate/install-core.mjs` (including `checkOverlay`), and `gate/install-run.mjs` stage and validate `pact/` exclusively; gate tests show `seam-a` refuses unknown files/subfolders under `pact/{commands,tools,hooks,guard}`, `install-run.mjs` and `cloud-sessions/gen.mjs` refuse committed `pact/rules.source.md`, and `isStaged` excludes unmoved `claude/` paths.
- **C3 (Builder and default config):** `node builder/default-config.mjs --check` and `node builder/build.mjs --check` exit `0`, reading from `pact/` and producing `.pact/builder/pact/...` when installed.
- **C4 (Cloud sessions):** `env -u NODE_OPTIONS node cloud-sessions/gen.mjs --check` exits `0`, reading `pact/`, blocking committed `pact/rules.source.md`, and preserving `@claude/` harness copy-set mapping.
- **C5 (Upgrade compatibility and empty-dir cleanup):** Installing a `pact/` commit over an existing `install.json` recording `.pact/builder/claude/*` entries deletes all `.pact/builder/claude/*` files, removes emptied `.pact/builder/claude/` directories via `kitFolders` (while preserving any user-created file inside `.pact/builder/claude/`), supports `/scriptorium`-off upgrades cleanly, installs `.pact/builder/pact/*`, and leaves all live `~/.claude/` and `~/.pact/` files intact.
- **C6 (Rollback compatibility, re-upgrade, and `kitFolders` boundary):** A home installed from `pact/` cleanly rolls back to a `claude/` install (simulated via `install.json` holding `.pact/builder/pact/*` entries) by deleting `.pact/builder/pact/*` and restoring `.pact/builder/claude/*` without drift errors, cleanly re-upgrades back to `pact/` even with leftover empty `.pact/builder/pact/` folders, and `kitFolders` rejects non-canonical paths (`\`, `.`, `..`, `//`, trailing `.`), mixed-case non-`.pact/builder/` paths, and 3-segment `.pact/builder/<file>` paths while folding `.Pact/Builder/...` case cleanly.
- **C7 (Docs, TOC, Evals, `changed`-tier mapping, and stray-reference scan):** `node docs/toc.mjs --check` exits `0`; `docs/install.md#roll-back-to-an-older-version` documents harmless empty `.pact/builder/pact/` directories after rollback; `.github/scripts/clef-smoke.mjs`, `evals/gen.mjs`, `gate/tests/evals.test.mjs`, `gate/tests/workflow.test.mjs`, and `gate/tests/copy-list.mjs` use `pact/` (`gate/tests/run.mjs changed --base <ref> --list` selects `install-smoke.test.mjs` for a `pact/` edit); and the S9 stray-reference scan finds zero unintended active `claude/` paths.
- **C8 (Full verification):** `athanor run` (`full` tier) and all three CI gate jobs (`gate`, `gate-macos`, `gate-windows`, plus CodeQL) pass on the final reviewed head of the draft PR after `adversarial-lens` and `data-lens` (plus QA/standards checks within cost limits) pass at Test.

## S9 Target Environments and Verification

- **Targets:** Linux, macOS, and Windows running Node 24+ (case-insensitive and case-sensitive filesystems; symlinked and copied skills; Anthropic cloud setup scripts).
- **Local verification before Test (must all exit `0`):**
  - `node docs/toc.mjs --check`
  - `node builder/default-config.mjs --check`
  - `node builder/build.mjs --check`
  - `env -u NODE_OPTIONS node cloud-sessions/gen.mjs --check`
  - `node gate/tests/run.mjs changed --base origin/main --list` (verify `pact/` edits select `install-smoke.test.mjs`)
  - Stray-reference scan (check zero active non-dot `claude/` matches excluding historical records, fixtures, and live `~/.claude/` / `.claude/` paths):
    `git grep -n -E "(^|[^A-Za-z0-9_.])claude/" -- ':!docs/adr/' ':!docs/log/' ':!docs/spec/000[1-9]*' ':!docs/spec/001[0-7]*' ':!docs/research/' ':!gate/tests/fixtures/'` (every remaining match must be strictly a live home path such as `~/.claude/`, `.claude/`, or an explicit historical citation like commit-era notes/specs).
  - `athanor run` (`full` tier, exiting `0` with second-to-last line ending in `pass`; if `athanor` is unavailable or older than `4121c28`, run `env -u NODE_OPTIONS node gate/tests/run.mjs full` on host with `--host-fallback=<reason>` per `AGENTS.md`).
- **Draft PR and CI evidence at Test:**
  - Push `pact-147-move-payload-to-pact` and open a draft PR (`Signed: pr-PACT-147`, naming `athanor`, `grimoire`, `stacks` as behind on `docs/toc.mjs`, `Tests: +<added> −<cut>`, assigned to `mephistopheles4`).
  - Complete Sensitive-route `adversarial-lens` + `data-lens` review and QA `behaviour-lens` + `integrity-lens` review on the PR diff (<= 2 review rounds total, `Lens pairs: 2` per round).
  - Confirm `gate`, `gate-macos`, `gate-windows`, and CodeQL pass on the final reviewed head.

## S10 Out of Scope

- Renaming repo-local `.claude/` or `.agents/` hook files or live `~/.claude/` install paths.
- Renaming `CLAUDE.md` inside `pact/`.
- Editing historical ADRs, historical logs, specs `0001`–`0017`, or frozen historical fixtures (`CLAUDE.pre-33.md`, `claude-bytes/`).
- Modifying `athanor`, `grimoire`, or `stacks` repositories inside this PR (`Follow-up issues` cost limit 2; named behind in PR body).

## Needs a human

1. **Sensitive-route security gates (during review, before sign-off and before merge):**
   - `adversarial-lens` and `data-lens` must review this spec at Design and the PR diff at Test before the PR moves out of draft/merges.
2. **Local install after merge (`node gate/install.mjs`, then `--apply`):**
   - *When:* Immediately after this PR merges to `main` (and before opening new local sessions that rely on the repo checkout's builder kit).
   - *Recommendation & why:* Run the dry run and `--apply` right after merge rather than deferring, grounded in **Safety / Maintainability** and the **Business driver**, so local `~/.pact/builder/pact/` syncs cleanly and `~/.pact/builder/claude/` is cleared (`~/.pact/backups/` keeps a local backup; `Hardening` cost: 0).
   - *Stop condition:* Stop and inspect before `--apply` if the dry run lists any unexpected `Delete:` under `~/.claude/` or `~/.pact/` outside `.pact/builder/`.
3. **Anthropic Cloud Settings setup script (`cloud-sessions/cloud-setup-wrapper.sh`):**
   - *When:* Immediately after this PR merges to `main` (this overwrite has no automated backup in Anthropic Cloud Settings).
   - *Recommendation & why:* Re-paste the merged `cloud-sessions/cloud-setup-wrapper.sh` immediately on merge rather than deferring, grounded in **Reliability / Flexibility**, so cloud containers do not keep running a stale embedded copy and miss `pact/` updates.
   - *Done-criterion:* Confirm the first cloud session's setup log prints `pact cloud copy <marker>` matching the merged `cloud-sessions/cloud-setup-wrapper.sh`.
4. **Vendored `docs/toc.mjs` downstream repos (`athanor`, `grimoire`, `stacks`):**
   - *When:* Named behind in this PR's body per `AGENTS.md`; pull `docs/toc.mjs` updates into those repos as separate downstream follow-up work only when updating them (`Follow-up issues` cost limit: 2).
   - *Recommendation & why:* Keep downstream repos out of this PR (`Maintainability`, avoiding multi-repo scope churn).
