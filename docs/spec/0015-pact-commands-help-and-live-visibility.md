# Spec: prefixed pact commands, `/pact:help`, comprehension commands, and live visibility

Status: approved (`PACT-141`, Standard tier). Incorporates Design round 1 and Design round 2 (final) fixes from `executability-lens`, `unstated-lens`, and `adversarial-lens`, locked command names (`banish`, `decipher`, `trace`, `chronicle`), and live Claude Code 2.1.333 autocomplete verification. Counts once on `main`.

- **Business driver:** User feedback (2026-11-30): make the pact legible, discoverable, and steerable out of the box across harnesses without adding pause gates that block orchestrators.
- **Trade-off:** Out-of-the-box completeness and discoverability (interaction capability) against minimal default surface and accidental wholesale-yes drift (safety, `PACT-9`). The side taken: namespace all pact commands under `/pact:` (Claude Code) / `pact-` (skill harnesses), install safe orientation and comprehension commands by default, keep `/pact:make-it-so` opt-in, and keep checkpoints strictly non-blocking with one-line live status markers.

<!-- toc -->

- [S1 Objective](#s1-objective)
- [S2 Command namespace, defaults, and config compatibility](#s2-command-namespace-defaults-and-config-compatibility)
  - [Naming across harnesses](#naming-across-harnesses)
  - [Command roster and defaults](#command-roster-and-defaults)
  - [Configuration compatibility (`~/.pact/config.json`)](#configuration-compatibility-pactconfigjson)
- [S3 New and updated pact commands](#s3-new-and-updated-pact-commands)
- [S4 Live visibility rule in `claude/CLAUDE.md`](#s4-live-visibility-rule-in-claudeclaudemd)
- [S5 Installer, renderer, Scriptorium, and docs changes](#s5-installer-renderer-scriptorium-and-docs-changes)
  - [Renderer ↔ Installer wire contract (`gate/render-core.mjs`, `gate/install-core.mjs`, `gate/install-run.mjs`)](#renderer--installer-wire-contract-gaterender-coremjs-gateinstall-coremjs-gateinstall-runmjs)
  - [Nested command and prefixed skill path mapping](#nested-command-and-prefixed-skill-path-mapping)
  - [Scriptorium (`builder/scriptorium.html` & `builder/build.mjs`)](#scriptorium-builderscriptoriumhtml--builderbuildmjs)
  - [Docs, generated artifacts, and log (`AGENTS.md` same-change requirements)](#docs-generated-artifacts-and-log-agentsmd-same-change-requirements)
- [S6 Boundaries and what stays as it is](#s6-boundaries-and-what-stays-as-it-is)
- [S7 Testing strategy, target matrix, and acceptance claims](#s7-testing-strategy-target-matrix-and-acceptance-claims)
  - [Target-environment matrix](#target-environment-matrix)
  - [Existing test suites & fixtures to update](#existing-test-suites--fixtures-to-update)
  - [Acceptance claims](#acceptance-claims)
- [S8 Out of scope (deferred)](#s8-out-of-scope-deferred)
- [S9 Open items and needs a human](#s9-open-items-and-needs-a-human)
- [S10 Rollback](#s10-rollback)

<!-- /toc -->

## S1 Objective

Today, pact commands live flat (`/scriptorium`, `/scry`, `/finis`, `/make-it-so`) and only `/scriptorium` installs by default. New users cannot discover pact commands by typing `/pact`, have no `/pact:help` entry point pointing them to Scriptorium, config paths, or conversational workflow creation, lack small pact-voiced commands for comprehension and cleanup, and cannot see live stage or checkpoint progress while a session runs through non-blocking checkpoints.

This change delivers four cohesive pieces in one track:
1. A shared command namespace across Claude Code, Codex, and Antigravity.
2. A default-on set of orientation, wrap-up, and comprehension commands (with `/pact:make-it-so` kept opt-in).
3. Five new pact-owned commands: `help`, `decipher`, `trace`, `banish`, and `chronicle`.
4. One compact live-visibility rule in `claude/CLAUDE.md` that narrates workflow, stage, skill/lens, and checkpoint picks in chat without pausing.

## S2 Command namespace, defaults, and config compatibility

### Naming across harnesses

| Harness | Installed path | User types |
| --- | --- | --- |
| Claude Code | `~/.claude/commands/pact/<name>.md` | `/pact:<name>` |
| Codex | `~/.pact/skills/pact-<name>/SKILL.md` linked into `~/.agents/skills/pact-<name>` | `pact-<name>` |
| Antigravity | `~/.pact/skills/pact-<name>/SKILL.md` copied into `~/.gemini/config/skills/pact-<name>` | `pact-<name>` |

Verification note: Live testing on this machine (Claude Code 2.1.333, 2026-11-30) confirmed that `~/.claude/commands/pact/<name>.md` registers as `/pact:<name>` in autocomplete without a plugin wrapper. Post-apply end-to-end execution, `disable-model-invocation: true` enforcement, and skill-shadowing behavior are verified in S7/S9. Skill-based harnesses use folder names, and Windows forbids `:` in directory names, so `pact-<name>` works identically on Windows, macOS, and Linux.

Repo source files stay flat at `claude/commands/<name>.md` (only rendered and installed paths nest under `commands/pact/<name>.md` and `skills/pact-<name>/`). `CLOUD_COMMANDS` in `cloud-sessions/gen.mjs` remains empty (`[]`).

### Command roster and defaults

`PACT_COMMANDS` (frozen and held equal in `gate/shared.mjs` and `gate/install-core.mjs`; `DEFAULT_COMMANDS` holds the 8 default-on stems):

| Name | Default | Role |
| --- | --- | --- |
| `help` | **on** | Orientation: commands, workflows, Scriptorium & file locations, missing skills, "ask chat to create workflows" |
| `scriptorium` | **on (locked)** | Build/refresh `~/.pact/scriptorium.html` with the installed builder kit |
| `scry` | **on** | Numbered list of what waits for the owner / checkpoint picks to revisit |
| `finis` | **on** | Check outstanding work and wrap up / archive the session |
| `decipher` | **on** | Restate the last technical explanation or diff in plain human language, no jargon |
| `trace` | **on** | Read-only explanation of why a choice, code path, or design exists and what alternatives were weighed |
| `banish` | **on** | Strip AI slop (redundant comments, defensive boilerplate, AI prose tells) without changing behavior |
| `chronicle` | **on** | Concise status catch-up: workflow, stage, tier, decisions/checkpoints taken, changes, and what's next |
| `make-it-so` | **opt-in** | Accept all recommendations in the last message (kept opt-in per `PACT-9`) |

### Configuration compatibility (`~/.pact/config.json`)

- **`TOP_KEYS` in `gate/render-core.mjs`:** Add `'commandsOff'` (and update the `config-key` refusal text to list it).
- **No `commands` key (or default config):** Installs all 8 commands in `DEFAULT_COMMANDS` (`PACT_COMMANDS` minus `make-it-so`).
- **`commands` list (existing key):** Remains the opt-in list. Omitted or `[]` adds no opt-in commands (default-on commands still install unless listed in `commandsOff`). Listing `"make-it-so"` turns on `/pact:make-it-so`. Listing an already default-on name (e.g. `["scry", "finis"]` from an existing config) is accepted without error.
- **`commandsOff` list (new optional key):** Disables specific default-on commands (`help`, `scry`, `finis`, `decipher`, `trace`, `banish`, `chronicle`). Validation in `gate/render-core.mjs` (`checkCommandsOff`) uses fixed non-echo refusal messages (`config-commands-off`, `config-commands-overlap`) that never echo user-controlled config strings and refuses:
  - non-array, non-string entry, or duplicate name;
  - unknown command name;
  - `'scriptorium'` (always-on with the builder kit, ADR 0070);
  - opt-in-only `'make-it-so'` (already off by default);
  - any name listed in both `commands` and `commandsOff` (`config-commands-overlap`).
- **Upgrade dry-run notice for existing configs:** `gate/render-core.mjs` distinguishes omitted keys (`COMMANDS none` / `COMMANDS_OFF none`) from explicit empty arrays (`COMMANDS empty` / `COMMANDS_OFF empty`). When a user's `config.json` includes a `"commands"` key (including `[]` or a short list) and no `"commandsOff"` key, and default-on commands install beyond `"commands"` + `scriptorium`, the dry run prints one `NOTE` naming the default-on commands being added and pointing to `"commandsOff"` to disable any of them.
- **Migration from flat commands:** `commandFile` inside `inTargets` (`gate/install-core.mjs`) accepts both `pact/<name>.md` and legacy flat `<name>.md` for recorded-state planning, while `expectedCopySet` and `resolveDestinations` only emit `commands/pact/<name>.md` and `skills/pact-<name>/`. On upgrade, `plan()` backs up and removes previously recorded flat files (`~/.claude/commands/{scriptorium,scry,finis,make-it-so}.md` and `~/.pact/skills/{scriptorium,scry,finis,make-it-so}/`).

## S3 New and updated pact commands

Every pact command file lives at `claude/commands/<name>.md`, sets `disable-model-invocation: true` in frontmatter, and opens with:
`Act only if the person's latest message names this command; otherwise say so and stop.`

Command texts use harness-neutral phrasing (or `<!-- pact:if ... -->` conditional blocks where needed) so Codex and Antigravity skills (`pact-<name>`) do not hardcode Claude Code's `/pact:<name>` slash syntax alone.

Style example (`claude/commands/decipher.md`):

```markdown
---
description: The owner's "explain that in plain language", meant to be typed by the owner.
disable-model-invocation: true
---

# decipher (`/pact:decipher` / `pact-decipher`)

Act only if the person's latest message names this command; otherwise say so and stop.

Restate your last technical explanation, decision, or diff in plain human language.
Drop jargon, acronyms, and internal IDs; name what changed, why it matters to the owner,
and any concrete trade-off in short sentences. Cite only facts you observed. Change no files.
```

Command specifications:
1. **`help.md` (`/pact:help` / `pact-help`):** Read-only orientation printing five short sections:
   - *Commands:* grouped list of currently enabled pact commands (noting `make-it-so` if opt-in/off).
   - *Workflows:* lists the active workflow(s) from the loaded rules file, and states explicitly: *"You can ask me in chat to create a new workflow or edit an existing one."* In Track 1 (before `PACT-142` ships multi-workflow files), workflow edits in chat write only to `~/.pact/blocks/workflow.md` or `~/.pact/builder.json` (never live installed harness files directly), preserve `adversarial-lens` and `data-lens` offers unless explicitly declined by the owner at a flagged checkpoint, and take effect only after an install dry run plus the owner's explicit apply go-ahead.
   - *Scriptorium:* shows `~/.pact/scriptorium.html`, tells the owner to open it in a browser to configure visually, and names `scriptorium` (`/pact:scriptorium` / `pact-scriptorium`) to rebuild it.
   - *Where things live:* lists `~/.pact/config.json`, `~/.pact/blocks/`, `~/.pact/presets/`, `~/.pact/review.md`, `~/.pact/install.json`, `~/.pact/backups/`, and the active harness's rules/commands/skills folders.
   - *Missing skills (advisory):* checks whether skills named in the active workflow table exist in the harness's skills/plugins folders by **folder/entry existence only** (reading no `SKILL.md` contents, settings, or `.pact/` credential/app configs) and lists any missing ones in one line each.
2. **`decipher.md` (`/pact:decipher` / `pact-decipher`):** Restates the previous message, decision, or diff in plain language with zero jargon; touches no files; invents no facts not observed.
3. **`trace.md` (`/pact:trace` / `pact-trace`):** Read-only investigation explaining why the referenced code, rule, or decision exists, what alternatives were weighed, and what breaks if changed; cites observed code/docs only and touches no files.
4. **`banish.md` (`/pact:banish` / `pact-banish`):** Acts only on the current uncommitted diff or files explicitly named in the owner's request. Removes AI slop — redundant comments, unnecessary defensive checks on internal calls, over-abstraction, and AI prose tells — while keeping auth, crypto, input-validation, path/symlink, fail-closed, and boundary checks intact unless backed by a failing test or explicit owner sign-off (flag rather than silently delete). Preserves intended behavior, keeps existing tests green (restores or reports cleanly if tests fail), and states explicitly if no tests cover the touched files.
5. **`chronicle.md` (`/pact:chronicle` / `pact-chronicle`):** Reports current workflow, stage, tier, open/logged checkpoints taken so far, key changes made, and next step. Read-only; cites observed state only and touches no files.
6. **Updates to existing commands (`scry.md`, `finis.md`, `make-it-so.md`, `scriptorium.md`):**
   - Update headings and command references to `/pact:<name>` / `pact-<name>` (no stale bare `/scry`, `/finis`, `/make-it-so`, or `/scriptorium` references left behind).
   - Update `scriptorium.md` step 2 so the `yours` list excludes all 9 pact commands (legacy bare names, `pact-` prefixed names, and `pact:` prefixed names), and step 6 to remind the owner they can ask chat to edit/create workflows and run `/pact:help` (`pact-help`).

## S4 Live visibility rule in `claude/CLAUDE.md`

Insert one bullet in `claude/CLAUDE.md` under `## How the agent helps`, immediately after `- **Easy asks.**` and **before** `- **Keep the record**` (preserving the exact text immediately preceding `<!-- pact:begin tool-poster -->` required by `gate/tests/builder-page.test.mjs`'s `beforePoster` check):

> - **Show your place.** At each workflow pick, stage change, skill or lens start, and checkpoint pick, print one short status line in chat before acting (for example, `▸ Stage: Design (Standard) · Skill: spec-driven-development` or `⚑ Checkpoint: picked Standard tier — <why>`), and keep going without waiting.

- Checkpoints remain strictly non-blocking so orchestrators advance work without manual stops.
- Add the matching row to `docs/rule-reasons.md`: no harness narrates pact workflow picks, stage changes, skill/lens starts, or checkpoint picks live in chat before acting.
- Verbosity review trigger: revisit line length or frequency if two real sessions report missed stage headers or chat noise complaints.

## S5 Installer, renderer, Scriptorium, and docs changes

### Renderer ↔ Installer wire contract (`gate/render-core.mjs`, `gate/install-core.mjs`, `gate/install-run.mjs`)
- `gate/render-core.mjs`:
  - Add `'commandsOff'` to `TOP_KEYS`; validate via `checkCommandsOff` (and check overlap with `commands`, emitting fixed non-echo refusal messages).
  - Emit `COMMANDS none` (omitted), `COMMANDS empty` (`commands: []`), or `COMMANDS <csv>` (in `PACT_COMMANDS` order).
  - Emit `COMMANDS_OFF none` (omitted), `COMMANDS_OFF empty` (`commandsOff: []`), or `COMMANDS_OFF <csv>` (in `PACT_COMMANDS` order) immediately after `COMMANDS` and immediately before `TOOLS`.
  - When `CONFIG none` (`renderNoConfig`, used by `cloud-sessions/gen.mjs` and `plantNoDefault` tests), emit `COMMANDS none`, `COMMANDS_OFF none`, `TOOLS none`.
- `gate/install-core.mjs`:
  - Export `DEFAULT_COMMANDS` alongside `PACT_COMMANDS` (held equal with `gate/shared.mjs`).
  - In `parseRenderLines`:
    - `COMMANDS_RE = /^COMMANDS (none|empty|[a-z-]+(?:,[a-z-]+)*)$/`
    - `COMMANDS_OFF_RE = /^COMMANDS_OFF (none|empty|[a-z-]+(?:,[a-z-]+)*)$/`
    - Track `commandsKeyPresent` (`m[1] !== 'none'`) and `commandsOffKeyPresent` (`m[1] !== 'none'`).
    - Verify `commandsOffAt === commandsAt + 1` and `toolsAt === commandsOffAt + 1`.
    - Validate that every `COMMANDS_OFF` entry is in `DEFAULT_COMMANDS` excluding `KIT_COMMAND` (`'scriptorium'`) and disjoint from `COMMANDS` (else `render-unknown-line`).
    - Verify `!commandsKeyPresent && !commandsOffKeyPresent` when `config.kind === 'none'` (`render-none-extras`).
    - Return `commandsOff`, `commandsKeyPresent`, and `commandsOffKeyPresent` in the parsed object.
  - Update `commandsOn(listed, stagedRels, off = [])` to return `PACT_COMMANDS` entries present in `stagedRels` where `c === KIT_COMMAND || (DEFAULT_COMMANDS.includes(c) && !off.includes(c)) || listed.includes(c)`.
- `gate/install-run.mjs`: pass `parsed.commandsOff` into `commandsOn(parsed.commands, stagedRels, parsed.commandsOff)` and emit the dry-run upgrade `NOTE` when `parsed.config.kind === 'user' && parsed.commandsKeyPresent && !parsed.commandsOffKeyPresent` and default-on commands install beyond `parsed.commands` + `KIT_COMMAND`.

### Nested command and prefixed skill path mapping
- `gate/harness-render.mjs`:
  - `skills()`: emit `${RENDERED_REL}skills/pact-${name}/SKILL.md` (with `name: pact-${name}` in frontmatter and `disable-model-invocation: true` when `explicit-skills`) and `agents/openai.yaml`.
  - `renderHarnesses()`: emit `${root}/commands/pact/${name}.md`.
- `gate/seam-a-core.mjs` (`classify`):
  - Match `rendered/skills/pact-([^/]+)/(SKILL\.md|agents/openai\.yaml)` where `PACT_COMMANDS.includes(stem)` → `.pact/skills/pact-${stem}/${file}`.
  - Match `rendered/<harness>/commands/pact/([^/]+)\.md` where `PACT_COMMANDS.includes(stem)` → `commands/pact/${stem}.md`.
  - Reject any non-`pact/` subfolder or non-`pact-` skill stem as `unclassified` / `command-file-name`.
- `gate/install-core.mjs`:
  - `expectedCopySet`: accept `rendered/skills/pact-<name>/...` → `.pact/skills/pact-<name>/...` and `rendered/<id>/commands/pact/<name>.md` → `@<id>/commands/pact/<name>.md`; reject arbitrary nested paths.
  - `resolveDestinations`: tighten regex to `/^@([a-z][a-z0-9-]*)\/(?:(rules)|(agents)\/([^/]+)|(commands)\/(pact\/[^/]+))$/` so only `commands/pact/<single-segment>` resolves; any `..`, second slash, or other subdirectory fails `dest-skip`.
  - `inTargets` (`commandFile`): `/^(?:pact\/)?[^/]+\.md$/` so recorded legacy flat files are backed up and removed on upgrade while new `pact/` files stay tracked.
  - `skillsWanted` (called by `gate/install-run.mjs` line 357): emit `path: ${h.skills.dir}/pact-${name}` and `target: ${SKILLS_DEST}pact-${name}` so Codex symlinks and `copyDestinations` / `linkPlan` match the prefixed neutral skill folders.
  - `checkNewPaths`: check `${command}/pact/${KIT_COMMAND}.md` for the locked `scriptorium` prompt, and for default-on commands instruct the owner to add the name to `commandsOff` (keeping `commands` for `make-it-so`).
  - `commandsBlock`: print `/pact:<name>` and `commands/pact/<name>.md`, explain default-on vs `commandsOff`, and name `make-it-so` as the opt-in example.
  - `checkSkillClash`: check `.claude/skills/pact-<name>` in Claude Code, print `/pact:<name>`, and instruct `commandsOff` for default-on commands (manual move for `scriptorium`, `commands` for `make-it-so`). Pre-existing `pact-*` skills on Codex and Antigravity remain `Yours, left as is` with a dry-run notice (owner decision, S9).

### Scriptorium (`builder/scriptorium.html` & `builder/build.mjs`)
- `builder/build.mjs`:
  - Export `commandsOff: strings(config?.commandsOff)` in `machineData`.
  - Export `defaultCommands: [...DEFAULT_COMMANDS]` in `harnessData` alongside `commandNames`.
- `builder/scriptorium.html`:
  - Couple `commands` and `commandsOff` under one "Leave as is" control in Settings, hydrated from `PACT.machine.commands` and `PACT.machine.commandsOff` when `PACT.machine` is present.
  - Render all 8 configurable commands (`help`, `scry`, `finis`, `decipher`, `trace`, `banish`, `chronicle` default-on; `make-it-so` opt-in) plus `scriptorium` locked on.
  - When edited on the page, `buildFiles()` writes `commands` (only checked opt-in `make-it-so`, or `[]` if unchecked — stripping any legacy default-on names out of `commands`) and `commandsOff` (unchecked default-on commands, omitted when empty).
  - Update `keepFolderKeys()` so `commands` and `commandsOff` stay coupled: keep the folder's `commands`/`commandsOff` only when the page wrote neither (so editing commands on the page never half-merges a legacy `commands` list beside `commandsOff` or silently retains `make-it-so`).
  - Update `savedConfig()` to include `commandsOff: m.commandsOff`.
  - Update `receives()` to compute `on = (DEFAULT_COMMANDS \ config.commandsOff) ∪ config.commands ∪ {scriptorium}` and strip `pact/` from command filenames and `pact-` from skill folder names before checking `on.has(...)`.
  - Update `openPactText` to display `/pact:${c.name}` and update `DOWNLOAD_NOTE` to mention `commandsOff`.

### Docs, generated artifacts, and log (`AGENTS.md` same-change requirements)
- Update `docs/reference.md`, `docs/install.md`, `CONTEXT.md`, and `docs/rule-reasons.md` to reflect `/pact:<name>`, `pact-<name>`, the 9 commands, `commandsOff`, and `Show your place.`.
- Run `node builder/default-config.mjs`, `node builder/build.mjs`, `node cloud-sessions/gen.mjs`, and `node docs/toc.mjs`.
- Add a dated log under `docs/log/` when the change lands (required for pact text and gate changes).

## S6 Boundaries and what stays as it is

- **Always:**
  - Keep `disable-model-invocation: true` and the explicit-invocation guard on every pact command.
  - Keep checkpoints non-blocking (ADR 0157 / ADR 0164).
  - Run local gate tests through athanor (`athanor run fast` / `athanor run`, or host fallback only when athanor cannot run) and require CI's three jobs (`gate`, `gate-macos`, `gate-windows`) green on the reviewed head before Test closes.
  - Keep `Tests added` cost limit at `0` unbacked or duplicate tests (every new test backs an acceptance claim).
- **Ask first:**
  - Applying an install (`node gate/install.mjs --apply`) to the owner's live `~/.pact` / `~/.claude` / `~/.codex` / `~/.gemini` (always dry-run first; owner go-ahead checkpoint).
  - Any change to `stop-and-escalate` or existing guard deny/ask rules.
- **Never:**
  - Overwrite an unrecorded user file at `~/.claude/commands/pact/<name>.md` or `~/.pact/skills/pact-<name>/` (`unlisted-live` refusal).
  - Turn `/pact:make-it-so` on by default.
  - Introduce artificial word-count caps or word-budget tests.
  - Install commands in cloud sessions (`CLOUD_COMMANDS` remains `[]`, ADR 0070).

## S7 Testing strategy, target matrix, and acceptance claims

### Target-environment matrix

| Harness | Command/Skill target | Dev vs live difference | End-to-end verification |
| --- | --- | --- | --- |
| Claude Code | `~/.claude/commands/pact/<name>.md` | Subdirectory `pact/` maps `/` → `:` (`/pact:<name>`) | Autocomplete confirmed on 2.1.333; post-apply invoke `/pact:help` and confirm `disable-model-invocation: true` |
| Codex | `~/.pact/skills/pact-<name>/` linked into `~/.agents/skills/pact-<name>` | Symlinked skill folder + `agents/openai.yaml` (`allow_implicit_invocation: false`) | Dry-run + post-apply invoke `pact-help` |
| Antigravity | `~/.pact/skills/pact-<name>/` copied into `~/.gemini/config/skills/pact-<name>` | Copied skill folder + `disable-model-invocation: true` | Dry-run + post-apply invoke `pact-help` |

Post-apply stop condition: If post-apply `/pact:help` or `pact-help` fails to resolve/run, or if `disable-model-invocation: true` fails to prevent implicit model invocation on any harness, stop rollout at that checkpoint, do not close `C2`/`C6` for that harness, and either fix before merging/closing or roll back per S10.

Clean build / refresh verification commands:
- `athanor run fast` (and `athanor run` after final change set)
- `node builder/default-config.mjs --check`
- `node builder/build.mjs --check`
- `node cloud-sessions/gen.mjs --check`
- `node docs/toc.mjs` (verify clean git diff)
- Test evidence: CI jobs `gate`, `gate-macos`, and `gate-windows` green on the reviewed head.

### Existing test suites & fixtures to update
- `gate/tests/commands.test.mjs`
- `gate/tests/commands-install.test.mjs`
- `gate/tests/render.test.mjs`
- `gate/tests/harness-render.test.mjs`
- `gate/tests/builder-install.test.mjs`
- `gate/tests/builder-page.test.mjs`
- `gate/tests/neutral-home.test.mjs` (and `gate/tests/fixtures/claude-bytes/`)
- `gate/tests/cloud-sessions.test.mjs`

### Acceptance claims
- **C1** `PACT_COMMANDS` in `gate/shared.mjs` and `gate/install-core.mjs` are frozen, equal, and contain `['help', 'scriptorium', 'scry', 'finis', 'decipher', 'trace', 'banish', 'chronicle', 'make-it-so']`; `DEFAULT_COMMANDS` holds all except `make-it-so`.
- **C2** A fresh default install (no `commands` key) installs all 8 default-on commands and omits `make-it-so`: Claude Code receives `~/.claude/commands/pact/<name>.md`; Codex receives working symlinks `~/.agents/skills/pact-<name> -> ~/.pact/skills/pact-<name>` (`agents/openai.yaml`); Antigravity receives copied `~/.gemini/config/skills/pact-<name>/SKILL.md` (`disable-model-invocation: true`). `CONFIG none` emits `COMMANDS none`, `COMMANDS_OFF none`, and `TOOLS none`.
- **C3** `"commands": ["scry", "finis"]` and `"commands": []` emit `COMMANDS <...>` / `COMMANDS empty` (distinct from omitted `COMMANDS none`), install without refusal, and emit the dry-run upgrade `NOTE`; `"commands": ["make-it-so"]` adds `make-it-so`; `"commandsOff": ["banish"]` omits `banish`; bad cases refuse `"commandsOff": ["scriptorium"]`, `"commandsOff": ["make-it-so"]`, unknown names, duplicates, and overlap between `commands` and `commandsOff` (both in `render-core` without echoing user input and in `parseRenderLines`).
- **C4** Upgrading from a prior install record holding flat `~/.claude/commands/{scriptorium,scry,finis,make-it-so}.md` and `~/.pact/skills/<name>/` backs up and removes the old flat files while installing the prefixed ones; an unrecorded user file at `~/.claude/commands/pact/help.md` is refused (`unlisted-live`, mentioning `commandsOff`).
- **C5** Negative path-boundary bad cases prove `resolveDestinations`, `expectedCopySet`, `classify`, and `inTargets` refuse `commands/pact/../x.md`, `commands/other/finis.md`, `commands/pact/a/b.md`, and `skills/pact-../x`.
- **C6** Every file in `claude/commands/` sets `disable-model-invocation: true` and the explicit-invocation guard; `help.md` covers commands, active workflows (including Track 1 `.pact/blocks/workflow.md` / `builder.json` + security-pair + dry-run/apply constraints), Scriptorium, *Where things live* paths, and existence-only advisory missing skills; `decipher.md`, `trace.md`, and `chronicle.md` state read-only/no-fabrication constraints; `banish.md` restricts edits to the current diff or named files, leaves boundary/auth/validation guards intact, and restores/reports on test failure; `scriptorium.md` step 2 excludes all 9 pact commands (bare, `pact-`, and `pact:`) and step 6 points to `/pact:help` and chat workflow creation; `scry.md`, `finis.md`, `make-it-so.md`, and `scriptorium.md` hold no stale bare `/scry`, `/finis`, `/make-it-so`, or `/scriptorium` references.
- **C7** The rendered rules file across Claude Code, Codex, Antigravity, and `CLAUDE.cloud.md` includes `Show your place.` anchored before `Keep the record` (keeping `beforePoster` intact), keeps checkpoints non-blocking, and stays within Antigravity's 24,000-byte and Codex's 32,768-byte caps.
- **C8** `builder/default-config/`, `builder/scriptorium.html` (including `receives()` default-on previews, `savedConfig()`, coupled `keepFolderKeys` stripping legacy default-on/unticked `make-it-so`, `commandsOff`, and `/pact:` labels), and `cloud-sessions/` match their generators, `docs/log/` carries the dated log, and CI's `gate`, `gate-macos`, and `gate-windows` pass on the reviewed head.

## S8 Out of scope (deferred)

- **Multi-workflow playbook storage (`~/.pact/workflows/`) and Social Media Post workflow** — tracked in `PACT-142` (Track 2).
- **Local skills CLI installer wrapper (`npx skills add`) and overlapping-trigger audit** — tracked in `PACT-3` (Track 3). `/pact:help` only reports missing skills read-only in Track 1.
- **Scriptorium visual redesign (Everyday/Advanced grouping, orientation strip, run preview, workflow switcher)** — tracked in `PACT-143` (Track 4).
- **Retiring `docs/rule-reasons.md` requirement in `AGENTS.md`** — separate owner decision if desired.

## S9 Open items and needs a human

- **Decided:**
  - Command names locked as `banish`, `decipher`, `trace`, and `chronicle` (owner, 2026-11-30).
  - Tier confirmed as **Standard** (owner, 2026-11-30).
  - Claude Code 2.1.333 autocomplete for `~/.claude/commands/pact/<name>.md` → `/pact:<name>` confirmed live (2026-11-30).
  - Security review (`Open #1`): `adversarial-lens` ran in Design round 2 (`0 high`, `4 medium`, `1 low`); `data-lens` skipped by owner choice to close Design round 2; all actionable security fixes folded into this spec. Security pair remains offered at Test on the Build diff.
  - Skill-clash symmetry (`Open #2`): keep `Yours, left as is` + dry-run notice for pre-existing `pact-*` skills on Codex and Antigravity (owner, 2026-11-30).
- **Owner checkpoints at Build/Deploy:** `node gate/install.mjs --apply` after dry-run review; post-apply live execution + `disable-model-invocation: true` smoke check of `/pact:help` / `pact-help` on Claude Code, Codex, and Antigravity (stop condition in S7).

## S10 Rollback

Before checking out an older commit, run the four pre-rollback checks in `docs/install.md#roll-back-to-an-older-version` (`AGENTS.md`). Revert the PR, regenerate `builder/default-config/`, `builder/scriptorium.html`, and `cloud-sessions/`, run a dry run, and apply on owner go-ahead.

Important compatibility note when rolling back to a pre-`PACT-141` commit (such as `18246a6b`):
1. Remove any `commandsOff` key from `~/.pact/config.json` before running the older installer (which does not recognize `commandsOff`).
2. Because the older commit's `inTargets` (`commandFile`) only matches flat `commands/<name>.md` paths, the reverted installer will skip `~/.claude/commands/pact/*.md` entries in the install record. Delete `~/.claude/commands/pact/` manually after rolling back (the older installer cleanly removes `~/.pact/skills/pact-*` or they can be removed beside it).
