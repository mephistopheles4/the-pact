# 2026-12-01: move neutral multi-harness payload from `claude/` to `pact/` (PACT-147)

Moved the neutral multi-harness payload out of `claude/` into `pact/` (`git mv claude pact`) per spec `0018`, keeping repo-local `.claude/` / `.agents/` hooks and live `~/.claude/` / `~/.pact/` install targets intact across upgrades and rollbacks:

- **Moved payload directory:** Relocated `rules.md` (formerly `CLAUDE.md`), `review.md`, `review-diagrams.md`, `settings.overlay.json`, `agents/`, `commands/`, `guard/`, `hooks/`, and `tools/` from `claude/` to `pact/`. Kept harness ID `'claude'`, live `~/.claude/` and `~/.pact/` paths, repo-local `.claude/` + `.agents/`, historical docs/ADRs/specs/logs, and frozen fixtures (`claude-bytes/`, `CLAUDE.pre-33.md`) untouched.
- **Gate, seam checks, renderer, and upgrade/rollback cleanup:** Updated `gate/install.mjs`, `gate/shared.mjs`, `gate/seam-a-core.mjs`, `gate/render-core.mjs`, `gate/install-core.mjs` (including `checkOverlay`), and `gate/install-run.mjs` to stage and validate `pact/`. Added `kitFolders(deleted)` bounded by `isCanonical` and `.pact/builder/<subdir>` depth (`n >= 3`, case-folded) so upgrades clean emptied `.pact/builder/claude/` folders while preserving unrecorded user files (`ENOTEMPTY`/`EEXIST`).
- **Builder, cloud sessions, evals, CI, and `docs/toc.mjs`:** Updated `builder/build.mjs`, `builder/parts.mjs`, `cloud-sessions/gen.mjs` (adding `pact/rules.source.md` refusal in `listPayload`), `cloud-sessions/` shell drivers/templates, `evals/`, `.github/scripts/clef-smoke.mjs` (`import` + `WATCHED`), and `docs/toc.mjs` (`EXCLUDED`). Regenerated `builder/default-config/`, `builder/scriptorium.html`, `cloud-sessions/`, figure SVGs, and doc TOCs.
- **Docs and gate tests:** Updated active contributor/user docs (`AGENTS.md`, `CLAUDE.md`, `CONTEXT.md`, `README.md`, `docs/reference.md`, `docs/threat-model.md`, `docs/agent-identity.md`, `docs/cleaner.md`, `docs/agents/*`, `docs/install.md` including the `claude/` rollback empty-folder note) and `gate/tests/` (including `copy-list.mjs`, `payload.mjs`, `gate-run.mjs`, `evals.test.mjs`, `workflow.test.mjs`, `guard.test.mjs`), plus `#PACT-147` tests for `kitFolders`, upgrade/rollback, `/scriptorium`-off upgrades, and committed `rules.source.md` refusal.

### Record

- `PACT-147` (`docs/spec/0018-move-payload-to-pact.md`)
- Plan (`7f5f9cc3`)
- Design round 1 on spec rev 1 (`3fafd197`)
- Design round 2 on spec rev 2, final (`0868deb7`, status `c14a3d44`)
- Test round 1 on `0bd36542` (PR #726, `ccde8adc`)
- Test round 2, final (PR #726, `9dc2b8d0`)
- Post-round neutral rules filename rename (`pact/CLAUDE.md` -> `pact/rules.md`, PR #726)
