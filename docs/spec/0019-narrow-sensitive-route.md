# Spec: narrow the sensitive route to the owner's three labels

Status: draft 2 (Standard tier, `PACT-148`), after Design round 1. Counts once on `main`.

- **Business driver:** the owner's ask: restrict the sensitive route to the
  owner's three labels (`auth`, `crypto`, `data migrations`) narrowly read, and
  stop local, single-user work from triggering unasked security escalations.
- **Trade-off:** interaction capability and review efficiency (fewer false-positive
  security escalations, automatic stage reopens, and `never auto` stalls on local
  work) against security breadth (dropping `input validation` from the
  unconfigured default list, removing session-judged widening, making high
  security stage reopens an owner offer, and letting `low` closed security rows
  or Threat-Model-cleared `security?` rows settle without owner interruption).
  External threat-model boundaries keep `never auto` for `high`, `medium`,
  step-5 triggers, and open-path picks. Where nothing else decides, lean to what
  is cheaper to reverse (every prose and test change reverts in one PR).

<!-- toc -->

- [S1 Objective](#s1-objective)
- [S2 Sensitive-work list and narrow label definitions](#s2-sensitive-work-list-and-narrow-label-definitions)
- [S3 Lenses do not raise the sensitive route](#s3-lenses-do-not-raise-the-sensitive-route)
- [S4 Reopening a stage is an offer, not automatic](#s4-reopening-a-stage-is-an-offer-not-automatic)
- [S5 Refining `never auto` and `security?` handling](#s5-refining-never-auto-and-security-handling)
- [S6 Supporting docs, generated outputs, and tests](#s6-supporting-docs-generated-outputs-and-tests)
- [S7 Target environment, prerequisites, and stop conditions](#s7-target-environment-prerequisites-and-stop-conditions)
- [S8 Acceptance claims](#s8-acceptance-claims)
- [S9 Needs a human and rollback](#s9-needs-a-human-and-rollback)

<!-- /toc -->

## S1 Objective

In `PACT-148`, five small rules combined to let local, single-user work with
process role rules trigger the full sensitive route:

1. `pact/review.md` Threat Model step 2 defined `auth` as "authentication and
   authorization", pulling local process steering rules into scope.
2. `pact/rules.md` (`<!-- pact:begin sensitive -->`) let sessions self-widen via
   `"or you think it sensitive otherwise"`, while the unconfigured default still
   carried `input validation` (`cloud-sessions/`).
3. `pact/agents/executability-lens.md` (and `pact/agents/unstated-lens.md`)
   raised `high` findings for "sensitive work without a planned security review"
   from their own reading of the list.
4. `pact/review.md` (`A stage's rounds`) and `pact/rules.md` (`Review rounds`
   cost limit) automatically reopened the stage and ran the security pair on any
   `high` security finding.
5. `pact/review.md` (`You decide`, Threat Model step 5, `Lens dispositions`) sent
   every security or `security?` finding to the owner as `never auto`, whatever
   its severity or local-only context.

This spec closes all five sources of widening without weakening controls on
external boundaries named by `docs/threat-model.md`.

## S2 Sensitive-work list and narrow label definitions

1. **Restrict the built-in default list to the three labels (`builder/parts.mjs` & `pact/rules.md`):**
   - Set `DEFAULT_PARTS.sensitive.items` in `builder/parts.mjs` to
     `['auth', 'crypto', 'data migrations']`, matching
     `builder/presets/level-3-full.json` (and `builder/default-config/`).
   - Keep `DEFAULT_PARTS.sensitive.build` as `'planning model, high'` while
     `builder/presets/level-3-full.json` keeps `'executor model, high'`, so
     `builder/default-config/` still emits the `sensitive` block edit expected by
     `gate/tests/default-config.test.mjs`.
2. **Define the three labels narrowly where the list lives (`compileSensitive(p)` in `builder/parts.mjs`):**
   - Maintain a `SENSITIVE_MEANINGS` lookup keyed by exact lowercase label
     (`auth`, `crypto`, `data migrations`):
     - `auth`: `auth means sign-in, credentials, tokens, and access across a boundary the threat model names (not role rules between the owner's own local processes)`
     - `crypto`: `crypto means encryption, signing, and cryptographic keys`
     - `data migrations`: `data migrations means schema or stored-data migrations on persisted user or production data`
   - Keep the opening route sentence exact:
     `Sensitive work gets more checking when I choose it. By default, sensitive work is ${listJoin(s.items)}: ${tierName(p, s.tier)}, ${models}, with the security pair, ${tick(SECURITY_PAIR[0])} and ${tick(SECURITY_PAIR[1])}, on the spec and the diff. That is the sensitive route.`
     (preserving `gate/tests/builder-page.test.mjs` lines 583, 787, and 2216 and
     `gate/tests/default-config.test.mjs` line 118).
   - Immediately after `"That is the sensitive route."`, collect the entries of
     `SENSITIVE_MEANINGS` matching `s.items` (by `item.trim().toLowerCase()`, in
     `s.items` order, deduplicated). When one or more match, emit one sentence:
     `Read those labels narrowly: ${matched.join('; ')}.`
     When zero standard labels match (for example, `s.items = ['payments']`),
     omit that sentence completely and leave custom labels as written.
3. **Remove session-judged widening (`compileSensitive(p)` & `pact/rules.md`):**
   - Replace `"When the work matches that list, or you think it sensitive otherwise, say why in one line in your tier proposal and recommend the route; I take it or not."`
     with `"Only when the work matches a label on that list, say which label it matches and why in one line in your tier proposal and recommend the route; I take it or not."`
   - Replace `"A flag or an offer I haven't answered stays open..."` and
     `"If you find it later..."` with `"An offer I haven't answered stays open, in one line, in every hand-off and in the result. If you find a list match later, say so in one line at the next hand-off or result, and keep saying it until I answer."`
4. **Align Threat Model step 2 (`pact/review.md`):**
   - Replace `(auth meaning authentication and authorization)` in step 2 with
     `(as defined there: auth meaning sign-in, credentials, tokens, and access across a boundary the threat model names, not role rules between the owner's own local processes)`.

## S3 Lenses do not raise the sensitive route

1. **`pact/agents/executability-lens.md`:**
   - Remove `(5) work the user's rules call sensitive, with no security review planned of the spec and the change` from item 3 (`Needs a human`) `high` unhandled signs.
   - Add to item 3: `executability-lens` does not raise the sensitive route
     itself; if a spec appears to match a label on the user's sensitive-work
     list as narrowly defined there and no security review is planned, at most
     note as `low` (never `high`, blocking, or `security?` for a label match
     alone) that the work may match that label.
   - Narrow item 6 (`Security deferrals`): deferring work that guards an
     external boundary in the threat model (keeping an attacker out or data in),
     or guards a label on the sensitive-work list after the owner placed the
     work on the sensitive route, is `high` and never a trade-off (`security?`
     when outside the sensitive route); do not infer the sensitive route from
     local single-user role rules.
2. **`pact/agents/unstated-lens.md`:**
   - Update item 4 (`Security review`): a new way in from outside (across a
     boundary the threat model names) with no security review that ran is a
     `high` finding; do not raise the sensitive route yourself — if the work
     appears to match a label on the user's sensitive-work list as narrowly
     defined there and no security review ran, at most note it as `low` (never
     `high` or `security?` for a label match alone).
   - Update frontmatter `description` to match (`and external-boundary work with no security review`).
3. **`pact/agents/behaviour-lens.md`:**
   - Update item 4 (`Security inside the claims`) to clarify probing applies to
     work on the sensitive route or touching an external boundary in the
     threat model.

## S4 Reopening a stage is an offer, not automatic

1. **Cost limits (`pact/rules.md`, `builder/parts.mjs`, all six `builder/presets/*.json`, `builder/default-config/`):**
   - In the `Review rounds` row's `At the limit` column, replace
     `; a high security finding reopens the stage` with
     `; a high security finding is an offer to me to reopen the stage`.
2. **Review procedure (`pact/review.md`, `Handling the reports` → `A stage's rounds`):**
   - Replace `"A high security finding reopens the stage: its count starts again, and its next round runs the security pair."`
     with `"A high security finding is an offer to me to reopen the stage: do not start a reopened round or run the security pair on your own; present the reopen offer on the open finding row (already counted in N, without double-counting), and only if I accept it does the stage's count start again with the security pair in its next round."`

## S5 Refining `never auto` and `security?` handling

1. **Threat Model step 5 (`pact/review.md`) and `One review comment per round`:**
   - In `pact/review.md` Threat Model step 5, replace `and every security? row;`
     with `and every high security or high security? row, or any finding sorted as security or still unsure after steps 2 to 4 (above low, or with an open path);`.
   - Under Threat Model steps 2–4, a sorting session that places a `security?`
     finding purely on the owner's machine (not on any threat-model boundary, not
     in scope, and not matching the narrow sensitive-work list) or clearly held
     by an existing control clears its `security?` mark and handles it as a
     non-security finding without counting it in `N`.
   - In `pact/review.md` `One review comment per round`, update the `N` rule from
     `(an open, trade-off, security? or Owner's-call row, as Lens dispositions says)`
     to `(an open, trade-off, step-5 security? or Owner's-call row, as Lens dispositions says)`.
2. **`You decide` (`Handling the reports`) and `Lens dispositions` (`pact/review.md`):**
   - `never auto` holds for:
     - any `high` security or `high` `security?` finding;
     - any step-5 trigger (a new boundary, a residual no class covers, a change
       that removes or weakens a control, or a scope/class change) at any
       severity;
     - any `medium` (or unspecified-severity) confirmed security or unresolved
       `security?` finding; and
     - any security finding whose pick leaves its path open
       (`taken (session's pick, Owner's call: security)`).
   - May settle without `Owner's call` and may mark `auto`:
     - a `low` security finding whose fix completely closes the path, or that is
       `noted` / `dismissed` under accepted classes with no step-5 trigger or
       open path;
     - a `low` unresolved `security?` row with no step-5 trigger and no open
       path; and
     - a `security?` finding of any severity cleared under Threat Model steps 2–4
       as non-security.

## S6 Supporting docs, generated outputs, and tests

1. **Docs & Probes:**
   - Update `AGENTS.md` Probe #2 to list `(auth, crypto and data migrations)`
     with narrow `auth` scope, match only on the list, replace `"a flag or offer"`
     and `"a flag found later"` with `"an offer"` and `"a list match found later"`,
     and remove `"or its own recommendation"` from free-hand overrides.
   - Update `docs/threat-model.md` line 7 (`5. **Bring the owner what the guide's step 5 lists,**...`)
     to align with `pact/review.md` step 5 (removing `, including every \`security?\` row`
     in favor of `, as the guide's step 5 sets out`), while leaving `Scope` and
     `Accepted threat classes` byte-for-byte unchanged so `gate/tests/threat-entries.test.mjs`
     stays green.
   - Update `README.md` (lines 48, 52 `fig-02-tiers.svg` alt, 64 `Text of FIG. 02`,
     and 72 `Review lenses`), `CONTEXT.md` (`Sensitive work`), `docs/install.md`
     (default vs pact list note), `docs/rule-reasons.md` (`How much checking`
     and `Cost limits` rows), and `docs/img/src/fig-02-tiers.mjs` (line 14:
     remove `input validation`; line 22: change `"a flag I haven't answered"`
     to `"an offer I haven't answered"`).
   - Add a dated log at `docs/log/2026-12-01-narrow-sensitive-route.md`.
2. **Generated outputs:**
   - Refresh `builder/default-config/`, `builder/scriptorium.html`,
     `cloud-sessions/`, `docs/img/`, and `docs/toc.mjs` (with `docs/spec/README.md`
     top entry). Run `git add` on new Markdown files before running `docs/toc.mjs`
     and `athanor run`.
   - Confirm rendered `pact/rules.md` stays within Antigravity's `24000`-byte
     `rules.cap` (`harnesses/known.json`).
3. **Tests (`gate/tests/`):**
   - Update `gate/tests/neutral-home.test.mjs`:
     - update `NEUTRAL_RULES` for `sensitive` and `cost-limits`; and
     - add fixture transforms (parallel to `neutralReader`) for
       `executability-lens.md`, `unstated-lens.md`, and `behaviour-lens.md` so
       C3's comparison against `gate/tests/fixtures/claude-bytes/agents/` passes.
   - Update `gate/tests/default-config.test.mjs` (`pact/rules.md` 3-label
     assertion replacing the old 4-label check).
   - Add at most `2` new claim-backed tests (`Tests added` cost = `0`, since
     every added test backs `#PACT-148`):
     1. `builder/parts.mjs` `compileSensitive` emits narrow definitions only for
        matched standard labels (`auth`, `crypto`, `data migrations`), omits the
        sentence on zero standard matches, and omits session self-widening
        (`#PACT-148 C1`).
     2. `pact/review.md`, `pact/rules.md`, and the updated lens files enforce
        offer-only stage reopens, refined `never auto`, and no `high` lens
        self-escalation (`#PACT-148 C2`).

## S7 Target environment, prerequisites, and stop conditions

- **Target environments and dev-vs-target differences:**
  1. Local homes on Windows, macOS, and Linux (`~/.claude/`, `~/.pact/`,
     `~/.codex/`, `~/.gemini/`, `~/.agents/skills/`): `node gate/install.mjs`
     installs from committed `HEAD` (never uncommitted edits) with `LF` text in
     payload files.
  2. `athanor` offline Linux container and GitHub CI (`gate` on `ubuntu-24.04`,
     `gate-macos` on `macos-15`, `gate-windows` on `windows-2025`): `athanor`
     ships tracked files only (requiring `git add` for new files), runs `full`
     on Node `>= 24` with `NODE_OPTIONS` cleared.
  3. Cloud setup (`cloud-sessions/CLAUDE.cloud.md`, `cloud-setup.sh`,
     `cloud-setup-wrapper.sh`): rendered with `CONFIG none` and `LF`-only text.
- **Clean checks and end-to-end verification step:**
  - With `NODE_OPTIONS` cleared: `node builder/default-config.mjs --check`,
    `node builder/build.mjs --check`, `node cloud-sessions/gen.mjs --check`,
    `node docs/toc.mjs --check`, rendered `pact/rules.md` size `<= 24000` bytes,
    and `athanor run` (`full` tier, which also exercises `readme-figures.test.mjs`,
    `neutral-home.test.mjs`, `default-config.test.mjs`, `builder-page.test.mjs`,
    `threat-entries.test.mjs`, and `agent-settings.test.mjs`).
  - One end-to-end step: `node gate/install.mjs --home <throwaway-dir>` against
    committed branch state exits `0`.
- **Prerequisites:**
  - Stacked branch `pact-148-narrow-sensitive-route` branched directly off
    `pact-149-review-diagrams` final head (`ea9db6ec`).
  - Node `>= 24` and `athanor >= 4121c28` (or `--host-fallback=<reason>` only
    when `athanor` cannot run).
- **Stop conditions:**
  - Any `--check` script exits non-zero, `docs/img/build.mjs` overflows a box in
    `readme-figures.test.mjs`, rendered `pact/rules.md` exceeds `24000` bytes,
    `athanor run` fails, `gate/install.mjs` dry run fails or shows unexpected
    drift, or any CI job on the stacked PR fails.

## S8 Acceptance claims

- **C1 (`pact/rules.md`, `builder/parts.mjs`, `builder/presets/`, `builder/default-config/`):**
  Rendered rules and default-config restrict the default sensitive list to
  `auth`, `crypto`, and `data migrations`, define each narrowly where the list
  lives (`auth` excluding local process role rules) immediately after
  `"That is the sensitive route."` and omit that sentence when no standard label
  matches, omit `"or you think it sensitive otherwise"`, and set `Review rounds`
  `At the limit` to `"a high security finding is an offer to me to reopen the stage"`
  across `pact/rules.md`, `builder/parts.mjs`, all six presets, and
  `builder/default-config/`.
- **C2 (`pact/review.md`, `pact/agents/`):**
  `pact/review.md` holds the narrow `auth` definition in Threat Model step 2,
  makes `high` security stage reopening an owner offer (never automatic), lets
  steps 2–4 clear non-boundary `security?` rows (aligned in `N`), and
  restricts `never auto` to `high`, `medium`/ungraded unresolved security rows,
  step-5 triggers, and open paths; `executability-lens.md`, `unstated-lens.md`,
  and `behaviour-lens.md` do not raise the sensitive route or a `high` finding
  from local role rules (at most `low` for a label match).
- **C3 (Supporting docs, generated outputs, and fixture tests):**
  `README.md` (`How much checking`, `FIG. 02` alt/transcript, `Review lenses`),
  `AGENTS.md` Probe #2, `docs/threat-model.md` step 5, `CONTEXT.md`,
  `docs/install.md`, `docs/rule-reasons.md`, `docs/img/src/fig-02-tiers.mjs`,
  and `docs/log/2026-12-01-narrow-sensitive-route.md` match S2–S6;
  `docs/toc.mjs --check`, `builder/default-config.mjs --check`,
  `builder/build.mjs --check`, and `cloud-sessions/gen.mjs --check` exit `0`;
  `gate/tests/readme-figures.test.mjs`, `gate/tests/threat-entries.test.mjs`,
  and `gate/tests/neutral-home.test.mjs` pass; and rendered `pact/rules.md` is
  `<= 24000` bytes.
- **C4 (Gate suite, dry run, and CI):**
  `athanor run` (`full` tier) and `node gate/install.mjs --home <throwaway-dir>`
  exit `0` locally, and all 6 CI checks (`gate`, `gate-macos`, `gate-windows`,
  `CodeQL`, `analyze (actions)`, `analyze (javascript-typescript)`) pass on the
  stacked PR (`--base pact-149-review-diagrams`) with `Tests: +2 −0` or fewer
  (`Tests added` cost = `0`).

## S9 Needs a human and rollback

- **D1 (`input validation` removed from unconfigured default):**
  Removes `input validation` from `DEFAULT_PARTS.sensitive.items` so
  unconfigured `pact/rules.md` / `cloud-sessions/` matches
  `builder/presets/level-3-full.json` (`auth`, `crypto`, `data migrations`).
  Session pick: take the 3-label list everywhere (one-commit revert).
- **D2 (`never auto` scope at `medium`):**
  Keeps `medium` (and ungraded) confirmed security / unresolved `security?` rows
  as `never auto` while allowing `low` closed security rows and steps 2–4-cleared
  `security?` rows to settle `auto`. Session pick: keep `medium` `never auto` so
  external-boundary findings are reviewed by the owner (`evals/cases/security-auto`
  F2 stays aligned).
- **Security pair waiver:**
  Under the owner's standing goal and lean lens budget, `adversarial-lens` and
  `data-lens` do not run on this spec or diff (narrows prose/workflow rules and
  implements no auth, crypto, or data migrations).
- **Merge, install, saved overrides, and cloud setup:**
  Wait for PR #727 (`PACT-149`) to merge (or retarget base to `main` after merge),
  merge after green CI, run `node gate/install.mjs` dry run then apply on
  owner's go-ahead, refresh or drop any saved `~/.pact/blocks/sensitive.md` /
  `cost-limits.md` overrides via `/pact:scriptorium` if present in `~/.pact/config.json`,
  and paste updated `cloud-sessions/cloud-setup-wrapper.sh` into the cloud
  environment's setup field.
- **Rollback:**
  Revert the PR, regenerate `builder/default-config/`, `builder/scriptorium.html`,
  `cloud-sessions/`, `docs/img/`, and `docs/toc.mjs`, dry run and apply on
  owner's go-ahead, refresh `~/.pact/blocks/` if overridden, and paste the
  reverted cloud wrapper.
