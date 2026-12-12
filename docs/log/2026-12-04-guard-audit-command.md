# 2026-12-04: a command that audits a project's guards (`PACT-162`, the fourth of its four parts)

`/pact:winnow` (`pact-winnow` in Codex and Antigravity) lists a project's guards and asks of each which attacker in the threat model it stops, and whether that attacker has another open road. It sorts them into ones to consider cutting, ones to keep, and checks that catch mistakes. The person picks by number; the command changes, files and posts nothing. With no threat model it stops and names `/pact:inscribe`.

- **The command** is a prompt file, on by default, and can be listed in `commandsOff`. Its description holds the word "audit", so typing `/audit` in Claude Code lists it. Codex and Antigravity match names only.
- **The rule for new work, "A guard names its attacker",** sits in Cost limits beside "The security bar". A guard is added only against an attacker the threat model places in scope. With a threat model, work on the sensitive list no longer earns a guard just for being on the list; with none, only that work does. The rule sits outside the table a configuration can replace, so it still holds when you or a project use your own Cost limits table.
- **The Hardening row** points to that rule, so the test is written once. The presets and the default configuration had an older wording that pointed to a definition no longer there. Their "At the limit" now says "Reported as a note", as the pact text does.

A table you saved yourself keeps its old Hardening row until you save it again from Scriptorium.

**Rolling back:** revert the merge, rerun `node builder/default-config.mjs`, `node builder/build.mjs` and `node cloud-sessions/gen.mjs`, reinstall from the dry run, and paste the reverted `cloud-sessions/cloud-setup-wrapper.sh` into the cloud environment's setup field. An older pact refuses `winnow` in `commandsOff` or `commands`, so take it out of `~/.pact/config.json` first.

## Record

- Issue: `PACT-162`
- Spec: [0023](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0023-project-setup-and-guard-audit.md), S5 and S6
- The live runs and the Test round: comments on `PACT-162`
