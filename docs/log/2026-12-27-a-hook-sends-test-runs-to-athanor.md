# A hook sends test runs to athanor

PACT-497. The rules line asks a session to run tests through athanor, and a session can forget. With the `athanor` tool on, a hook now refuses a test run that starts straight on the machine and says how to run it through athanor. It works in Claude Code, Codex and Antigravity.

- **The repo's own settings say what a test run is:** the commands in its `athanor.json`, or in the `athanor` key of its `package.json`, and `node --test` on files of the repo. With no settings, the hook says nothing.
- **It fails open, so it stays out of the guard,** which fails closed. An error, a settings file it can't read or a missing Docker lets the call go ahead. Any reason after `# host-fallback:` does too.
- **It runs on the hook runner the pact had,** with the guard's own command reader. Ticking athanor installs those three guard files, not the guard's hook.
- **A test run inside a script or `bash -c` gets past it.** The point is fewer crashes, so simple won over tight.
- **An `sh -c` command is held by its steps.** The hook first held only the last one, so grimoire's `check`, which ends in an `echo`, wasn't held. It now holds each step that runs a script. It still reads only the settings of the repo a call starts in, so a `cd` into another repo gets past it.
- **Not proved yet:** that a live session in each app shows the refusal, and the line said when Docker is off. `harnesses/verified.json` says so for each app.

**Rolling back:** untick athanor and install, then revert the merge.

## Record

- PACT-497: the spec, its approval and the Test record.
