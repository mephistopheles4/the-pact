# Scriptorium visual guidance (Everyday/Advanced layout, orientation, playbook switcher, run preview, and canvas legend)

- **Issue:** PACT-143
- **Tier:** Standard
- **Status:** Implemented (PR #730)

<!-- toc -->

- [Goal & Intent](#goal--intent)
- [Non-goals](#non-goals)
- [Target environment](#target-environment)
- [Design](#design)
  - [S1. Everyday vs Advanced grouping, header navigation, Inspect-only panel, `#skills` dialog, and tour](#s1-everyday-vs-advanced-grouping-header-navigation-inspect-only-panel-skills-dialog-and-tour)
  - [S2. Compact dismissible orientation strip and chat callout](#s2-compact-dismissible-orientation-strip-and-chat-callout)
  - [S3. Plain-English run trace (`runPreview`, `skillRunKind`, and inline `Table | Step-by-step` toggle)](#s3-plain-english-run-trace-runpreview-skillrunkind-and-inline-table--step-by-step-toggle)
  - [S4. Playbook switcher, status dots, card order, canvas hierarchy, and non-occluding legend](#s4-playbook-switcher-status-dots-card-order-canvas-hierarchy-and-non-occluding-legend)
- [Needs a human](#needs-a-human)
- [Readiness](#readiness)
- [Trade-off Points](#trade-off-points)
- [Acceptance Claims](#acceptance-claims)

<!-- /toc -->

## Goal & Intent

Restructure Scriptorium (`builder/scriptorium.html`) so users immediately see what matters day-to-day, know they can ask chat to build or edit workflows (or run `/pact:help`), read any playbook and tier in plain English right inside the workflow pane without a duplicate `Preview` button or modal, and distinguish installed vs locally missing skills, per-stage run order, lens offers, stages, and back-edges on the workflow canvas — while staying single-source with the installer and renderer (`ADR 0174`):

1. Separate **Everyday** header actions (`Skills`, `Commands`, `Presets` — every button opens a dialog consistently) from **Advanced** dialogs (`Settings`, `Agents`, `Harnesses`, `The pact`), while keeping `#wf-panel` strictly a single-purpose **Inspect** panel (showing node configuration, per-stage skill order from `PACT-99`, and full local skill status details) and keeping Playbook switching directly on `#wf-bar`.
2. Add a compact dismissible 3-step **orientation strip + chat callout** (*Pick a workflow -> Check Skills & trace -> Export & dry-run*) with a `Show guide` restore chip, explicitly surfacing chat workflow authoring (`~/.pact/workflows/<id>.md`) and `/pact:help`.
3. Add a **plain-English `Step-by-step` trace** (`runPreview`) inside `#wf-table` alongside the `Table` view via an inline `Table | Step-by-step` switcher driven by `#wf-bar`'s active Playbook, Tier, and Sensitive route — eliminating the redundant `Preview` button and `<dialog id="preview">`.
4. Add a **playbook switcher** on `#wf-bar` (`software-delivery`, `social-media-post`, or configured/preset playbooks), crisp **`.wf-dot` local status icons** next to canvas skill names (Installed / Missing / Unscanned, with full details in `Inspect`), `PACT-99` per-stage **order numbers** (`1 · skill · …`) + **sequential offered/used pulse highlighting** (`skillRunKind` & `.wf-fired-offer`) during `▶ Run it through`, direct vertical `check`/`use` bezier routing, formatted `<code>` cells (zero raw backticks) and WCAG AA contrast in `#wf-table`, and a non-occluding `.wf-legend` bar under `.wf-canvas` — while preserving all `#427` CSS/CSP/zero-`localStorage` invariants in `gate/tests/builder-page.test.mjs` and keeping Aviation Deck base tokens (`--av-*`) untouched (tracked separately in Linear `MEPH-30`).

## Non-goals

- Modifying `gate/` installer validation, `config.json` schema, `builder/parts.mjs` playbook schema, `builder/build.mjs`, or `cloud-sessions/` (`PACT-142` already ships those).
- Redesigning the sibling Aviation design system's `--av-*` token palette (`MEPH-30` tracks that follow-up).
- Fetching third-party skill repositories or scanning live `~/.claude/skills` at browser open time (`connect-src 'none'` forbids runtime fetches/FS reads; local skill inventory comes from `PACT.yours.skills`, `PACT.yours.commands`, and configured pact commands embedded when `/pact:scriptorium` runs `builder/build.mjs --builder <file>`).
- Replacing the canvas editor with a modal wizard, writing `localStorage` inside `pageScript` (`#427 claim 5`), or breaking existing `bootPage()` DOM contracts.

## Target environment

- **Browsers (deployed result):** Desktop and mobile Chromium, Firefox, and Safari opening `builder/scriptorium.html` or `~/.pact/scriptorium.html` locally (`file://`), differing from dev/test by enforcing the live `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'; connect-src 'none'; img-src 'none'; script-src 'sha256-...'; style-src 'sha256-...'`) with real Canvas 2D geometry (`devicePixelRatio`) and optional `window.showDirectoryPicker`.
- **Clean build & lint:** With `NODE_OPTIONS` cleared (`$env:NODE_OPTIONS = $null` in PowerShell / `env -u NODE_OPTIONS` in POSIX), `node builder/build.mjs` embeds `parts.mjs`, `render-core.mjs`, and recomputed CSP SHA-256 hashes with LF-only output; `--check` exits `0` on `builder/build.mjs --check`, `builder/default-config.mjs --check`, `cloud-sessions/gen.mjs --check`, and `docs/toc.mjs --check`.
- **End-to-end verification step:** `athanor run` (`full` tier) executing `pageProblems()`, `#427`, and `bootPage()` DOM simulations in `gate/tests/builder-page.test.mjs`, live rendered inspection / screenshots via `impeccable`, plus `gate`, `gate-macos`, and `gate-windows` CI checks on the stacked PR head.

## Design

### S1. Everyday vs Advanced grouping, header navigation, Inspect-only panel, `#skills` dialog, and tour

1. **Header `#actions` layout (`renderActions()`):**
   - Partition top-bar controls cleanly into **Everyday (`aria-label="Everyday"`)**, a collapsed **Advanced** toggle (`aria-expanded="false"`, `aria-controls="actions-adv"`), and right-edge utilities (`Take the tour`, `#reset`, `#scheme-toggle`, `Export` as the single primary action fill):
     - **Everyday:**
       - `Skills` (when `inventoryKnown(PACT)` is `true` and distinct enabled missing skill/command count in the active playbook `N > 0`, displays `Skills (${N} missing)`; otherwise `Skills` so un-scanned pages never show false-alarm missing counts): opens `<dialog id="skills">`.
       - `Commands`: calls `openSettings('commands')`.
       - `Presets`: calls `openPresets()`.
     - **Advanced toggle + collapsible cluster (`advancedOpen = false` initially):**
       - `#actions-adv` holds only `Settings`, `Agents`, `Harnesses`, `The pact` (preserving all pre-existing `bootPage()` button lookups with zero redundant deep-link duplicates).
   - **Live badge & dialog refresh:** `updateActionBadges()` updates `Skills` label text in place without detaching header buttons (preserving `document.activeElement` when opening/closing `#export`), and `#skills` plus `#wf-table` (`Step-by-step`) refresh live whenever canvas state, `#wf-bar`, or `Pact commands` change.
   - Keeps `#settings`'s `h3` headings (`['Usage limits', 'Agent identity']`) and `#427 claim 5` CSS class rules (`av-tabs`, `av-state`, `wf-view-tabs`, `nav-group` only — never `wf-tabs` or `wf-chip`) intact.

2. **Single-purpose `#wf-panel` (`Inspect` only) & `<dialog id="skills">`:**
   - `#wf-panel` keeps a single `Inspect` tab (`#wf-tab-inspect` / `#wf-tabpanel-inspect`) strictly for inspecting/editing selected canvas stages, conditions, skills (`Local status` + optional packs + remediation + `PACT-99` per-stage order controls), lenses, and links — eliminating tab-switching confusion and unexpected focus jumps.
   - **`<dialog class="av-dialog settings" id="skills">`:**
     - When `inventoryKnown(PACT)` is `false`, renders calm `av-annot` info explaining that local skills are unscanned until `/pact:scriptorium` builds with `--builder <file>` (avoiding alarmist amber caution callouts on untouched default pages).
     - Displays the **active playbook** expanded first (`Installed` `.av-state--normal`, `Missing` `.av-state--caution`, or `Unscanned`), optional `pb.skillPacks`, and a `Select` button that closes `#skills`, switches playbook if needed, and focuses/inspects the node on `#wf-canvas`. Any secondary playbooks sit cleanly in collapsible `<details class="av-disclosure av-disclosure--quiet">` accordions.

3. **Guided tour (`TOUR_TEXT`):**
   - Updated so `TOUR_TEXT.zoom`, `TOUR_TEXT.table`, `TOUR_TEXT.sim`, and `TOUR_TEXT.panel` describe `#wf-bar`'s playbook switcher & `▶ Run it through`, `#wf-table`'s `Table | Step-by-step` view toggle, header `Skills` / `Commands` / `Presets`, single-purpose `Inspect` panel, and `Advanced` dialogs (`Settings`, `Agents`, `Harnesses`, `The pact`).

### S2. Compact dismissible orientation strip and chat callout

1. **Placement & markup (`<section class="wf-orient" id="orient" aria-label="Orientation guide">`):**
   - Sits directly between `<header class="brand-head">` and `<section class="wf" id="wf">`, populated via `renderOrient()` from `boot()`.
   - Uses a single compact horizontal bar for the 3 steps (*01 Pick a workflow -> 02 Check Skills & trace -> 03 Export & dry-run*) plus `Dismiss`, and one `12px` (`0.75rem`) line surfacing chat authoring (`~/.pact/workflows/<id>.md`) and `/pact:help`.
2. **Dismiss & restore without violating `#427 claim 5`:**
   - Memory-only session toggle (`orientDismissed = false` in `boot()`) preserving `#427 claim 5` zero-`localStorage` / zero-`scriptorium-` rules. `Dismiss` hides `#orient`, mounts `#wf-show-guide` (`Show guide`) inside `.wf-run` in `#wf-bar` (surviving `renderSim()` rebuilds via `mountShowGuide()`), and hands focus between `Dismiss` and `Show guide`.
3. **Viewport responsiveness:**
   - Keeps `@media (max-width: 1000px), (max-height: 720px)` `.page { height: auto; min-height: calc(100vh - 2 * var(--av-s1)); overflow: visible; }` and tightens `@media (max-width: 1000px)` `.wf-side` into a compact `max-height: 9.5rem` 2-column grid with `.wf-canvas { height: 55vh; min-height: 320px; }` so workflow stages appear above the fold on laptop/narrow screens.

### S3. Plain-English run trace (`runPreview`, `skillRunKind`, and inline `Table | Step-by-step` toggle)

1. **Top-level pure helpers (`whenTextOf(parts, o)`, `runPreview(state, playbookId, tierId, route = false, pact = PACT)`, `skillRunKind(state, stageId, k, tierId, route = false, playbookId = null)`):**
   - `runPreview()` resolves playbook graph, active/skipped stage at `effTierId = route ? parts.sensitive.tier : tier.id`, `stageCell()` tier/route text, enabled skills/offers (`active`, `conditional` for `when: 'words'` or `'sensitive-declined'` when `route === false`, else `inactive`), skill status icons, and conditional back-edges.
   - `skillRunKind()` classifies active `used` skills (`'used'`) vs unconditional `offered` and conditional `words` / non-route `sensitive-declined` skills (`'offered'`), returning `null` when switched off or skipped.
2. **Inline presentation inside `#wf-table` (`Table | Step-by-step`):**
   - Rendered inside `#wf-table`'s header (`.wf-whead` `.wf-view-tabs`), driven directly by `#wf-bar`'s active playbook, tier, and `on the sensitive route` toggle without duplicating selectors or adding a redundant `Preview` button.
   - Pressing `▶ Run it through` pulses stage skills sequentially in `PACT-99` per-stage order using `skillRunKind()`: green `--av-normal` (`.wf-fired`) for `used` skills and amber `--av-caution` (`.wf-fired-offer`) for `offered` and conditional skills.

### S4. Playbook switcher, status dots, card order, canvas hierarchy, and non-occluding legend

1. **Single-row `#wf-bar` & active-state clarity:**
   - Overrides `.wf-bar select, .wf-bar select.av-select { width: auto; min-width: 11rem; max-width: 18rem; }` so `Playbook`, `Work` tier chips, `on the sensitive route`, `Show guide`, and `▶ Run it through` align on one row on desktop.
   - `▶ Run it through` uses secondary ghost styling (`Export` owns the primary filled CTA), and when `on the sensitive route` is active, overridden base tier chips drop `.av-tool-chip--on` visually while preserving honest base-tier selection (`aria-pressed`).
   - Preserves `switchPlaybook()` `runToken` cancellation, layout-stripped `playbooksExtra()` comparison (zero false-dirty saves on viewing secondary playbooks), and `Undo` / `Reset` consistency.
2. **Canvas visual hierarchy, status dots, connector routing, accessibility & contrast:**
   - Stage nodes use non-heading `<div class="wf-stage-name">` (eliminating skipped `<h1>` -> `<h3>` heading levels); card `×` controls use native focusable `<button type="button" class="wf-x">` (`>= 24×24px`, `--av-ink-70`).
   - Skill cards display a compact `.wf-dot` status icon (`.wf-dot--installed`, `.wf-dot--missing`, `.wf-dot--unscanned`) right beside `.wf-skill-name` (details live in `Inspect`), use neutral `.wf-skill .wf-q b` headings (`var(--av-ink-70)`) prefixed with `PACT-99` order (`1 · skill · …` when `> 1` skill at that stage), and wrap cleanly without mid-word truncation; `#wf-table` / `.wf-pair` / `.wf-words` meet `>= 12px` legibility and `>= 4.5:1` WCAG AA contrast (`th.wf-cur` high-contrast border + `--av-ink`, `.wf-idle` in `--av-ink-70`, dark-scheme `.wf-cur` tint).
   - `geom()` uses direct vertical bezier curves (`curve(portPos(e.from, 'down'), portPos(e.to, 'top'))`) for stage-to-condition (`check`) and stage-to-skill (`use`) links.
   - `#wf-table` renders formatted `<code>` elements instead of literal raw backticks.
   - `.wf-legend` sits inside `.wf-centre` directly below `.wf-canvas` (`Stage`, `Skill`, `Installed`, `Missing`, `Unscanned`, `Lens offer`, `Back-edge`, never `.wf-node`), eliminating canvas card occlusion cleanly.

## Needs a human

1. **Visual sign-off on `builder/scriptorium.html`** across desktop/narrow light & dark modes (before/after `1440×900` and `960×700` screenshots inspected during Impeccable polish).
2. **Decision on open security checkpoint** (under the lean-lens budget, `adversarial-lens` and `data-lens` stay skipped on `#730`; `scriptorium.html` keeps strict `connect-src 'none'`, zero `innerHTML`, zero `localStorage` in `pageScript`, and single-source parity).

## Readiness

- **Outcome:** `builder/scriptorium.html` cleanly separates node inspection (`#wf-panel`), inline plain-English trace (`Table | Step-by-step` in `#wf-table`), modal skill inventory (`#skills`), compact orientation (`#orient`), and single-row playbook switching (`#wf-bar`), rebuilt via `node builder/build.mjs` and verified in `gate/tests/builder-page.test.mjs` plus rendered `impeccable` browser scans.
- **Scope & prerequisites:** Stacked directly off `pact-142-multi-workflow-playbook`. Touches only `builder/scriptorium.html`, `gate/tests/builder-page.test.mjs`, `docs/spec/0021-scriptorium-visual-guidance.md`, `docs/spec/README.md`, and `docs/log/2026-12-01-scriptorium-visual-guidance.md` (zero edits to `gate/*.mjs`, `pact/`, or `cloud-sessions/`).
- **Done criteria:** TDD assertions for `C1`–`C4` pass, `pageProblems(PAGE)` empty, all 4 `--check` commands exit `0`, local `athanor run` (`full`) has `0` failures, QA pair passes cleanly, `impeccable shot`/`detect` visual checks pass cleanly, and all 6 GitHub CI checks pass on PR #730.
- **Rollback:** Revert `PACT-143` commits and run `node builder/build.mjs` + `node docs/toc.mjs`.
- **Stop conditions:** Any `#427` or pre-`PACT-143` `bootPage()` test failure, drift in `--check`, or failing CI check.

## Trade-off Points

- **Business driver:** Clear `Operate`-mode ergonomics on top of existing Aviation Deck tokens (`--av-*`) and pinned `#427` contracts (`Maintainability` & `Interaction capability` favor keeping `#wf-panel` single-purpose and putting playbook-wide settings/lists into dialogs while keeping the workflow trace inline under the canvas).
- **Maintainability & Clarity vs Inline Panel Tabs / Modal Preview:** Moving `Skills` into `<dialog id="skills">` and placing `Step-by-step` directly alongside `Table` inside `#wf-table` removes duplicate selectors, removes a redundant `Preview` button beside `▶ Run it through`, stops tab-switching confusion when clicking canvas nodes, and matches `Settings` / `Agents` / `Presets` / `Harnesses` (`Interaction capability` without adding complexity).
- **Compatibility vs Cross-session persistence (`#orient` dismissal):** Keeping `#orient` dismissal session-scoped in memory preserves `#427 claim 5` (`Compatibility` over reload persistence).

## Acceptance Claims

- **C1 (Everyday vs Advanced grouping, Inspect-only panel & Skills dialog):** Header `#actions` groups Everyday dialogs (`Skills`, `Commands`, `Presets`) separately from collapsed `Advanced` (`Settings`, `Agents`, `Harnesses`, `The pact`); `#wf-panel` keeps only `Inspect` (showing local skill details + `PACT-99` per-stage order); `#skills` opens on `Skills`, omits alarmist caution banners when unscanned, shows live missing counts only when `inventoryKnown(PACT)` is true, keeps secondary playbooks collapsed, and `Select` closes the dialog and focuses the node on the canvas; `TOUR_TEXT` reflects distilled locations.
- **C2 (Compact dismissible orientation strip & chat callout):** `#orient` renders directly under `<header class="brand-head">` with the compact 3-step guide, chat callout (`~/.pact/workflows/<id>.md` and `/pact:help`), session-scoped `Dismiss` ↔ `Show guide` toggle with focus restore, responsive `@media` fold behavior, and zero `localStorage` / `scriptorium-` additions (`#427 claim 5` intact).
- **C3 (Plain-English run trace, offered-skill highlighting & inline `Table | Step-by-step` toggle):** `runPreview()` resolves `stageCell()` overrides, skipped stages, `conditional` (`when: 'words'` / `'sensitive-declined'`) vs `active` items; `skillRunKind()` classifies `used` vs `offered`/conditional skills for sequential `--av-normal`/`.wf-fired` and `--av-caution`/`.wf-fired-offer` run pulses in `PACT-99` order; `#wf-table` toggles inline between `Table` and `Step-by-step` synced live with `#wf-bar`; `#wf-bar` omits the redundant `Preview` button and steps base tier chips down visually while `on the sensitive route` is active.
- **C4 (Playbook switcher, status dots, direct links, table formatting & non-occluding legend):** `#wf-bar` `<select aria-label="Active playbook">` switches cleanly without false-dirty `playbooksExtra()` saves or `Undo` pollution, cancels in-flight animations via `runToken`, normalizes `skillStatus()`, renders `.wf-dot` icons beside skill names (with full status in `Inspect`), shows `PACT-99` order prefixes on multi-skill stages, uses neutral `.wf-skill .wf-q b` headings + `<button class="wf-x">` + zero raw backticks in `#wf-table`, uses direct vertical bezier `check`/`use` curves in `geom()`, and mounts `.wf-legend` below `.wf-canvas` with zero occlusion; `pageProblems(PAGE)` returns `[]`, all `--check` commands exit `0`, and `athanor run` (`full`) + 6 CI checks pass.
