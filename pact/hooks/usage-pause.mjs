// usage-pause.mjs (PACT-152): the pact's usage-pause hook. It carries the
// harness's own 5-hour and weekly quota figures to the session once they pass
// the pact's lines, so "Usage still holds" has a signal to act on.
//
// No harness puts quota in a hook's input. Claude Code and the Antigravity CLI
// put it only in the JSON they pipe to a status-line command, so the script
// has two roles:
//
//   node usage-pause.mjs snapshot <harness>
//       Run as the status-line command. Reads the payload on stdin and writes
//       <pact home>/usage/<harness>.json: for each window, the share used (0
//       to 100) and its reset as epoch seconds. It prints nothing.
//         claude       rate_limits.five_hour and rate_limits.seven_day
//         antigravity  quota: { <bucket id>: { remaining_fraction,
//                      reset_time, reset_in_seconds, disabled } }; a bucket
//                      id naming a week is weekly, one naming five hours is
//                      the 5-hour window, the most used of each kind counts,
//                      and any other id is listed under `unknown`
//
//   node usage-pause.mjs hook [--weekly <line>] [--session <line>]
//       Run as a hook: Claude Code's UserPromptSubmit and PostToolUse, the
//       Antigravity CLI's PreInvocation. The harness is told by the input's
//       shape. Past a line, on a snapshot written within the hour and before
//       that window's reset, it tells the session once per window, and never
//       stops the turn. A line is 0 to 100; absent or `off` checks nothing.
//
// <pact home> is the folder above this script's own (<pact home>/hooks/). The
// snapshot holds figures and bucket ids only, never the account's email. The
// hook acts only in a Claude Code main session (a subagent's input carries
// agent_id), makes no network call, and on any error exits 0 with no output.
//
// Node 24 or later, ESM, node: built-ins only.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HARNESSES = ['claude', 'antigravity'];
const SESSION_RE = /^[A-Za-z0-9-]{1,64}$/;
const BUCKET_RE = /^[A-Za-z0-9._-]{1,64}$/;
const WEEKLY_RE = /week|7d|seven/i;
const FIVE_HOUR_RE = /5h|five|hour/i;
const MAX_AGE = 3600;
const MAX_UNKNOWN = 16;

/** @typedef {{ used_pct: number, resets_at: number }} Window */
/** @typedef {{ five_hour: Window | null, weekly: Window | null, unknown: string[] }} Figures */

const home = () => resolve(dirname(fileURLToPath(import.meta.url)), '..');
const usageDir = () => join(home(), 'usage');
const now = () => Math.floor(Date.now() / 1000);
/** @param {unknown} v @returns {number | null} */
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** @param {number} v */
const round = v => Math.round(v * 100) / 100;

/**
 * A window from a share used and a reset, or null when either is missing or out of range.
 * @param {number | null} used
 * @param {number | null} resets
 * @returns {Window | null}
 */
function windowOf(used, resets) {
  if (used === null || resets === null || used < 0 || used > 100 || resets <= 0) return null;
  return { used_pct: round(used), resets_at: Math.floor(resets) };
}

/** @param {any} input @returns {Figures | null} */
function fromClaude(input) {
  const rl = input?.rate_limits;
  if (!rl || typeof rl !== 'object') return null;
  /** @param {string} k */
  const w = k => windowOf(num(rl[k]?.used_percentage), num(rl[k]?.resets_at));
  return { five_hour: w('five_hour'), weekly: w('seven_day'), unknown: [] };
}

/** @param {any} input @returns {Figures | null} */
function fromAntigravity(input) {
  const q = input?.quota;
  if (!q || typeof q !== 'object' || Array.isArray(q)) return null;
  /** @type {Figures} */
  const out = { five_hour: null, weekly: null, unknown: [] };
  for (const [id, b] of /** @type {[string, any][]} */ (Object.entries(q))) {
    if (!BUCKET_RE.test(id) || !b || typeof b !== 'object' || b.disabled === true) continue;
    const kind = WEEKLY_RE.test(id) ? 'weekly' : FIVE_HOUR_RE.test(id) ? 'five_hour' : null;
    if (kind === null) {
      if (out.unknown.length < MAX_UNKNOWN) out.unknown.push(id);
      continue;
    }
    const f = num(b.remaining_fraction);
    if (f === null || f < 0 || f > 1) continue;
    const inSeconds = num(b.reset_in_seconds);
    const at = typeof b.reset_time === 'string' ? Date.parse(b.reset_time) / 1000 : NaN;
    const resets = inSeconds !== null ? now() + inSeconds : Number.isFinite(at) ? at : null;
    const w = windowOf((1 - f) * 100, resets);
    const held = out[kind];
    if (w !== null && (held === null || w.used_pct > held.used_pct)) out[kind] = w;
  }
  return out;
}

