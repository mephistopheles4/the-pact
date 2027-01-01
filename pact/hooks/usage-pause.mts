// usage-pause.mjs (PACT-152): the pact's usage-pause hook. It carries the
// harness's own 5-hour and weekly quota figures to the session once they pass
// the pact's lines, so "Usage still holds" has a signal to act on.
//
// No harness puts quota in a hook's input. Claude Code and the Antigravity CLI
// put it only in the JSON they pipe to a status-line command; Codex writes it
// to the session transcript. The desktop apps and IDE
// extensions run no status line, so Claude Code's and Antigravity's own usage
// commands fill in there. The script has three roles:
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
//       or directly, as an older install's entry does: UserPromptSubmit in Claude Code
//       and Codex, PostToolBatch in Claude Code, PostToolUse in Codex and
//       PreInvocation in the Antigravity CLI. The harness is told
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
//   node usage-pause.mjs refresh <harness> <program>...
//       Started by the hook on Claude Code and Antigravity, in the background,
//       when the figures are over 30 minutes old, or over 5 once the 5-hour one
//       is past 80%. Runs the harness's own usage command and writes the same snapshot:
//         claude       claude -p /usage, for the usage_report beside its text;
//                      in safe mode, so it runs none of the user's hooks, and
//                      with no transcript kept
//         antigravity  agy usage --json, which starts no conversation
//       Neither calls a model. All sessions share one check: at most one starts
//       for each harness in those 30 or 5 minutes, whether or not it worked,
//       and it is over within a minute. An answer without figures writes
//       nothing. The hook names the programs to ask.
//
// <pact home> is the folder above this script's own (<pact home>/hooks/). The
// snapshot holds figures and bucket ids only, never the account's email. The
// hook acts only in a main session (a Claude Code subagent's input carries
// agent_id; a Codex subagent's hooks carry its parent's session id), makes no network call of its own (the usage commands make theirs), and on any error exits 0 with no output.
//
// Node 24.15 or later, ESM. Importing it does nothing.

import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HARNESSES = ['claude', 'antigravity'];
const SESSION_RE = /^[A-Za-z0-9-]{1,64}$/;
const BUCKET_RE = /^[A-Za-z0-9._-]{1,64}$/;
const WEEKLY_RE = /week|7d|seven/i;
const FIVE_HOUR_RE = /5h|five|hour/i;
const MAX_AGE = 3600;
const UNSEEN_WAIT = 60;
/** Seconds a reset time may move and still be the same window's: Codex moves one by a few between replies, and two windows are hours apart. */
const SAME_WINDOW = 600;
const MAX_UNKNOWN = 16;
// The owner's pace: seconds between checks, and between them once the 5-hour
// figure is past HOT. The weekly one doesn't count: past HOT, it stays there
// until the week resets.
const REFRESH_EVERY = 1800;
const REFRESH_EVERY_HOT = 300;
const HOT = 80;
// Set for what a refresh starts, so a hook in there never starts another.
const REFRESH_MARK = 'PACT_USAGE_REFRESH';
// A refresh stops itself before this many seconds, however many copies it tries.
const REFRESH_LIMIT = 50;
// The milliseconds of them that looking up the running session's program may take while another copy is there to ask.
const LOOKUP_LIMIT = 10000;
const TAIL = 256 * 1024;
const CODEX_WINDOWS = { 300: 'five_hour', 10080: 'weekly' } as const;
const WRAP_RE = /^[A-Za-z0-9_-]{1,8192}$/;

type Window = { used_pct: number, resets_at: number };
type Figures = { five_hour: Window | null, weekly: Window | null, unknown: string[] };

const NAMES = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
const USAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'usage');
const now = () => Math.floor(Date.now() / 1000);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A window from a share used and a reset, or null when either is missing or out of range. */
function windowOf(used: number | null, resets: number | null): Window | null {
  if (used === null || resets === null || used < 0 || used > 100 || resets <= 0) return null;
  return { used_pct: Math.round(used * 100) / 100, resets_at: Math.floor(resets) };
}

function fromClaude(input: any): Figures | null {
  const rl = input?.rate_limits;
  if (!rl || typeof rl !== 'object') return null;
  const w = (k: string) => windowOf(num(rl[k]?.used_percentage), num(rl[k]?.resets_at));
  return { five_hour: w('five_hour'), weekly: w('seven_day'), unknown: [] };
}

