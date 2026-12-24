# Every harness reads a project's settings

PACT-443. A project install's settings reached Claude Code alone. The work file now sends a session in any harness to them. [ADR 0236](../adr/0236-one-project-settings-file-read-by-every-harness.md) holds the decision and what was weighed.

- **The rules:** one item in `pact/rules.md`, under "Doing the work". `pact/review.md` hands lenses the rows that hold in the project, as they stood at the base.
- **The install** writes the same two files with the same bytes. Its dry run says how each harness gets the file.
- **The threat model** takes a settings file from a cloned repository into "The pact gets loosened", for every harness.

**Not seen live:** no Codex or Antigravity session was run, so nobody has seen either app follow the line. The tests show that the line reaches the work file each harness gets, not that a model acts on it.

**Rolling back:** revert the merge commit and install. Nothing in any project changes.

## Record

- PACT-443: the spec, its two review rounds, the approval and the Test record.
