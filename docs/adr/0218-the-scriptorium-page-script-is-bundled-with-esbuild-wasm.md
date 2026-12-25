# The Scriptorium page script is bundled with esbuild-wasm

PACT-320, from the PACT-313 experiment. `builder/build.mts` used to build the page's own script from text: it cut module headers, imports and `export` words, wrapped the harness code in functions, and pulled declarations out of `gates/install-core.mts` by regular expression. Now `esbuild-wasm` bundles `builder/scriptorium.mjs` and the modules it imports. [ADR 0190](0190-scriptoriums-page-script-is-a-module-the-type-check-reads.md) holds the module and how the type check reads it.

## Decision

- **`esbuild-wasm`, not `esbuild`.** `esbuild` has a postinstall script, which the lockfile check (`lockProblems` in `gates/deps.mts`) refuses. `esbuild-wasm` is one package with no dependencies and no install script, pinned exactly in `pact/deps`.
- **ESM output with a `'use strict'` banner.** The page module exports nothing, so the output is plain top-level statements. The gate's page tests run the script in a `node:vm` context and read those top-level names, and the banner keeps strict mode.
- **Tree-shaking on, with `pure: ['Object.freeze']`.** This keeps unused frozen lists from `gates/install-core.mts` out of the page without editing the gate.
- **The data goes in after bundling.** The module reads `globalThis.PACT_DATA`, which `define` turns into a slot string. The build puts the data between the pact-data marks there, so esbuild never prints a builder file's text.
- **The page script takes only the kit's folders:** inputs under `builder/`, `gates/` and `harnesses/`, plus `github-commands` from `pact/guard/`. Any other input is refused. An error from a file outside the root names only that file.
- **The strict JSON reader is `gates/strict-json.mts`.** It moved out of `gates/shared.mts`, so no module the page imports loads a package or a `node:` built-in (decision 428 of the lead session, recorded as a spec change on PACT-320).
- **The service's `node` is Node's own.** esbuild-wasm starts its service as bare `node` from the working folder. The build puts Node's folder first on PATH and makes the root the working folder, then restores both.

## What it costs

- One package of about 14 MB in `pact/deps` and `~/.pact/deps`, and about 0.6 s more per page build.
- Prebuilt WebAssembly that nobody here reads as source runs on every page build. The threat model lists it for the owner's acceptance.
- Tests that plant code in the page plant live code, since the bundler drops dead code and resolves literal imports.

## Not taken

- **Minifying the page.** The page is read and diffed in review.
- **Tree-shaking off.** All of `install-core.mts` would reach the page, and the page check's `external-url` rule would fail.
- **Root `"sideEffects": false` with `node:` imports kept external.** It is a hint for the whole repo, and it relies on no gate module having a side effect at load.

## How this was decided

- **2026-12-24.** PACT-409: the list of files the page script may take names both modules from `pact/guard/`.
- **2026-12-25.** PACT-466: the list names only `github-commands`, since nothing the page or the kit loads imports `env-glob`.
