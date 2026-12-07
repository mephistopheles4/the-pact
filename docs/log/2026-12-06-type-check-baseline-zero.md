# 2026-12-06: the type check's baseline is empty (`PACT-153`)

The type check counted 203 known complaints in 26 files, recorded when it came in, so a new mistake in those files could hide behind an old one of the same code. Every one is now fixed and `typecheck/baseline.json` holds `{}`: any complaint fails CI's `gate` job.

- **Types only.** The fixes are JSDoc: `@param`, `@returns`, `@type`, two `@typedef`s (`StagedFile` in `gate/seam-a-core.mjs`, `Plan` in `pact/tools/poster.mjs`) and casts, `/** @type {T} */ (value)`. Six of the 26 files needed no edit of their own: the guard's three harness entry scripts, the tracker checker's command line and two figures were fixed by a type written in the module they call. With comments stripped, 14 of the 21 scripts this change edits read the same as before, the guard, the cleaner, `gh-app.mjs` and `coverage.mjs` among them. The rest differ only by a cast's parentheses, and in `gate/install-io.mjs` by one rewrite: `(a === last) - (b === last)` became `Number(a === last) - Number(b === last)`, the same number.
- **No bug was found** behind a complaint: each was a shape TypeScript could not read from the code, such as an options object with a `= {}` default.
- **Node 24's JSON source text,** the reviver's third argument and `JSON.rawJSON`, is past the checked `es2024` library, so the installer types it at the two places it is used.
- **`docs/agents/gate-tests.md`:** a complaint is fixed, never counted, and a TypeScript or Node types pin bump fixes what it brings in the same pull request.
- Scriptorium's page was rebuilt, since `builder/parts.mjs` goes into it.

## Record

- Issue: `PACT-153`. Its comments hold the spec ("Spec: the type check's baseline to zero (last part), revision 3"), the spec review ("Spec round 1 on revision 1") and the Test record ("Test round 1").
- Follow-up: `PACT-210` holds the rest of the order, the `.ts` moves and the model benchmark.
