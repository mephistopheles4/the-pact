# 2026-12-04: a command that sets a project up (`PACT-162`, first of four)

`/pact:inscribe` (`pact-inscribe` in Codex and Antigravity) asks a few questions about a project and writes its key files: what matters most, the threat model, the project's words, where work is recorded, how to run the checks, and what else is sensitive there. The pact read several of these and never helped anyone write them.

- **The command** is a prompt file, on by default, and can be listed in `commandsOff`. It shows everything before it writes, only adds to a file that exists, and commits nothing. Its description holds the word "setup", so typing `/setup` in Claude Code lists it, below the commands with "setup" in their names. Codex and Antigravity match names only, so there it is found as `pact-inscribe`.
- **A project's own sensitive work:** one sentence after the sensitive part lets a project's instructions add labels to the list. It sits outside the part's marks, so it reaches a configuration with its own labels or its own copy of the part. A project can't take a label away.
- **`~/.pact/projects.txt`:** the command adds a `done` line for the repository when it ends. Nothing reads the file yet: the one-time offer to run setup, the second pull request, does.

**Rolling back:** revert the merge, rerun `node builder/default-config.mjs`, `node builder/build.mjs` and `node cloud-sessions/gen.mjs`, and reinstall from the dry run. An older pact refuses `inscribe` in `commandsOff` or `commands`, so take it out of `~/.pact/config.json` first. The files the command wrote stay, and are the person's.

## Record

- Issue: `PACT-162`
- Spec: [0023](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0023-project-setup-and-guard-audit.md)
- The approved spec, the live runs and the Test round: comments on `PACT-162`
