// usage-pause.mjs (PACT-152): the pact's usage-pause hook. It carries the
// harness's own 5-hour and weekly quota figures to the session once they pass
// the pact's lines, so "Usage still holds" has a signal to act on.
//
// No harness puts quota in a hook's input. Claude Code and the Antigravity CLI
// put it in the JSON they pipe to a status-line command; Claude Code's desktop
// app runs none, so there the pact's mod (pact/mods/pact-usage, PACT-364)
// writes the same file as `snapshot claude`; Codex writes it
// to the session transcript. So the script has two roles:
//
//   node usage-pause.mjs snapshot <harness> [--wrap <command>]
//       Run as the status-line command. Reads the payload on stdin and writes
//       <pact home>/usage/<harness>.json: for each window, the share used (0
//       to 100) and its reset as epoch seconds. Alone it prints nothing. With
//       --wrap, <command> is the owner's own status-line command as base64url
//       of its UTF-8 text (one token, so no shell quoting reaches it): the
//       script runs it through the shell with the same stdin, prints its
//       output unchanged and exits with its status; the snapshot is written
//       either way.
//         claude       rate_limits.five_hour and rate_limits.seven_day
//         antigravity  quota: { <bucket id>: { remaining_fraction,
//                      reset_time, reset_in_seconds, disabled } }; a bucket
//                      id naming a week is weekly, one naming five hours is
//                      the 5-hour window, the most used of each kind counts,
//                      and any other id is listed under `unknown`
//
//   node usage-pause.mjs hook [--weekly <line>] [--session <line>]
//       Run as a hook, through run.mjs (PACT-361), which imports `hook` below,
//       or directly, as an older install's entry does: Claude Code's and Codex's UserPromptSubmit and
//       PostToolUse, the Antigravity CLI's PreInvocation. The harness is told
//       by the input's shape: Antigravity's camelCase fields, Codex's own
//       turn_id. On Codex the hook first reads the last 256 KB of the
//       input's transcript_path for the newest token_count event and writes
//       its rate_limits as <pact home>/usage/codex.json (a window of 300
//       minutes is the 5-hour one, 10080 the weekly one); a null or
//       unreadable transcript, or a shape it does not know, adds nothing. Past a line, on a snapshot written within the hour and before
//       that window's reset, it tells the session once per window, and never
//       stops the turn. A line is 0 to 100; absent or `off` checks nothing.
//       With no figures to check against a line, it tells the session once that
//       usage can't be seen (PACT-364), a minute after the first tool result
//       (on Antigravity, a later model call) that finds none. A status line
//       first has figures after a reply, so a prompt never starts that minute,
//       and a snapshot written since starts it again, unless it is recent and
//       only lacks the window.
//
// <pact home> is the folder above this script's own (<pact home>/hooks/). The
// snapshot holds figures and bucket ids only, never the account's email. The
// hook acts only in a main session (a Claude Code subagent's input carries
// agent_id; a Codex subagent's hooks carry its parent's session id), makes no network call, and on any error exits 0 with no output.
//
// Node 24 or later, ESM. Importing it does nothing.

import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HARNESSES = ['claude', 'antigravity'];
const SESSION_RE = /^[A-Za-z0-9-]{1,64}$/;
const BUCKET_RE = /^[A-Za-z0-9._-]{1,64}$/;
const WEEKLY_RE = /week|7d|seven/i;
const FIVE_HOUR_RE = /5h|five|hour/i;
const MAX_AGE = 3600;
const UNSEEN_WAIT = 60;
const MAX_UNKNOWN = 16;
const TAIL = 256 * 1024;
const CODEX_WINDOWS = /** @type {const} */ ({ 300: 'five_hour', 10080: 'weekly' });
const WRAP_RE = /^[A-Za-z0-9_-]{1,8192}$/;

/** @typedef {{ used_pct: number, resets_at: number }} Window */
/** @typedef {{ five_hour: Window | null, weekly: Window | null, unknown: string[] }} Figures */

const NAMES = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
const USAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'usage');
const now = () => Math.floor(Date.now() / 1000);
/** @param {unknown} v @returns {number | null} */
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * A window from a share used and a reset, or null when either is missing or out of range.
 * @param {number | null} used
 * @param {number | null} resets
 * @returns {Window | null}
 */
