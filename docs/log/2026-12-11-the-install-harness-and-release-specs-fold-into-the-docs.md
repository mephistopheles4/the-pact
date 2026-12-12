# The install, harness and release specs fold into the docs

The fourth of five pull requests that fold `docs/spec/` into the living docs (PACT-269). Eight spec files go: 0006, 0007, 0008, 0009, 0018, 0023, 0029 and 0030. No behaviour changes.

- **What only a spec said** is now in `docs/install.md`, `docs/agents/install.md`, `docs/reference.md`, `docs/threat-model.md` and a new page, `docs/agents/claude-workflow.md`.
- **The reasons and rejected options** are in five new ADRs, 0207 to 0211, and in additions to 0175 and 0182.
- **Stale text is corrected:** `CONTEXT.md` called two built parts "a later ticket", the install how-to for agents still spoke of the cloud copy, and `docs/reference.md` said the Antigravity guard reads some file reads, which its hook doesn't match.
- **In the tools, the guard, the gate, the builder, the workflows and the tests,** comments no longer cite a spec. Some test titles name the issue instead, and one message inside the workflow test is reworded where it is made and where it is expected.
- **Left alone:** the places where a doc and the code don't say the same thing about a control. They are on the tracker for the owner, and neither side changes here.
- Logs and ADRs that linked a removed spec now link to it at `ea956b7e`.

**Rolling back:** revert the merge commit. Nothing installed changes but comments.

## Record

- PACT-269: the audit table, and the work the old specs decided and nobody built.
- The review round and the Test record: comments on the pull request that carries this log.
