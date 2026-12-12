# The identity, signet and Linear specs fold into the docs

The third of five pull requests that fold `docs/spec/` into the living docs (PACT-269). Eight spec files go: 0010, 0012, 0024, 0026, 0032, 0033, 0034 and 0035. No behaviour changes.

- **What only a spec said** is now in `docs/agent-identity.md`, `docs/signet.md`, `docs/linear-app.md`, `docs/install.md`, `docs/reference.md` and `docs/threat-model.md`.
- **The reasons and rejected options** are in five new ADRs, 0202 to 0206.
- **Two stale lines are corrected:** how the guard rewrites a `git` write in Antigravity, and which tools share the key store.
- **In the tools, the guard, the gate, the builder and the tests,** only comments change: they no longer cite a spec.
- **Left alone:** the places where a doc and the code don't say the same thing about a control. They are on the tracker for the owner, and neither side changes here.
- Logs that linked a removed spec now link to it at `ea956b7e`.

**Rolling back:** revert the merge commit. Nothing installed changes but comments.

## Record

- PACT-269: the audit table, and the work the old specs decided and nobody built.
- The review round and the Test record: comments on the pull request that carries this log.
