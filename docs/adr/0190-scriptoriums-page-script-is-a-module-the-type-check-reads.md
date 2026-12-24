# Scriptorium's page script is a module the type check reads

The Scriptorium page's own script is a module, `builder/scriptorium.mjs`, so the type check reads it with the browser's types. `builder/build.mjs` bundles it into the page ([ADR 0218](0218-the-scriptorium-page-script-is-bundled-with-esbuild-wasm.md)). The page stays one offline file with hashed scripts, and `builder/scriptorium.html` stays committed, built from the module.

- **The module holds the page's own code.** It imports what it shares with the build and the installer, and exports nothing.
- **Types that name another module sit above its `'use strict'` line.** The page's content policy refuses the text `import(` anywhere in the page, and the comments up there don't reach it.
- **The page data's type comes from the build's own functions,** so a field the build stops writing is a complaint in the page.
- **A second project, `gates/typecheck/tsconfig.page.json`,** adds the browser's types for the module alone, and `check.mjs` counts only the module's complaints from it. The Node scripts never see `document`, and no shared file is counted twice.
- **The kit carries the module,** since the installed kit builds a person's page.

## Why

- **The regressions the type check was added for were in this script:** a removed property still read, a name used outside its block. Inside the HTML page no checker read it.
- **JavaScript with JSDoc, not TypeScript.** The repo's scripts are JavaScript that the type check reads through JSDoc, and this one follows them.

## What it costs

- **Two files to keep in step:** a change to the page's code is made in the module and rebuilt. `node builder/build.mjs --check` fails until it is.
- **The type checker runs twice** in the check.
- **JSDoc casts and typedefs** in the module. Some casts, as comments, also ship in the built page.

## Not taken

- **The browser's types for every script.** A Node script reading `document` would pass.
- **A `tsconfig.json` in `builder/`.** The install's check of its files refuses a `builder/` file the kit doesn't list.
- **Strict mode for the module.** Its 4,500 lines of page code would need null checks throughout; that is its own step.

## How this was decided

- **2026-12-05.** PACT-153, step 3. The build then copied the module's text into the page.
- **2026-12-20.** PACT-320 bundles it instead.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
