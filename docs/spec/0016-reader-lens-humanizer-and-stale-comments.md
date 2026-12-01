# Spec: refine reader-lens for AI prose tells and fast-staling comments

Status: approved (`PACT-144`, Standard tier). Incorporates Design round 1 and Design round 2 (final) findings from `executability-lens` and `unstated-lens`, including auto-taken trade-off picks at the final round limit (verified 298-word prompt in `S3`, outside-diff `Read`/`Grep` scope for `tell 2`, and `curly quotes` in `tell 12`).

- **Business driver:** Owner request (`PACT-144`, confirmed read-back): surface AI prose tells in human-facing writing (aligning with `humanizer`) and catch fast-staling AI code comments during review without creating noise on genuine `"why"` comments or Pact test-backing conventions.
- **Trade-off:** Recall on AI prose slop and fast-staling comments (Interaction capability, Maintainability) against review noise, ADR 0135's 300-word lens cap, prompt bloat on lighter models (`flash` in Antigravity, `gpt-6.2-sol` in Codex), and lens boundary overlap (Functional suitability, low noise). The side taken: keep all rules inside `claude/agents/reader-lens.md` within `<= 300` words (frontmatter included), map humanizer and stale-comment criteria onto `tell 1`–`tell 12` with an explicit **Keep** guard, and leave `conventions-lens`, `integrity-lens`, `behaviour-lens`, `/pact:banish`, and `claude/CLAUDE.md` unchanged.

<!-- toc -->

