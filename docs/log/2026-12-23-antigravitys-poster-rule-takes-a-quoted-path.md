# Antigravity's poster rule takes a quoted path

PACT-390. When the home folder's path has a space, the rules teach Antigravity the poster with its path in single quotes. The allow rule matched only the path without quotes, so the taught command met no rule.

- **`posterGrantStart` in `pact/guard/github-commands.mjs`** takes the path in straight single or double quotes. It takes the path bare only where the rules teach it bare: `BARE_PATH_RE` decides both.
- **Both of Antigravity's files** get it: `command(regex:^...$)` in `settings.json` and the older form in `config.json`.
- **An install replaces the grants written before,** and removes the new ones when the poster goes off. An installer from before this change doesn't recognise the new grant, so [the rollback steps](../install.md#roll-back-to-an-older-version) turn the poster off first.
- **This changes what an allow rule accepts,** which is a spec change under `AGENTS.md`. The owner approved it on PACT-390. The gh and git rules, the guard, and the rules for Claude Code and Codex are as they were.
- **Tests.** `guard.test.mjs` runs every taught command in a home that needs quotes as well as one that doesn't. `install-identity.test.mjs` holds the rule to the same tool in the same folder: another folder, another tool, a chained command and mismatched or curly quotes don't match.

## Record

- PACT-390: the owner's decision, the lead's limits, and the Test record.
