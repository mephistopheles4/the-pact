# The rules, command and Scriptorium specs fold into the docs

The last of five pull requests that fold `docs/spec/` into the living docs (PACT-269). Eight spec files go: 0014, 0015, 0016, 0019, 0020, 0021, 0022 and 0031, and with them the folder and its index. No behaviour changes.

- **What only a spec said** is now in a new page, `docs/scriptorium.md`, and in `docs/install.md`, `docs/agents/install.md` and `docs/reference.md`.
- **The reasons and rejected options** are in a new ADR, 0212, and in additions to 0044, 0065, 0066, 0070, 0147 and 0174.
- **Spec 0031 was never built.** Its text is a document on PACT-154.
- **Stale text is corrected:** `docs/install.md` said the default configuration builds sensitive work differently from the pact text. It leaves that route to the pact text.
- `AGENTS.md` no longer lists `docs/spec/` among what to read closely, since the folder is gone.
- Logs and ADRs that linked a removed spec now link to it at `ea956b7e`.

**Rolling back:** revert the merge commit. Nothing installed changes.

## Record

- PACT-269: the audit table, the full notes for this part, and the work the old specs decided and nobody built.
- The review round and the Test record: comments on the pull request that carries this log.
