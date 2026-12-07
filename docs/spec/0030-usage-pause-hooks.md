# Spec: usage-pause hooks across harnesses — V1

Status: approved (r2, PACT-152), with D3 as proposed. T1 landed with the
draft; T2 and T3 land with r2; T4 and T5 follow, each in its own session.

<!-- toc -->

- [S1 Objective](#s1-objective)
- [S2 Decisions](#s2-decisions)
- [S3 Signals per harness](#s3-signals-per-harness)
- [S4 The script](#s4-the-script)
- [S5 Installer, seam A and settings](#s5-installer-seam-a-and-settings)
- [S6 Rules and docs](#s6-rules-and-docs)
- [S7 Threat model notes](#s7-threat-model-notes)
- [S8 Trade-offs](#s8-trade-offs)
- [S9 Acceptance claims and tickets](#s9-acceptance-claims-and-tickets)
- [S10 Out of scope](#s10-out-of-scope)

<!-- /toc -->

## S1 Objective

The rules' Guard "Usage still holds" asks a session to park its work before it
passes the usage line, and `usage-pause` / `usage-pause-session` set those
lines. No hook gives a session the figure, so the guard holds only when the
session thinks to look. The owner saw a session reach 98% of its 5-hour quota
with no warning.

Success: on every harness that exposes its own quota without undocumented
service calls, a session hears once per window, before its next model call,
that it has passed the 5-hour or weekly line, with the figure, the line and the
reset. The hook never stops a turn: the call to cut or stop work stays the
owner's.

## S2 Decisions

| # | Decision | Pick | Settled by |
| --- | --- | --- | --- |
| D1 | Where the quota comes from | Each harness's own documented signal, S3; no probe of an undocumented file, endpoint or the App Server | spike, PACT-152 |
| D2 | One script or one per harness | One script, `pact/hooks/usage-pause.mjs`, with a `snapshot` role and a `hook` role, reading one snapshot format | lead, d613 |
| D3 | The status line on Claude Code and Antigravity | The pact installs it. On Claude Code it wraps an existing status line command (runs it with the same stdin and prints its output); on Antigravity it stacks (`stack_with_default: true`) and leaves an existing command in place by wrapping it the same way | owner, at approval (d650) |
| D4 | What the hook does past a line | Tells the session once per window and session; never denies, terminates or asks | rules: "The call to cut or stop work over usage is mine" |
| D5 | Antigravity's 5-hour bucket | Its id is undocumented; ids that name neither a week nor five hours go to the snapshot's `unknown` list, and the 5-hour pattern is fixed once a real payload shows the id | lead, d613 |
| D6 | Antigravity bucket to model group | The most used bucket of each kind counts, since the payload does not say which group the active model is in | checkpoint pick |
| D7 | A stale figure | A snapshot older than an hour, or past its window's reset, says nothing | checkpoint pick |
| D8 | Install switch | Its own: the hook installs while either line is set (not `off`), apart from `--compact`; today's slice rides `--compact` as a stopgap | this spec |
| D9 | How the wrapped command reaches the script | One `--wrap` token, base64url of the command's UTF-8 text: no shell's quoting can split or change it. The script runs it through `SHELL` when that names a file, else Node's default shell | checkpoint pick, r2 |
| D10 | Telling a Codex input from a Claude Code one | Codex's own `turn_id`, which its docs call a Codex-specific field of turn events; Claude Code's inputs carry none | checkpoint pick, r2 |

## S3 Signals per harness

| Harness | Signal | Shape | Notes |
| --- | --- | --- | --- |
| Claude Code | status line command's stdin | `rate_limits.five_hour` / `.seven_day`: `used_percentage`, `resets_at` (epoch s) | subscription accounts only, after the first reply; hooks carry none |
| Antigravity CLI | status line command's stdin (docs/cli/statusline) | `quota.<bucket>`: `remaining_fraction` or `remaining_amount`, `reset_time`, `reset_in_seconds`, `disabled` | CLI only; the docs show `gemini-weekly`; `/usage` says each model group has a weekly and a 5-hour limit; hooks carry none |
| Codex | the session transcript, at the hook's `transcript_path` (may be null) | `token_count` events carry `rate_limits` with `used_percent`, `window_minutes` (300, 10080) and `resets_at` (epoch s) | OpenAI calls the format unstable; the App Server's `account/rateLimits/read` is left out (D1) |

Antigravity's App and IDE, and headless `-p` runs, run no status line: they get
a figure only from a snapshot a CLI session wrote within the hour (D7).

## S4 The script

`pact/hooks/usage-pause.mjs`, Node 24, ESM, `node:` built-ins only.

- `snapshot <claude|antigravity> [--wrap <base64url command>]`: reads the status-line payload on stdin,
  writes `<pact home>/usage/<harness>.json` whole (temp file, then rename):
  `{schema: 1, harness, at, five_hour: {used_pct, resets_at} | null, weekly: … | null, unknown: [bucket id]}`.
  No email or other account field. With `--wrap` (D3, D9) it first runs the
  wrapped command with the same stdin, prints its stdout unchanged and exits
  with its status; a bad `--wrap` runs nothing and prints nothing.
- `hook [--weekly <0..100|off>] [--session <0..100|off>]`: on Claude Code's
  `UserPromptSubmit` and `PostToolUse` (main session only), Antigravity's
  `PreInvocation`, and Codex's `UserPromptSubmit` and `PostToolUse`; the
  harness is told by the input's shape (D10). Codex reads the last 256 KB of `transcript_path` for
  the newest `token_count` event (`payload.rate_limits`, any entry whose
  `window_minutes` is 300 or 10080; `resets_at`, else `resets_in_seconds` from
  the event's `timestamp`) and writes the same snapshot, `at` being the event's
  time. Past a line it
  prints the harness's own add-context shape (Claude Code
  `hookSpecificOutput.additionalContext`, Antigravity
  `injectSteps[].systemMessage`, Codex the same `hookSpecificOutput` shape as
  Claude Code), and records the
  window's reset in `<pact home>/usage/sessions/<harness>-<session>.json` so it
  says it once per window.
- Any error: exit 0, no output. No network call.

## S5 Installer, seam A and settings

- `PACT_HOOKS` (both copies) keeps `usage-pause`; seam A gets a `--usage on|off`
  flag beside `--compact`, and the copy set lists the script only with it on.
- Claude Code: the overlay gains the hook groups for `UserPromptSubmit` and
  `PostToolUse`, exec form, timeout 15, with the lines as install-filled
  tokens. `statusLine` leaves `BANNED_SETTINGS` only for the pact's own exact
  command (`node <pact home>/hooks/usage-pause.mjs snapshot claude [--wrap <base64url>]`);
  any other `statusLine` value in the overlay still refuses. The wrapped
  command is the owner's live one, recorded in the install record and put back
  on uninstall or `--usage off`.
- Antigravity: the hooks file gains a `pact-usage` group for `PreInvocation`;
  `settings.json` gains `statusLine: {command, stack_with_default: true}`,
  with the same wrap and record rules.
- Codex: its hooks file gains the hook on the events S4 names; no status line.
- The dry run names each settings key it adds or wraps, and warns when it
  wraps an owner's command.

## S6 Rules and docs

- The rules' Usage guard text stays byte for byte (ADR 0142); a line in
  `docs/rule-reasons.md` says what the hook covers that the rule alone did not.
- `docs/reference.md`, `docs/install.md` and `docs/agents/install.md` name the
  hook, its files under `~/.pact/usage/`, and the status-line wrap.

## S7 Threat model notes

- The snapshot is written by a status-line command the harness runs; anything
  that can write `~/.pact/usage/` can already edit the hook script itself, so
  a forged snapshot adds no reach. Its worst case is a false or missing nudge.
- The wrapped command is the owner's own, already run by the harness; the
  pact adds no new command, and the install record keeps it for rollback.
- The hook prints only figures, lines and times; no payload text reaches the
  model, so a bucket id can't inject words (ids are held to
  `[A-Za-z0-9._-]{1,64}` and never printed in the nudge).

## S8 Trade-offs

| Pull | Side taken | Driver |
| --- | --- | --- |
| Reliability vs Compatibility: a status line gives a fresh figure but replaces the owner's | Wrap, so the owner's line keeps showing (D3) | cheaper to reverse; the owner settles at approval |
| Functional suitability vs Safety: stop the turn at the line, or only tell | Only tell (D4) | the rules leave the stop to the owner |
| Coverage vs stability: Codex's transcript format is unstable | Read it, quiet on any mismatch | a wrong parse costs a missing nudge, never a block |

## S9 Acceptance claims and tickets

Claims C1–C9 are the ones in `gate/tests/usage-hook.test.mjs` (both snapshot
formats, bad input, under and past a line, once per window and session, a new
window, stale snapshots, subagents, both windows in one message). Added here:

- C10: Codex's newest `token_count` in the transcript tail becomes a snapshot;
  a null or unreadable `transcript_path` is quiet.
- C11: with D3, the wrapped command gets the same stdin and its output is
  printed unchanged; the snapshot is written either way; a malformed
  `--wrap` runs nothing.
- C12: seam A lists the script only with `--usage on`; a `statusLine` other
  than the pact's own command still refuses (one bad case for the family).
- C13: install and uninstall put an owner's status line back byte for byte.

Tickets: T1 the script and its tests (done, #803); T2 Codex reader
(C10, done); T3 the status-line wrap (C11, done); T4 installer and seam A (C12, C13);
T5 docs and rule reason (S6).

## S10 Out of scope

- The App Server's `account/rateLimits/read` and any undocumented on-disk quota
  cache.
- A hard stop at the line.
- Antigravity's App and IDE status surfaces.
