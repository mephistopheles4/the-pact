# 2026-12-06: the type check's baseline is empty (`PACT-153`)

The type check counted 203 known complaints in 26 files, recorded when it came in, so a new mistake in those files could hide behind an old one of the same code. Every one is now fixed and `typecheck/baseline.json` holds `{}`: any complaint fails CI's `gate` job.

- **Types only.** The fixes are JSDoc: `@param`, `@returns`, `@type`, two `@typedef`s (`StagedFile` in `gate/seam-a-core.mjs`, `Plan` in `pact/tools/poster.mjs`) and casts, `/** @type {T} */ (value)`. Comments stripped, 14 of the 21 changed scripts read the same as before, the guard, the cleaner, `gh-app.mjs` and `coverage.mjs` among them. The rest differ only by a cast's parentheses, and in `gate/install-io.mjs` by one rewrite: `(a === last) - (b === last)` became `Number(a === last) - Number(b === last)`, the same number.
- **No bug was found** behind a complaint: each was a shape TypeScript could not read from the code, such as an options object with a `= {}` default.
- **Node 24's JSON source text,** the reviver's third argument and `JSON.rawJSON`, is past the checked `es2024` library, so the installer types it at the two places it is used.
- **`docs/agents/gate-tests.md`:** a complaint is fixed, never counted, and a TypeScript or Node types pin bump fixes what it brings in the same pull request.
- Scriptorium's page was rebuilt, since `builder/parts.mjs` goes into it.

## Record

- Issue: `PACT-153`; the spec, its review and the Test record are comments on it.
