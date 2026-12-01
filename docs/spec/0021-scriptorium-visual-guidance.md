# Scriptorium visual guidance (Everyday/Advanced layout, orientation, playbook switcher, run preview, and canvas legend)

- **Issue:** PACT-143
- **Tier:** Standard
- **Status:** Implemented (PR #730)

<!-- toc -->

- [Goal & Intent](#goal--intent)
- [Non-goals](#non-goals)
- [Target environment](#target-environment)
- [Design](#design)
  - [S1. Everyday vs Advanced grouping, header navigation, panel tabs, and tour](#s1-everyday-vs-advanced-grouping-header-navigation-panel-tabs-and-tour)
  - [S2. Dismissible orientation strip and chat callout](#s2-dismissible-orientation-strip-and-chat-callout)
  - [S3. Plain-English run preview (`runPreview` and Preview tab)](#s3-plain-english-run-preview-runpreview-and-preview-tab)
  - [S4. Playbook switcher, missing-skill badges, canvas hierarchy, and legend](#s4-playbook-switcher-missing-skill-badges-canvas-hierarchy-and-legend)
- [Needs a human](#needs-a-human)
- [Readiness](#readiness)
- [Trade-off Points](#trade-off-points)
- [Acceptance Claims](#acceptance-claims)

<!-- /toc -->

## Goal & Intent

Restructure Scriptorium (`builder/scriptorium.html`) so users immediately see what matters day-to-day, know they can ask chat to build or edit workflows (or run `/pact:help`), preview what any playbook and tier will actually do in plain English, and distinguish installed vs locally missing skills, lens offers, stages, and back-edges on the workflow canvas — while staying single-source with the installer and renderer (`ADR 0174`):

1. Separate **Everyday** controls (`Playbooks`, `Skills`, `Commands`, `Presets`) from **Advanced** controls (`Moves`, `Qualities`, `Cost Limits`, `Agent Files`, `Harnesses`, `Tools`, alongside `Settings` and read-only `The pact`).
2. Add a dismissible 3-step **orientation strip + chat callout** (*Pick a workflow (or ask in chat to add one) -> Check skills & lenses -> Save & dry-run*) with a `Show guide` restore chip, explicitly surfacing chat workflow authoring and `/pact:help`.
3. Add a **plain-English run preview** (`runPreview`) letting users select any playbook (`state.parts.playbooks`) and tier (plus `Sensitive route`) to inspect a linear step-by-step trace of stages, tier/route models, skipped stages, active and conditional skills/commands, lens offers, and conditional ways out.
4. Add a **playbook switcher** on the canvas (`software-delivery`, `social-media-post`, or configured/preset playbooks), local **installed / amber missing skill badges**, and a crisp **canvas visual hierarchy & legend** using only Aviation Deck CSS tokens (`--av-ink`, `--av-normal`, `--av-caution`, `--av-failure`) while preserving all `#427` CSS/CSP/zero-`localStorage` invariants in `gate/tests/builder-page.test.mjs`.

## Non-goals

- Modifying `gate/` installer validation, `config.json` schema, `builder/parts.mjs` playbook schema, `builder/build.mjs`, or `cloud-sessions/` (`PACT-142` already ships those).
- Fetching third-party skill repositories or scanning live `~/.claude/skills` at browser open time (`connect-src 'none'` forbids runtime fetches/FS reads; local skill inventory comes from `PACT.yours.skills`, `PACT.yours.commands`, and configured pact commands embedded when `/pact:scriptorium` runs `builder/build.mjs --builder <file>`).
- Replacing the canvas editor with a modal wizard, writing `localStorage` inside `pageScript` (`#427 claim 5`), or breaking existing `bootPage()` DOM contracts.

## Target environment

- **Browsers (deployed result):** Desktop and mobile Chromium, Firefox, and Safari opening `builder/scriptorium.html` or `~/.pact/scriptorium.html` locally (`file://`), differing from dev/test by enforcing the live `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'; connect-src 'none'; img-src 'none'; script-src 'sha256-...'; style-src 'sha256-...'`) with real Canvas 2D geometry (`devicePixelRatio`) and optional `window.showDirectoryPicker`.
- **Clean build & lint:** With `NODE_OPTIONS` cleared (`$env:NODE_OPTIONS = $null` in PowerShell / `env -u NODE_OPTIONS` in POSIX), `node builder/build.mjs` embeds `parts.mjs`, `render-core.mjs`, and recomputed CSP SHA-256 hashes with LF-only output; `--check` exits `0` on `builder/build.mjs --check`, `builder/default-config.mjs --check`, `cloud-sessions/gen.mjs --check`, and `docs/toc.mjs --check`.
- **End-to-end verification step:** `athanor run` (`full` tier) executing `pageProblems()`, `#427`, and `bootPage()` DOM simulations in `gate/tests/builder-page.test.mjs`, plus `gate`, `gate-macos`, and `gate-windows` CI checks on the stacked PR head.

## Design

### S1. Everyday vs Advanced grouping, header navigation, panel tabs, and tour

1. **Header `#actions` layout (`renderActions()`):**
   - Partition top-bar controls cleanly into two explicit `role="group"` clusters while keeping utility controls (`Take the tour`, `#reset`, `#scheme-toggle`, `Export`) at the right edge:
     - **Everyday (`aria-label="Everyday"`):**
       - `Playbooks`: activates `#wf-tab-inspect` via `editor.setTab('inspect')`.
       - `Skills` (when `inventoryKnown(PACT)` is `true` and distinct enabled missing skill/command count in the active playbook `N > 0`, displays `Skills (${N} missing)`; otherwise `Skills` so un-scanned pages never show false-alarm missing counts): activates `#wf-tab-skills` via `editor.setTab('skills')`.
       - `Commands`: calls `openSettings('commands')`.
       - `Presets`: calls `openPresets()`.
     - **Advanced toggle + collapsible cluster (`ui.advancedOpen = false` initially):**
       - `Advanced` toggle button (`aria-expanded="false"`, `aria-controls="actions-adv"`) toggles `advancedOpen` and updates `#actions-adv.hidden` + `aria-expanded`.
       - Collapsible `<div class="nav-group nav-group--adv" id="actions-adv" role="group" aria-label="Advanced">` (`.hidden = !advancedOpen`):
         - Preserves `Settings` (`() => openSettings()`), `Agents` (`() => openAgents()`), `Harnesses` (`openHarnesses()`), `The pact` (`openPactText()`) first inside `#actions-adv` so `P.button(P.ids.actions, 'Agents')` and sibling `bootPage()` lookups hit the exact expected dialog buttons regardless of `advancedOpen`, followed by direct deep-jump chips: `Moves` (`openSettings('moves')`), `Tools` (`openSettings('tools')`), `Qualities` (`openAgents('qualities')`), `Cost Limits` (`openAgents('cost-limits')`), and `Agent Files` (`openAgents()`).
   - **Deep-linking & live refresh:**
     - `openSettings(section = null)` calls `openSections.clear()`, adds `section` when provided (`if (typeof section === 'string' && section) openSections.add(section)`), then calls `renderSettings(); showDialog('settings');`.
     - `openAgents(section = null)` optionally adds `section` to `agentsOpen` (`if (typeof section === 'string' && section) agentsOpen.add(section)`), then calls `renderAgents(); showDialog('agents');`.
     - Expose in-place `updateActionBadges()` (updating only the `Skills` button label text rather than running `actions.replaceChildren()`) triggered from `commandsSection()`, `switchPlaybook()`, and `partsEdited()`, so toggling `/pact:*` commands updates header badges/canvas/`#wf-tab-skills` immediately without detaching `#reset` or `Export` (`showDialog('export')` keeps `document.activeElement` intact for close focus restoration).
     - Keeps `#settings`'s `h3` headings (`['Usage limits', 'Agent identity']`) and checkbox rows intact (`gate/tests/builder-page.test.mjs` line `1677`).
     - Keep `#427 claim 5` CSS class rules clean: never use class name `wf-tabs` or `wf-chip` on new tabs/badges/groups (`av-tabs`, `av-state`, `wf-badge`, `nav-group` only).

2. **Right-hand `#wf-panel` tabs (`Inspect`, `Preview`, `Skills`):**
   - `workflowEditor()` exposes `{ show, settings, partsEdited, collapse, reset, setTab, refreshBadges }`. `panel` mounts one persistent `.av-tabs[role="tablist"]` (`#wf-tab-inspect`, `#wf-tab-preview`, `#wf-tab-skills`) and three persistent `[role="tabpanel"]` containers (`wf-tabpanel-inspect`, `wf-tabpanel-preview`, `wf-tabpanel-skills`), while `renderPanel()` updates only tab attributes (`aria-selected`, `tabIndex`), panel `.hidden = (ui.tab !== id)`, and panel body children (`replaceChildren(...)`) — never replacing the tab buttons themselves, preserving keyboard `ArrowLeft`/`ArrowRight` focus and `aviation.behaviours` click bubbling.
   - `setTab(tab)` updates `ui.tab`, syncs tab attributes + `.hidden`, and refreshes that tab's body; a delegated `av-tab` listener keeps `ui.tab` synchronized when `aviation.behaviours` switches tabs natively.
   - `select(sel)` switches `ui.tab = 'inspect'` whenever a canvas node/edge or table row is clicked; non-selection edits (`edited(false)`) preserve the current `ui.tab` and keep `paneInspect` untouched while refreshing `panePreview` and `paneSkills` so live canvas toggles update `Preview` and `Skills` immediately.
   - **`Skills` tab (`#wf-tab-skills`):**
     - When `inventoryKnown(PACT)` is `false` (`PACT.machine === null && !PACT.yours.skills.length && !PACT.yours.commands.length`), displays a clear banner noting local skill scan is not loaded (`Unscanned`) and explaining that `/pact:scriptorium` (`builder/build.mjs --builder <file>`) collects local skills into `yours`.
     - Lists skills/commands for the **active playbook first** (distinct entries grouped cleanly, with any remaining playbooks listed under labeled groups below), showing green `.av-state--normal` (`Installed`), amber `.av-state--caution` (`Missing`), or neutral `Unscanned` (`skillStatus(...) === 'unscanned'`, no amber false alarm), referencing stages, a `Select` jump button (switches `ui.playbookId` if in another playbook and selects the node), optional `pb.skillPacks` (`Optional skill packs`) when defined, and a one-line remediation note (`Install locally or via skill pack and rebuild with /pact:scriptorium, or switch the skill off`). Never uses `aria-label="skill on or off"` inside `#wf-tab-skills` so existing `builder-page.test.mjs:1292` assertions keep selecting canvas/inspector switches cleanly.

3. **Guided tour (`TOUR_TEXT`):**
   - Update `TOUR_TEXT.zoom`, `TOUR_TEXT.canvas`, `TOUR_TEXT.sim`, and `TOUR_TEXT.panel` in `builder/scriptorium.html` so they describe the active playbook's stages generically (not hardcoded Software Delivery stage names), name the playbook switcher and `Preview` / `Skills` tabs, and direct users to `Advanced -> Settings` / `Agents` for tiers, sensitive work, and the lens roster.

### S2. Dismissible orientation strip and chat callout

1. **Placement & markup (`<section class="wf-orient" id="orient" aria-label="Orientation guide">`):**
   - Static `<section class="wf-orient" id="orient" aria-label="Orientation guide"></section>` sits in `.page` directly between `<header class="brand-head">` and `<section class="wf" id="wf">`, populated in JS by `renderOrient()` from `boot()` so `bootPage()`'s stub DOM populates it too.
   - Styled on `--av-surface` with hairline bottom rule (`var(--av-rule-hair) solid var(--av-ink-30)`), using only Aviation spacing/type tokens (zero eyebrow/kicker labels, zero rounded one-sided accent bars, zero inline `style=`/`on*=` attributes).
   - Displays three numbered steps:
     1. **Pick a workflow (or ask in chat to add one)** — Choose a playbook in the canvas bar (`Software Delivery`, `Social Media Post`, or your own) and inspect or edit its stages, skills, and offers.
     2. **Check skills & lenses** — Spot amber `Missing` skill badges and run the step-by-step `Preview` at any tier before editing.
     3. **Save & dry-run** — Click `Export` to save into `~/.pact/`, then run the install script's dry run before applying.
   - Displays an explicit inline **chat callout**:
     - *"Need a new workflow or want to edit one? Ask in chat to create or edit `~/.pact/workflows/<id>.md` (`~/.pact/blocks/workflow-<id>.md`), or run `/pact:help` for active commands and file paths."*
2. **Dismiss & restore without violating `#427 claim 5`:**
   - Keeps dismissal strictly session-scoped in memory (`let orientDismissed = false` in `boot()`) — **never** calling `localStorage` inside `pageScript` and **never** introducing any `scriptorium-` string (`gate/tests/builder-page.test.mjs:391,395` stays 100% green untouched!).
   - Clicking `Dismiss` (`aria-label="Dismiss orientation guide"`) sets `orientDismissed = true`, hides `#orient`, reveals `Show guide` (`#wf-show-guide` inside `#wf-bar`, preserved via `refreshOrientUi()` at the end of every `renderSim()` rebuild so switching tiers or sensitive route never removes it), and transfers focus to `Show guide` (when `focus` exists). Clicking `Show guide` sets `orientDismissed = false`, shows `#orient`, and returns focus to `Dismiss`.
3. **Viewport responsiveness:**
   - Add `@media (max-width: 1000px), (max-height: 720px)` override relaxing `.page { height: auto; min-height: calc(100vh - 2 * var(--av-s1)); overflow: visible; }` so `#orient` never clips `#wf` on shorter laptop screens or narrow mobile viewports.

### S3. Plain-English run preview (`runPreview` and Preview tab)

1. **Top-level pure helpers (`whenText(parts, o)`, `runPreview(state, playbookId, tierId, route = false)`):**
   - Extract `whenText(parts, o)` (distinct from `parts.mjs`'s `whenWords(p, o)` already embedded at top-level script scope!) beside `WF_WHEN_LABELS`, shared between `workflowEditor` and `runPreview`.
   - `runPreview(state, playbookId, tierId, route = false)`:
     - Resolves `pb` from `state.parts.playbooks` (defaulting to the `default: true` playbook, then `[0]`), `graph = pb.default ? state.parts.workflowGraph : pb.graph`.
     - Resolves `tierIndex` and `tier` from `state.parts.tiers` (`tiers[Math.min(1, tiers.length - 1)]` fallback), `effTierId = route ? state.parts.sensitive.tier : tier.id`, and `effTierIndex = route ? null : tierIndex`, `effTierObj = state.parts.tiers.find(t => t.id === effTierId) || tier`.
     - Evaluates each stage `st` in `stagesInOrder(graph)`:
       - `skipped = st.skipAt.includes(effTierId)`
       - `modelText = skipped ? 'skipped' : stageCell(state.parts, st, effTierIndex)` (using `builder/parts.mjs` `stageCell()`, capturing per-tier `st.cells` and `st.sensitiveText` overrides!)
       - Classifies enabled (`on !== false`) skills (`graph.skills`) and lens offers (`graph.offers`) on `st.id`:
         - If `skipped`: `'inactive'`
         - Else if `when === 'every-build'`, or `when === 'tiers'` with `tiers.includes(effTierId)`, or `when === 'sensitive'` with `route === true`: `'active'`
         - Else if `when === 'words'` or (`when === 'sensitive-declined'` and `route === false`): `'conditional'` (vital because `Social Media Post` uses `when: 'words'` on all 7 skills and `reader-lens`, and `level-3-full` uses `when: 'words'` on 11 of 18 skills, while `sensitive-declined` only fires when sensitive route is declined!)
         - Else: `'inactive'`
       - Attaches `status: skillStatus(k.skill, state, PACT)` (`'installed'`, `'missing'`, or `'unscanned'`) on every skill entry.
       - Collects enabled conditional back-edges (`skipped ? [] : graph.links.filter(l => l.from === st.id && l.when && l.on !== false)`) formatted via `linkText(graph, l, order)`.
     - Returns `{ playbook: { id: pb.id, name: pb.name, kind: pb.kind, when: pb.when, source: '~/.pact/workflows/' + pb.id + '.md' }, tier: { id: tier.id, name: tier.name }, route: Boolean(route), effTierId, effTierName: effTierObj.name, steps }` (exposed on `pageLogic()` alongside `skillStatus`).
2. **UI in `#wf-panel` (`Preview` tab) and `#wf-bar` sync:**
   - `ui.preview` initializes to `{ playbookId: ui.playbookId, tier: ui.work.tier, route: ui.work.route }`. Switching `#wf-bar`'s active playbook, tier, or sensitive route updates `ui.preview` to match; changing `#wf-tab-preview`'s own `<select aria-label="Preview playbook">`, `<select aria-label="Preview tier">`, or `<button role="switch" aria-label="Preview sensitive route">` updates `ui.preview` independently without mutating the canvas selection.
   - `Preview` chip in `#wf-bar` opens `#wf-tab-preview` via `setTab('preview')`.
   - `#wf-tab-preview` renders the playbook summary line (`source`, `kind`, shared rules reminder: `Pick a playbook., Moves, Qualities, Cost limits, Guards`), and an ordered `<ol class="wf-trace">` displaying each stage's `modelText`, active items, `Conditional (when <text>)` items with `Installed`/`Missing`/neutral `Unscanned` badges, and conditional back-edges (`Otherwise, when <when>: back to <Target>`). Inactive tier-only items are omitted or summarized in one muted line.

### S4. Playbook switcher, missing-skill badges, canvas hierarchy, and legend

1. **Multi-workflow switcher (`workflowEditor` + `#wf-bar` + `#wf-table` + `renderSummary`):**
   - `ui.playbookId` initializes to `(state.parts.playbooks.find(pb => pb.default) || state.parts.playbooks[0]).id`.
   - `activePlaybook()` resolves `state.parts.playbooks.find(pb => pb.id === ui.playbookId) || defaultPlaybook()`; `G()` returns `activePlaybook().default ? state.parts.workflowGraph : activePlaybook().graph`. `edited()` calls `syncPlaybooks(state.parts)` so default stays synced with `workflowGraph`.
   - `switchPlaybook(id)` cancels any active `run()` animation (`let runToken = 0` declared in `workflowEditor`, checking `tok !== runToken` after awaits inside `run()`; `++runToken; running = false; ui.pulses = [];`), sets `ui.playbookId = id`, syncs `ui.preview.playbookId = id`, clears `ui.sel` and `ui.loose`, arranges only if `!Object.keys(G().layout || {}).length` (then updates `history.now = snapshot()` without pushing to `history.past` so Undo stays disabled on untouched view), and re-renders nodes/table/panel/actions + fits canvas cleanly.
   - **Fix `playbooksExtra(parts)` false-dirty bug (`builder/scriptorium.html:7757-7764`):** Compare non-default playbooks with `graph.layout` stripped (`{ ...pb, graph: pb.default ? undefined : { ...pb.graph, layout: undefined } }`), matching `samePlaybooks()` (`10677`), so viewing/auto-arranging `social-media-post` never triggers `playbooksExtra()` or writes `builder.json` until the user makes a real edit!
   - Preserve `ui.playbookId` safely in `travel()` (falling back to default if undone state lacks it), reset both `ui.playbookId` and `ui.preview = { playbookId: ui.playbookId, tier: ui.work.tier, route: ui.work.route }` in `editor.reset()`, update `#wf-table` heading to `Workflow · ${pb.name} — ${pb.when}`, and update `renderSummary()` in Export to reflect edited non-default playbooks (`Parts & playbooks` / note count) alongside `partsChanged(state)`.
2. **Local skill status helper (`skillStatus(name, state, pact = PACT)`):**
   - Uses `pact` argument (default `PACT`):
     - If `name.startsWith('/pact:')`: extracts `cmd = name.slice('/pact:'.length)`; returns `'installed'` when `cmd === 'scriptorium' || effectiveCommands(state).includes(cmd)`, else `'missing'`.
     - If `!inventoryKnown(pact)`: returns `'unscanned'` (consistent across header badge, canvas cards, `#wf-tab-skills`, and `#wf-tab-preview` so un-scanned pages never emit false-alarm amber `Missing` marks).
     - If `name.startsWith('/')`: strips leading `'/'` (`stem = name.slice(1)`); returns `'installed'` when `(pact.yours?.commands || []).some(c => c.name === stem)`, else `'missing'`.
     - Otherwise (skill): extracts optional suffix `const stem = name.includes(':') ? name.split(':').pop() : ''`; returns `'installed'` when `(pact.yours?.skills || []).some(s => s.name === name || (stem && s.name === stem))`, else `'missing'`.
   - Helper `inventoryKnown(pact = PACT)` returns `Boolean(pact.machine !== null || pact.yours?.skills?.length || pact.yours?.commands?.length)`.
3. **Canvas visual hierarchy & legend:**
   - **Stage nodes (`.wf-stage`):** Heavy solid `--av-rule-bold` (`2px`) ink frame, `STAGE` tag, bold title, solid `--av-ink` forward `next` arrows.
   - **Skill nodes (`.wf-skill`):** Dotted `2px` border; renders status pill `<span class="wf-badge wf-badge--normal">Installed</span>`, `<span class="wf-badge wf-badge--caution">Missing</span>`, or `<span class="wf-badge">Unscanned</span>` (`'unscanned'`) cleanly inside the card without touching `.wf-chip` (`#427 claim 5`), and appends class `.wf-skill--missing` ONLY when `skillStatus === 'missing'`.
   - **CSS rule precedence (`builder/scriptorium.html:1278-1286`):** `.wf-skill` (`border-style: dotted; border-width: var(--av-rule-bold)`) -> `.wf-skill.wf-skill--missing` (`border-color: var(--av-caution)`) -> `.wf-skill.wf-pass` (`border-color: var(--av-normal); border-style: solid`) -> `.wf-skill.wf-bad, .wf-skill.wf-bad.wf-pass` (`border-color: var(--av-failure)`), keeping the inner `.wf-badge--caution` visible even when simulation highlights active skills green.
   - **Lens offer nodes (`.wf-cond` + `.wf-agent`):** Dashed condition box (`?`) wired to `1px` `--av-ink` lens chips (`--av-normal` when passing).
   - **Back-edges (`e.kind === 'loop'`):** Dashed amber (`--av-caution`) arched connectors labeled `when <cond>`.
   - **Canvas legend (`.wf-legend` at `bottom-left` inside `.wf-canvas`):** Anchored cleanly at `left: var(--av-s2); bottom: var(--av-s2)` (`pointer-events: none`) with `.wf-toast` raised clear of it (`bottom: var(--av-s5)` when visible or centered above legend) and clearing top-right `.wf-zoom`; displays compact swatches for `Stage`, `Skill` + amber `Missing`, `Lens offer`, and dashed amber `Back-edge` (NEVER using `.wf-node` class so `everyCard` node queries remain pure).

## Needs a human

1. **Browser visual inspection of `builder/scriptorium.html`** (light & dark scheme, narrow/short viewports, `#orient`, `#wf-tab-preview`, `.wf-legend` clearance from `.wf-toast`/`.wf-zoom`) — **before `Deploy` / PR merge** (`bootPage()` verifies DOM contracts and `pageProblems()` verifies CSP/rules, not human aesthetic inspection).
2. **Decision on open security checkpoint** (per coordinator's standing-goal lean-lens budget, `adversarial-lens` and `data-lens` are skipped during Design and Test rounds; note `scriptorium.html` keeps strict `connect-src 'none'`, zero `innerHTML`, zero `localStorage` in `pageScript`, and single-source installer parity) — **before `Deploy` / PR merge**.

## Readiness

- **Outcome:** `builder/scriptorium.html` implements all 4 `PACT-143` features (`Everyday`/`Advanced` grouping, dismissible `#orient` + chat callout, plain-English `Preview` + `runPreview()`, playbook switcher + skill badges + canvas legend), refreshed cleanly with `node builder/build.mjs` and verified in `gate/tests/builder-page.test.mjs`.
- **Scope & prerequisites:** Stacked directly off `pact-142-multi-workflow-playbook` (`2e3c8074c539258195501a316f6c6bd34e294bc9`). Files touched: `builder/scriptorium.html`, `gate/tests/builder-page.test.mjs` (TDD tests for `C1`–`C4` and `pageLogic()` exports for `runPreview`, `skillStatus`, `inventoryKnown` — keeping `#427 claim 5` and all existing stub tests intact without loosening any assertion), `docs/spec/0021-scriptorium-visual-guidance.md`, `docs/spec/README.md`, and `docs/log/2026-12-01-scriptorium-visual-guidance.md`. Zero edits to `gate/*.mjs`, `pact/`, or `cloud-sessions/`.
- **Done criteria:** TDD assertions for `C1`–`C4` in `gate/tests/builder-page.test.mjs`, `pageProblems(PAGE)` empty, `--check` scripts exit `0`, local `athanor run` (`full`) `0` failures, QA Test Round 1 pass, and all 6 GitHub CI checks green on final stacked PR head.
- **Rollback:** Revert the stacked `PACT-143` commit(s) and run `node builder/build.mjs` + `node docs/toc.mjs`; zero `~/.pact/` / `~/.claude/` state or installer schema is touched.
- **Stop conditions:** Stop and escalate if `pageProblems(PAGE)` or `#427` or existing `bootPage()` tests fail on a structural conflict, if `node builder/build.mjs --check` drifts, if more than 2 Design/Test rounds fail to converge, or if `gate`/`gate-macos`/`gate-windows` CI blocks on an environmental failure.

## Trade-off Points

- **Business driver:** Reversible UI guidance on top of an already-pinned builder/renderer contract (`Maintainability` & `Compatibility` favor preserving `gate/` parity, `#427` invariants, and existing dialog paths so visual restructurings are cheap to reverse).
- **Maintainability & Compatibility vs Interaction capability:** Deep-opening existing `#settings` and `#agents` accordions from header `Commands`, `Moves`, `Tools`, `Qualities`, and `Cost Limits` chips while keeping `Settings` and `Agents` in `#actions-adv` delivers one-click discoverability (`Interaction capability`) without duplicating form state or breaking existing `bootPage()` assertions (`Compatibility`).
- **Compatibility vs Cross-session persistence (`#orient` dismissal):** Keeping `#orient` dismissal session-scoped in memory instead of adding `localStorage` to `pageScript` preserves `#427 claim 5` (`Compatibility` / `Maintainability` over cross-reload persistence, reversible in a single PR later if `#427` is deliberately revised).

## Acceptance Claims

- **C1 (Everyday vs Advanced grouping, deep navigation, Skills tab & Tour):** Header `#actions` groups Everyday (`Playbooks`, `Skills`, `Commands`, `Presets`) separately from collapsible `Advanced` (`Settings`, `Agents`, `Harnesses`, `The pact`, `Moves`, `Tools`, `Qualities`, `Cost Limits`, `Agent Files`); deep-jump buttons open their target dialog/accordion (`Commands`, `Moves`, `Tools`, `Qualities`, `Cost Limits`); header `Skills` switches to `#wf-tab-skills` showing active-playbook missing count only when `inventoryKnown(PACT)` is `true`; `TOUR_TEXT` reflects multi-playbook stages and `Advanced` locations; all existing `bootPage()` `Settings` `h3` (`1677`) and dialog tests pass without loosening.
- **C2 (Dismissible orientation strip & chat callout):** `#orient` renders via `renderOrient()` directly under `<header class="brand-head">` with the 3-step guide (*Pick a workflow (or ask in chat to add one) -> Check skills & lenses -> Save & dry-run*), explicit chat callout naming `~/.pact/workflows/<id>.md` and `/pact:help`, session-scoped `Dismiss` -> `Show guide` toggle with focus handoff, short/narrow `.page` overflow handling, and zero `localStorage` / `scriptorium-` additions in `pageScript` (`#427 claim 5` intact).
- **C3 (Plain-English run preview):** `runPreview(state, playbookId, tierId, route)` resolves `stageCell()` overrides (`st.cells`, `st.sensitiveText`), suppresses skipped-stage items and hides `sensitive-declined` when `route === true`, classifies active vs conditional (`when: 'words'` / `'sensitive-declined'`) vs inactive items, and `#wf-tab-preview` renders the linear step-by-step trace for any selected playbook + tier + sensitive route (verified on both `software-delivery` and `social-media-post` where `when: 'words'` items appear cleanly).
- **C4 (Playbook switcher, missing-skill badges, visual hierarchy & legend):** `#wf-bar` includes `<select aria-label="Active playbook">` switching between `software-delivery`, `social-media-post`, and custom playbooks without triggering `playbooksExtra()` false-dirty detection on layout-only views; `skillStatus()` normalizes `/pact:*`, `/command`, and `plugin:skill` names against `PACT.yours` and active commands (returning `'unscanned'` on un-scanned pages without false amber warnings); `.wf-skill` cards display green `Installed` / amber `Missing` / neutral `Unscanned` `.wf-badge` pills with `.wf-skill--missing` -> `.wf-pass` -> `.wf-bad` precedence; `.wf-canvas` renders `.wf-legend` at `bottom-left` clearing `.wf-zoom` and `.wf-toast`; `pageProblems(PAGE)` returns `[]`, `#427` passes, all `--check` commands exit `0`, and `athanor run` (`full`) + 6 CI jobs pass.
