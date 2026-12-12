# The clef and tooling specs fold into the docs

The first of five pull requests that fold `docs/spec/` into the living docs (PACT-269). Seven spec files go: 0001, 0002, 0003, 0004, 0005, 0011 and 0017. No behaviour changes.

- **What only a spec said** is now in `docs/clef.md` ("Changing the pins" is new), `docs/coverage.md` ("The entries file" is new), `docs/reference.md` and `docs/agents/gate-tests.md`.
- **The reasons and rejected options** are in ADR 0200, which is new, and in added sections of ADRs 0104, 0168 and 0178.
- **Spec 0001 was never built.** Its text is now a document on PACT-57.
- **In the gate's code, the tests and the tools,** only comments change: they no longer cite a spec. One test title's reason text loses its cite too.
- **Corrected on the way:** the reference said one pinned model where there are two. The clef doc said no CI job runs the real server, and `gate-macos` starts it once. `docs/toc.mjs` named a test that was cut.
- ADRs and logs that linked a removed spec now link to it at `ea956b7e`.

**Rolling back:** revert the merge commit. Nothing installed changes but the comments in `clef.mjs` and `coverage.mjs`.

## Record

- PACT-269: the audit table, and the work the old specs decided and nobody built.
- The pull request that carries this log.
