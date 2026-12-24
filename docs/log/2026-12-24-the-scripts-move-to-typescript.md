# The scripts move to TypeScript

PACT-210, the fifth and sixth steps of the TypeScript move ([ADR 0234](../adr/0234-scripts-are-typescript-that-node-runs-as-it-is.md)), as one pull request. It is a rename with types: 42 scripts in `gates/`, `builder/`, `pact/tools/` and the repo's own folders go from `.mjs` to `.mts`. What installs keeps its names and its code.

- **What stays `.mjs`:** the shared guard and the hooks, which move after this, alone; the plan's own list, such as the bootstrap, `docs/toc.mjs` and the page script; and the lint's canary files, which stand for tests in the old format.
- **Two sets of names.** What reads the plain copy, such as seam A, the copy set and the builder kit's list, names `.mjs` files. What reads the commit, such as the stage and the runner's loads, names `.mts` files.
- **The builder runs in both places.** In a clone it finds the gate's scripts as `.mts`, and in the installed kit as `.mjs`.
- **The launcher's builder step checks Node's version before it loads any TypeScript.** An older Node can't load it, and would have shown an error in place of the refusal that says to update Node.
- **The guard gains two rules,** `signet-keystore-mts` and `identity-keystore-mts`, so the key store's rules match either file ending, as the rules for signet's setup and the cleaner already do.
- **The default configuration's script names the file it runs from** in its usage line, as the builder does.
- **The load check's text says what it can miss,** and two more forms have a test case: `import.meta.resolve`, and an import with a comment before its path.

## Record

- PACT-210: the plan, the review and the Test record.
