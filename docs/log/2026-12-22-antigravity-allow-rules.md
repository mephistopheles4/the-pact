# Antigravity allow rules in both `config.json` and `settings.json` (PACT-370)

Date: 2026-12-22
Environment: Antigravity CLI `agy 1.6.1`, Windows (`agy acp` reads `permissions.allow` in `~/.gemini/antigravity-cli/settings.json`, not `userSettings.globalPermissionGrants.allow` in `~/.gemini/config/config.json`).

## Why

- `agy acp` ignores `userSettings.globalPermissionGrants.allow` in `config.json` and reads `permissions.allow` in `~/.gemini/antigravity-cli/settings.json`, where `command(unsandboxed(regex:...))` always prompts and `command(regex:^...$)` runs without prompting in both default and auto mode.
- `agy` 1.2.2's changelog deprecates `unsandboxed(...)` rules in favor of `command(...)` across CLI, shared (`config.json`), and project configuration files, but whether `config.json` alone honors `command(regex:^...$)` in `agy` 1.6.1 without prompting the owner is **unproved**; per lead decision 801, `config.json` keeps the legacy `command(unsandboxed(regex:^...$))` form while `settings.json` uses `command(regex:^...$)`.

## Change

- `gate/install-core.mjs`: switched Antigravity's `settings.json` command grants (`gh`, `git` network, and anchored `poster.mjs`) to `command(regex:^...$)` while keeping `{ legacy: true }` (`command(unsandboxed(regex:^...$))`) for `config.json`; added `antigravityPosterGrant`, `isPosterGrant`, `replaceAllowGrants` (in-place canonical check to avoid duplicates/churn on hand-copied rules), and `antigravitySettingsAllowNext` (BOM stripping, fail-closed `null` on invalid JSON, preserves `deny`/`ask`/unknown keys, deletes empty `allow`/`permissions` without deleting `settings.json`); broadened `isIdentityGrant` to recognize both `command(regex:...)` and prior `unsandboxed(regex:...)` variants.
- `gate/install-identity.mjs`: writes Antigravity's identity grants to both `~/.gemini/config/config.json` and `~/.gemini/antigravity-cli/settings.json` (via `writeReplacing`, preserving symlinks), leaving an invalid or non-file `settings.json` untouched with a warning.
- `gate/install-run.mjs`: manages the poster grant, identity-off removal, and POSIX `read_file(...)` mirroring in both `config.json` and `settings.json`; updates `settings.json` `permissions.allow` after `hooksWill` so any `statusLine` write is preserved, and avoids duplicate backup entries.
- `gate/tests/install-identity.test.mjs`, `gate/tests/guard-install.test.mjs`: updated identity grant assertions for `command(regex:^...$)` and dual-file writes/removals, and added tests for hand-copied takeover without duplicates, BOM stripping, invalid JSON fail-closed behavior, and deleting empty `permissions`.
- `docs/agent-identity.md`, `docs/install.md`: updated to reflect dual-file writes and `command(regex:^...$)`.

## Not changed

- The two `athanor` rules in `~/.gemini/antigravity-cli/settings.json` were approved separately by the owner and are untouched by this ticket.
- Codex over ACP (`~/.codex/rules/*.rules`) was not tested in this session.