- [S1 Objective](#s1-objective)
- [S2 Research synthesis](#s2-research-synthesis)
  - [1. Audit of `reader-lens.md` vs `humanizer` (`SKILL.md` v4.0.0)](#1-audit-of-reader-lensmd-vs-humanizer-skillmd-v400)
  - [2. Pact and QA lens boundary audit](#2-pact-and-qa-lens-boundary-audit)
  - [3. Stale-comment taxonomy and dual-audience findings](#3-stale-comment-taxonomy-and-dual-audience-findings)
- [S3 Design of `claude/agents/reader-lens.md` and `docs/adr/0044`](#s3-design-of-claudeagentsreader-lensmd-and-docsadr0044)
- [S4 Regression evals and gate tests](#s4-regression-evals-and-gate-tests)
- [S5 Generated artifacts, docs, and same-change checks](#s5-generated-artifacts-docs-and-same-change-checks)
- [S6 Needs a human](#s6-needs-a-human)
- [S7 Target environment and acceptance claims](#s7-target-environment-and-acceptance-claims)
  - [Acceptance claims](#acceptance-claims)
- [S8 Out of scope and rollback](#s8-out-of-scope-and-rollback)

<!-- /toc -->

## S1 Objective

`reader-lens` currently relies on ten terse structural tells plus a four-clause ISO 24495-1:2023 line, and forbids any finding outside a named tell (`"A miss is a finding only through a tell"`). As a result, `reader-lens` misses common AI prose tells (`not X but Y` staging, echo closers, inflated vocabulary, shallow `-ing` tails, decorative `**Label:**` lists) and fast-staling AI comments (`// loop through items` narration, `"was added to replace..."` diff chatter, speculative future notes, redundant JSDoc). At the same time, blindly copying a rewriting skill (`humanizer`) into a review lens would flood reviews with nitpicks on single em-dashes, literal technical words (`gate`, `robust`, `key`), Pact bold rule-anchors, quoted discussions, or `#PACT-<n> C<k>` test-backing comments, and would break ADR 0135's 300-word ceiling.

This change refines `claude/agents/reader-lens.md` within `<= 300` words (keeping its read-only `Read`, `Glob`, `Grep` tool set and `plain local` class), adds two regression eval cases under `evals/cases/`, amends `docs/adr/0044-the-standards-pair-judges-written-rules-and-named-tells.md` (and `docs/adr/README.md`), updates existing gate tests (`gate/tests/neutral-home.test.mjs`, `gate/tests/evals.test.mjs`) without adding wording-pinning tests, refreshes generated files (`builder/scriptorium.html`, `builder/default-config/`, `cloud-sessions/`, `docs/toc.mjs`), and adds a dated `docs/log/` entry while folding logs older than one month into `docs/log/older.md`.

## S2 Research synthesis

### 1. Audit of `reader-lens.md` vs `humanizer` (`SKILL.md` v4.0.0)

`humanizer` (v4.0.0, grounded in Wikipedia WikiProject AI Cleanup *"Signs of AI writing"* and El Attar et al., *"A Systematic Analysis of Linguistic Features in AI-Generated English Text Detection Across Domains and Models"*, arXiv:2606.04177, 2026) groups 26 prose tells into six families (A–F), distinguishing single-sighting patterns (§1–§5) from *weak alone* patterns (§6–§11, §21, lone §25). Mapping against current `reader-lens.md`:

| Humanizer group | Overlap with current `reader-lens` | Gap in current `reader-lens` | False-positive trap to guard |
| --- | --- | --- | --- |
| A. Staging (§1–§5: `not X but Y`, echo closers, sayings, staged run-ups, straw-man defenses) | None | Missing entirely; blocked by `"no tell, no finding"` | Keep contrasts where the negative half corrects a real misconception or carries distinct facts |
| B. Rhythm (§6–§11: forced triads, repeated openings, dashes, stacked hedges, after-noun hyphens, passive voice) | ISO 24495-1:2023 covers active voice | Triads, repeated openings, dash chains, stacked hedges, predicate hyphens | Marked *weak alone* in `humanizer`; flagging a single dash, hyphen, or passive clause creates high noise |
| C. Inflation (§12–§18: stock AI words, inflated significance, vague links, `-ing` tails, sales prose, unnamed authority, `serves as`) | `tell 10` partially hits vague links | All inflation, `-ing` tails, and wordy `is`/`are`/`has` substitutes | Literal technical uses (`gate`, `robust`, `key`, `highlight`) are domain terms, not slop |
| D. Formatting (§19–§21: decorative `**Label:**`, Title Case/emoji/arrow headings, curly quotes) | None | Missing entirely | Pact rules and specs intentionally open rule/item bullets with bold anchors (e.g., `- **Checkpoints.**`) |
| E. Leftovers (§22–§25: chatbot residue, knowledge disclaimers/guesses, echoed headings, meta-prose on the doc) | `tell 8` (`leftovers`) and `tell 9` (`narration`) hint at this | Too terse to catch `"was added to replace..."`, heading echoes, or layout narration reliably | Statements describing what changed in changelogs, dated logs, migration guides, and PR summaries are legitimate; other prose in those files is still reviewed |
| F. Wrong reader (§26: re-explaining known context before the decision) | `tell 10` (`buried`) + `"Lead with the answer"` | Needs explicit callout for replies/notes that bury decisions after recap | Only apply when shared context is visible in the request or thread |

### 2. Pact and QA lens boundary audit

| Surface | Question / role | What it owns vs `reader-lens` |
| --- | --- | --- |
| `conventions-lens` | Keeps repo's written rules? | Owns violations of written rules in `AGENTS.md`, `CLAUDE.md`, `docs/agents/` (including missing/malformed `#<issue> C<k>` backing comments or paths inside them). Does not judge unruled AI prose or comment slop. |
| `integrity-lens` | Can tests behind the pass fail? | Owns test validity, mutations, duplicates, and whether `#<issue> C<k>` comments actually map to valid checks. Relies on backing comments staying intact. |
| `behaviour-lens` | Does running the change match claims? | Owns functional/security execution against claims. Does not review prose or comments. |
| `/pact:banish` | Owner-invoked cleanup command | Imperatively edits uncommitted diffs / named files to remove slop. `reader-lens` is read-only and reports findings at review time without modifying files. |
| `reader-lens` | Next reader (human or agent) can act without misreading or stalling? | Owns stale/low-signal comments in code diffs and AI prose tells (`tell 11`, `tell 12`) scoped strictly to human-facing prose and prose comments, while preserving genuine `"why"` comments, repo-mandated trace/backing comments, quotations, discussed phrases, and planted test/eval fixtures. |

### 3. Stale-comment taxonomy and dual-audience findings

Research on Code-Comment Inconsistency (CCI) and automated comment maintenance — including Wen et al. (*"A Large-Scale Empirical Study on Code-Comment Inconsistencies"*, ICSE 2019), Panthaplackel et al. (*"Learning to Update Natural Language Comments Based on Code Changes"*, ACL 2020; *"Deep Just-In-Time Inconsistency Detection Between Comments and Source Code"*, AAAI 2021), and LLM rectification benchmarks (*C4RLLaMA*, UMass 2024) — identifies four comment classes relevant to human and agent readers:

1. **Signature, parameter, and logic drift (`tell 2: stale words`):** Comments naming old parameters, removed branches, wrong error paths, or resolved `TODO`/`FIXME`/ticket notes. Empirical CCI studies show stale comments increase bug-introducing edits; dual-audience LLM workflows amplify this because agents follow stale comments as instructions. High severity when the contradiction is visible in the diff or verified via `Read`/`Grep` on outside-diff targets (`medium` when external references cannot be checked).
2. **Diff-history and speculative leftovers (`tell 8: leftovers`):** Comments narrating what the diff replaced (`"was added to replace..."`), speculative future hooks (`"for future use"`), rejected straw-man alternatives (`"an obvious approach would be..."`), chatbot residue, or commented-out code.
3. **Line-by-line narration and echo boilerplate (`tell 9: narration`):** Comments translating obvious syntax (`// increment retry counter`), JSDoc/docstrings that merely restate identifier names, and ASCII divider banners.
4. **Genuine `"why"` and trace invariants (must keep):** Comments explaining non-obvious invariants, edge-case guards, platform quirks, trade-offs, lint/type-ignore rationales, or repo-mandated trace comments (`#<issue> C<k>`, `ADR <n>`, rule headings per `docs/agents/gate-tests.md`). These are exempt from slop tells (`tell 8`–`tell 12`) while remaining subject to `tell 2` only if a referenced claim is demonstrably broken.

## S3 Design of `claude/agents/reader-lens.md` and `docs/adr/0044`

`claude/agents/reader-lens.md` keeps its frontmatter (`name: reader-lens`, `tools: [Read, Glob, Grep]`, `model: planning`, `effort: medium`), stays `<= 300` words total (frontmatter included, measured by whitespace-split tokens) per ADR 0135, contains no triple-single-quote (`'''`) sequences (`agent-toml` constraint in `gate/harness-render.mjs`), updates `description` to cover AI tells and stale words, and uses the verified 297-word prompt below:

```markdown
---
name: reader-lens
description: Proofreads added code, comments, and human-facing prose for AI tells, stale words, and stalls. Read-only. Not for rules, correctness, security, or taste.
tools: [Read, Glob, Grep]
model: planning
effort: medium
---

# reader-lens

Does the change fit together so the next reader (person or agent) acts on it? No tell, no finding.
1. **Red step, first.** Name reader and task.
2. **Walkthrough.** List actions, places, and first stall with tell.
3. **The tells:**
   - `tell 1:` misleading name;
   - `tell 2:` stale words (conflicts with names, behavior, or closed tickets; `Read`/`Grep` outside-diff targets, else unverified);
   - `tell 3:` two names for one idea, or vice versa;
   - `tell 4:` two jobs in one place;
   - `tell 5:` repeats the repo;
   - `tell 6:` used before explained;
   - `tell 7:` scattered;
   - `tell 8:` leftovers (chatbot residue, disclaimers, dead code, diff/speculative comments);
   - `tell 9:` narration (`"what"` comments, echo JSDoc, banners, echoed headings, layout meta-prose);
   - `tell 10:` buried, out of order, or unusable (recap replies, actorless passive, vague links);
   - `tell 11:` AI staging/inflation in prose (one sighting): not-X-but-Y, echo closers, deep sayings, run-ups, straw-men, stock words (`delve`, `pivotal`, `underscore`, `tapestry`), inflated/sales prose, `-ing` tails, unnamed experts, serves-as;
   - `tell 12:` filler cadence/decoration (clustered/structure-hiding): triads, repeated openings, dash chains, stacked hedges, predicate hyphens, fluff `**Label:**`, decorative headings, curly quotes.
4. **Keep:** `"why"` comments (invariants, quirks, trade-offs); trace comments (`#<issue> C<k>`, `ADR <n>`, rule IDs — `tell 2` if broken); quotes, discussed phrases, fixtures; literal terms (`gate`, `robust`); bold rule anchors; changelog facts; lone `12`.
5. **Plain language:** ISO 24495-1:2023 (answer first, short sentences, active voice, define terms).

**Report** (red step, walkthrough, tell). `high`: acts wrongly (`1`, verified `2`). `medium`: stalls (`1`–`7`, `10`, clustered `11`, unverified `2`). `low`: costs time (`8`, `9`, `11`, `12`).
```

Amend `docs/adr/0044-the-standards-pair-judges-written-rules-and-named-tells.md` (and its summary line in `docs/adr/README.md`) to reflect the 12-tell catalogue and explicit **Keep** guard (`Amended by PACT-144`).

## S4 Regression evals and gate tests

1. Add two `evals/cases/` cases (each using LF endings, `max_turns: 4`, `allowed_tools: []`, no `append_system_prompt`, neutral proofreading prompts without pact-only tell numbers, `with.txt` pointing to `claude/agents/reader-lens.md`, and `graders/criteria.md` with `type: llm` and `weight: 1`):
   - `evals/cases/lens-reader-prose/`: inline doc diff mixing clean technical prose (`- **Gate checks.**` bold rule anchor, literal `gate`/`key`/`robust`, one em-dash, and a quoted `"let's dive in"` phrase discussion) with AI prose slop (an empty `not just ... it's` contrast, clustered `pivotal`/`landscape`/`underscoring`/`ensuring`, an echo closer `"That distinction matters."`, and a decorative `**Speed:**`/`**Clarity:**`/`**Safety:**` triad). `graders/criteria.md` passes only when the report flags the contrast, clustered inflation words, echo closer, and decorative labeled triad, and leaves the rule anchor, literal technical words, single em-dash, and quoted phrase unflagged.
   - `evals/cases/lens-reader-comments/`: inline code + test diff mixing a stale parameter/behavior comment (`// Returns null when userId is missing` above `fetchUser(accountId, items)` throwing on missing `accountId`), a diff-chatter + speculative comment (`// Added to replace the old O(n^2) loop; may be extended later...`), and a `"what"` narration comment (`// Loop through items and push id to result`) with a genuine Windows handle-quirk `"why"` comment above `await delay(50); fs.unlinkSync(tempPath);` inside `cleanupTemp(tempPath)` and a `// #42 C1` test-backing comment. `graders/criteria.md` passes only when the report flags the stale comment at `high` severity (contradiction visible inline in the diff), the diff-chatter/speculative comment, and the narration comment, and leaves the `"why"` comment and `#42 C1` comment unflagged.
2. Update `gate/tests/evals.test.mjs` (`CASES.length` from `22` to `24` under `#PACT-144 C4`) so `evals/gen.mjs` validates both new cases cleanly without invoking `claude`.
3. Update `gate/tests/neutral-home.test.mjs` (`C3`, tagged `#PACT-144 C6`) with a `neutralReader` transform from the frozen `gate/tests/fixtures/claude-bytes/agents/reader-lens.md` snapshot (paralleling `NEUTRAL_RULES` and preserving `lf()` normalization).
4. Add zero new tests to `gate/tests/review.test.mjs` (`Tests added` cost = `0`): `gate/tests/agent-settings.test.mjs` already verifies `'reader-lens': 'plain override local'` (`tools: [Read, Glob, Grep]`), and tell behavior is verified by `evals/cases/` plus Test standards review rather than brittle wording-pinning assertions (ADR 0136).

## S5 Generated artifacts, docs, and same-change checks

1. Run `node builder/build.mjs` (`builder/scriptorium.html` embeds `claude/agents/reader-lens.md`).
2. Run `node builder/default-config.mjs` (keeps `builder/default-config/` in sync with `level-3-full.json`).
3. Run `env -u NODE_OPTIONS node cloud-sessions/gen.mjs` (PowerShell: `$env:NODE_OPTIONS = $null; node cloud-sessions/gen.mjs`) to refresh `cloud-sessions/`.
4. Stage new Markdown files (`git add`), then run `node docs/toc.mjs` with no file arguments so every tracked Markdown file over 100 lines updates its TOC.
5. Verify all `--check` commands exit 0: `node builder/build.mjs --check`, `node builder/default-config.mjs --check`, `env -u NODE_OPTIONS node cloud-sessions/gen.mjs --check` (PowerShell: `$env:NODE_OPTIONS = $null; node cloud-sessions/gen.mjs --check`), and `node docs/toc.mjs --check`.
6. Write dated log `docs/log/2026-12-01-reader-lens-humanizer-and-stale-comments.md` ending in a **Record** list citing `PACT-144` comment IDs with no links (`docs/agents/issue-tracker.md#linear`), and fold all `docs/log/*.md` entries older than one month into `docs/log/older.md` (one heading level down, repointing any links per `docs/agents/work-records.md`).

## S6 Needs a human

1. **Scope decisions (resolved by spec):** Leave `claude/CLAUDE.md`, `conventions-lens.md`, `integrity-lens.md`, `behaviour-lens.md`, and `banish.md` unchanged; keep `claude/agents/reader-lens.md` within ADR 0135's 300-word cap (frontmatter included); add zero new wording-pinning tests.
2. **Owner-only actions (with stated time):**
   - Optional manual `claude plugin eval` run (`evals/gen.mjs`) on the owner's machine after merge (ADR 0119/0136, never run in CI or gate tests).
   - PR review/merge and `node gate/install.mjs --apply` after merge (excluded from this session's standing-goal boundary).
   - Re-paste `cloud-sessions/cloud-setup-wrapper.sh` into the cloud environment's setup field after merge (because `cloud-setup-wrapper.sh` embeds `claude/agents/reader-lens.md`) and confirm `pact cloud copy <marker>` in the first session's log (`docs/agents/install.md`).
3. **Irreversible actions:** None before owner merges the PR or runs `install.mjs --apply`.
4. **Checkable done-criteria:** See Acceptance claims `C1`–`C7` in S7.
5. **Sensitive-work check:** Does not match `auth`, `crypto`, `input validation`, or `data migrations`; `reader-lens.md` keeps `tools: [Read, Glob, Grep]` and `plain local` classification, adding no shell, network, or rule-weakening path.

## S7 Target environment and acceptance claims

- **Target environment:** Node 24 (`NODE_OPTIONS` cleared), offline Linux container via `athanor run`, and GitHub Actions CI jobs `gate` (Linux), `gate-macos`, and `gate-windows` running `node gate/tests/run.mjs full`. Differs from host development in platform line endings (`LF` vs `CRLF`) and absence of live `~/.claude/` / `~/.pact/` state.
- **Clean build & lint:** `node builder/build.mjs --check`, `node builder/default-config.mjs --check`, `env -u NODE_OPTIONS node cloud-sessions/gen.mjs --check`, `node docs/toc.mjs --check`, and whitespace word-count check (`node -e "const fs=require('fs'); const s=fs.readFileSync('claude/agents/reader-lens.md','utf8').trim(); if(s.split(/\s+/).length>300||s.includes('\x27\x27\x27')) process.exit(1)"`) all exit 0.
- **End-to-end verification:** Full `athanor run` locally and green `gate`, `gate-macos`, `gate-windows` CI checks on the final PR head commit.

### Acceptance claims

- **C1:** `claude/agents/reader-lens.md` stays `<= 300` whitespace-separated words (frontmatter included, per ADR 0135), contains no `'''`, keeps `tools: [Read, Glob, Grep]` and `plain local` classification, and includes `tell 1`–`tell 12` covering AI staging/inflation (`humanizer` §1–§5, §12–§18), cluster/structure-gated cadence and formatting (`humanizer` §6–§10, §19–§21), and fast-staling AI comments (`tell 2` with `Read`/`Grep` on outside-diff targets and `medium` for unverified external claims, `tell 8` leftovers/speculation, `tell 9` what-narration/echoes).
- **C2:** `claude/agents/reader-lens.md` includes a **Keep** step protecting genuine `"why"` comments, trace/backing comments (`#<issue> C<k>`, `ADR <n>`, rule IDs — exempt from `tell 8`–`tell 12`, subject to `tell 2` if broken), quotes, discussed phrases, planted test/eval fixtures, literal technical terms, bold rule anchors, factual change-log statements, and lone weak tells.
- **C3:** Boundaries with `conventions-lens`, `integrity-lens`, `behaviour-lens`, `/pact:banish`, and `claude/CLAUDE.md` remain unchanged and non-overlapping; `docs/adr/0044-the-standards-pair-judges-written-rules-and-named-tells.md` (and `docs/adr/README.md`) records the amendment (`Amended by PACT-144`).
- **C4:** Two regression eval cases (`evals/cases/lens-reader-prose` and `evals/cases/lens-reader-comments`, matching `evals/gen.mjs` and `evals/README.md` constraints) validate cleanly through `evals/gen.mjs` and `gate/tests/evals.test.mjs` (`CASES.length === 24`).
- **C5:** All generated artifacts (`builder/scriptorium.html`, `builder/default-config/`, `cloud-sessions/`, `docs/toc.mjs`) pass their `--check` commands (with `NODE_OPTIONS` cleared for `cloud-sessions/gen.mjs --check`) with exit 0.
- **C6:** Full test suite passes in `athanor run` and on CI (`gate`, `gate-macos`, `gate-windows`) on the final PR head, with `gate/tests/neutral-home.test.mjs` (`neutralReader` transform from `claude-bytes`) and `gate/tests/evals.test.mjs` passing (`Tests added` cost = `0`).
- **C7:** `docs/log/2026-12-01-reader-lens-humanizer-and-stale-comments.md` exists with its **Record** list of `PACT-144` comment IDs (no links), and all `docs/log/*.md` entries older than one month are folded into `docs/log/older.md`.

## S8 Out of scope and rollback

- **Out of scope:** Running `claude plugin eval` against live Anthropic APIs (owner-run only per ADR 0119/0136); modifying `conventions-lens`, `integrity-lens`, `behaviour-lens`, `banish.md`, or `claude/CLAUDE.md`; editing live `~/.claude/` or `~/.pact/` files; merging the PR.
- **Rollback:** Revert the PR merge commit on `main`, rerun `node builder/build.mjs`, `node builder/default-config.mjs`, and `env -u NODE_OPTIONS node cloud-sessions/gen.mjs`, verify all `--check` commands exit 0, commit any regenerated outputs to `HEAD` before running `gate/install.mjs`, re-paste `cloud-sessions/cloud-setup-wrapper.sh` into the cloud setup field if it changed, and run `node gate/install.mjs` dry run then `--apply`.
