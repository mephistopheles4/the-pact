# The install runner is callable

PACT-305, ticket 1 of PACT-303. On Windows the gate's install tests spend most of their time starting processes: about 13 for each test install, and 920 test installs in the full suite. To let the tests skip those starts, `gate/install-run.mjs` now exports `run({ argv, env, write, homedir })`, which returns the exit code.

- **The bootstrap still spawns the runner,** with the allow-listed environment and its clock. Real installs don't change, and no output line changes.
- **The file's script entry** calls `run` with the process's own arguments, environment and output.
- **`run`'s own checks:** the work-folder check still runs first, with the temp folder read from the OS. The cores' real-home checks read the real home whatever home the caller names. A second call while one runs throws.
- [ADR 0216](../adr/0216-the-install-runner-is-callable-but-only-spawned.md) amends ADR 0032: a caller other than the gate's tests keeps ADR 0032's five controls and the bootstrap's allow-listed environment, or rebuilds them.

Tickets 2 and 3 (PACT-306, PACT-307) move the install tests onto it.

## Record

- PACT-303: the spec, the security pair's spec round, and the Test record.
