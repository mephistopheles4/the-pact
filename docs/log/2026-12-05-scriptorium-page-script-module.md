# 2026-12-05: Scriptorium's page script is a module the type check reads (`PACT-153`, step 3)

Scriptorium's own page script moved out of `builder/scriptorium.html` into `builder/scriptorium.mjs` ([ADR 0190](../adr/0190-scriptoriums-page-script-is-a-module-the-type-check-reads.md)). The page is built from it and behaves as before.

- **The build** puts the module into the page's script that holds the pact-data marks, from its `'use strict'` line on, and fills the marks as before. It refuses an `import` or `export` statement outside the parts-code and render-code marks, where the module's imports stand in for the code the build puts there.
- **The type check** runs twice: the root project with Node's types, and `typecheck/tsconfig.page.json` with the browser's types for the module alone, counting only its complaints. The module has none but the "no type written" kind the check skips, so the baseline is unchanged.
- **JSDoc types** for the page's data (taken from the build's own functions), presets, saves and the editor's options; casts for dialogs and focus targets. The toast's timer moved from a property on its function to a variable beside it, with the same behaviour.
- **The builder kit** (the gate's `BUILDER_KIT`, in `gate/shared.mjs` and `gate/install-core.mjs`) gains `builder/scriptorium.mjs`, since the installed kit builds a person's page. An install's payload gains that one file.

**Rolling back:** revert the merge and run `node builder/build.mjs`. The next install removes `builder/scriptorium.mjs` from the kit.

## Record

- Issue: `PACT-153`, step 3 of its order
- Spec, revision 1: comment `a840bf48` on `PACT-153`; its review round, with revision 2's changes: comment `0776c234`
- Test records: the Test round comments on `PACT-153`
