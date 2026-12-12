# The cleaner specs fold into the docs

The second of five pull requests that fold `docs/spec/` into the living docs (PACT-269). Five spec files go: 0025, 0027, 0028, 0036 and 0037. No behaviour changes.

- **What only a spec said** is now in `docs/cleaner.md`, with one line each in `docs/install.md` and `docs/threat-model.md`.
- **The reasons and rejected options** are in ADR 0201, which is new, and in added sections of ADRs 0124, 0187, 0189 and 0198.
- **In the tool, the renderer and the tests,** only comments change: they no longer cite a spec.
- **Left alone:** the places where `docs/cleaner.md` and `cleaner.mjs` don't say the same thing. They are on the tracker for the owner, and neither side changes here.
- ADRs and logs that linked a removed spec now link to it at `ea956b7e`.

**Rolling back:** revert the merge commit. Nothing installed changes but comments in `cleaner.mjs`.

## Record

- PACT-269: the audit table, and the work the old specs decided and nobody built.
- The review round and the Test record: comments on the pull request that carries this log.
