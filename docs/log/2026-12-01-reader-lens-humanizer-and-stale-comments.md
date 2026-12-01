# 2026-12-01: refine reader-lens for AI prose tells and fast-staling comments (PACT-144)

Refined `claude/agents/reader-lens.md` from spec `0016` while keeping its read-only toolset (`Read`, `Glob`, `Grep`), `plain local` class, and ADR 0135's 300-word cap (297 whitespace-separated words, frontmatter included):

- **Expanded tell catalogue (`tell 1`–`tell 12`).** Kept `tell 1`–`tell 10` semantics while adding explicit drift checks on `tell 2` (`Read`/`Grep` outside-diff targets, else unverified; `high` when verified or inline, `medium` when unverified external), diff/speculative leftovers on `tell 8`, `"what"` narration/echo JSDoc/banners/echoed headings/layout meta-prose on `tell 9`, and recap-first replies/actorless passive/vague links on `tell 10`. Added `tell 11` (single-sighting AI staging and inflation in prose, from `humanizer` §1–§5 and §12–§18) and `tell 12` (clustered or structure-hiding cadence and decoration, from `humanizer` §6–§10 and §19–§21).
- **Explicit false-positive guard (`Keep`).** Protected genuine `"why"` comments, trace/backing comments (`#<issue> C<k>`, `ADR <n>`, rule IDs — exempt from `tell 8`–`tell 12`, `tell 2` only if broken), quotations, discussed phrases, planted fixtures, literal technical terms (`gate`, `robust`), bold rule anchors, changelog facts, and lone `12`.
- **Preserved lens boundaries.** Left `conventions-lens`, `integrity-lens`, `behaviour-lens`, `/pact:banish`, and `claude/CLAUDE.md` unchanged; amended `docs/adr/0044-the-standards-pair-judges-written-rules-and-named-tells.md` and `docs/adr/README.md`.
- **Regression evals, gate tests, and generated outputs.** Added `evals/cases/lens-reader-prose` and `evals/cases/lens-reader-comments`, updated `gate/tests/evals.test.mjs` (`CASES.length === 24` plus case/grader checks) and `gate/tests/neutral-home.test.mjs` (`neutralReader` transform from `claude-bytes`), refreshed `builder/scriptorium.html` and `cloud-sessions/`, and folded `docs/log/2026-10-31-*` into `docs/log/older.md`.

### Record

- `PACT-144` (`docs/spec/0016-reader-lens-humanizer-and-stale-comments.md`)
- Plan & Spec rev 1 (`8d51a63b`)
- Design round 1 on spec rev 1
- Design round 2 on spec rev 2, final (status `a4c07f13`)
- Test round 1 on `0ec6b8cc` (PR #720)
