# Spec: multi-harness `athanor-guard` across `.agents/hooks.json` and `.claude/settings.json`

Status: approved (`PACT-146`, Standard tier; incorporates Design round 1 and Design round 2 final fixes from `executability-lens`, `unstated-lens`, `adversarial-lens`, and `data-lens`). Counts once on `main`.

- **Business driver:** Keep local `gate/tests/` runs on `the-pact` held to `athanor` consistently across Claude Code and Antigravity without duplicating guard logic or per-session setup.
- **Trade-off:** Multi-harness coverage and zero duplication (functional suitability and maintainability) against hook load surface and fail-open ergonomics (safety and security). The side taken: keep `.claude/hooks/athanor-guard.mjs` as the single shared script wired from both `.claude/settings.json` and `.agents/hooks.json`, preserve fail-open nudge behavior (`ADR 0104`, `ADR 0175`), lock down `.agents/` against stray files/hooks, and keep Codex's separate `.codex/hooks.json` + `/hooks` trust setup out of scope for V1.

<!-- toc -->

- [S1 Objective](#s1-objective)
- [S2 Harness Discovery and Hook Wiring](#s2-harness-discovery-and-hook-wiring)
  - [Discovery across the three harnesses](#discovery-across-the-three-harnesses)
  - [`.claude/settings.json`](#claudesettingsjson)
  - [`.agents/hooks.json`](#agentshooksjson)
- [S3 Shared Guard Script Behavior (`.claude/hooks/athanor-guard.mjs`)](#s3-shared-guard-script-behavior-claudehooksathanor-guardmjs)
  - [Input parsing and shell selection (`decide`)](#input-parsing-and-shell-selection-decide)
  - [CLI entrypoint (`export async function main()`)](#cli-entrypoint-export-async-function-main)
- [S4 Documentation, `.gitignore`, and Repo Rules Alignment](#s4-documentation-gitignore-and-repo-rules-alignment)
- [S5 Threat Model & Controls](#s5-threat-model--controls)
- [S6 Acceptance Claims](#s6-acceptance-claims)
- [S7 Target Environments, Prerequisites, and Verification](#s7-target-environments-prerequisites-and-verification)
  - [Environment differences](#environment-differences)
  - [Prerequisites and verification commands](#prerequisites-and-verification-commands)
  - [Stop conditions](#stop-conditions)
- [S8 Out of Scope](#s8-out-of-scope)
- [S9 Rollback](#s9-rollback)
- [Needs the owner](#needs-the-owner)

<!-- /toc -->

## S1 Objective

Today, `the-pact` wires `athanor-guard` only in `.claude/settings.json` for Claude Code (`Bash|PowerShell`), and `.claude/hooks/athanor-guard.mjs` only parses Claude Code's `tool_name` / `tool_input` JSON and emits Claude Code's `hookSpecificOutput` JSON. Sessions running in Antigravity on this repository skip the guard silently because Antigravity discovers workspace hooks from `.agents/hooks.json` and uses Antigravity's `toolCall` / `decision` contract.

This change:
1. Extends `.claude/hooks/athanor-guard.mjs` to handle both Claude Code (`tool_name` / `tool_input`) and Antigravity (`toolCall.name` / `toolCall.args`) `PreToolUse` payloads from one shared implementation without duplicating tokenizer or classifier logic.
2. Adds `.agents/hooks.json` alongside `.claude/settings.json` so Antigravity enforces the same `athanor-guard` nudge automatically on workspace sessions, with `.agents/` locked down to `hooks.json` alone.
3. Updates repo contributor/security docs (`AGENTS.md`, `docs/agents/gate-tests.md`, `docs/agents/issue-tracker.md`, `docs/reference.md`, `docs/threat-model.md`) and `.gitignore`, and adds `gate/tests/athanor-guard.test.mjs` covering both harnesses and pinning both repo hook configs.

## S2 Harness Discovery and Hook Wiring

### Discovery across the three harnesses

| Harness | Repo-local hook file | Discovery behavior | Status in this spec |
| --- | --- | --- | --- |
| Claude Code | `.claude/settings.json` | Loaded automatically for the repo; runs `node "${CLAUDE_PROJECT_DIR}/.claude/hooks/athanor-guard.mjs"` on `PreToolUse` (`Bash|PowerShell`) | Kept as-is |
| Antigravity | `.agents/hooks.json` | Expected to load at workspace level alongside global `~/.gemini/config/hooks.json` (workspace-vs-global chaining is unverified in nested subagents and requires the live pre-merge check in S7 / C5 / Needs the owner) | Added by this spec |
| Codex | `.codex/hooks.json` (not `.agents/hooks.json`) | Codex reads `.agents/skills`, not `.agents/hooks.json`. Workspace hooks in `.codex/hooks.json` load only in trusted projects and require manual `/hooks` trust per hook hash | Out of scope for V1 (documented) |

Neither `.claude/` nor `.agents/` is in `gate/install-core.mjs`'s `isStaged` list, so neither `.claude/hooks/athanor-guard.mjs` nor `.agents/hooks.json` is ever staged or installed into `~/.claude/` or `~/.pact/`. `.gitignore` continues to ignore `settings.json` / `settings.local.json` except `!/.claude/settings.json`, and mirrors that rule for `hooks.json` / `hooks.local.json` except `!/.agents/hooks.json`.

### `.claude/settings.json`

Remains unchanged:
- Holds only the `hooks` top-level key.
- `PreToolUse` group with `"matcher": "Bash|PowerShell"`, `"type": "command"`, `"command": "node"`, `"args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/athanor-guard.mjs"]`, `"timeout": 15`.

### `.agents/hooks.json`

Uses Antigravity's named-group `hooks.json` schema (`gate/install-core.mjs` `GUARD_SHAPES.antigravity` shape) and holds only the `athanor-guard` top-level key -> `PreToolUse` -> the single hook group below:

```json
{
  "athanor-guard": {
    "PreToolUse": [
      {
        "matcher": "run_command|manage_task|send_command_input",
        "hooks": [
          {
            "type": "command",
            "command": "node -e \"Promise.all([import('node:fs'),import('node:path'),import('node:url')]).then(([f,p,u])=>{let[c]=[p.basename(p.resolve()).toLowerCase()==='.agents'&&f.existsSync('hooks.json')&&f.existsSync('.git')===false?'../.claude/hooks/athanor-guard.mjs':'.claude/hooks/athanor-guard.mjs'].filter(x=>f.existsSync(x));if(c)return(import(u.pathToFileURL(p.resolve(c)).href).then(m=>m.main()))}).catch(()=>{})\"||exit 0",
            "timeout": 15
          }
        ]
      }
    ]
  }
}
```

Design choices for the `.agents/hooks.json` command:
1. **Matcher:** `run_command|manage_task|send_command_input`, matching `gate/install-core.mjs` so commands typed into a running task (`manage_task` `send_input` or `send_command_input`) are checked alongside `run_command`.
2. **Exact working-directory resolution (no parent escape, no `.agents/.claude/` shadow):** Probed Antigravity behavior (`docs/log/2026-11-25-antigravity.md`) runs Windows hooks under `cmd /c` in the hooks file's directory (`.agents/`), whereas POSIX `sh -c` or Antigravity docs may start in the workspace root (`.`). Checking `p.basename(p.resolve()).toLowerCase()==='.agents'&&f.existsSync('hooks.json')&&f.existsSync('.git')===false` selects `../.claude/hooks/athanor-guard.mjs` only inside `.agents/` (handling Windows case variations, not matching a repo root whose own folder happens to be named `.agents`) and `.claude/hooks/athanor-guard.mjs` otherwise—never reading `.agents/.claude/` and never climbing above the repo root.
3. **Cross-shell safety:** The `-e` argument contains zero whitespace and no `$`, `` ` ``, `\`, `%`, `!`, `|`, or `<` (with `&&` strictly inside the double-quoted `-e` argument), so both Windows `cmd.exe` (`/d /s /c "..."` and `/c ...`) and POSIX `/bin/sh -c` pass it verbatim, followed by `||exit 0`.
4. **Module-type independence & fail-open scope:** `Promise.all([import(...), ...])` works regardless of `package.json` `"type"`. Both `.catch(()=>{})` (once `node` starts JS execution) and `||exit 0` (when `node` is missing on `PATH` or fails startup on an invalid `NODE_OPTIONS`) exit `0` so Antigravity's non-zero-exit fail-closed behavior does not block all repo commands. Limitation: because one portable string cannot simultaneously clear `NODE_OPTIONS` (`env -u NODE_OPTIONS` vs `set`) and disable Windows current-directory lookup (`NoDefaultCurrentDirectoryInExePath=1`) across `cmd /c` and `sh -c`, a valid `NODE_OPTIONS` preload or a planted `node` binary in `cwd` is not stripped by the command itself (mitigated for `.agents/` by the `.agents/` lockdown in S4/S5/C3; tracked as an explicit security checkpoint until `spec 0001` OS-specific `~/.pact/` launchers replace repo-local hooks).

## S3 Shared Guard Script Behavior (`.claude/hooks/athanor-guard.mjs`)

### Input parsing and shell selection (`decide`)

`decide(input, { athanorPresent, platform = process.platform } = {})` accepts plain objects and returns either `null` (pass silently) or `{ format, reason }`:

1. **Claude Code shape (`input.tool_name`):**
   - Matches when `input.tool_name === 'Bash' || input.tool_name === 'PowerShell'` and `typeof input.tool_input?.command === 'string'`.
   - Tokenizes with `segmentsOf(command, input.tool_name === 'Bash')` (Bash escaping for `Bash`; PowerShell escaping for `PowerShell`).
   - If any segment classifies as `'run'` and `await athanorPresent()` is truthy, returns `{ format: 'claude', reason: REFUSAL }`.
2. **Antigravity shape (`input.toolCall`):**
   - Matches when `input.toolCall` is a plain non-array object and `input.toolCall.args` is a plain non-array object:
     - `name === 'run_command'`: requires `typeof args.CommandLine === 'string'`; tokenizes with `[platform !== 'win32']` (`false` = PowerShell on `win32`, `true` = Bash off `win32`, matching `docs/log/2026-11-25-antigravity.md`).
     - `name === 'manage_task'`: only when `args.Action === 'send_input'` and `typeof args.Input === 'string'`; tokenizes with `[true, false]` (running process shell unknown). Read/control actions (`list`, `status`, `kill`) and any other action return `null`.
     - `name === 'send_command_input'`: requires `typeof args.Input === 'string'`; tokenizes with `[true, false]`.
   - Any other tool name, non-object `args`, or non-string command returns `null`.
   - If any shell pass yields a segment classifying as `'run'` and `await athanorPresent()` is truthy, returns `{ format: 'antigravity', reason: REFUSAL }`.
3. **Probe discipline & zero-echo:**
   - `athanorPresent()` is called only after a segment classifies as `'run'`.
   - `REFUSAL` is fixed text; no part of `command` or any error is echoed.
   - Any thrown error returns `null` (fail open).

### CLI entrypoint (`export async function main()`)

- Exported as `main` so `.agents/hooks.json`'s `import(...).then(m => m.main())` invokes it once without relying on `process.argv[1]`.
- Direct execution guard `if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();` stays intact for `.claude/settings.json` (`node "${CLAUDE_PROJECT_DIR}/.claude/hooks/athanor-guard.mjs"`).
- Reads stdin (`readFileSync(0, 'utf8')`), parses JSON, calls `decide(input, { athanorPresent: () => probeAthanor() })`:
  - `refusal.format === 'antigravity'`: writes `JSON.stringify({ decision: 'deny', reason: refusal.reason }) + '\n'` to stdout.
  - `refusal.format === 'claude'`: writes `JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: refusal.reason } })` to stdout.
  - `null` or any error: writes nothing to stdout or stderr; `process.exitCode = 0`.

## S4 Documentation, `.gitignore`, and Repo Rules Alignment

1. **`AGENTS.md`:** Update the hook-on-load notice and `Read closely:` list to include `.agents/` (whole folder) alongside `.claude/settings.json` and `.claude/hooks/`, separating Claude Code ("cloud sessions included") from Antigravity workspace hook loading (cloud sessions load `.claude/` only).
2. **`docs/agents/issue-tracker.md`:** Update "Checking out a PR counts as running it" to name `.agents/` alongside `.claude/settings.json` and `.claude/hooks/`.
3. **`docs/agents/gate-tests.md`:** Update "### The hook" to cover both `.claude/settings.json` (Claude Code) and `.agents/hooks.json` (Antigravity `run_command`, `manage_task` `send_input`, `send_command_input`), document Codex's `.codex/hooks.json` + `/hooks` trust discovery behavior (why `.agents/hooks.json` does not cover Codex), and align "Where it runs", "It is code that runs on load", "Keys stay out", and "Rolling it back" with `.agents/` and `.gitignore`.
4. **`docs/reference.md`:** Add a `.agents/` row directly beneath `.claude/` in "What's here" (`Never installed`), describing `.agents/hooks.json` and its exact key pin with present-tense rules only.
5. **`.gitignore`:** Ignore `hooks.json` and `hooks.local.json` with `!/.agents/hooks.json`, matching `settings.json` / `settings.local.json` and `!/.claude/settings.json`.
6. **`docs/threat-model.md`:** Add a concise sentence under `Code that runs` / `Text into a session` Controls noting repo-local `.agents/hooks.json` (Antigravity workspace hooks in `the-pact`, bare `node` with `||exit 0` and `.agents/` folder lock-down, guarded by the checkout/read-closely rules), leaving `Crosses`, `Scope`, and `Accepted threat classes` untouched (and avoiding the phrase `"out of scope"` in `Controls`) so `gate/tests/threat-entries.test.mjs` remains exact.
7. **`docs/spec/README.md`:** Add `0017-athanor-guard-multi-harness` at the top of "All specs".
8. **`docs/log/2026-12-01-athanor-guard-multi-harness.md`:** Write a dated close-out narrative citing short 8-char comment IDs on `PACT-146` only (no Linear URLs, links, or workspace/project IDs, per `docs/agents/issue-tracker.md`).

## S5 Threat Model & Controls

Per `docs/threat-model.md` (as at `48fa0014`):
- **Boundary (`Text into a session` / `Code that runs`):** `.agents/hooks.json` is workspace hook config loaded automatically by Antigravity on checkout/pull/rebase in `the-pact`, like `.claude/settings.json` for Claude Code (`ADR 0104`).
- **Controls:**
  - Read-closely & checkout rule (`AGENTS.md`, `docs/agents/issue-tracker.md`) extended to `.agents/` so outsiders' PRs are read as text (`gh pr diff`) and never checked out.
  - `.agents/` is pinned by `gate/tests/athanor-guard.test.mjs` (`C3`) to hold only `hooks.json` (blocking `.agents/node.cmd`/`.bat`/`.exe` or `.agents/.claude/`), and `.agents/hooks.json` is pinned to only `athanor-guard.PreToolUse` with one hook.
  - `.agents/hooks.json` uses `p.basename(p.resolve())==='.agents'` so it never shadows `.agents/.claude/` and never climbs above repo root into `../.claude/`, and appends `||exit 0` so missing `node` or crashing `NODE_OPTIONS` does not fail closed across Antigravity.
  - `.claude/hooks/athanor-guard.mjs` reads commands strictly as data, invokes `probeAthanor()` only on `'run'` segments, and writes only fixed `REFUSAL` text (zero echo, silent stdout/stderr on allow/error).
- **Residual & owner checkpoint:** Repo-local `.agents/hooks.json` invokes bare `node` without `NoDefaultCurrentDirectoryInExePath=1` or `-u NODE_OPTIONS` (matching `.claude/settings.json` in `the-pact`, unlike `~/.pact/guard/`'s OS-specific launchers in `docs/threat-model.md:220–226`), and `athanor-guard.mjs` reads stdin synchronously without an 8 MiB cap (`Hardening: 0` trade-off). Both are surfaced in `Trade-offs` and `Needs the owner`.

## S6 Acceptance Claims

- **C1 (Multi-harness decision & output format):** `.claude/hooks/athanor-guard.mjs` (`decide` and `main`) refuses guarded host runs (`gate/tests/run.mjs fast|full|changed` without `--list`, and `node --test` naming `gate/tests`, bare or behind `env`, `mise x|exec`, `npx`, `&`, `time`, `call`, `timeout`, or shell separators/subshells) for both Claude Code (`Bash`/`PowerShell` -> `hookSpecificOutput` `permissionDecision: 'deny'`) and Antigravity (`run_command`, `manage_task` `send_input`, `send_command_input` -> `{ decision: 'deny', reason }`), using platform-aware shell parsing (`platform !== 'win32'`) for `run_command` and dual-shell parsing (`[true, false]`) for typed input, while echoing nothing from the command into `reason`.
- **C2 (Allowed calls, fallbacks, fail-open & probe discipline):** `--host-fallback=<reason>` (non-empty `=` form on `fast`, `full`, or `node --test`, never on `changed` or in another segment/comment), `--list`, `athanor run`, bare `node --test`, non-matching paths, non-typing `manage_task` actions (`list`, `status`, `kill`), unknown tools, malformed JSON/args, and failing probes pass silently (`null` from `decide`; exit `0` with empty `stdout` AND empty `stderr` from `main()`, verified with canary inputs); `athanorPresent` is called only when a segment classifies as `'run'`.
- **C3 (Repo-local hook configs, folder pin & end-to-end execution):** `.claude/settings.json` keeps only `hooks` (`PreToolUse` `Bash|PowerShell` -> `${CLAUDE_PROJECT_DIR}/.claude/hooks/athanor-guard.mjs`, timeout `15`); `.agents/` holds only `hooks.json`; `.agents/hooks.json` holds only `athanor-guard` -> only `PreToolUse` -> only the single `run_command|manage_task|send_command_input` hook (`type: 'command'`, `timeout: 15`, exact `command`). Child-process runs of `.agents/hooks.json`'s exact `command` work from both `<repo>` and `<repo>/.agents` (under `cmd.exe` on Windows and `/bin/sh` on POSIX), denying when a stub `athanor` is on `PATH`, passing silently (exit `0`, empty `stdout` & `stderr`) when `athanor` is absent (using an isolated `node`-only bin directory on `PATH`), when `--host-fallback=<reason>` is passed, when the guard script is absent from `<repo>/.claude/hooks/` (and never loading `../.claude/` from `<repo>` or from a repo root named `.agents`, nor `.agents/.claude/` from `<repo>/.agents`), and failing open (`exit 0`, empty `stdout`) when `node` fails startup via invalid `NODE_OPTIONS` or missing `node` on `PATH`.
- **C4 (Docs, `.gitignore`, staging exclusion, generators & CI):** `AGENTS.md`, `docs/agents/issue-tracker.md`, `docs/agents/gate-tests.md`, `docs/reference.md`, `docs/threat-model.md`, `docs/spec/README.md`, and `.gitignore` reflect `.agents/` and `.agents/hooks.json` alongside `.claude/settings.json` and document Codex `.codex/hooks.json` discovery; `docs/log/2026-12-01-athanor-guard-multi-harness.md` records the close-out using short comment IDs only (no Linear URLs); neither `.claude/` nor `.agents/` is staged by `gate/install-core.mjs`; `docs/toc.mjs --check`, `builder/build.mjs --check`, `builder/default-config.mjs --check`, `cloud-sessions/gen.mjs --check`, `athanor run`, and CI (`gate`, `gate-macos`, `gate-windows`) pass.
- **C5 (Pre-merge live Antigravity verification & global `pact-guard` chaining):** Before merge on the PR branch, a live owner Antigravity session confirms `.agents/hooks.json` is discovered, refuses a host `run.mjs` run while `athanor` works, passes with `--host-fallback=<reason>`, and chains cleanly with global `~/.gemini/config/hooks.json` (`pact-guard`) without suppressing `agent-identity` or `cleaner` (enforcing S7 Stop Condition 1).

## S7 Target Environments, Prerequisites, and Verification

### Environment differences

| Environment | `node` | `athanor` + Docker | Antigravity (`agy` / IDE) | What runs |
| --- | --- | --- | --- | --- |
| CI (`gate`, `gate-macos`, `gate-windows`) | Node 24 | Absent | Absent | `node gate/tests/run.mjs full` (uses temp `PATH` stub `athanor` for `C3` child runs; dry-run checks) |
| Local container (`athanor run`) | Node 24 | Nested absent | Absent | Full suite inside Linux container |
| Target (owner's Windows/POSIX dev machine) | Node 24 | Installed (`>= 4121c28`) | Real `agy` / Antigravity IDE + global `~/.gemini/config/hooks.json` | Live workspace `.agents/hooks.json` discovery, `athanor-guard` nudge, and chaining with global `pact-guard` |

### Prerequisites and verification commands

- **Prerequisites:** Node 24+, Docker + `athanor >= 4121c28` for local container runs, Draft PR on GitHub for CI (`gate`, `gate-macos`, `gate-windows`).
- **Test file:** `gate/tests/athanor-guard.test.mjs` (`fast` tier; zero `install-harness.mjs` or `payload.mjs` imports; every `test(...)` backed by `#PACT-146 C<n>` with no file paths in comments).
- **Stub `PATH` rules for `C3`:**
  - Stub-`athanor` child runs prepend a temp dir containing stub `athanor` (`athanor.cmd` on Windows, `chmod 0755` `athanor` on POSIX) to non-empty absolute `PATH` segments (no trailing `:` or relative entries on POSIX, since `probeAthanor` treats them as missing).
  - Absent-`athanor` child runs of `.agents/hooks.json`'s exact `command` pass a `PATH` holding `dirname(process.execPath)` (plus `SystemRoot\System32` on Windows) when `dirname(process.execPath)` contains no `athanor` executable; whenever `athanor`, `athanor.cmd`, or `athanor.exe` exists in `dirname(process.execPath)`, the test creates a temporary bin directory holding only a `node` symlink (POSIX) or `node.cmd` wrapper pointing to `process.execPath` (Windows) and passes that directory on `PATH` instead. Empty `PATH` is reserved for direct `process.execPath` calls to `.claude/hooks/athanor-guard.mjs` and missing-`node` fail-open tests.
- **Checks run before PR ready:** `node docs/toc.mjs --check`, `node builder/build.mjs --check`, `node builder/default-config.mjs --check`, `node cloud-sessions/gen.mjs --check`, `athanor run`, and all three CI jobs on the final head.
- **Target live Antigravity check:** Nested `agy -p` probes inside an Antigravity subagent on Windows hit `STATUS_DLL_INIT_FAILED` (`-1073741502`), so live workspace verification runs directly in an owner Antigravity session before merge (confirming `.agents/hooks.json` loads, blocks a host `run.mjs` run while `athanor` is present, passes with `--host-fallback`, and chains with global `~/.gemini/config/hooks.json` `pact-guard` without suppressing `agent-identity` or `cleaner`).

### Stop conditions

- Stop and report to the owner if:
  1. Live Antigravity ignores `.agents/hooks.json`, uses a schema other than `GUARD_SHAPES.antigravity`, or suppresses global `~/.gemini/config/hooks.json` (`pact-guard`).
  2. `gate-macos` or `gate-windows` fails on unrelated tests or skip lists beyond one rerun (`docs/agents/gate-tests.md`).
  3. Any `--check` script or `athanor run` fails in a way that requires changing `docs/threat-model.md` `Crosses`/`Scope`/`Accepted threat classes` or `gate/install-core.mjs`.

## S8 Out of Scope

- Wiring `.codex/hooks.json` (Codex workspace hooks require trusted projects and manual `/hooks` trust).
- Moving neutral multi-harness payload files out of `claude/` (`PACT-147`).
- Implementing `docs/spec/0001-athanor-pact-tool.md` (`gate/install.mjs` user-home installation of `athanor`).

## S9 Rollback

Revert the PR commit (`git revert <merge-commit>`). Claude Code sessions pick up reverted `.claude/settings.json` and `.claude/hooks/athanor-guard.mjs` on their next shell call; restart any open Antigravity session if it caches workspace `.agents/hooks.json` across turns.

## Needs the owner

| Item | When | Why / Action |
| --- | --- | --- |
| Security pair review (`adversarial-lens`, `data-lens`) on spec & Test diff | Design (Rounds 1–2) & Test (Rounds 1–2) | Required by `AGENTS.md` (`Read closely:`) and `ADR 0104` for hook-on-load files |
| Checkpoint: bare `node` / inherited `NODE_OPTIONS` in `.agents/hooks.json` | Before merge (logged in Design round 1) | Portable `cmd /c` + `sh -c` string uses bare `node` with `||exit 0` (matching `.claude/settings.json`) until `spec 0001` OS-specific launchers replace repo-local hooks |
| Trade-off: `Hardening: 0` on unbounded `stdin` in `athanor-guard.mjs` | Before merge (logged in Design round 1) | Accept low-likelihood 15 s timeout risk on multi-MB tool calls or ask to add an 8 MiB stdin cap |
| Live Antigravity workspace smoke & `pact-guard` chaining check | On the PR branch before merge | Confirm `.agents/hooks.json` fires on `run_command` and `manage_task` `send_input` and does not suppress `~/.gemini/config/hooks.json` (`agent-identity` / `cleaner`) |
| Merge sign-off & Linear `PACT-146` workflow state | After CI green + PR Ready for review | Owner approves merge of hook-on-load PR and moves `PACT-146` state (`docs/agents/issue-tracker.md`) |
