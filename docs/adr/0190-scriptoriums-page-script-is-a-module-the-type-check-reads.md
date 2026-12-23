# Scriptorium's page script is a module the type check reads

Its text-copy part is superseded by [ADR 0218](0218-the-scriptorium-page-script-is-bundled-with-esbuild-wasm.md): the build now bundles the module. The type check part stands; `typecheck/` is now `checks/typecheck/` ([ADR 0229](0229-the-three-checks-share-one-folder-and-one-package-list.md)).

Scriptorium's own page script lives in `builder/scriptorium.mjs` (PACT-153, step 3). `builder/build.mjs` puts it into the page, in the script that holds the pact-data marks, and the type check reads it with the browser's types. The page stays one offline file with hashed scripts, and `builder/scriptorium.html` stays committed, built from the module.

## Why

- **The regressions the type check was added for were in this script:** a removed property still read, a name used outside its block. Inside the HTML page no checker read it.
- **JavaScript with JSDoc, not TypeScript,** as PACT-153's order sets for this step: the page embeds the script, and browsers don't run TypeScript.

## The decision

- **The module is the page's whole script.** Its imports sit between the parts-code and render-code marks and name what the build puts there, so the checker knows their types; the build replaces them, and refuses an `import` or `export` statement anywhere else.
- **The page starts at the module's `'use strict'` line.** Above it are the header and the types that name another module, since the page's content policy refuses the text `import(`.
- **The page data's type comes from the build's own functions,** so a field the build stops writing is a complaint in the page.
- **A second project, `typecheck/tsconfig.page.json`,** adds the browser's types for the module alone, and `check.mjs` counts only the module's complaints from it. The Node scripts never see `document`, and no shared file is counted twice.
- **The kit carries the module,** since the installed kit builds a person's page.

## What it costs

- **Two files to keep in step:** a change to the page's code is made in the module and rebuilt; `node builder/build.mjs --check` fails until it is.
- **`tsc` runs twice** in the check.
- **JSDoc casts and typedefs** in the module; the casts, as comments, also ship in the built page.

## Not taken

- **The browser's types for every script.** A Node script reading `document` would pass.
- **A `tsconfig.json` in `builder/`.** Seam A refuses a `builder/` file the kit doesn't list.
- **Strict mode for the module.** Its 4,400 lines of DOM code would need null checks throughout; that is its own step.
