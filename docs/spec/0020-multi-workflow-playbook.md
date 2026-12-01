# Multi-workflow playbook (`~/.pact/workflows/` and Social Media Post)

- **Issue:** PACT-142
- **Tier:** Standard
- **Status:** Implemented on PR #729 (Test Round 1 & Round 2 folded; security-pair offer open before merge)

<!-- toc -->

- [Goal & Intent](#goal--intent)
- [Non-goals](#non-goals)
- [Target environment](#target-environment)
- [Design](#design)
  - [S1. Routing index and workflow rules (`pact/rules.md` & `docs/rule-reasons.md`)](#s1-routing-index-and-workflow-rules-pactrulesmd--docsrule-reasonsmd)
  - [S2. Shipped playbook files (`pact/workflows/`)](#s2-shipped-playbook-files-pactworkflows)
  - [S3. Gate pipeline, wire contract, security validation, and cloud sessions](#s3-gate-pipeline-wire-contract-security-validation-and-cloud-sessions)
  - [S4. Builder schema and compiler (`builder/parts.mjs`)](#s4-builder-schema-and-compiler-builderpartsmjs)
  - [S5. Builder loading, `default-config`, Scriptorium plumbing, and compatibility](#s5-builder-loading-default-config-scriptorium-plumbing-and-compatibility)
  - [S6. Commands and documentation](#s6-commands-and-documentation)
- [Needs a human](#needs-a-human)
- [Readiness](#readiness)
- [Trade-off Points](#trade-off-points)
- [Acceptance Claims](#acceptance-claims)

<!-- /toc -->

## Goal & Intent

Replace the single inline workflow assumption in `pact/rules.md` with a multi-workflow playbook:

1. Keep `pact/rules.md` (and rendered `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`) compact by replacing the full inline stage table inside `<!-- pact:begin workflow -->` with a small routing index pointing to `~/.pact/workflows/<id>.md` playbooks, keeping rendered rules well under Antigravity's `24000`-byte cap and Codex's `16384`-byte half-cap (`32768` `sharedCap`).
2. Ship two built-in playbooks under `pact/workflows/`: `software-delivery.md` (the 6-stage software engineering workflow) and `social-media-post.md` (a researched 4-stage non-coding workflow proving the schema outside software engineering).
3. Deliver preset, `default-config`, Scriptorium, and chat-created workflow customizations through `config.json.workflows` -> `render-core.mjs` -> `install.mjs` into `~/.pact/workflows/<id>.md`, preserving clean unedited kit sources (`~/.pact/builder/pact/workflows/`) and enforcing `readUnder`, `scanText`, `BLOCK_MAX`, `DIGEST`, `config.diff`, and `WARN: SECURITY DEFAULTS:` on every workflow playbook.
4. Tell users clearly where workflows live, that `/pact:scriptorium` (`Scriptorium`) inspects and builds configurations, and that they can ask in chat to create a new workflow or edit an existing one.
5. Preserve backwards compatibility for single-workflow `workflowGraph` builder configs, `workflowGraph`-only presets, and legacy single-workflow `blocks/workflow.md` rule overrides (`examples/pact-config/blocks/workflow-*.md`).

## Non-goals

- Visual redesign of Scriptorium (`builder/scriptorium.html`) — Everyday vs Advanced grouping, dismissible orientation strip, plain-English run preview, and canvas visual hierarchy/legend — tracked in `PACT-143`.
- Fetching, installing, or pinning third-party marketing/design skill repositories (`coreyhaines31/marketingskills`, `pbakaus/impeccable`) inside `PACT-142` (`cloud-sessions/gen.mjs` `CLOUD_REPO_PINS` stays unchanged; owners install optional third-party skill packs separately if desired).
- Splitting or changing `.github/workflows/` CI workflows or relaxing two-step `--commit`/`--rendered-hash` install apply binding.

## Target environment

- **CI gates:** Ubuntu (`gate`), macOS (`gate-macos`), and Windows (`gate-windows`) running `node gate/tests/run.mjs full` with `NODE_OPTIONS` cleared.
- **Local verification:** `athanor run` (`full` tier) on container/worktree, or Windows PowerShell host fallback with `NODE_OPTIONS` cleared per `docs/agents/gate-tests.md`.
- **Runtime installs:** Home installs (`node gate/install.mjs`) with zero user config (`defaultDir = builder/default-config`) and with user `~/.pact/config.json`, across Claude Code, Codex, and Antigravity; plus POSIX root setup scripts in `cloud-sessions/`.
- **Offline / zero-network:** Installer, renderer, builder, and gate tests perform no network calls (`docs/threat-model.md`).

## Design

### S1. Routing index and workflow rules (`pact/rules.md` & `docs/rule-reasons.md`)

1. `pact/rules.md` updates `## Workflow`:
   - Clarifies `**A skill I can't invoke.**` and `**Skill order.**` to refer unambiguously to *"the active playbook's stage table"* (instead of `"the table"`), keeping both applicable across every workflow.
   - Adds a bold rule `**Pick a playbook.**` directly under `## Workflow`:
     - *"When the table below is a routing index, pick the workflow whose When to use fits the task (take Software Delivery when none is a closer match), announce it (`▸ Workflow: <name>`) with `Show your place.`, and read its playbook file before running stages; if a session switches tasks mid-run (for example, coding to launch post), switch and read that playbook; if a named playbook is missing or unreadable, stop and ask the owner before improvising stages. When a local override replaces the table below with an inline stage table, run those stages directly. `The moves`, `How much checking`, `Lenses`, `Qualities`, `Cost limits`, and `Guards` hold in every workflow. Run `/pact:scriptorium` (`Scriptorium`) to view workflows and where pact files live, or ask in chat to create a new workflow or edit an existing one."*
   - Replaces the block between `<!-- pact:begin workflow -->` and `<!-- pact:end workflow -->` with the compiled routing index table:

     ```markdown
     | Workflow | When to use | Playbook |
     | --- | --- | --- |
     | Software Delivery (default) | Code changes, specs, fixes, refactors, docs, or tests | `~/.pact/workflows/software-delivery.md` |
     | Social Media Post | Social posts, threads, carousels, and visual copy | `~/.pact/workflows/social-media-post.md` |
     ```

2. `docs/rule-reasons.md` adds a row for `Pick a playbook` naming the uncovered gap: without an explicit rule in `rules.md`, a session seeing only a compact routing table would skip reading `~/.pact/workflows/<id>.md`, omit cross-cutting `How much checking` / `Cost limits` rules outside coding, or improvise over a missing playbook.
3. Byte-size budget: both unconfigured rendered rules and `builder/default-config` rendered rules must stay under `14000` bytes across Claude, Codex (`< 16384` half-cap of `32768`), and Antigravity (`< 24000`).

### S2. Shipped playbook files (`pact/workflows/`)

Two markdown playbooks ship under `pact/workflows/`, each compiled byte-for-byte from `DEFAULT_PARTS.playbooks` via `compilePlaybook(pb, parts)` (S4):

1. **`pact/workflows/software-delivery.md`** (`id: 'software-delivery'`, `default: true`, `kind: 'coding'`):
   - Compiles the 6-stage Software Delivery workflow (`Plan`, `Design`, `Build`, `Test`, `Deploy`, `Maintain`) with unconfigured `DEFAULT_PARTS` tiers, `Sensitive route`, QA/Spec/Standards/Security lens offers, stage descriptions, forward links (`plan -> design -> build -> test -> deploy -> maintain`), and back-edges (`Test -> Build`, `Test -> Design`, `Maintain -> Plan`).
   - `builder/default-config/` customizes `software-delivery` from `builder/presets/level-3-full.json` (adding its `18` SDLC skill entries including `impeccable` `shape`, `audit`, `critique`, `document`) via `config.json.workflows` so a fresh zero-config home install delivers the full `level-3-full` file straight to `~/.pact/workflows/software-delivery.md` (S3, S5).

2. **`pact/workflows/social-media-post.md`** (`id: 'social-media-post'`, `default: false`, `kind: 'general'`):
   - Four stages using the exact same `graph` schema (`stages`, `offers`, `links`, `skills`, `layout`):
     - **Links:** forward chain `brief-and-angle -> draft-and-visual -> polish-and-check -> publish`, plus back-edges `draft-and-visual -> brief-and-angle` (`when the angle changes`), `polish-and-check -> draft-and-visual` (`when copy or visual needs rework`), and `publish -> brief-and-angle` (`when starting the next post`).
     1. **Brief & Angle** (`id: 'brief-and-angle'`, `model: 'plan'`, `skipAt: []`, `text: 'Define audience, platform (LinkedIn/X/Instagram), goal, hook, and target keywords.'`) — `cells`: `{ quick: 'inline in session', standard: 'short brief + target keywords', thorough: 'structured brief, platform variants & keyword plan' }`; `sensitiveText: 'verify claims, disclosures & privacy before drafting'`; `skills`: `social-content` (`used, platform formats, hooks & distribution`), `seo-audit` (`offered, keyword alignment & discoverability`); `offers`: none.
     2. **Draft & Visual** (`id: 'draft-and-visual'`, `model: 'build'`, `skipAt: []`, `text: 'Write copy variants and create an HTML/SVG visual card or carousel.'`) — `cells`: `{ quick: 'copy draft + visual direction inline', standard: 'copy variants + HTML/SVG visual card or carousel', thorough: 'copy variants + responsive visual card/carousel' }`; `sensitiveText: 'check copy and visuals hold no private data or unverified claims'`; `skills`: `copywriting` (`used, conversion framing, hooks & CTA`), `social-content` (`used, platform fit`), `impeccable` (`offered, typography and layout craft for social cards`); `offers`: none.
     3. **Polish & Check** (`id: 'polish-and-check'`, `model: 'build'`, `skipAt: []`, `text: 'Strip AI prose tells and verify claims, links, alt-text, and hashtags.'`) — `cells`: `{ quick: 'tighten copy, strip AI tells, check links & alt-text', standard: 'full prose polish + verify claims, links, alt-text & hashtags', thorough: 'full prose polish, verification & clear-read check' }`; `sensitiveText: 'verify disclosures, claims & private details removed'`; `skills`: `humanizer` (`used, strip AI prose tells from copy; pair with /pact:banish on drafted files`); `offers`: `reader-lens` (`when: 'words'`, `words: 'every post, when prose, hooks, or captions need a clear read'`, `agents: ['reader-lens']`, prose & clarity review on captions/posts).
     4. **Publish** (`id: 'publish'`, `model: 'owner'`, `skipAt: []`, `text: 'Owner decides final copy, visual asset, and posting or scheduling.'`) — `cells`: `{ quick: 'I decide', standard: 'I decide', thorough: 'I decide, with follow-up metrics checklist' }`; `sensitiveText: 'I decide, with final disclosure & privacy check'`; `skills`: none; `offers`: none.
   - `skillPacks`: lists optional external packs `coreyhaines31/marketingskills` (`social-content`, `copywriting`, `seo-audit`), `pbakaus/impeccable` (`impeccable`), and `humanizer` (`humanizer`, falling back to manual AI prose-tell cleanup if absent), all subject to `**A skill I can't invoke.**` and never auto-fetched. `/pact:banish` is noted in Stage 3 as an owner-run command (`commands/pact/banish.md` / `pact-banish`) when drafted copy lives in files.
   - `Sensitive route` cells in `social-media-post.md` serve as pre-publish caution guidance when the owner flags sensitive copy or claims; `pact/rules.md`'s automatic `How much checking` list stays literally `auth, crypto and data migrations`.

### S3. Gate pipeline, wire contract, security validation, and cloud sessions

1. **Seam A (`gate/seam-a-core.mjs`):**
   - Classify files under `pact/workflows/`:
     - Direct child files inside `pact/workflows/` only (nested folders fail `workflow-path`).
     - Filename matches `^[a-z0-9][a-z0-9-]{0,63}\.md$` and stem does not match Windows `RESERVED_RE` (`con|prn|aux|nul|com[1-9]|lpt[1-9]`), else fail `workflow-file-name`.
     - Scan bytes with `readText` / `scanText` (UTF-8, LF-only, size cap, zero invisible/control chars, no symlinks).
     - Emit install destination `.pact/workflows/<name>.md`.
   - Require `pact/workflows/software-delivery.md` whenever `pact/rules.md` is staged (failing `workflow-file` if absent, matching `review-file`), and update `gate/tests/payload.mjs` (`stage()`) to copy `pact/workflows/`.

2. **Installer & Builder Kit (`gate/shared.mjs`, `gate/install-core.mjs`, `gate/install-run.mjs`):**
   - Add `/^pact\/workflows\/[^/]+\.md$/` to `BUILDER_KIT_PATTERNS` (matching `pact/agents/`, keeping optional synthetic kit tests unbroken without making non-default playbooks a `kit-incomplete` hard error, while updating `KIT_FROM_REPO` / tests in `gate/tests/builder-kit-install.test.mjs`, `gate/tests/seam-a.test.mjs`, `gate/tests/install-core.test.mjs`, `gate/tests/builder-install.test.mjs`, and `gate/tests/builder-page.test.mjs`).
   - Clean kit vs rendered separation in `gate/install-run.mjs`: read unswapped shipped `pact/workflows/*.md` from the staging copy for `.pact/builder/pact/workflows/*.md` before applying rendered `outDir/workflow-<id>.md` overrides via a `renderedWorkflows` map (matching `KIT_RULES_REL`, never mutating the builder kit copy!).
   - Extend `checkNewPaths` (`gate/install-core.mjs`): add `.pact/workflows/` branch refusing `unlisted-live` with `'Move it out of the way, or rename your custom playbook, then install again.'` Non-shipped user files outside active config remain untouched.
   - Update `checkRenderOutput(entries, agentNames, workflowIds = [])` (`gate/install-core.mjs:756`): allow flat `'workflow-<id>.md'` regular non-symlink files `<= OUT_CAP` alongside `['CLAUDE.md', 'config.diff', ...agent-*.md]` **only** for reported `workflowIds`.
   - Update `parseRenderLines` (`gate/install-core.mjs`):
     - Parse `WORKFLOW <id> <file> <blockSha256> <renderedSha256>` lines strictly after `TOOLS` / `DECISION-MODEL` and before `SKILL` / `RESULT` (rejected on `config.kind === 'none'` via `render-none-extras`, duplicate `<id>` refused).
     - Extend `DIGEST` verification cleanly (backwards-compatible when `workflows` is empty):
       ```js
       let text = `${config.kind} ${config.sha256}\n`;
       for (const e of edits.values()) if (e.path) text += `block ${e.path} ${e.sha256}\n`;
       for (const w of workflows) text += `workflow ${w.id} ${w.file} ${w.blockSha256}\n`;
       ```
     - Track `workflows` inside `configNow` / `record.config.workflows` and `configBlock` so dry runs and `install.json` record customized playbooks.
   - Update `securityDefaultsLine` (`gate/install-core.mjs:2652`): include `'workflow'` in customized parts whenever `parsed.edits.has('workflow') || parsed.workflows.length > 0` so removing security offers or customizing `software-delivery` / custom coding workflows via `config.json.workflows` triggers `WARN: SECURITY DEFAULTS:` identically to `blocks/workflow.md`.

3. **Renderer validation (`gate/render-core.mjs`) & `docs/threat-model.md`:**
   - Extend `TOP_KEYS` in `gate/render-core.mjs` with optional `'workflows'`: array of `1..12` objects (`{ id, file }`, strictly 2 keys; empty `[]` refused or no-op? Allow `[]` or `0..12` entries cleanly just like `edits`!).
     - `id`: matches `^[a-z0-9][a-z0-9-]{0,63}$`, non-reserved (`RESERVED_RE`), unique (`config-workflows`).
     - `file`: define `WORKFLOW_BLOCK_FILE_RE = /^[a-z0-9][a-z0-9-]{0,63}\.md$/` (stem not matching `RESERVED_RE`), flat under `blocks/`.
   - In `runProject`: `checkConfig` validates `config.workflows` shape/uniqueness and skips reading `blocks/` files (matching `edits`).
   - In home render: for each entry `{ id, file }` in `config.workflows`, read `blocks/${file}` strictly via `readUnder` (rejects symlinks/reparse points/traversal), `scanText` (rejects invisible/bidi/control chars), LF check, `BLOCK_MAX` (`16384`); append `--- default/workflow: ${id} (blocks/${file})\n+++ configured/workflow: ${id}\n@@ -0,0 +1,<N> @@` unified diff section to `config.diff`; compute `DIGEST` using the exact S3.2 formula; write `<outDir>/workflow-${id}.md` flat in `<outDir>/` (matching `agent-${name}.md` and `install-io.mjs` `folderEntries`); and emit `WORKFLOW ${id} ${file} ${blockSha256} ${renderedSha256}` strictly after `TOOLS` / `DECISION-MODEL` and before `SKILL` / `RESULT`.
   - No heuristic markdown parsing or out-of-tree reading of `home/.pact/workflows/` inside `render-core.mjs` (all user/preset workflow customizations flow through `config.json.workflows` + `blocks/workflow-<id>.md`, keeping `builder/build.mjs` `renderEdits` intact).
   - Update non-pinned `Controls:` prose in `docs/threat-model.md` to include `.pact/workflows/*.md` under the existing `seam-a` + `render-core` + `install` trust boundary without modifying `docs/threat-entries.json`-pinned `Crosses` / `entries` / `scope` lines (`threat-entries.test.mjs` continues passing).

4. **Cloud Sessions (`cloud-sessions/gen.mjs`):**
   - Regenerate `cloud-sessions/CLAUDE.cloud.md`, `cloud-sessions/cloud-setup.sh`, and `cloud-sessions/cloud-setup-wrapper.sh` via `node cloud-sessions/gen.mjs` so `.pact/workflows/software-delivery.md` and `.pact/workflows/social-media-post.md` are embedded with `check_hash` and updated `EXPECTED_WRITES`. Update `gate/tests/cloud-sessions.test.mjs` and verify `node cloud-sessions/gen.mjs --check` exits `0`.

### S4. Builder schema and compiler (`builder/parts.mjs`)

1. **`DEFAULT_PARTS.playbooks`:**
   - Add `playbooks` array alongside `workflowGraph` (kept synced to default playbook's `graph`):
     - `{ id: 'software-delivery', name: 'Software Delivery', when: 'Code changes, specs, fixes, refactors, docs, or tests', default: true, kind: 'coding', graph: DEFAULT_WORKFLOW_GRAPH }`
     - `{ id: 'social-media-post', name: 'Social Media Post', when: 'Social posts, threads, carousels, and visual copy', default: false, kind: 'general', skillPacks: [...], graph: SOCIAL_MEDIA_GRAPH }`
   - Support optional `cells` (`{ [tierId]: string }`), `sensitiveText` (`string`) on stages, `kind` (`'coding' | 'general'`), and `skillPacks` (`string[]`) on playbooks.
2. **Deterministic compilation (`compilePlaybook`, `compileWorkflowGraph`, `compileWorkflow`, `compileParts`, `compilePlaybooks`):**
   - `compileWorkflowGraph(graph, parts)`: stage table compiler; `skipAt.includes(t.id)` takes precedence (`'skipped'`) BEFORE `st.cells?.[t.id] ?? stageCell(...)`; `st.sensitiveText` overrides `p.sensitive[st.model]` when set.
   - `compilePlaybook(playbook, parts)` emits exact LF-terminated markdown ending with trailing `\n`:
     1. `# <playbook.name>`
     2. Blank line + `When to use: <playbook.when with trailing dots trimmed>.`
     3. Blank line + `> Shared rules hold across every workflow: The moves, How much checking, Lenses, Qualities, Cost limits, and Guards in the loaded rules file. Follow "A skill I can't invoke." and "Skill order." for every skill below.`
     4. Blank line + `## Stages` + blank line + one `- **<stage.name>**: <stage.text>` line per stage in order
     5. Blank line + `compileWorkflowGraph(playbook.graph, parts)`
     6. Optional (when `playbook.skillPacks?.length`): blank line + `## Optional skill packs` + blank line + one `- <pack>` line per entry
     7. Trailing `\n` (via `.join('\n')` matching block conventions).
   - `compileWorkflow(parts)` compiles the routing index table (`| Workflow | When to use | Playbook |`) for `<!-- pact:begin workflow -->`, emitting `` `~/.pact/workflows/${pb.id}.md` `` for every playbook in `parts.playbooks`.
   - `compilePlaybooks(parts)` returns `parts.playbooks.map(pb => ({ id: pb.id, text: compilePlaybook(pb, parts) }))`.
3. **Validation (`partsProblems` & `partsTexts`):**
   - Emit `.where = 'workflow'`, `.part = 'workflow'` on playbook errors/warnings so Scriptorium (`scriptorium.html:7057`) suppresses `compileParts`/`compilePlaybooks` cleanly on invalid inputs.
   - Enforce `1..12` playbooks, exactly one `default: true`, unique `id` (`^[a-z0-9][a-z0-9-]{0,63}$`, non-`RESERVED_RE`), single-line `name` (`1..60`, no `|`), single-line `when` (`1..300`, no `|`), `kind` (`'coding' | 'general'`), valid `skillPacks` (`1..300`, no `|`), valid stage `cells` (`1..180`, no `|`, `ID_RE` keys) / `sensitiveText` (`1..180`, no `|`), valid stage/offer/link/skill graphs (`offers.agents` keeps `AGENT_RE`), and compiled playbook byte length `<= 16384` (`BLOCK_MAX`).
   - Half-pair warnings on offers apply to `pb.default || pb.kind !== 'general'` (`general` non-default playbooks like `social-media-post` offering `reader-lens` produce zero warnings on `DEFAULT_PARTS`).
   - `partsTexts(parts)` yields `name`, `when`, `skillPacks`, and every stage/offer/link/skill/`cells`/`sensitiveText` across all `parts.playbooks`.
4. **Upgrading (`upgradeParts`):**
   - `upgradeParts(parts, opts = {})`: when `!opts.hasPlaybooks`, builds `playbooks` from `parts.workflowGraph` (`software-delivery`) plus default `social-media-post`; when `opts.hasPlaybooks`, normalizes every playbook and syncs `parts.workflowGraph` to the default playbook's `graph`. Trims missing tier IDs from `skipAt`, `offers[].tiers`, and deleted `st.cells` keys across all playbooks.

### S5. Builder loading, `default-config`, Scriptorium plumbing, and compatibility

1. **`builder/build.mjs`:**
   - Add `'playbooks'` to `PART_KEYS` while continuing to refuse legacy `'presets'` and `'workflows'` keys (`#262`).
   - Pass `{ hasPlaybooks: Object.hasOwn(doc, 'playbooks') }` into `upgradeParts` inside `loadBuilder`, `shippedPresets`, `personalPresets`.
   - `pactData(root)` reads `pact/workflows/*.md`, verifies `compileParts(DEFAULT_PARTS).workflow === partText.workflow`, and verifies `compilePlaybook(pb, DEFAULT_PARTS)` matches `pact/workflows/<id>.md` byte-for-byte for every shipped playbook. Embeds `workflows` (`{ [id]: text }`) inside `PACT.workflows`, and scans `pact/workflows/*.md` alongside `partText.workflow` in `agentRuns()`.
   - Update `rulesText` (`[The page starts from...]` note updated for multi-workflow routing), `--texts` (emit customized playbook texts alongside `blocks/*.md`), and `partsThroughRenderer` (write `config.json.workflows` + `blocks/workflow-*.md` into `render` temp home so `personalPresets` validates custom playbooks end-to-end).
2. **`builder/default-config.mjs` & `builder/default-config/`:**
   - `defaultFiles()` generates `config.json` (`{ schema: 1, edits: ['tiers', 'sensitive', 'cost-limits'], workflows: [{ id: 'software-delivery', file: 'workflow-software-delivery.md' }] }` — **no `values`/`settings`**), `blocks/{tiers,sensitive,cost-limits}.md`, and `blocks/workflow-software-delivery.md` (with `level-3-full.json`'s `18` skill entries). `--check` verifies all emitted files and checks no stray files exist.
   - Update `gate/tests/default-config.test.mjs` and `gate/tests/harness-render.test.mjs` (`CLAUDE.md` renders routing index; `outDir/workflows/software-delivery.md` holds `Stage` table, `STAGE_SKILLS`, and `impeccable` `shape`, `audit`, `critique`, `document`).
3. **`builder/scriptorium.html` (minimal data/save compatibility for `PACT-142`):**
   - Keep `builderWith` omitting `playbooks` whenever only `workflowGraph` (or nothing non-default) changed from `DEFAULT_PARTS` (preserving existing `builder-page.test.mjs:780-794` key-set compatibility for single-workflow saves!), and emit the **complete** `playbooks` array whenever any non-default playbook, count, or playbook metadata changed.
   - Add `playbooks: 'Playbooks'` to `PRESET_PARTS`, add `holds.playbooks` in `openPresets` (no crash!), update `keepFolderKeys` (Scriptorium writes `workflows` cleanly just like `edits`), `partsChanged`, `presetFromText`, `takePreset`, `inEffect`, `reconcileTiers`, bidirectional `workflowGraph` ↔ `playbooks[default].graph` sync, and `configuredRules`.
   - Update `buildFiles(state)` to emit `blocks/workflow-<id>.md` + `config.json.workflows` entries whenever any playbook differs from `PACT.workflows[id]` (or is user-added), and `blocks/workflow.md` + `edits` entry when `compileWorkflow(state.parts)` differs from `PACT.workflow`. Update `builder-page.test.mjs` (`builderWith`, `default-config`, `PACT.workflows`) and `builder-install.test.mjs` accordingly.
4. **Backwards compatibility (`gate/render-core.mjs`, `gate/harness-render.mjs`):**
   - Legacy `config.edits` `{ mark: 'workflow', file: 'workflow.md' }` (`examples/pact-config/config-matt-pocock-skills.json`, `preset-set.test.mjs`) renders identically into `<!-- pact:begin workflow -->`.
   - `gate/harness-render.mjs` keeps checking `tiers` on all installs and checking `Stage` tables whenever present (`if (workflow)`).

### S6. Commands and documentation

1. **`pact/commands/help.md`:**
   - Update `*Workflows:*` and `*Where things live:*`: list active workflows from rules routing index, name `~/.pact/workflows/` (shipped and installed playbooks), `~/.pact/blocks/workflow-<id>.md` (source overrides), `~/.pact/blocks/workflow.md` (routing index or legacy inline override — keeping compatibility with `commands.test.mjs`), `~/.pact/config.json`, `~/.pact/builder.json`, and `/pact:scriptorium`.
   - Keep `"You can ask me in chat to create a new workflow or edit an existing one."`, instructing chat workflow edits to preserve the active baseline (copying `builder/default-config/` first if `~/.pact/config.json` does not exist yet, and syncing `~/.pact/builder.json` if present), write `~/.pact/blocks/workflow-<id>.md` + update `config.json` (`workflows` and optional `blocks/workflow.md`), preserve `adversarial-lens` and `data-lens` offers unless declined at a flagged checkpoint, and apply via install dry run + owner apply.
   - Update step 5 (*Missing skills*) to inspect BOTH any inline `Stage` table in loaded rules AND active playbook files referenced by the routing index (`~/.pact/workflows/*.md`), keeping the explicit guard never to open or read `SKILL.md` contents and marking `Optional skill packs` as optional.
2. **`pact/commands/scriptorium.md`:**
   - Update step 3 (*Carry my edited parts*) to cover carrying `config.json.workflows` (`blocks/workflow-<id>.md`) into `builder.json.playbooks` via `build.mjs --texts`, and state how legacy inline `blocks/workflow.md` overrides relate; preserve step 2 (9-command exclusion) and step 6 (`/pact:help` + chat workflow creation) per `0015 C6`.
3. **Docs (`docs/reference.md`, `docs/install.md`, `docs/threat-model.md`, `CONTEXT.md`):**
   - Document `pact/workflows/`, `~/.pact/workflows/`, `config.json.workflows`, and `playbooks`; add rollback note in `docs/install.md#roll-back-to-an-older-version` (revert `workflows` / `blocks/workflow-*.md` before running an older installer); run `node docs/toc.mjs` on modified >100-line docs.

## Needs a human

1. **Scope decisions resolved in this spec (owner confirmation at review):**
   - `S3.1` requires `pact/workflows/software-delivery.md` whenever `pact/rules.md` is staged (updating `gate/tests/payload.mjs`).
   - `S5.3` `builderWith` omits `playbooks` when unchanged (keeping `workflowGraph`-only diffs identical) and stores the full `playbooks` array when multi-workflow metadata or non-default playbooks change.
   - `S2.2` keeps `pact/rules.md`'s global `How much checking` trigger strictly as `auth, crypto and data migrations`, treating `social-media-post.md`'s `Sensitive route` cells as local pre-publish caution guidance.
2. **Owner-only actions & timing:**
   - **Live install (`node gate/install.mjs` dry-run + `--apply`):** Executed **only by the owner** as a checkpoint **after** `Test` (all 6 CI checks green on final PR head).
   - **Optional third-party skill packs (`coreyhaines31/marketingskills`, `pbakaus/impeccable`, `humanizer`):** Never fetched or pinned by `PACT-142`; owner installs separately after merge if desired.
3. **Wide-blast changes flagged for sign-off:** Updating `pact/rules.md` (`## Workflow`), `builder/default-config/` (`config.json.workflows` + `blocks/workflow-software-delivery.md`), and `cloud-sessions/cloud-setup*.sh` changes every fresh home and cloud install once merged.
4. **Open Security Review Checkpoint (lean lens budget vs threat-model step 5):** `PACT-142` does not match the project's `auth, crypto, data migrations` default sensitive list, and the coordinator's narrowed lean-lens mandate excludes running `adversarial-lens` / `data-lens`. Both `unstated-lens` and `executability-lens` noted that `docs/threat-model.md` step 5 highlights session-loaded text (`.pact/workflows/*.md`) and `Read closely` gate files (`render-core.mjs`, `install-core.mjs`, `seam-a-core.mjs`). All technical controls (`readUnder`, `scanText`, `BLOCK_MAX`, `RESERVED_RE`, `DIGEST`, `config.diff`, `checkRenderOutput`, `WARN: SECURITY DEFAULTS:`) are wired across the new `workflows` path, and running `adversarial-lens` + `data-lens` remains explicitly **open as an owner checkpoint** in PR/Linear hand-offs and our final report before merge.

## Readiness

- **Prerequisites:** `origin/main` at `753ef73a` or newer; Node 24+ (`NODE_OPTIONS` cleared); `athanor` CLI for local full-suite run (or Windows host fallback per `docs/agents/gate-tests.md`).
- **Automated check gates (must all pass before Test sign-off):**
  - `node builder/default-config.mjs --check` exits `0`
  - `node builder/build.mjs --check` exits `0`
  - `node cloud-sessions/gen.mjs --check` exits `0`
  - `node docs/toc.mjs` leaves zero diff (`--check` if supported)
  - Rendered byte-size check: Claude, Codex (`< 16384`), and Antigravity (`< 24000`) rules files all `< 14000` bytes (unconfigured and `default-config`)
  - E2E home install check (`install-smoke` / `default-config` test): zero-config home install writes `~/.claude/CLAUDE.md`, `~/.pact/workflows/software-delivery.md` (with `level-3-full` `18` skills), `~/.pact/workflows/social-media-post.md`, and clean kit files `.pact/builder/pact/workflows/*.md`
  - Updated suites pass (`seam-a`, `install-core`, `render-config`, `harness-render`, `default-config`, `builder-page`, `builder-install`, `builder-kit-install`, `commands`, `cloud-sessions`, `threat-entries`, `preset-set`)
  - `athanor run` (`full` tier) locally exits `0` with `pass`, and all 6 CI checks pass on final PR head.
- **Rollback plan:** Remove `workflows` / `blocks/workflow-*.md` from `~/.pact/config.json` (or restore `~/.pact/` backup) and complete all four checks in `docs/install.md#roll-back-to-an-older-version` before running an older commit's installer.
- **Stop conditions:** Rendered rules approach Codex `16384` half-cap, legacy `examples/pact-config/` rendering breaks, or `render-core.mjs` / `install-core.mjs` loses symlink/invisible-char/`DIGEST`/`WARN: SECURITY DEFAULTS:` coverage on any playbook path.

## Trade-off Points

- **Maintainability & Security vs Simplicity:** Extending `render-core.mjs` + `install-core.mjs` with `config.json.workflows` adds ~60 lines across `render-core.mjs` and `install-core.mjs`, versus putting overrides directly in `~/.pact/workflows/` without `readUnder`/`scanText`/`DIGEST`/`WARN: SECURITY DEFAULTS:` verification. **Side taken:** Channel all playbook overrides through `config.json.workflows` (`blocks/workflow-*.md` -> `render` -> `install`), keeping all `render-core.mjs` security checks and `install.json` integrity intact while leaving unconfigured installs small and self-contained. **Business driver:** Strict install-time security boundaries (`Security` / `Safety`) without exceeding Codex/Antigravity context caps.

## Acceptance Claims

- **C1 (Routing index, rule integrity & byte caps):** `pact/rules.md` holds `**Pick a playbook.**`, updated `**A skill I can't invoke.**` / `**Skill order.**`, and the compact `Workflow | When to use | Playbook` routing index inside `<!-- pact:begin workflow -->`, with `Pick a playbook` documented in `docs/rule-reasons.md`; unconfigured and `default-config` rendered rules across Claude, Codex, and Antigravity all measure `< 14000` bytes (`< 16384` Codex half-cap, `< 24000` Antigravity cap).
- **C2 (Deterministic playbooks & Social Media Post):** `pact/workflows/software-delivery.md` and `pact/workflows/social-media-post.md` match `compilePlaybook(pb, DEFAULT_PARTS)` byte-for-byte; `social-media-post.md` includes `Brief & Angle`, `Draft & Visual`, `Polish & Check`, `Publish`, stage `model`/`skipAt`/`links`, tier `cells`, back-edges, `reader-lens` offer, `skillPacks`, and references to `social-content`, `copywriting`, `seo-audit`, `impeccable`, `humanizer`, and `/pact:banish`.
- **C3 (Seam A, Installer, Wire Contract & Cloud Sync):** `gate/seam-a-core.mjs`, `gate/install-core.mjs`, `gate/install-run.mjs`, `gate/render-core.mjs`, `gate/shared.mjs`, and `cloud-sessions/gen.mjs` classify, kit-copy without override contamination, validate (`readUnder`, `scanText`, `BLOCK_MAX`, `RESERVED_RE`, `DIGEST`, `config.diff`, `checkRenderOutput`, `WORKFLOW` lines, `WARN: SECURITY DEFAULTS:`), install (`expectedCopySet`, `checkNewPaths` `unlisted-live`), and cloud-embed `pact/workflows/*.md` and `config.json.workflows` playbooks; bad-case tests catch nested paths, invalid/reserved names, invisible chars, symlinked/oversized workflow blocks, `WORKFLOW` digest/output mismatches, `securityDefaultsLine` on `workflows`-only configs, copy-set mismatches, and unlisted live overwrites; zero-config home install writes `~/.pact/workflows/software-delivery.md` (`level-3-full`) and `social-media-post.md` on disk cleanly.
- **C4 (Builder Schema, `default-config`, Presets & Backwards Compatibility):** `builder/parts.mjs`, `builder/build.mjs`, `builder/default-config.mjs`, and `builder/scriptorium.html` implement `playbooks`, `compilePlaybook`, `compileWorkflow`, `partsProblems` (including `BLOCK_MAX` and `kind`-aware half-pair warnings), `partsTexts`, `upgradeParts`, `takePreset`/`reconcileTiers`, `holds.playbooks`, `builderWith`, `buildFiles`, `PACT.workflows`, `--texts`, `partsThroughRenderer`, and `builder/default-config/` (`blocks/workflow-software-delivery.md` + `config.json.workflows` with no `values`); legacy `presets`/`workflows` keys remain refused (`#262`), `workflowGraph`-only builder/preset files upgrade cleanly, legacy `blocks/workflow.md` inline rendering (`preset-set.test.mjs`) passes unchanged, and all `--check` scripts exit `0`.
- **C5 (Commands & Docs):** `pact/commands/help.md` (preserving `~/.pact/blocks/workflow.md` alongside `~/.pact/workflows/<id>.md` & `~/.pact/blocks/workflow-<id>.md`, baseline-preserving chat authoring, and step 5 checking both inline tables & active playbooks without reading `SKILL.md`), `pact/commands/scriptorium.md` (step 3 `config.json.workflows` + `--texts`), `docs/reference.md`, `docs/install.md`, `docs/threat-model.md`, and `CONTEXT.md` match multi-workflow behavior while preserving `0015 C6` command guards.
