# Each Codex lens runs as its own read-only Codex session

PACT-354, ticket T3 of PACT-344. On Codex, a lens or `scout` pass ran as a subagent that Codex can't hold to its tools, and the tree check, a script run before and after each pass, could only detect what it changed. The owner wanted it gone: each pass now runs as a separate `codex exec` with a read-only sandbox, so the operating system refuses its writes. The owner refused an allow rule for it ("No, prompt each time"), and the launcher tool of PR #946 was closed, so the command is plain and the owner approves each run.

- **`pact/review.md`, Running a lens:** on Codex, the session writes the lens's inputs and a prompt file (the agent's `developer_instructions`, then the input paths) to a new folder under the OS temp folder, runs `codex exec --sandbox read-only --ephemeral --ignore-rules --ignore-user-config --disable apps --disable plugins -c approval_policy="never"` with the agent's model and effort, `web_search` `live` for `adversarial-lens` and `disabled` for the rest, and on Windows the owner's `windows.sandbox` value, and reads `report.md`. A pass that can't run is reported as unable to run, never run as a subagent. The folder goes once the round is posted.
- **`pact/rules.md`:** the `scout` line on a harness without tool limits points to that bullet.
- **Deleted:** `pact/tree-check.md`, its test, its install entries and every doc row naming it.
- **The retired file:** `RETIRED_HOME_FILES` in `gate/install-core.mjs` lists `.pact/tree-check.md`; every apply removes it, a plain file, or a link of which only the link goes. The dry run lists it under `Retired, removed`. C7 holds both cases, on all three OSes.
- **Residuals,** in the threat model: loopback reachable from an unelevated Windows sandbox; hosted web search for `adversarial-lens`; reads; the `bwrap` AppArmor profile on restricted Ubuntu; the MCP drop resting on one tool-listing probe; and one approval prompt per pass, so a wrong flag is caught only by the owner's reading.
- **Not yet:** the manual probes of the command on each OS; `harnesses/verified.json` waits for them.

## Record

- PACT-354 (Linear): the spec is PACT-344's document, with S4 to S6 applied without the launcher, its allow rule or `~/.pact/lens-runs`.
