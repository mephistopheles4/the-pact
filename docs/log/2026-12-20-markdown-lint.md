# The gate lints the repo's Markdown

PACT-316. Until now, CI checked nothing about the form of the repo's Markdown, and nothing ran `docs/toc.mjs --check`. Five placeholders such as `<n>` were swallowed by GitHub as HTML tags, and two docs claimed tests that don't exist.

- **The lint.** CI's `gate` job runs `markdownlint-cli2` 0.24.2 as its last step, from its own `mdlint/` folder, so its packages are not on disk while any other step runs. `.markdownlint-cli2.jsonc` turns every default off and ten rules on. Beside each rule, on or off, is its count on this tree and its reason.
- **No fixer.** `mdlint/check.mjs` takes no argument and forces `fix` off. Before each run it lints a canary that must show MD056 and MD051 caught, the defaults off, and no file changed, and refuses a config other than the one it pins, key for key.
- **The table-of-contents check** runs in the same job, right after the suite.
- **The tree** now passes both. The fixes were blank lines, six log headings moved from H3 to H2, fence languages, and the five placeholders put in code spans. No words changed.
- **The docs** say what holds now: ADR 0168 no longer claims an anchor-link test, and the README figures test no longer claims an image check. `docs/reference.md` and the `docs/toc.mjs` header no longer say nothing runs `--check`. The threat model names the linter's packages beside the type checker's.

## Record

- PACT-316 (Linear): the spec document, the Design round and the Test record are comments on the issue; the change is pull request #915.
