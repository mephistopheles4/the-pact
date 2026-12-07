# Spec: usage-pause hooks across harnesses — V1

Status: draft (r2, PACT-152). Incorporates Design round 1 findings from
`executability-lens`, `unstated-lens`, and `adversarial-lens`, plus the
owner's `/pact-make-it-so` picks on r1's six decision points. Slice T1
(`pact/hooks/usage-pause.mjs` + 11 tests) landed on PR #803; its r1 fixes
roll into T2. The spec counts once it is on `main`.

**Business driver:** none declared in `AGENTS.md` (flagged once per rules).
Trade-offs lean toward what is cheaper to reverse and keeps stopping decisions
with the owner.

<!-- toc -->

- [S1 Objective](#s1-objective)
- [S2 Decisions](#s2-decisions)
- [S3 Signals per harness](#s3-signals-per-harness)
- [S4 The script (`pact/hooks/usage-pause.mjs`)](#s4-the-script-pacthooksusage-pausemjs)
  - [Bounded stdin & atomic writes](#bounded-stdin--atomic-writes)
  - [Role 1: `snapshot <claude|antigravity>`](#role-1-snapshot-claudeantigravity)
  - [Role 2: `hook --harness <claude|antigravity|codex> [--weekly <0..100|off>] [--session <0..100|off>]`](#role-2-hook---harness-claudeantigravitycodex---weekly-0100off---session-0100off)
- [S5 Installer, seam A, and settings](#s5-installer-seam-a-and-settings)
  - [Seam A and copy set](#seam-a-and-copy-set)
  - [Hardened launchers (B2 path safety)](#hardened-launchers-b2-path-safety)
  - [Usage config & protected paths](#usage-config--protected-paths)
  - [Harness hook & `statusLine` merges (programmatic, decoupled from `guardOn`)](#harness-hook--statusline-merges-programmatic-decoupled-from-guardon)
- [S6 Rules, threat model, and docs](#s6-rules-threat-model-and-docs)
- [S7 Threat model notes](#s7-threat-model-notes)
- [S8 Trade-offs](#s8-trade-offs)
- [S9 Acceptance claims and tickets](#s9-acceptance-claims-and-tickets)
  - [Tickets & done-criteria](#tickets--done-criteria)
- [S10 Target environments and verification](#s10-target-environments-and-verification)
- [S11 Needs the owner](#s11-needs-the-owner)
- [S12 Rollback and stop conditions](#s12-rollback-and-stop-conditions)
  - [Rollback](#rollback)
  - [Stop conditions](#stop-conditions)
- [S13 Out of scope](#s13-out-of-scope)

<!-- /toc -->

## S1 Objective

The rules' Guard "Usage still holds" asks a session to park its work before it
passes the usage line, and `usage-pause` / `usage-pause-session` set those
lines. No hook gives a session the figure, so the guard holds only when the
session thinks to look. The owner saw a session reach 98% of its 5-hour quota
with no warning.

Success: on every harness that exposes its own quota without undocumented
service calls (Claude Code, Antigravity CLI, Codex), a session hears once per
window, before its next model call, that it has passed the 5-hour or weekly
line, with the figure, the line, and the reset time. The hook never stops a
turn: the call to cut or stop work stays the owner's.

## S2 Decisions

| # | Decision | Pick | Settled by |
| --- | --- | --- | --- |
| D1 | Where the quota comes from | Each harness's own documented signal (S3); no probe of undocumented files, endpoints, or Codex App Server | spike, PACT-152 |
| D2 | One script or one per harness | One script, `pact/hooks/usage-pause.mjs`, with `snapshot` and `hook` modes and one shared snapshot format | lead, d613 |
| D3 | `statusLine` install & wrap on Claude Code and Antigravity | Install `statusLine` programmatically in `gate/install-core.mjs` (keeping `statusLine` in `BANNED_SETTINGS` in `seam-a-core.mjs` and the static overlay). Use a fixed hardened launcher command; wrap any existing owner `statusLine` by storing the original object in `~/.pact/usage/wrap-<harness>.json` (`0600`), recording only its SHA-256 hash in `~/.pact/install.json`. On Antigravity, set `stack_with_default: true` when creating new (preserving owner fields when wrapping). Never echo live `statusLine` values in dry runs. | owner, chat (`/pact-make-it-so`, r1) |
| D4 | What the hook does past a line | Tells the session once per window and session; never denies, terminates, or asks | rules: "The call to cut or stop work over usage is mine" |
| D5 | Antigravity's 5-hour bucket ID | Undocumented; IDs naming neither a week nor five hours persist in `antigravity.json`'s `unknown` array (even when no known bucket is present). Owner captures one sanitized live Antigravity CLI payload before T4 merges so the real 5-hour ID is pinned in V1. | owner, chat (`/pact-make-it-so`, r1) |
| D6 | Antigravity bucket to model group | Most-used non-disabled bucket of each kind wins, since payloads do not map buckets to active model groups | checkpoint pick |
| D7 | Snapshot freshness & reset jitter | Ignore snapshots older than 1 hour, > 5 min in the future, or past their window's reset. Prefer fixed `reset_time` over relative `reset_in_seconds` and treat `|heard - resets_at| <= 60` s as the same window. | checkpoint pick + r1 |
| D8 | Install switch & opt-out | Own seam A flag `--usage on\|off` (split from `--compact`). `--usage` is `on` whenever either `usage-pause` or `usage-pause-session` is not `off` (and `off` on project installs). Coupled to those settings in V1 (no separate opt-out switch). | owner, chat (`/pact-make-it-so`, r1) |
| D9 | `usage-pause-session` default | Give `usage-pause-session` default `75` with `off: false` in `gate/render-core.mjs` (matching `usage-pause`), refreshing `builder/default-config/`, Scriptorium toggle, and amending ADR 0142, so 5-hour nudges are active out of the box rather than silently off. | owner, chat (`/pact-make-it-so`, r1) |
| D10 | Threshold storage for Codex `/hooks` trust stability | Installer writes `~/.pact/usage/config.json` (`{ schema: 1, weekly, session }`, hashed in `.pact/install.json`); `usage-pause.mjs hook` reads thresholds from it (CLI `--weekly`/`--session` override for tests). Hook commands stay constant across threshold edits so Codex `/hooks` trust survives. | owner, chat (`/pact-make-it-so`, r1) |

## S3 Signals per harness

| Harness | Signal | Exact shape | Notes |
| --- | --- | --- | --- |
| Claude Code | `statusLine` command stdin | `rate_limits.five_hour` / `rate_limits.seven_day`: `{ used_percentage: number (0..100), resets_at: number (epoch s) }` | Subscription accounts only, after first reply; hooks carry no quota. Subagents carry `agent_id` (suppressed). |
| Antigravity CLI | `statusLine` command stdin (`docs/cli/statusline`) | `quota.<bucketId>`: `{ remaining_fraction: number (0..1), reset_time?: ISO-8601, reset_in_seconds?: number, disabled?: boolean }` | CLI only (App, IDE, and headless `-p` run no status line; they read a CLI snapshot if < 1 h old). Docs show `gemini-weekly`; `remaining_amount` has no documented total and is ignored in V1 (S13). Hooks expose no subagent field (V1 harness limit). |
| Codex | Session transcript JSONL at hook's `transcript_path` (`string \| null`) | Top-level JSONL line: `{ type: "event_msg", payload: { type: "token_count", rate_limits: { primary?: Window, secondary?: Window } } }` where each `Window` has `{ used_percent: number (0..100), window_minutes: number, resets_at: number (epoch s) }` | Map `window_minutes === 300` -> `five_hour`, `window_minutes === 10080` -> `weekly` regardless of `primary`/`secondary` slot. OpenAI calls the format unstable; `rate_limits` may be `null` in `codex exec`. Hooks expose no subagent field (V1 harness limit). App Server `account/rateLimits/read` is out of scope (D1). |

## S4 The script (`pact/hooks/usage-pause.mjs`)

Node 24 or later, ESM, `node:` built-ins only. Never makes a network call. On
any error, exits `0` with no output.

### Bounded stdin & atomic writes

- Drain stdin with a hard byte cap (`1 MiB` for `snapshot`, `8 MiB` for `hook`,
  matching `pact/guard/*.mjs`); if exceeded, exit `0` quietly without parsing.
- `writeWhole(path, text, mode?)` writes `<path>.<pid>.tmp` then renames over
  `<path>`, unlinking the `.tmp` file in a `catch` block if `renameSync` fails
  (e.g. Windows `EPERM` during concurrent reads).

### Role 1: `snapshot <claude|antigravity>`

1. Read raw stdin into a `Buffer` (capped at 1 MiB).
2. Inside an isolated `try/catch` (never blocking step 3 on non-JSON or missing
   quota — preserves turn-0 / API-key status lines):
   - Parse JSON; extract `five_hour`, `weekly`, and `unknown` (capped at 16
     IDs matching `/^[A-Za-z0-9._-]{1,64}$/`).
   - For Antigravity: skip `disabled === true`; read `remaining_fraction` in
     `[0, 1]` (`used_pct = round((1 - f) * 100)`); prefer valid ISO
     `reset_time` over `now() + reset_in_seconds`; pick the highest `used_pct`
     per window kind; collect unmatched valid IDs in `unknown`.
   - Write `<pact home>/usage/<harness>.json` when `five_hour !== null`,
     `weekly !== null`, or `unknown.length > 0`:
     `{ schema: 1, harness, at, five_hour, weekly, unknown }`. Store no `email`
     or other account field.
3. If `<pact home>/usage/wrap-<harness>.json` exists and holds a non-empty
   string `command`:
   - Spawn `spawnSync(wrapped.command, { shell: true, input: rawBuf, timeout: 4500, windowsHide: true, maxBuffer: 1024 * 1024 })`.
   - If `res.stdout` is non-empty, write it verbatim to `process.stdout`
     (`process.stdout.write(res.stdout)` — no extra newline). Swallow child
     errors/timeouts and exit `0`.

### Role 2: `hook --harness <claude|antigravity|codex> [--weekly <0..100|off>] [--session <0..100|off>]`

1. Parse `--harness` explicitly (required for Codex disambiguation since Claude
   Code and Codex share snake_case `hook_event_name`/`session_id`/`transcript_path`;
   if omitted, keep inference between Antigravity `hookEventName` and Claude
   `hook_event_name` for backward compatibility).
2. Resolve thresholds: CLI `--weekly`/`--session` override; otherwise read
   `<pact home>/usage/config.json` (`{ schema: 1, weekly: 0..100|null, session: 0..100|null }`).
   If both are `null`, exit `0` quietly.
3. Validate harness event and session ID (`SESSION_RE = /^[A-Za-z0-9_-]{1,64}$/`):
   - `claude`: `UserPromptSubmit` or `PostToolUse`; skip if `input.agent_id != null`; ID is `input.session_id`.
   - `antigravity`: `PreInvocation`; ID is `input.conversationId`.
   - `codex`: `UserPromptSubmit` or `PostToolUse`; ID is `input.session_id`.
4. **Codex transcript refresh (when `harness === 'codex'`):**
   - Skip re-reading if `<pact home>/usage/codex.json` exists and `now - snap.at < 10` (performance throttle on repeated `PostToolUse` calls).
   - Otherwise, if `typeof input.transcript_path === 'string'`, open it once,
     verify `fstatSync(fd).isFile()`, read at most the last `256 KB`, drop the
     partial first line when `start > 0`, and scan lines backwards with
     `JSON.parse`.
   - Accept **only** exact top-level `{ type: "event_msg", payload: { type: "token_count", rate_limits: { ... } } }` records (never regex-scanning raw text or walking tool-output fields). Extract `primary` and `secondary` entries with `window_minutes` in `{300, 10080}`, `used_percent` in `[0, 100]`, and integer `resets_at` in `(0, 1e11)`, and write `<pact home>/usage/codex.json`.
5. Read `<pact home>/usage/<harness>.json`. Validate `snap.at` is a finite
   integer with `now - snap.at <= 3600` and `snap.at <= now + 300`.
6. For each enabled window (`five_hour`, `weekly`): validate `used_pct` in
   `[0, 100]` and `resets_at` in `(now, 1e11)`. If `used_pct >= limit` and
   `!(typeof heard[kind] === 'number' && Math.abs(heard[kind] - resets_at) <= 60)`:
   record `next[kind] = resets_at` and queue the window's sentence.
7. If any window fired:
   - Write `<pact home>/usage/sessions/<harness>-<sid>.json` via `writeWhole`,
     and opportunistically prune session files in that folder older than 30
     days (quiet on error).
   - Emit only fixed prose + numeric percentages/limits + ISO reset timestamps
     (never interpolating bucket IDs or payload text):
     - `claude` and `codex`: `{ hookSpecificOutput: { hookEventName: event, additionalContext: text } }`.
     - `antigravity`: `{ injectSteps: [{ systemMessage: { systemMessage: text } }] }` (no `terminationBehavior`).

## S5 Installer, seam A, and settings

### Seam A and copy set

- Split `PACT_HOOKS` in both `gate/seam-a-core.mjs` and `gate/install-core.mjs`
  by switch: `compact-handoff` requires `--compact on`; `usage-pause` requires
  `--usage on`.
- Add required `--usage on|off` flag to `gate/seam-a-core.mjs` (validated
  identically to `--compact`: never defaults, once only, exact lowercase
  `on`/`off`). In `gate/install-run.mjs`, `--usage` is `on` when home install
  has `weekly !== null || session !== null` (computed from rendered values,
  where both default to `75` unless set to `false`), and `off` on project
  installs or when both are `off`.
- **Keep `statusLine` in `BANNED_SETTINGS`** in both `gate/seam-a-core.mjs`
  and `gate/install-core.mjs`. `pact/settings.overlay.json` and
  `gate/settings-allowlist.json` never contain `statusLine` or `usage-pause`
  hooks.

### Hardened launchers (B2 path safety)

- On Windows, when `--usage on`, the installer generates
  `<pact home>/hooks/usage-pause.cmd` (paralleling `guardLauncherText` in
  `gate/install-core.mjs:1972`): clears `ERRORLEVEL` and `NODE_OPTIONS`, sets
  `NoDefaultCurrentDirectoryInExePath=1`, invokes `node` (or the pinned
  absolute Node path on Claude Code when the `gh` environment is active) on
  `"%~dp0usage-pause.mjs" %*`, and exits `0` on failure without printing.
  Applies `checkGuardHome` (refusing non-Windows Node into a Windows home) and
  `WIN_PATH_BAD` / `WIN_PATH_UNQUOTED_BAD` path validation.
- On POSIX, commands invoke `/usr/bin/env -u NODE_OPTIONS node '<script>' ...`
  (single-quoted path).

### Usage config & protected paths

- When `--usage on`, the installer writes `~/.pact/usage/config.json`
  (`{ schema: 1, weekly, session }`, `0600` on POSIX) and records its SHA-256
  in `~/.pact/install.json` for `entryDrift`; when `--usage off`, removes
  `config.json` (leaving snapshots/session files untouched).
- Add `usage` to `isProtected` in `gate/install-core.mjs:2683`
  (`blocks|presets|backups|handoffs|usage|source`).

### Harness hook & `statusLine` merges (programmatic, decoupled from `guardOn`)

- Non-Claude hook and settings merges run whenever `guardOn || usageOn`
  (decoupled from `switches.length > 0` in `gate/install-run.mjs`).
- **Claude Code (`~/.claude/settings.json`):**
  - `claudeUsageHooksPlan` (parallel to `claudeGuardPlan`) merges one group
    each into `hooks.UserPromptSubmit` and `hooks.PostToolUse` (exec form:
    `System32\cmd.exe /d /c call <usage-pause.cmd> hook --harness claude` on
    Windows; `/usr/bin/env -u NODE_OPTIONS node <usage-pause.mjs> hook --harness claude`
    on POSIX; `timeout: 15`), recognized by `isClaudeUsageHook` so
    `liveSettingsLines` never emits false warnings and user hooks stay intact.
  - `statusLinePlan` merges `statusLine: { type: "command", command: "<fixed snapshot claude launcher>", ...preservedPadding }`.
    - If live `statusLine` already matches the pact's fixed command: idempotent
      no-op (no double wrap); `entryDrift` checks live `statusLine` and
      `wrap-claude.json` hash against `.pact/install.json`.
    - If live `statusLine` is an owner entry on first wrap: write the exact
      live `statusLine` object to `~/.pact/usage/wrap-claude.json` (`0600`),
      record only its SHA-256 hash and the pact's `statusLine` entry in
      `.pact/install.json`.
    - On `--usage off` or removing Claude from `harnesses.install`: restore
      `wrap-claude.json` verbatim into `statusLine` (or delete `statusLine` if
      no wrap file exists) and delete `wrap-claude.json`.
    - `liveSettingsLines` keeps warning on any live `statusLine` unless
      `--usage on` and the live value equals the pact's expected entry.
- **Antigravity (`~/.gemini/config/hooks.json` and `~/.gemini/antigravity-cli/settings.json`):**
  - Add optional `settings: { file, format }` part to `harnesses/known.json`
    (Antigravity: `"settings": { "file": "~/.gemini/antigravity-cli/settings.json", "format": "antigravity" }`)
    and `PARTS` in `gate/harnesses.mjs` (validated with `.json`, home-relative,
    non-secret-store, non-worktree).
  - Add `.gemini/antigravity-cli/settings.json` to `MERGED_FILES`,
    `mergedFiles`, `ownFiles`, `settingsBackup`, `throughHomeLink`, strict JSON
    parsing (`readSettings`), `entryDrift`, and `docs/install.md` "Undo an apply".
  - Merge `pact-usage` -> `PreInvocation` group into `~/.gemini/config/hooks.json`
    (`timeout: 15`, hardened Windows `cmd.exe /d /c call` or POSIX `/usr/bin/env`
    command string with `hook --harness antigravity`).
  - Merge `statusLine` into `~/.gemini/antigravity-cli/settings.json` with
    `stack_with_default: true` (preserving owner fields when wrapping) using
    the same `wrap-antigravity.json` (`0600`), hash-only install record,
    drift check, and restoration rules as Claude Code.
- **Codex (`~/.codex/hooks.json`):**
  - Merge `UserPromptSubmit` and `PostToolUse` entries into `hooks` with
    `statusMessage: "pact-usage"`, `timeout: 15`, hardened launcher command
    string (`... hook --harness codex ; exit $LASTEXITCODE` on Windows,
    `/usr/bin/env -u NODE_OPTIONS node ... hook --harness codex` on POSIX).
    No `statusLine`.
  - When a Codex `pact-usage` entry is added or changed, dry run and apply
    print `CODEX_USAGE_TRUST_LINE`:
    `Codex: open /hooks and trust pact-usage; until then Codex skips usage nudges.`
- **Dry-run no-echo invariant:** Dry runs name only the key (`statusLine`) in
  fixed prose (e.g. `WARN: settings.json holds statusLine; --apply wraps it and keeps a copy for restoration (inspect it in settings.json).`) and **never**
  print any live `statusLine` command text.

## S6 Rules, threat model, and docs

- **Rules & defaults:** `usage-pause` text stays unchanged (ADR 0142). Setting
  `usage-pause-session` default to `75` with `off: false` (D9) updates
  `gate/render-core.mjs`, `builder/scriptorium.mjs`, refreshes
  `builder/default-config/` via `node builder/default-config.mjs`, and adds an
  ADR amending ADR 0142 (indexed in `docs/adr/README.md`).
- **Rule reasons:** Add one entry in `docs/rule-reasons.md` explaining what the
  usage-pause hook covers beyond the prose Usage guard.
- **Threat model:** Update `docs/threat-model.md` (B1 Codex transcript reader,
  B2 hardened usage-pause launcher, B3 programmatic `statusLine` + Antigravity
  `settings.json` merge & `wrap-<harness>.json` hash drift, B4 dry-run no-echo,
  and updating line 126's "Usage holds only as a rule") and keep
  `docs/threat-entries.json` in sync.
- **Install & reference docs:** Update `docs/reference.md`, `docs/install.md`
  (files under `~/.pact/usage/`, `statusLine` wrap & restoration, rollback
  steps, "Undo an apply" manifest whitelist for `.gemini/antigravity-cli/settings.json`,
  and session-file 30-day pruning), and `docs/agents/install.md` (including
  post-install live field checks for Claude Code, Antigravity CLI with
  `unknown` inspection, and Codex `/hooks` trust).
- **In-same-change builds:** Run `node builder/build.mjs` (needed because
  `harnesses/known.json`, `gate/harnesses.mjs`, and Scriptorium change),
  `node builder/default-config.mjs`, and `node docs/toc.mjs`.

## S7 Threat model notes

- **B1 (Text into a session):** Codex `transcript_path` holds outside text from
  clones/PRs/pages. Opening once with `fstatSync(fd).isFile()`, tailing 256 KB,
  and accepting only exact top-level `event_msg`/`token_count` JSONL records
  with strict numeric bounds prevents tool-output spoofing. Stdin is capped
  (`1 MiB` snapshot / `8 MiB` hook). Hook outputs print only fixed prose,
  numbers, and ISO timestamps — never bucket IDs or payload text.
- **B2 (Code that runs):** Hardened `.cmd` launchers (`NoDefaultCurrentDirectoryInExePath=1`,
  cleared `NODE_OPTIONS`) on Windows and `/usr/bin/env -u NODE_OPTIONS node` on
  POSIX prevent cloned-repo `node.exe`/preload hijacking on every harness.
  Fixed `statusLine.command` + JSON `wrap-<harness>.json` eliminates shell
  command injection, double evaluation, and self-wrap loops.
- **B3 (Merges and installs):** `statusLine` stays in `BANNED_SETTINGS` in
  `seam-a-core.mjs` and the static overlay. Antigravity's
  `~/.gemini/antigravity-cli/settings.json` gets full `MERGED_FILES`,
  `throughHomeLink`, strict JSON, pre-apply backup, and `entryDrift` checks.
  `wrap-<harness>.json` is hashed in `.pact/install.json` so post-install
  tampering halts `--apply` as drift.
- **B4 (What leaves the machine):** Dry-run output never echoes live
  `statusLine` values; `.pact/install.json` stores only a SHA-256 hash of
  `wrap-<harness>.json`, never the live owner command text; snapshots store no
  `email` or account fields.
- **Hardening note (not built, limit 0):** Local MACs/signatures on
  `~/.pact/usage/` snapshots/session files have no in-scope attacker beyond
  `The pact gets loosened` (`~/.pact` is already writable).

## S8 Trade-offs

| Pull | Side taken | Driver |
| --- | --- | --- |
| Reliability vs Compatibility: fresh status-line quota replaces owner's line | Programmatic merge + `0600` JSON wrap file + verbatim restoration (D3) | Cheaper to reverse; owner approved in r1 |
| Functional suitability vs Safety: block at the line vs only tell | Only tell once per window (D4) | Rules keep stopping calls with the owner |
| Coverage vs Stability: Codex transcript format is unstable | Read exact top-level `token_count` envelope, quiet on mismatch | Wrong parse costs a missing nudge, never a block |
| Discoverability vs Privacy: dry-run visibility vs live `statusLine` secrets | Fixed key-only dry-run warning + hash-only in `install.json` | Prevents live command secrets from reaching logs/records |
| 5-hour coverage vs Render stability: default `usage-pause-session` | Default `75` with `off: false` (D9) | Triggering bug was an unwarned 98% 5-hour run; owner approved in r1 |

## S9 Acceptance claims and tickets

- **C1–C9** (done in T1, `gate/tests/usage-hook.test.mjs`): Claude & Antigravity
  snapshots, bad/missing input, under/past line, once per session/window, new
  window re-fires, stale/reset ignored, Claude subagent ignored, both windows
  in one message.
- **C10 (T2):** Codex `--harness codex` reads newest top-level `event_msg`/
  `token_count` in 256 KB tail (`window_minutes` 300 & 10080), rejects nested
  tool-output spoofs and non-regular files, throttles re-reads within 10 s,
  handles `null`/unreadable `transcript_path` quietly, and emits
  `hookSpecificOutput.additionalContext`.
- **C11 (T2):** Antigravity prefers `reset_time` over `reset_in_seconds`,
  deduplicates `resets_at` within ±60 s, persists `unknown`-only snapshots,
  cleans `.tmp` on rename failure, allows `_` in `SESSION_RE`, prunes > 30-day
  session files, caps stdin, and bounds `snap.at`/`used_pct`/`resets_at`.
- **C12 (T3):** `snapshot` reads raw stdin once, writes snapshot in isolated
  `try/catch`, reads `wrap-<harness>.json`, runs wrapped command (including
  quotes/pipes/spaces and turn-0 no-quota stdin) under 4.5 s timeout, forwards
  stdout verbatim, and exits 0 quietly on child failure/timeout.
- **C13 (T4):** Seam A enforces required `--usage on|off`, splits `PACT_HOOKS`
  between `--compact` and `--usage`, and keeps `statusLine` refused in
  `BANNED_SETTINGS` (one bad case for the family).
- **C14 (T4):** Installer wires Claude (`settings.json` hooks + `statusLine`),
  Antigravity (`hooks.json` + `~/.gemini/antigravity-cli/settings.json` with
  `stack_with_default: true` and `throughHomeLink`/backup/drift), and Codex
  (`hooks.json` with `statusMessage: "pact-usage"` + `CODEX_USAGE_TRUST_LINE`),
  using hardened Windows `.cmd` / POSIX `env -u NODE_OPTIONS` launchers and
  `~/.pact/usage/config.json`, independent of `guardOn`.
- **C15 (T4):** Wrapping stores live `statusLine` in `wrap-<harness>.json`,
  records only its hash in `install.json`, never echoes live command text in
  dry runs, is idempotent on re-apply, halts on post-install drift, and
  restores the owner's `statusLine` byte for byte on `--usage off` or harness
  removal.
- **C16 (T4/T5):** `usage-pause-session` defaults to `75` (`off: false`) in
  `render-core.mjs`, `builder/default-config/`, Scriptorium, and ADR; docs,
  `rule-reasons.md`, `docs/threat-model.md`, `docs/threat-entries.json`,
  `builder/build.mjs --check`, `docs/toc.mjs --check`, and `typecheck/check.mjs`
  all pass.

### Tickets & done-criteria

| Ticket | Scope | Done criteria |
| --- | --- | --- |
| **T1** (done, PR #803) | Initial `usage-pause.mjs` + C1–C9 tests | `athanor run` pass, `typecheck/check.mjs` pass, CI 3 jobs pass |
| **T2** | Codex reader + r1 script fixes (C10, C11) | `--harness`, `config.json` read, Codex JSONL parser, `reset_time` jitter fix, stdin cap, bounds, pruning; C1–C11 green in `athanor run` + `typecheck/check.mjs` |
| **T3** | Shell-safe status-line wrap (C12) | `wrap-<harness>.json` execution, turn-0 pass-through, 4.5 s timeout, spaces/metacharacters test; C12 green in `athanor run` + `typecheck/check.mjs` |
| **T4** | Seam A, installer, launchers, `usage-pause-session` default (C13–C16) | `--usage on\|off`, `BANNED_SETTINGS` intact, hardened launchers, Antigravity `settings.json` wiring, Codex trust notice, `default-config.mjs`, `builder/build.mjs --check`, throwaway `--home` E2E step; `athanor run` + `typecheck/check.mjs` + CI 3 jobs pass |
| **T5** | Docs, threat model, ADR, live field checks (C16) | `docs/threat-model.md`, `docs/threat-entries.json`, `docs/rule-reasons.md`, `docs/reference.md`, `docs/install.md` (rollback + undo), `docs/agents/install.md` (field checks), ADR amending 0142, `docs/toc.mjs --check`; CI 3 jobs pass |

## S10 Target environments and verification

- **Targets:** Windows 11 (`cmd.exe` + PowerShell), macOS, Linux; Node 24+;
  Claude Code CLI/Desktop, Antigravity CLI (plus App/IDE reading CLI
  snapshots), Codex CLI.
- **Dev/CI vs target differences:** CI and `athanor` run headless without live
  harness binaries, interactive `/hooks` trust, or live `statusLine` ticks;
  Windows differs in `PATH` CWD lookup, `cmd.exe` `%VAR%` expansion, spaces in
  profile paths, and `renameSync` `EPERM` contention.
- **Required checks:**
  - `athanor run` (full suite) after final edits on every ticket;
  - `node typecheck/check.mjs` after any script change outside `gate/tests/`;
  - `node builder/build.mjs --check` and `node builder/default-config.mjs` (in T4);
  - `node docs/toc.mjs --check` after doc heading changes;
  - CI's three jobs (`gate`, `gate-macos`, `gate-windows`) passing on reviewed head.
- **One end-to-end step (T4):** Run `node gate/install.mjs --home <tmp>` dry
  run + `--apply` into a throwaway home containing `.claude/settings.json`
  (with a quoted/piped custom `statusLine`), `.codex/`, `.gemini/config/`, and
  `.gemini/antigravity-cli/settings.json`; execute the installed launchers for
  `snapshot` and `hook` verifying snapshot write, wrapped stdout pass-through,
  and one-time nudge; then apply with `usage-pause: false` and
  `usage-pause-session: false` and verify byte-for-byte `statusLine` restoration
  and clean hook removal.

## S11 Needs the owner

1. **Decisions settled in r1 (`/pact-make-it-so`):** D3 (programmatic merge,
   `BANNED_SETTINGS` intact, `0600` wrap file + hash-only `install.json`,
   dry-run no-echo), D5 (live Antigravity payload capture before T4 merges),
   D8 (coupled to usage settings), D9 (`usage-pause-session` default 75,
   `off: false`), D10 (`~/.pact/usage/config.json` for Codex trust stability).
2. **Owner-only actions & timings:**
   - **Before T4 merges:** capture one sanitized live Antigravity CLI
     status-line payload (with `email` removed) or inspect
     `~/.pact/usage/antigravity.json`'s `unknown` array after running an
     interactive `agy` session, so D5's 5-hour bucket ID is pinned in V1.
   - **After T4/T5 merge:** review the dry run and approve
     `node gate/install.mjs --apply` in chat (`AGENTS.md`, Installing).
   - **Immediately after `--apply`:** open Codex `/hooks` and trust `pact-usage`
     (until trusted, Codex silently skips the hook).
   - **Before closing PACT-152:** run the post-install live field checks in
     `docs/agents/install.md` across Claude Code, Antigravity CLI, and Codex.
3. **Sign-off scope:** Editing live `~/.claude/settings.json` (`statusLine`),
   `~/.gemini/antigravity-cli/settings.json`, `~/.gemini/config/hooks.json`,
   and `~/.codex/hooks.json`, plus changing `usage-pause-session`'s default
   (ADR amending 0142).

## S12 Rollback and stop conditions

### Rollback

Before checking out a commit that predates `usage-pause` (which would delete
`~/.pact/hooks/usage-pause.mjs` while leaving `statusLine` and hooks pointing
at it):

1. Set `"usage-pause": false` and `"usage-pause-session": false` in
   `~/.pact/config.json`.
2. Run `node gate/install.mjs` (dry run) and apply at the **newer** commit;
   verify `statusLine` was restored from `wrap-<harness>.json` and the
   `usage-pause` hooks were removed from all three harnesses.
3. Follow `docs/install.md` "Roll back to an older version" (four pre-rollback
   checks) before checking out the older commit.

### Stop conditions

- Live Antigravity CLI or Codex hook/transcript schema diverges from S3/S4
  (e.g., Antigravity exposes only `remaining_amount` with no total, or Codex
  rejects `hookSpecificOutput.additionalContext`): stop and update S3/S4 before
  shipping that harness.
- Wrapping an owner's `statusLine` breaks interactive rendering or triggers
  Antigravity's 30-failure disablement: stop, roll back `statusLine` per S12,
  and revisit D3.

## S13 Out of scope

- Codex App Server `account/rateLimits/read` and any undocumented on-disk quota
  caches.
- A hard stop/block at the usage line.
- Antigravity App and IDE status surfaces (they only inherit fresh CLI
  snapshots).
- Antigravity `remaining_amount` (no documented total/unit in V1).
- Local integrity MACs/signatures on `~/.pact/usage/` snapshots or session
  files (Hardening limit 0).