/**
 * Writes a file whole: to a temp name beside it, then renamed over it.
 * @param {string} path
 * @param {string} text
 */
function writeWhole(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

/** @param {string | undefined} harness */
function snapshot(harness) {
  if (harness === undefined || !HARNESSES.includes(harness)) return;
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const got = harness === 'claude' ? fromClaude(input) : fromAntigravity(input);
  if (got === null || (got.five_hour === null && got.weekly === null)) return;
  writeWhole(join(usageDir(), `${harness}.json`), `${JSON.stringify({ schema: 1, harness, at: now(), ...got })}\n`);
}

/**
 * A line from its argument: 0 to 100; null when absent or `off`; NaN when bad.
 * @param {string | undefined} text
 */
function line(text) {
  if (text === undefined || text === 'off') return null;
  return /^(0|[1-9][0-9]?|100)$/.test(text) ? Number(text) : NaN;
}

/** @param {string[]} args */
function hook(args) {
  /** @type {Record<'weekly' | 'five_hour', number | null>} */
  const lines = { weekly: null, five_hour: null };
  for (let i = 0; i < args.length; i += 2) {
    const v = line(args[i + 1]);
    if (Number.isNaN(v)) return;
    if (args[i] === '--weekly') lines.weekly = v;
    else if (args[i] === '--session') lines.five_hour = v;
    else return;
  }
  const input = JSON.parse(readFileSync(0, 'utf8'));
  let harness, sid, event;
  if (typeof input.hookEventName === 'string') {
    [harness, sid, event] = ['antigravity', input.conversationId, input.hookEventName];
    if (event !== 'PreInvocation') return;
  } else {
    [harness, sid, event] = ['claude', input.session_id, input.hook_event_name];
    if (input.agent_id !== undefined && input.agent_id !== null) return;
    if (event !== 'UserPromptSubmit' && event !== 'PostToolUse') return;
  }
  if (typeof sid !== 'string' || !SESSION_RE.test(sid)) return;
  if (lines.weekly === null && lines.five_hour === null) return;

  const snap = JSON.parse(readFileSync(join(usageDir(), `${harness}.json`), 'utf8'));
  const t = now();
  if (num(snap.at) === null || t - snap.at > MAX_AGE) return;

  const statePath = join(usageDir(), 'sessions', `${harness}-${sid}.json`);
  /** @type {Record<string, number>} */
  let heard = {};
  try {
    heard = JSON.parse(readFileSync(statePath, 'utf8')) ?? {};
  } catch {}
  const said = [];
  const next = { ...heard };
  for (const [kind, name] of /** @type {const} */ ([['five_hour', '5-hour'], ['weekly', 'weekly']])) {
    const w = snap[kind];
    const limit = lines[kind];
    if (limit === null || !w || num(w.used_pct) === null || num(w.resets_at) === null) continue;
    if (w.resets_at <= t || w.used_pct < limit) continue;
    if (heard[kind] === w.resets_at) continue;
    next[kind] = w.resets_at;
    said.push(`Your ${name} usage is at ${Math.floor(w.used_pct)}% used, past the pact's pause line of ${limit}%; it resets at ${new Date(w.resets_at * 1000).toISOString()}.`);
  }
  if (said.length === 0) return;
  writeWhole(statePath, `${JSON.stringify(next)}\n`);
  const text = `${said.join(' ')} The pact's Usage guard holds: work is parked cleanly before a line is passed, with a commit and the state in the record, and the owner hears the figure. The call to cut or stop work over usage is the owner's. These figures come from the harness's own status line.`;
  const out = harness === 'antigravity' ? { injectSteps: [{ systemMessage: { systemMessage: text } }] } : { hookSpecificOutput: { hookEventName: event, additionalContext: text } };
  process.stdout.write(`${JSON.stringify(out)}\n`);
}

try {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === 'snapshot') snapshot(rest[0]);
  else if (mode === 'hook') hook(rest);
} catch {
  // Never block, never print an error: a session goes on without the hook.
}
process.exitCode = 0;
