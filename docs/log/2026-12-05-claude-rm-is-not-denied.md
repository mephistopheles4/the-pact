# 2026-12-05: a session's `claude rm` is no longer denied (`PACT-177`)

The owner took out the cleaner's deny rules on a raw `claude rm` under the trusted-machine class, the way ADR 0176 took out the stop rules: "I still want the block gone".

- **Rules:** the guard's table drops `session-remove`, so the cleaner's deny rules are the sixteen git rules, in `gate/install-core.mjs`, `gate/shared.mjs` and the builder page. [ADR 0188](../adr/0188-claude-rm-is-not-denied.md).
- **Old installs:** `Bash(claude rm *)` and `PowerShell(claude rm *)` join `RETIRED_DENY`, so the next install drops them from `settings.json` where the record lists them, with the cleaner on or off. One you wrote yourself stays.
- **Docs:** the threat model's cleaner-rules control, ADR 0148's standing, `cleaner.md`, `install.md`, `docs/agents/install.md` and `reference.md`. The field check after an apply is now `git branch -D not-a-real-branch`.
- **For the owner:** after the install, `settings.json` holds no `claude rm` rule unless you wrote one.

**Rolling back:** revert the merge and install with the cleaner on; that pact adds the pair again.

## Record

- Issue: `PACT-177`
- Spec, the security pair's reports and the Test record: comments on `PACT-177`
