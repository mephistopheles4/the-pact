# Each Codex lens runs as its own read-only Codex session

PACT-354, ticket T3 of PACT-344. On Codex, a lens or `scout` pass ran as a subagent that Codex can't hold to its tools, and the tree check, a script run before and after each pass, could only detect what it changed. The owner wanted it gone. This change moves the pact text onto `lens-run.mjs` (PACT-352, T1), which runs each pass as a read-only `codex exec`, and deletes the tree check (the lead's decisions 622 and 623).

- **`pact/review.md`, Running a lens:** on Codex, the session writes the lens's inputs as files to a new folder under the OS temp folder, runs `node ~/.pact/tools/lens-run.mjs <agent> <input-dir>`, and reads the report it prints. On a refusal it does what the `NEXT:` line says; a pass that can't run is reported as unable to run, never run as a subagent. The folder goes once the round is posted.
- **`pact/rules.md`:** the `scout` line on a harness without tool limits points to that bullet.
- **The control:** the wrapper builds the whole read-only `codex exec` itself, takes no flag from the caller, and runs only the Codex path pinned at install. The install writes no allow rule; the owner adds one at Codex's prompt for exactly that command.
- **Deleted:** `pact/tree-check.md`, its test, its install entries and every doc row naming it.
- **The retired file:** `RETIRED_HOME_FILES` in `gate/install-core.mjs` lists `.pact/tree-check.md`; every apply removes it, a plain file, or a link of which only the link goes. The dry run lists it under `Retired, removed`. C7 holds both cases, on all three OSes.
- **Residuals,** in the threat model: a session can set environment variables before the allowed command (noted on PACT-352); loopback reachable from an unelevated Windows sandbox; hosted web search for `adversarial-lens`; reads; the `bwrap` AppArmor profile on restricted Ubuntu; and the MCP drop resting on one tool-listing probe.
- **Not yet:** the manual probes on each OS; `harnesses/verified.json` waits for them.

## Record

- PACT-354 (Linear): the spec is PACT-344's document, with S4 to S6 applied to the wrapper and without an install-written allow rule or `~/.pact/lens-runs`.
