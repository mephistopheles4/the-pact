# Antigravity auto-mode terminal sandbox for `node` and pact tools (PACT-351 Phase 1)

Date: 2026-12-21
Environment: Antigravity CLI `agy 1.6.1`, Windows auto mode (`enableTerminalSandbox: true`), `node` at `<H>/.mise/installs/node/26.15.0/node.exe`.

## Findings in this build session

- In Antigravity default auto mode on Windows, running `node --version` inside the terminal sandbox fails hard with `Access is denied` (`ResourceUnavailable`) because `<H>/.mise/installs/node/26.15.0/node.exe` lacks an `ALL APPLICATION PACKAGES` (`*S-1-15-2-1`) RX ACL.
- In a git worktree whose `.git` file points outside the workspace, `git` inside the Windows AppContainer sandbox fails with `fatal: gitfile does not point to a valid repository`. Per S4 stop condition 1, Phase 1 adds zero unsandboxed grants.
- Linux (WSL) and macOS live probes were not run in this session; all three OSes are covered by unit tests in `gate/tests/antigravity-sandbox.test.mjs`.
- `signet.mjs run` receives no unsandboxed grant and remains inside the terminal sandbox.

## What this session could not check (from the spec's Build probes)

- **Whether `(X)` alone is enough on the folders above `node` (and `<H>/.pact`):** not probed live on Windows AppContainer in this session; if AppContainer requires `(RX)` instead of traverse-only `(X)`, fall back to non-inheritable `(RX)` in a follow-up.
- **In-sandbox `cleaner.mjs show` run:** not probed live on Windows (primary clone or worktree) because `node.exe` is denied in this session's sandbox and this worktree's `.git` file is rejected by `git` inside the AppContainer.
- **Scratch-home `--home <tmp>` dry-run and `--apply`:** not run in this session; CI's `gate-windows` job covers applying in a temporary home. The real home was not modified.

## Change (Phase 1 — S2 only)

- `gate/install-core.mjs`: added `ANTIGRAVITY_READ_KEY`, `isAntigravityReadEntry`, `APP_CONTAINER_SID`, `isUnsafeNodeDir`, `isSystemNodeDir`, `redactHomePath`, `antigravityWindowsAclTargets`, `icaclsHasAppContainer`, `antigravitySandboxReadPlan`, `applyAntigravityWindowsAcls`, exported `isIdentityGrant`, partitioned `antigravityGrantsNext(text, wanted, isOurs)`, parsed `antigravityRead` in `parseRecord`, and added `NEXT_FOR['antigravity-acl']`.
- `gate/install-io.mjs`: added `icaclsExePath`, `readWindowsAcl`, and `grantWindowsAcl` using `%SystemRoot%\System32\icacls.exe` with `shell: false`.
- `gate/install-identity.mjs`: filtered retired `gh-app.mjs` grants from `antigravityGrantsNext`'s `removed` list when reporting.
- `gate/install-run.mjs`: wired Windows AppContainer RX/X ACL inspection (planned apply actions, never `drift`) and apply after settings, hooks, and Codex config writes (before verify), and POSIX scoped `read_file(...)` grant updates (recorded in `install.json` `entries` under `sandbox.read_file`, chained with `agOff`, backed up in `settingsBackup`, replaced on `node` upgrade, and removed when Antigravity leaves taken harnesses).
- `gate/tests/antigravity-sandbox.test.mjs`: added unit tests covering the safety guard, Windows ACL target planning, `icacls` parsing, home path redaction, Linux/macOS `read_file(...)` planning, partitioned non-clobbering `antigravityGrantsNext`, recorded POSIX node entry upgrade/removal, `applyAntigravityWindowsAcls` refusal and write ordering, and `NEXT_FOR['antigravity-acl']`.
