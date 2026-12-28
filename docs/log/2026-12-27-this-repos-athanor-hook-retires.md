# This repo's athanor hook retires

PACT-497. The pact now installs a hook that sends any repo's test runs through athanor, so this repo's own copy is deleted, with the two files that started it and its test. The pact's hook reads `athanor.json`, so it holds `fast`, `full` and `changed` runs here, in Codex too.

- **What goes:** the check on text typed into a running program in Antigravity, and the reminder on a machine without the athanor tool. The old hook also caught other spellings of the same run, such as `node ./gates/tests/run.mjs fast` or a flag before the tier; the pact's hook matches a command as `athanor.json` writes it, so those go ahead. `node gates/tests/run.mjs changed --list` on the host is refused now; `athanor run changed "--" --list` does it.
- **What stays:** a change that adds a hook here is still read closely, since it would run in every session opened here before the permission check. A short test holds this repo's own `athanor.json`, so a broken setting shows.
- **Seen live:** in Claude Code on Windows, after an install from main with the tool on, `node gates/tests/run.mjs changed --list` was refused with the pact's own text. In Codex and Antigravity it is installed and not seen live; Codex runs it only once `pact-athanor` is trusted in `/hooks`.

**Rolling back:** revert the merge. Open sessions pick the old hook up on their next shell call.

## Record

- PACT-497: the spec and the Test record.