function windowOf(used, resets) {
  if (used === null || resets === null || used < 0 || used > 100 || resets <= 0) return null;
  return { used_pct: Math.round(used * 100) / 100, resets_at: Math.floor(resets) };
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
 * The newest token_count event in a Codex transcript's last 256 KB, as figures
 * and the time it was written; null when there is none or its shape is unknown.
 * @param {unknown} path
 * @returns {{ figures: Figures, at: number } | null}
 */
function fromCodexTranscript(path) {
  if (typeof path !== 'string' || !isAbsolute(path)) return null;
  const fd = openSync(path, 'r');
  let text;
  try {
    const size = fstatSync(fd).size;
    const len = Math.min(size, TAIL);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    text = buf.toString('utf8');
    // A tail that starts mid-line drops that first, partial line.
    if (size > len) text = text.slice(text.indexOf('\n') + 1);
  } finally {
    closeSync(fd);
  }
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('token_count')) continue;
    let doc;
    try {
      doc = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    const msg = doc?.payload ?? doc;
    if (msg?.type !== 'token_count') continue;
    const rl = msg.rate_limits;
    // A token_count with no figures (rate_limits null) is passed over for an older one.
    if (!rl || typeof rl !== 'object') continue;
    const stamp = typeof doc.timestamp === 'string' ? Date.parse(doc.timestamp) / 1000 : NaN;
    const at = Number.isFinite(stamp) ? Math.floor(stamp) : now();
    /** @type {Figures} */
    const out = { five_hour: null, weekly: null, unknown: [] };
    for (const r of Object.values(rl)) {
      const kind = CODEX_WINDOWS[/** @type {300 | 10080} */ (num(r?.window_minutes))];
      if (kind === undefined) continue;
      const inSeconds = num(r.resets_in_seconds);
      const resets = num(r.resets_at) ?? (inSeconds !== null ? at + inSeconds : null);
      const w = windowOf(num(r.used_percent), resets);
      if (w !== null && (out[kind] === null || w.used_pct > out[kind].used_pct)) out[kind] = w;
    }
    return out.five_hour === null && out.weekly === null ? null : { figures: out, at };
  }
  return null;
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

/**
 * @param {string} harness
 * @param {Figures} got
 * @param {number} at
 */
const writeSnapshot = (harness, got, at) => writeWhole(join(USAGE_DIR, `${harness}.json`), `${JSON.stringify({ schema: 1, harness, at, ...got })}\n`);

/**
 * Runs the owner's wrapped status-line command with the same stdin, prints its
 * output unchanged and sets its exit status. The shell is the session's own
 * (SHELL) when that names a file, else Node's default.
 * @param {string} command
 * @param {Buffer} stdin
 */
function runWrapped(command, stdin) {
  const sh = process.env.SHELL;
  const r = spawnSync(command, { input: stdin, shell: sh && existsSync(sh) ? sh : true, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  if (r.stdout) process.stdout.write(r.stdout);
  process.exitCode = typeof r.status === 'number' ? r.status : 1;
}

/** @param {string[]} args */
function snapshot(args) {
  const [harness, flag, encoded, ...extra] = args;
  if (harness === undefined || !HARNESSES.includes(harness)) return;
  let wrapped = null;
  if (flag !== undefined) {
    if (flag !== '--wrap' || encoded === undefined || !WRAP_RE.test(encoded) || extra.length > 0) return;
    wrapped = Buffer.from(encoded, 'base64url').toString('utf8');
    if (wrapped.trim() === '') return;
  }
  const stdin = readFileSync(0);
  if (wrapped !== null) runWrapped(wrapped, stdin);
  try {
    const input = JSON.parse(stdin.toString('utf8'));
    const got = harness === 'claude' ? fromClaude(input) : fromAntigravity(input);
    if (got === null || (got.five_hour === null && got.weekly === null)) return;
    writeSnapshot(harness, got, now());
  } catch {
    // The owner's line still shows; a bad payload only leaves no snapshot.
  }
}

/**
 * A line from its argument: 0 to 100; null when absent or `off`; NaN when bad.
 * @param {string | undefined} text
 */
function line(text) {
  if (text === undefined || text === 'off') return null;
  return /^(0|[1-9][0-9]?|100)$/.test(text) ? Number(text) : NaN;
}

/**
 * The hook on one parsed input: what to print (null for nothing), and `done`,
 * which writes down what the session has now heard and runs after the print;
 * null when there is neither.
 * @param {any} input
 * @param {string[]} args
 * @returns {{ out: any, done: () => void } | null}
 */
export function hook(input, args) {
  /** @type {Record<'weekly' | 'five_hour', number | null>} */
  const lines = { weekly: null, five_hour: null };
  for (let i = 0; i < args.length; i += 2) {
    const v = line(args[i + 1]);
    if (Number.isNaN(v)) return null;
    if (args[i] === '--weekly') lines.weekly = v;
    else if (args[i] === '--session') lines.five_hour = v;
    else return null;
  }
  /** @type {keyof typeof NAMES} */
  let harness;
  let sid, event;
  if (typeof input.hookEventName === 'string') {
    [harness, sid, event] = ['antigravity', input.conversationId, input.hookEventName];
    if (event !== 'PreInvocation') return null;
  } else {
    const codex = typeof input.turn_id === 'string';
    [harness, sid, event] = [codex ? 'codex' : 'claude', input.session_id, input.hook_event_name];
    if (input.agent_id !== undefined && input.agent_id !== null) return null;
    if (event !== 'UserPromptSubmit' && event !== 'PostToolUse') return null;
  }
  if (typeof sid !== 'string' || !SESSION_RE.test(sid)) return null;
  if (lines.weekly === null && lines.five_hour === null) return null;
  if (harness === 'codex') {
    try {
      const got = fromCodexTranscript(input.transcript_path);
      if (got !== null) writeSnapshot('codex', got.figures, got.at);
    } catch {
      // An unreadable transcript adds nothing; an earlier snapshot may still hold.
    }
  }

  /** @type {any} */
  let snap = null;
  try {
    snap = JSON.parse(readFileSync(join(USAGE_DIR, `${harness}.json`), 'utf8'));
  } catch {}
  const t = now();
  const at = num(snap?.at);

  const statePath = join(USAGE_DIR, 'sessions', `${harness}-${sid}.json`);
  /** @type {Record<string, number>} */
  let heard = {};
  try {
    heard = JSON.parse(readFileSync(statePath, 'utf8')) ?? {};
  } catch {}
  /** @param {string} text */
  const say = text => (harness === 'antigravity' ? { injectSteps: [{ systemMessage: { systemMessage: text } }] } : { hookSpecificOutput: { hookEventName: event, additionalContext: text } });
  /** @param {Record<string, number>} state */
  const write = state => writeWhole(statePath, `${JSON.stringify(state)}\n`);

  const recent = at !== null && t - at <= MAX_AGE;
  const seen = recent && ((lines.weekly !== null && snap.weekly) || (lines.five_hour !== null && snap.five_hour));
  if (!seen) {
    const afterReply = harness === 'antigravity' ? input.invocationNum > 1 : event === 'PostToolUse';
    if (!afterReply || heard.unseen_told) return null;
    // Recent figures without the window are still none, however often they are written.
    if (heard.unseen_since === undefined || (!recent && heard.unseen_at !== (at ?? 0))) return { out: null, done: () => write({ ...heard, unseen_since: t, unseen_at: at ?? 0 }) };
    if (t - heard.unseen_since < UNSEEN_WAIT) return null;
    const set = [lines.weekly === null ? '' : `weekly ${lines.weekly}%`, lines.five_hour === null ? '' : `5-hour ${lines.five_hour}%`].filter(Boolean).join(', ');
    const text = `The pact can't see your usage: ${NAMES[harness]} has given it no current figures for the pact's pause line (${set}), so it can't tell you when you pass it. Before anything expensive, tell the owner that the pact can't see usage here, and that they can check it in ${NAMES[harness]}. This stops nothing, and is said once in a session.`;
    return { out: say(text), done: () => write({ ...heard, unseen_told: t }) };
  }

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
  if (said.length === 0) return null;
  const text = `${said.join(' ')} The pact's Usage guard holds: work is parked cleanly before a line is passed, with a commit and the state in the record, and the owner hears the figure. These figures come from ${harness === 'codex' ? "the harness's own session transcript" : harness === 'claude' ? 'Claude Code itself' : "the harness's own status line"}.`;
  return { out: say(text), done: () => write(next) };
}

/** Whether this file is the program Node was started with, through a link or not. */
const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};

if (isMain()) {
  try {
    const [mode, ...rest] = process.argv.slice(2);
    if (mode === 'snapshot') snapshot(rest);
    else if (mode === 'hook') {
      const answer = hook(JSON.parse(readFileSync(0, 'utf8')), rest);
      if (answer !== null) {
        if (answer.out !== null) process.stdout.write(`${JSON.stringify(answer.out)}\n`);
        answer.done();
      }
    }
  } catch {
    // Never block, never print an error: a session goes on without the hook.
  }
  // Only a wrapped status-line command sets the exit status; every other path exits 0.
  process.exitCode ??= 0;
}
