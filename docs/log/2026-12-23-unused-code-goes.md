# Unused code goes

PACT-394. After the empty `familiars/` folder went, the owner asked what else sat unused, and chose rows 2 to 6 of the list on the issue.

- **Test leftovers.** The 11 saved review comments in `gates/tests/fixtures/dispositions/`, and the parity test's helpers in `gates/tests/gate-run.mjs`.
- **Names nothing called.** `INSTALL_FILES` and `guardFormatOf` in `gates/install-core.mjs`, `setMode` in `gates/install-io.mjs`, `isLabel` and `isSigned` in `pact/tools/poster.mjs`. The poster's schema still checks labels and signers.
- **Functions only tests called.** `identityPinApp` and `githubRewrites` in `gates/install-core.mjs`. Their cases now test `identityPin` and `githubRewritesFromGit`, which the install calls. Two cases went with the old functions: a pin with no Claude app is valid to `identityPin`, and the include case compared the two ways of counting.
- **`HOOK_EVENTS`** is now a plain list in the one test that read it.
- **`SECURITY.md`** no longer says that a pinned copy of grimoire's check script runs at every install. That copy went in `5d881014`.

## Record

- PACT-394: the list, the owner's choice, the Test round and the Test record.