function fromAntigravity(input: any): Figures | null {
  const q = input?.quota;
  if (!q || typeof q !== 'object' || Array.isArray(q)) return null;
  const out: Figures = { five_hour: null, weekly: null, unknown: [] };
  for (const [id, b] of (Object.entries(q) as [string, any][])) {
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
 */
function fromCodexTranscript(path: unknown): { figures: Figures, at: number } | null {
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
    const out: Figures = { five_hour: null, weekly: null, unknown: [] };
    for (const r of Object.values<any>(rl)) {
      const kind = CODEX_WINDOWS[num(r?.window_minutes) as 300 | 10080];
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

/** Writes a file whole: to a temp name beside it, then renamed over it. */
function writeWhole(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

const writeSnapshot = (harness: string, got: Figures, at: number) => writeWhole(join(USAGE_DIR, `${harness}.json`), `${JSON.stringify({ schema: 1, harness, at, ...got })}\n`);

/**
 * Runs the owner's wrapped status-line command with the same stdin, prints its
 * output unchanged and sets its exit status. The shell is the session's own
 * (SHELL) when that names a file, else Node's default.
 */
function runWrapped(command: string, stdin: Buffer) {
  const sh = process.env.SHELL;
  const r = spawnSync(command, { input: stdin, shell: sh && existsSync(sh) ? sh : true, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  if (r.stdout) process.stdout.write(r.stdout);
  process.exitCode = typeof r.status === 'number' ? r.status : 1;
}

/**
 * The harnesses with a usage command: where its program can be, the first
 * version with the command (an older one could take it for a prompt), its
 * arguments, and its answer as figures.
 */
const COMMANDS: Record<string, { places: (win: boolean) => string[], file: string, version: RegExp, since: number[], args: string[], read: (out: string) => Figures | null }> = {
  claude: {
    places: () => [join(homedir(), '.local', 'bin', 'claude')],
    file: 'claude',
    version: /^(\d+)\.(\d+)\.(\d+) \(Claude Code\)/,
    since: [2, 1, 273],
    args: ['-p', '/usage', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--safe-mode', '--strict-mcp-config', '--tools', '', '--no-chrome'],
    read: out => {
      const report = out.split('\n').filter(l => l.includes('"usage_report"')).map(l => JSON.parse(l).usage_report).find(Boolean);
      const w = (kind: string) => {
        const row = report.rate_limits.limits.find((l: any) => l.kind === kind);
        const at = Date.parse(row?.resets_at) / 1000;
        const got = windowOf(num(row?.percent), Number.isFinite(at) ? at : null);
        // An unused window may have no reset yet; any other row that can't be read spoils the answer.
        if (row && got === null && row.percent !== 0) throw new Error('a row that cannot be read');
        return got;
      };
      return { five_hour: w('session'), weekly: w('weekly_all'), unknown: [] };
    },
  },
  antigravity: {
    places: win => [
      win ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'agy', 'bin', 'agy') : join(homedir(), '.local', 'bin', 'agy'),
      // The IDE extension's own copy.
      join(homedir(), '.gemini', 'bin', 'agy'),
    ],
    file: 'agy',
    version: /^\D*(\d+)\.(\d+)\.(\d+)/,
    since: [1, 5, 28],
    args: ['usage', '--json'],
    read: out => {
      const buckets = JSON.parse(out).command.data.groups.flatMap((g: any) => g.buckets);
      // As for Claude Code: of the buckets for a window, only an unused one may lack its reset.
      const spoiled = (b: any) => (WEEKLY_RE.test(b.id) || FIVE_HOUR_RE.test(b.id)) && b.disabled !== true && b.remaining_fraction !== 1
        && windowOf(num((1 - (num(b.remaining_fraction) ?? NaN)) * 100), num(Date.parse(b.reset_time) / 1000)) === null;
      if (buckets.some(spoiled)) return null;
      return fromAntigravity({ quota: Object.fromEntries(buckets.map((b: any) => [b.id, b])) });
    },
  },
};

/** Whether `path` is `folder` or in it. */
const within = (path: string, folder: string) => {
  const r = relative(folder, path);
  return r === '' || (!isAbsolute(r) && r.split(sep)[0] !== '..');
};

/**
 * The folders a session works in, each as the repository around it when there
 * is one, by their real paths.
 */
function workFolders(input: any) {
  const named = [process.cwd(), process.env.CLAUDE_PROJECT_DIR, input.cwd, ...(Array.isArray(input.workspacePaths) ? input.workspacePaths : [])];
  return named.filter(d => typeof d === 'string' && isAbsolute(d) && existsSync(d)).map(d => {
    const real = realpathSync(d);
    for (let at = real; ; at = dirname(at)) {
      if (existsSync(join(at, '.git'))) return at;
      if (at === dirname(at)) return real;
    }
  });
}

/**
 * The copies of a harness's program to ask, by full path: those in its usual
 * places, then the first on the PATH that is not in a folder the session works
 * in, where a downloaded project could have put it. A bare name would let
 * Windows look in the session's folder first.
 */
function programs(harness: string, folders: string[]) {
  const { places, file } = COMMANDS[harness];
  const win = process.platform === 'win32';
  const there = (paths: string[]) => paths.filter(p => isAbsolute(p)).map(p => (win ? `${p}.exe` : p)).filter(p => {
    try {
      return statSync(p).isFile();
    } catch {
      // Not there, or in a folder this user may not open.
      return false;
    }
  });
  const onPath = there((process.env.PATH ?? '').split(delimiter).map(d => join(d, file))).filter(p => !folders.some(f => within(realpathSync(dirname(p)), f)));
  return [...new Set([...there(places(win)), ...onPath.slice(0, 1)])];
}

/** The Claude Code process this hook runs for: the desktop app and the IDE extension bring a program of their own, in no fixed place. */
const claudePid = () => (/^[1-9][0-9]{0,9}$/.test(process.env.CLAUDE_PID ?? '') ? Number(process.env.CLAUDE_PID) : null);

/** The full path of the program a process runs; null when the system doesn't say within `limit` milliseconds. */
export function programOf(pid: number, limit: number): string | null {
  const ask = (exe: string, args: string[]) => spawnSync(exe, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: limit, killSignal: 'SIGKILL', windowsHide: true }).stdout ?? '';
  try {
    let path;
    if (process.platform === 'linux') path = realpathSync(`/proc/${pid}/exe`);
    else if (process.platform === 'darwin') path = /^n(\/.*)$/m.exec(ask('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'txt', '-Fn']))?.[1];
    else path = ask(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; (Get-Process -Id ${pid}).Path`]).trim();
    return path && isAbsolute(path) ? path : null;
  } catch {
    return null;
  }
}

/**
 * The copies a check asks, in turn: the running session's own, then the others. With no other copy, a look-up that is
 * given up leaves no figures at all, so it may then take all the time the check has left: a busy Windows can need over 10 s.
 */
export function copiesToAsk(pid: number | null, others: string[], left: number, find = programOf): string[] {
  const running = pid === null ? null : find(pid, others.length === 0 ? left : Math.min(left, LOOKUP_LIMIT));
  return [...new Set([...(running === null ? [] : [running]), ...others])];
}

/**
 * Starts one background refresh of a harness's figures, unless one started in
 * the last `every` seconds. Its file, named for the slot of that length and made
 * only when it isn't there, settles which of several sessions starts it.
 */
function startRefresh(harness: string, t: number, every: number, input: any) {
  const asked = programs(harness, workFolders(input));
  if (asked.length === 0 && (harness !== 'claude' || claudePid() === null)) return;
  const dir = join(USAGE_DIR, 'refresh');
  mkdirSync(dir, { recursive: true });
  const earlier = readdirSync(dir).filter(f => f.startsWith(`${harness}-`)).map(f => join(dir, f));
  if (earlier.some(f => Math.abs(t - statSync(f).mtimeMs / 1000) < every)) return;
  const slot = join(dir, `${harness}-${every}-${Math.floor(t / every)}`);
  writeFileSync(slot, '', { flag: 'wx' });
  for (const f of earlier) rmSync(f, { force: true });
  spawn(process.execPath, [fileURLToPath(import.meta.url), 'refresh', harness, ...asked], { cwd: USAGE_DIR, detached: true, stdio: 'ignore', windowsHide: true })
    .on('error', () => {})
    .unref();
}

/** Runs a harness's usage command, on each copy of its program in turn until one gives figures. */
function refresh(harness: string | undefined, asked: string[]) {
  if (harness === undefined || !Object.hasOwn(COMMANDS, harness)) return;
  const { version, since, args, read } = COMMANDS[harness];
  const end = Date.now() + REFRESH_LIMIT * 1000;
  // Without what ties a program to the Claude Code session around it; how the user signs in stays.
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE_CODE_(CHILD|MESSAGING|SESSION|SDK|EMIT)/.test(k))), [REFRESH_MARK]: '1' };
  for (const exe of copiesToAsk(harness === 'claude' ? claudePid() : null, asked, end - Date.now())) {
    const ask = (a: string[]) => {
      const left = end - Date.now();
      if (left <= 0) return '';
      const r = spawnSync(exe, a, { cwd: USAGE_DIR, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: Math.min(left, 30000), killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024, windowsHide: true });
      return r.status === 0 ? r.stdout : '';
    };
    try {
      const v = version.exec(ask(['--version']))?.slice(1).map(Number);
      if (!v || (v[0] - since[0] || v[1] - since[1] || v[2] - since[2]) < 0) continue;
      const got = read(ask(args));
      if (got === null || (got.five_hour === null && got.weekly === null)) continue;
      writeSnapshot(harness, got, now());
      return;
    } catch {
      // The next copy may answer.
    }
  }
}

function snapshot(args: string[]) {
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

/** A line from its argument: 0 to 100; null when absent or `off`; NaN when bad. */
function line(text: string | undefined) {
  if (text === undefined || text === 'off') return null;
  return /^(0|[1-9][0-9]?|100)$/.test(text) ? Number(text) : NaN;
}

/**
 * The hook on one parsed input: what to print (null for nothing), and `done`,
 * which writes down what the session has now heard and runs after the print;
 * null when there is neither.
 */
export function hook(input: any, args: string[]): { out: any, done: () => void } | null {
  if (process.env[REFRESH_MARK]) return null;
  const lines: Record<'weekly' | 'five_hour', number | null> = { weekly: null, five_hour: null };
  for (let i = 0; i < args.length; i += 2) {
    const v = line(args[i + 1]);
    if (Number.isNaN(v)) return null;
    if (args[i] === '--weekly') lines.weekly = v;
    else if (args[i] === '--session') lines.five_hour = v;
    else return null;
  }
  let harness: keyof typeof NAMES;
  let sid, event;
  if (typeof input.hookEventName === 'string') {
    [harness, sid, event] = ['antigravity', input.conversationId, input.hookEventName];
    if (event !== 'PreInvocation') return null;
  } else {
    const codex = typeof input.turn_id === 'string';
    [harness, sid, event] = [codex ? 'codex' : 'claude', input.session_id, input.hook_event_name];
    if (input.agent_id !== undefined && input.agent_id !== null) return null;
    if (!['PostToolBatch', 'PostToolUse', 'UserPromptSubmit'].includes(event)) return null;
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

  let snap: any = null;
  try {
    snap = JSON.parse(readFileSync(join(USAGE_DIR, `${harness}.json`), 'utf8'));
  } catch {}
  const t = now();
  const at = num(snap?.at);
  const hot = snap?.five_hour?.used_pct > HOT && snap.five_hour.resets_at > t;
  const every = hot ? REFRESH_EVERY_HOT : REFRESH_EVERY;
  if (Object.hasOwn(COMMANDS, harness) && (at === null || t - at > every)) {
    try {
      startRefresh(harness, t, every, input);
    } catch {
      // Another session started it, or it can't start: the figures there are still count.
    }
  }

  const statePath = join(USAGE_DIR, 'sessions', `${harness}-${sid}.json`);
  let heard: Record<string, number> = {};
  try {
    heard = JSON.parse(readFileSync(statePath, 'utf8')) ?? {};
  } catch {}
  const say = (text: string) => (harness === 'antigravity' ? { injectSteps: [{ systemMessage: { systemMessage: text } }] } : { hookSpecificOutput: { hookEventName: event, additionalContext: text } });
  const write = (state: Record<string, number>) => writeWhole(statePath, `${JSON.stringify(state)}\n`);

  const recent = at !== null && t - at <= MAX_AGE;
  const seen = recent && ((lines.weekly !== null && snap.weekly) || (lines.five_hour !== null && snap.five_hour));
  if (!seen) {
    const afterReply = harness === 'antigravity' ? input.invocationNum > 1 : event !== 'UserPromptSubmit';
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
  for (const [kind, name] of ([['five_hour', '5-hour'], ['weekly', 'weekly']] as const)) {
    const w = snap[kind];
    const limit = lines[kind];
    if (limit === null || !w || num(w.used_pct) === null || num(w.resets_at) === null) continue;
    if (w.resets_at <= t || w.used_pct < limit) continue;
    if (Math.abs(w.resets_at - (num(heard[kind]) ?? 0)) <= SAME_WINDOW) continue;
    next[kind] = w.resets_at;
    said.push(`Your ${name} usage is at ${Math.floor(w.used_pct)}% used, past the pact's pause line of ${limit}%; it resets at ${new Date(w.resets_at * 1000).toISOString()}.`);
  }
  if (said.length === 0) return null;
  const text = `${said.join(' ')} The pact's Usage guard holds: work is parked cleanly before a line is passed, with a commit and the state in the record, and the owner hears the figure. These figures come from the harness's own ${harness === 'codex' ? 'session transcript' : 'status line or usage command'}.`;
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
    else if (mode === 'refresh') refresh(rest[0], rest.slice(1));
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
