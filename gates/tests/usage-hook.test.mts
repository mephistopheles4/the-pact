// The pact's usage-pause hook (PACT-152): the script run against fixture
// status-line payloads and hook inputs, copied under a temp home as an install
// would put it, so every file it writes lands under that home.
//
// Two roles, one script:
//   snapshot <harness>   run as the harness's status-line command: reads the
//                        quota the harness pipes in and writes
//                        <pact home>/usage/<harness>.json
//   hook [--weekly N] [--session N]
//                        run as a hook: past a line on a fresh snapshot, tells
//                        the session once per window and session
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, rmdirSync, utimesSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { copiesToAsk, programOf } from '../../pact/hooks/usage-pause.mts';
import { copyInstalled } from './gate-files.mts';
import { tempDir } from './tree.mts';
import { HANG_MS, until } from './wait.mts';

const NOW = () => Math.floor(Date.now() / 1000);

function setup(t): { h: string; script: string; dir: string; cwd: string; path?: string; env?: NodeJS.ProcessEnv } {
  // Windows removes no folder a background check still runs in.
  const h = tempDir({ after: remove => t.after(() => until(() => (remove(), true), 'the background check to end')) }, 'pact-usage-home-');
  mkdirSync(join(h, '.pact', 'hooks'), { recursive: true });
  const script = join(h, '.pact', 'hooks', 'usage-pause.mjs');
  for (const name of ['usage-pause', 'run']) copyInstalled(`pact/hooks/${name}.mjs`, join(h, '.pact', 'hooks', `${name}.mjs`));
  return { h, script, dir: join(h, '.pact', 'usage'), cwd: tempDir(t, 'pact-usage-cwd-') };
}

const EXE = process.platform === 'win32' ? '.exe' : '';
function envOf(ctx) {
  // No program but the test's own: the hook would start the real one.
  const real = d => ['agy', 'claude'].some(p => existsSync(join(d, p + EXE)));
  const kept = Object.entries(process.env).filter(([k]) => !/^(CLAUDE|PACT_USAGE|NODE_OPTIONS$|PATH$)/i.test(k));
  return { ...Object.fromEntries(kept), HOME: ctx.h, USERPROFILE: ctx.h, LOCALAPPDATA: join(ctx.h, 'local'), PATH: [...(ctx.path ? [ctx.path] : []), ...(process.env.PATH ?? '').split(delimiter).filter(d => !real(d))].join(delimiter), ...ctx.env };
}
function run(ctx, args, input, script = ctx.script) {
  const r = spawnSync(process.execPath, [script, ...args], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env: envOf(ctx), cwd: ctx.cwd });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
/** The same, without waiting, so that several run at once. */
const runAtOnce = (ctx, args, input) => new Promise(done => {
  const child = spawn(process.execPath, [ctx.script, ...args], { env: envOf(ctx), cwd: ctx.cwd, stdio: ['pipe', 'ignore', 'ignore'] });
  child.on('close', done);
  child.stdin.end(JSON.stringify(input));
});
const snap = (ctx, harness) => JSON.parse(readFileSync(join(ctx.dir, `${harness}.json`), 'utf8'));
const writeSnap = (ctx, harness, doc) => {
  mkdirSync(ctx.dir, { recursive: true });
  writeFileSync(join(ctx.dir, `${harness}.json`), JSON.stringify({ schema: 1, harness, ...doc }));
};
const QUIET = { code: 0, out: '', err: '' };

// ---------------------------------------------------------------- snapshot

test('PACT-152 C1: a Claude Code status-line payload becomes a snapshot of both windows, with no output', t => {
  const ctx = setup(t);
  const r = run(ctx, ['snapshot', 'claude'], { session_id: 's1', rate_limits: { five_hour: { used_percentage: 23.5, resets_at: 1738425600 }, seven_day: { used_percentage: 41.2, resets_at: 1738857600 } } });
  assert.deepEqual(r, QUIET);
  const s = snap(ctx, 'claude');
  assert.deepEqual({ ...s, at: 0 }, { schema: 1, harness: 'claude', at: 0, five_hour: { used_pct: 23.5, resets_at: 1738425600 }, weekly: { used_pct: 41.2, resets_at: 1738857600 }, unknown: [] });
  assert.ok(Math.abs(s.at - NOW()) < 60, 'at is now');
  assert.deepEqual(readdirSync(ctx.h).sort(), ['.pact']);
  assert.deepEqual(readdirSync(join(ctx.h, '.pact')).sort(), ['hooks', 'usage']);
  assert.deepEqual(readdirSync(ctx.cwd), [], 'nothing in the session folder');
});

test('PACT-152 C2: Antigravity buckets map by name, the most used bucket of a kind wins, disabled and unnamed ones are left out', t => {
  const ctx = setup(t);
  const now = NOW();
  const r = run(ctx, ['snapshot', 'antigravity'], {
    email: 'someone@example.com',
    quota: {
      'gemini-weekly': { remaining_fraction: 0.9, reset_time: '2026-07-06T07:50:32Z', reset_in_seconds: 560580 },
      'claude-weekly': { remaining_fraction: 0.25, reset_in_seconds: 1000 },
      'gemini-5h': { remaining_fraction: 0.5, reset_in_seconds: 3600 },
      'claude-five-hour': { remaining_fraction: 0.1, reset_in_seconds: 7200, disabled: true },
      'mystery-bucket': { remaining_fraction: 0.01, reset_in_seconds: 10 },
      'bad id with spaces': { remaining_fraction: 0.01 },
    },
  });
  assert.deepEqual(r, QUIET);
  const s = snap(ctx, 'antigravity');
  assert.equal(s.weekly.used_pct, 75);
  assert.ok(Math.abs(s.weekly.resets_at - (now + 1000)) < 60, 'reset_in_seconds counts from now');
  assert.equal(s.five_hour.used_pct, 50, 'the disabled 5-hour bucket is left out');
  assert.deepEqual(s.unknown, ['mystery-bucket'], 'an unnamed bucket is listed by id; a malformed id is dropped');
  assert.ok(!readFileSync(join(ctx.dir, 'antigravity.json'), 'utf8').includes('example.com'), 'no email in the snapshot');
});

test('PACT-152 C2: reset_time is read when reset_in_seconds is absent', t => {
  const ctx = setup(t);
  run(ctx, ['snapshot', 'antigravity'], { quota: { 'gemini-weekly': { remaining_fraction: 0.5, reset_time: '2030-01-01T00:00:00Z' } } });
  assert.equal(snap(ctx, 'antigravity').weekly.resets_at, Date.UTC(2030, 0, 1) / 1000);
  assert.equal(snap(ctx, 'antigravity').five_hour, null);
});

test('PACT-152 C3: a payload with no quota, bad JSON or an unknown harness writes nothing and stays quiet', t => {
  const ctx = setup(t);
  for (const [args, input] of [[['snapshot', 'claude'], { session_id: 's' }], [['snapshot', 'claude'], 'not json'], [['snapshot', 'nope'], { rate_limits: { five_hour: { used_percentage: 1, resets_at: 1 } } }], [['snapshot', '../x'], {}], [['snapshot', 'antigravity'], { quota: { 'gemini-weekly': { remaining_fraction: 7 } } }]]) {
    assert.deepEqual(run(ctx, args, input), QUIET, JSON.stringify(args));
  }
  assert.equal(existsSync(ctx.dir), false);
});

// ---------------------------------------------------------------- hook

const UPS = sid => ({ hook_event_name: 'UserPromptSubmit', session_id: sid, prompt: 'go' });
const BATCH = sid => ({ hook_event_name: 'PostToolBatch', session_id: sid, tool_calls: [{ tool_name: 'Bash' }] });
const PRE = cid => ({ hookEventName: 'PreInvocation', conversationId: cid, invocationNum: 1 });
const fresh = (used, extra = {}) => ({ at: NOW(), five_hour: null, weekly: { used_pct: used, resets_at: NOW() + 86400 }, unknown: [], ...extra });

test('PACT-152 C4: past the weekly line on Claude Code, the session hears it once, with the figure, the line and the reset', t => {
  const ctx = setup(t);
  writeSnap(ctx, 'claude', fresh(96.4));
  const r = run(ctx, ['hook', '--weekly', '95'], UPS('s-1'));
  assert.equal(r.code, 0);
  const c = JSON.parse(r.out).hookSpecificOutput;
  assert.equal(c.hookEventName, 'UserPromptSubmit');
  assert.match(c.additionalContext, /weekly usage is at 96% used, past the pact's pause line of 95%/);
  assert.match(c.additionalContext, /resets at \d{4}-\d\d-\d\dT/);
  assert.match(c.additionalContext, /the owner hears the figure/);
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95'], BATCH('s-1')), QUIET, 'once per window and session');
  assert.match(run(ctx, ['hook', '--weekly', '95'], BATCH('s-2')).out, /"hookEventName":"PostToolBatch"/, 'another session hears it too');
  assert.deepEqual(readdirSync(ctx.cwd), []);
});

test('PACT-152 C4: under the line, or with no line given, the hook is quiet and writes nothing', t => {
  const ctx = setup(t);
  writeSnap(ctx, 'claude', fresh(94.9));
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95'], UPS('s')), QUIET);
  writeSnap(ctx, 'claude', fresh(99));
  assert.deepEqual(run(ctx, ['hook'], UPS('s')), QUIET, 'no line set');
  assert.deepEqual(run(ctx, ['hook', '--weekly', 'off'], UPS('s')), QUIET, 'off');
  assert.deepEqual(readdirSync(ctx.dir), ['claude.json']);
});

test('PACT-152 C5: on Antigravity, PreInvocation gets a system message step', t => {
  const ctx = setup(t);
  writeSnap(ctx, 'antigravity', fresh(10, { five_hour: { used_pct: 91, resets_at: NOW() + 3600 } }));
  const r = run(ctx, ['hook', '--weekly', '95', '--session', '90'], PRE('c-1'));
  const out = JSON.parse(r.out);
  assert.equal(out.injectSteps.length, 1);
  assert.match(out.injectSteps[0].systemMessage.systemMessage, /5-hour usage is at 91% used, past the pact's pause line of 90%/);
  assert.equal(out.terminationBehavior, undefined, 'it never stops the turn');
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95', '--session', '90'], PRE('c-1')), QUIET);
});

test('PACT-152 C6: a stale snapshot, or one past its reset, says nothing', t => {
  const ctx = setup(t);
  writeSnap(ctx, 'claude', fresh(99, { at: NOW() - 2 * 3600 }));
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95'], UPS('s')), QUIET, 'older than an hour');
  writeSnap(ctx, 'claude', fresh(99, { weekly: { used_pct: 99, resets_at: NOW() - 10 } }));
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95'], UPS('s')), QUIET, 'the window has reset');
});

test('PACT-152 C7: a new window (a new reset time) is heard again', t => {
  const ctx = setup(t);
  writeSnap(ctx, 'claude', fresh(99));
  assert.notEqual(run(ctx, ['hook', '--weekly', '95'], UPS('s')).out, '');
  writeSnap(ctx, 'claude', fresh(99, { weekly: { used_pct: 99, resets_at: NOW() + 7 * 86400 } }));
  assert.notEqual(run(ctx, ['hook', '--weekly', '95'], UPS('s')).out, '');
});

test('PACT-442: a reset time that moves by two seconds is the same window, and is not heard again', t => {
  const ctx = setup(t);
  const [five, week] = [NOW() + 3600, NOW() + 86400];
  const after = by => {
    writeSnap(ctx, 'codex', { at: NOW(), five_hour: { used_pct: 92, resets_at: five + by }, weekly: { used_pct: 96, resets_at: week + by }, unknown: [] });
    return run(ctx, ['hook', '--weekly', '95', '--session', '90'], CODEX('s', null, 'PostToolUse'));
  };
  assert.match(after(0).out, /5-hour usage is at 92%.*weekly usage is at 96%/);
  for (const by of [2, 0, -2, 5, -5]) assert.deepEqual(after(by), QUIET, `moved by ${by}`);
  assert.match(after(5 * 3600).out, /5-hour usage is at 92%/, 'the next window is heard');
});

test('PACT-152 C8: a Claude Code subagent, a bad session id, bad input or a bad line is quiet', t => {
  const ctx = setup(t);
  writeSnap(ctx, 'claude', fresh(99));
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95'], { ...UPS('s'), agent_id: 'a' }), QUIET);
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95'], UPS('../../x')), QUIET);
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95'], 'nope'), QUIET);
  assert.deepEqual(run(ctx, ['hook', '--weekly', '950'], UPS('s')), QUIET);
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95'], { hook_event_name: 'Stop', session_id: 's' }), QUIET, 'an event it does not speak on');
});

test('PACT-152 C9: both windows past their lines are heard in one message', t => {
  const ctx = setup(t);
  writeSnap(ctx, 'claude', fresh(97, { five_hour: { used_pct: 100, resets_at: NOW() + 600 } }));
  const text = JSON.parse(run(ctx, ['hook', '--weekly', '95', '--session', '90'], UPS('s')).out).hookSpecificOutput.additionalContext;
  assert.match(text, /5-hour usage is at 100% used/);
  assert.match(text, /weekly usage is at 97% used/);
});

// ---------------------------------------------------------------- Codex (T2)

const CODEX = (sid, transcript, event = 'UserPromptSubmit') => ({ hook_event_name: event, session_id: sid, turn_id: 't-1', model: 'gpt', cwd: '/w', transcript_path: transcript });
const tokenCount = (at, primary, secondary) => JSON.stringify({ timestamp: new Date(at * 1000).toISOString(), type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: { primary, secondary } } });

function transcript(ctx, lines) {
  const p = join(ctx.cwd, 'rollout.jsonl');
  writeFileSync(p, `${lines.join('\n')}\n`);
  return p;
}

test('PACT-152 C10: the newest token_count in a Codex transcript becomes the snapshot, and past a line the session hears it', t => {
  const ctx = setup(t);
  const now = NOW();
  const p = transcript(ctx, [
    tokenCount(now - 60, { used_percent: 10, window_minutes: 300, resets_at: now + 100 }, { used_percent: 10, window_minutes: 10080, resets_at: now + 200 }),
    JSON.stringify({ timestamp: new Date().toISOString(), type: 'response_item', payload: { type: 'message', content: 'token_count' } }),
    tokenCount(now - 5, { used_percent: 92.5, window_minutes: 300, resets_in_seconds: 1800 }, { used_percent: 40, window_minutes: 10080, resets_at: now + 86400 }),
    // A newer token_count with no figures (Codex writes rate_limits null on some turns) is passed over.
    JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: null } }),
    'not json',
  ]);
  const r = run(ctx, ['hook', '--weekly', '95', '--session', '90'], CODEX('c-1', p));
  assert.equal(r.code, 0);
  const c = JSON.parse(r.out).hookSpecificOutput;
  assert.equal(c.hookEventName, 'UserPromptSubmit');
  assert.match(c.additionalContext, /5-hour usage is at 92% used, past the pact's pause line of 90%/);
  assert.doesNotMatch(c.additionalContext, /weekly/);
  assert.match(c.additionalContext, /come from the harness's own session transcript\.$/);
  const s = snap(ctx, 'codex');
  assert.equal(s.harness, 'codex');
  assert.equal(s.at, now - 5, 'at is the event time');
  assert.equal(s.five_hour.resets_at, now - 5 + 1800, 'resets_in_seconds counts from the event');
  assert.deepEqual(s.weekly, { used_pct: 40, resets_at: now + 86400 });
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95', '--session', '90'], CODEX('c-1', p, 'PostToolUse')), QUIET, 'once per window and session');
  assert.equal(existsSync(join(ctx.dir, 'claude.json')), false, 'a Codex input never reads or writes the Claude Code snapshot');
});

test('PACT-152 C10: only the last 256 KB of the transcript is read', t => {
  const ctx = setup(t);
  const now = NOW();
  const before = tokenCount(now - 5, { used_percent: 99, window_minutes: 300, resets_at: now + 600 }, null);
  const p = transcript(ctx, [before, 'x'.repeat(300 * 1024)]);
  assert.deepEqual(run(ctx, ['hook', '--session', '90'], CODEX('c', p)), QUIET, 'the only token_count sits before the tail');
  assert.equal(existsSync(ctx.dir), false);
});

test('PACT-152 C10: a null, relative or missing transcript, or one with no known window, is quiet and writes nothing', t => {
  const ctx = setup(t);
  const now = NOW();
  const odd = transcript(ctx, [tokenCount(now, { used_percent: 99, window_minutes: 60, resets_at: now + 60 }, null)]);
  // A relative path names a transcript that would be heard if it were read.
  writeFileSync(join(ctx.cwd, 'relative.jsonl'), `${tokenCount(now, { used_percent: 99, window_minutes: 300, resets_at: now + 600 }, null)}\n`);
  for (const p of [null, 'relative.jsonl', join(ctx.cwd, 'gone.jsonl'), odd]) {
    assert.deepEqual(run(ctx, ['hook', '--weekly', '1', '--session', '1'], CODEX('c', p)), QUIET, String(p));
  }
  assert.equal(existsSync(ctx.dir), false);
});

// ---------------------------------------------------------------- figures the hook can't see (PACT-364)

const AFTER_REPLY = { claude: () => BATCH('u'), codex: () => CODEX('u', null, 'PostToolUse'), antigravity: () => ({ ...PRE('u'), invocationNum: 2 }) };
const BEFORE_REPLY = { claude: () => UPS('u'), codex: () => CODEX('u', null), antigravity: () => PRE('u') };
const WEEKLY = ['hook', '--weekly', '95'];
const textOf = r => {
  const out = JSON.parse(r.out);
  assert.equal(Object.keys(out).length, 1, 'only the text: nothing that stops a turn');
  return out.hookSpecificOutput?.additionalContext ?? out.injectSteps[0].systemMessage.systemMessage;
};
// Moves the start of the session's wait back, in place of waiting it out.
function ageWait(ctx, harness, seconds) {
  const p = join(ctx.dir, 'sessions', `${harness}-u.json`);
  const s = JSON.parse(readFileSync(p, 'utf8'));
  writeFileSync(p, JSON.stringify({ ...s, unseen_since: s.unseen_since - seconds }));
}

type Way = [string, (() => object) | null];
const MISSING: Way = ['missing', null];
const OTHER_WAYS: Way[] = [['over an hour old', () => fresh(99, { at: NOW() - 3700 })], ['without the window a line is set for', () => fresh(0, { weekly: null, five_hour: { used_pct: 0, resets_at: NOW() + 3600 } })]];
for (const harness of ['claude', 'codex', 'antigravity']) {
  for (const [name, doc] of harness === 'claude' ? [MISSING, ...OTHER_WAYS] : [MISSING]) {
    test(`PACT-364 C1: on ${harness}, figures ${name} are told once, a minute after the first reply, and a line passed later is still heard`, t => {
      const ctx = setup(t);
      if (doc) writeSnap(ctx, harness, doc());
      const event = AFTER_REPLY[harness]();
      assert.deepEqual(run(ctx, WEEKLY, event), QUIET, 'the wait starts');
      ageWait(ctx, harness, 40);
      assert.deepEqual(run(ctx, WEEKLY, event), QUIET, 'the wait is not over');
      ageWait(ctx, harness, 20);
      // Written again at each reply, as a status line does, still without the window.
      if (name.startsWith('without')) writeSnap(ctx, harness, { ...doc(), at: NOW() - 5 });
      assert.match(textOf(run(ctx, WEEKLY, event)), /can't see your usage.*pause line \(weekly 95%\)/);
      assert.deepEqual(run(ctx, WEEKLY, event), QUIET, 'told once');
      writeSnap(ctx, harness, fresh(99));
      assert.match(textOf(run(ctx, WEEKLY, event)), /weekly usage is at 99% used/);
      writeSnap(ctx, harness, fresh(99, { at: NOW() - 3700 }));
      assert.deepEqual(run(ctx, WEEKLY, event), QUIET, 'not told again when the figures go');
    });
  }

  test(`PACT-364 C2: on ${harness}, an event before the first reply starts no wait`, t => {
    const ctx = setup(t);
    assert.deepEqual(run(ctx, WEEKLY, BEFORE_REPLY[harness]()), QUIET);
    assert.equal(existsSync(ctx.dir), false);
  });
}

test('PACT-364 C2: figures written since the wait started, even if old by now, start it again', t => {
  const ctx = setup(t);
  run(ctx, WEEKLY, BATCH('u'));
  ageWait(ctx, 'claude', 60);
  writeSnap(ctx, 'claude', fresh(10, { at: NOW() - 3700 }));
  assert.deepEqual(run(ctx, WEEKLY, BATCH('u')), QUIET);
  ageWait(ctx, 'claude', 60);
  assert.match(textOf(run(ctx, WEEKLY, BATCH('u'))), /can't see your usage/);
});

test('PACT-364 C3: a subagent, a session with no line set, or one with figures for one of its two lines, starts no wait', t => {
  const ctx = setup(t);
  assert.deepEqual(run(ctx, WEEKLY, { ...BATCH('u'), agent_id: 'a' }), QUIET);
  assert.deepEqual(run(ctx, ['hook', '--weekly', 'off', '--session', 'off'], BATCH('u')), QUIET);
  writeSnap(ctx, 'claude', fresh(10));
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95', '--session', '90'], BATCH('u')), QUIET);
  assert.deepEqual(readdirSync(ctx.dir), ['claude.json']);
});

// ---------------------------------------------------------------- the harnesses' own usage commands (PACT-364)

// A stand-in for a harness's program: it answers --version from the file
// `version` beside it, and any other call from `answer`, once it has noted the
// call in `calls` and no file `hold` is left there; a file `fail` makes it exit 1. Windows starts only a real .exe
// without a shell, so there it is built with the compiler Windows carries.
const STUB_SH = `#!/bin/sh
d=$(dirname "$0")
if [ "$1" = --version ]; then cat "$d/version"; exit; fi
echo "mark=$PACT_USAGE_REFRESH session=$CLAUDE_CODE_SESSION_ID config=$CLAUDE_CONFIG_DIR $*" >> "$d/calls"
while [ -e "$d/hold" ]; do sleep 0.1; done
cat "$d/answer"
[ ! -e "$d/fail" ]
`;
const STUB_CS = `using System; using System.IO; using System.Threading;
class P { static int Main(string[] a) {
  string d = AppDomain.CurrentDomain.BaseDirectory; Func<string, string> e = Environment.GetEnvironmentVariable;
  if (a[0] == "--version") { Console.Write(File.ReadAllText(d + "version")); return 0; }
  File.AppendAllText(d + "calls", "mark=" + e("PACT_USAGE_REFRESH") + " session=" + e("CLAUDE_CODE_SESSION_ID") + " config=" + e("CLAUDE_CONFIG_DIR") + " " + string.Join(" ", a) + "\\n");
  while (File.Exists(d + "hold")) Thread.Sleep(50);
  Console.Write(File.ReadAllText(d + "answer"));
  return File.Exists(d + "fail") ? 1 : 0;
} }`;
let built;
function stubExe() {
  if (built === undefined) {
    const d = tempDir({ after: f => process.on('exit', f) }, 'pact-usage-stub-');
    writeFileSync(join(d, 'stub.cs'), STUB_CS);
    const r = spawnSync(join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['/nologo', '/out:stub.exe', 'stub.cs'], { cwd: d, encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, r.stdout);
    built = join(d, 'stub.exe');
  }
  return built;
}
const iso = seconds => new Date((NOW() + seconds) * 1000).toISOString();
const bucket = (id, left) => ({ id, remaining_fraction: left, reset_time: iso(7200) });
const row = (kind, percent) => ({ kind, group: 'g', percent, resets_at: iso(7200), scope: null });
const APPS = {
  antigravity: {
    file: 'agy',
    input: PRE,
    version: 'agy 1.5.28',
    old: ['agy 1.5.27', 'agy 1.4.99', 'agy 0.9.30', 'unknown'],
    newer: 'agy 2.0.0',
    call: 'usage --json',
    answer: (weekly, session) => JSON.stringify({ account: 'someone@example.com', command: { data: { groups: [{ buckets: [bucket('gemini-weekly', 1 - weekly / 100), bucket('gemini-5h', 1 - session / 100)] }, { buckets: [bucket('3p-weekly', 1)] }] } } }),
    none: JSON.stringify({ command: { data: { groups: [] } } }),
    half: ['a lot', -0.01, undefined].map(left => bucket('gemini-weekly', left)).concat({ ...bucket('gemini-weekly', 0.5), reset_time: 'soon' }).map(b => JSON.stringify({ command: { data: { groups: [{ buckets: [b, bucket('gemini-5h', 0.5)] }] } } })),
    // A bucket of no window without a share left, and an unused one without a reset, spoil nothing.
    odd: JSON.stringify({ command: { data: { groups: [{ buckets: [bucket('gemini-weekly', 0.04), { id: 'image-credits' }, { id: '3p-5h', remaining_fraction: 1 }] }] } } }),
    places: {
      'its installer puts it': ctx => (process.platform === 'win32' ? join(ctx.h, 'local', 'agy', 'bin', 'agy') : join(ctx.h, '.local', 'bin', 'agy')),
      "the IDE's extension puts it": ctx => join(ctx.h, '.gemini', 'bin', 'agy'),
    },
  },
  claude: {
    file: 'claude',
    input: BATCH,
    version: '2.1.273 (Claude Code)',
    old: ['2.1.272 (Claude Code)', '2.0.300 (Claude Code)', '1.9.300 (Claude Code)', '2.1.273'],
    newer: '2.2.0 (Claude Code)',
    call: '-p /usage --output-format stream-json --verbose --no-session-persistence --safe-mode --strict-mcp-config --tools  --no-chrome',
    answer: (weekly, session) => [{ type: 'system', subtype: 'init' }, { type: 'assistant', message: { content: 'someone@example.com: 1% used' }, usage_report: { rate_limits: { limits: [row('weekly_scoped', 99), row('session', session), row('weekly_all', weekly)] } } }, { type: 'result' }].map(d => JSON.stringify(d)).join('\n'),
    none: JSON.stringify({ type: 'assistant', message: { content: 'Current week (all models): 96% used' }, usage_report: { rate_limits: { limits: null } } }),
    half: [row('weekly_all', '96%'), row('weekly_all', 101), { ...row('weekly_all', 96), resets_at: 'soon' }, { ...row('weekly_all', 96), resets_at: null }].map(w => JSON.stringify({ usage_report: { rate_limits: { limits: [row('session', 50), w] } } })),
    odd: JSON.stringify({ usage_report: { rate_limits: { limits: [{ ...row('session', 0), resets_at: null }, row('weekly_all', 96)] } } }),
    places: {
      'its installer puts it': ctx => join(ctx.h, '.local', 'bin', 'claude'),
    },
  },
};
for (const app of Object.values(APPS)) {
  app.places['the PATH has it'] = ctx => {
    ctx.path = join(ctx.h, 'on path');
    return join(ctx.path, app.file);
  };
}
function plant(ctx, name, { answer = APPS[name].answer(96, 50), version = APPS[name].version, place = 'its installer puts it' } = {}) {
  const p = APPS[name].places[place](ctx);
  const at = dirname(p);
  for (const d of [at, ctx.dir]) mkdirSync(d, { recursive: true });
  if (EXE) copyFileSync(stubExe(), p + EXE);
  else writeFileSync(p, STUB_SH, { mode: 0o755 });
  for (const [f, text] of Object.entries({ answer, version })) writeFileSync(join(at, f), text);
  const calls = () => (existsSync(join(at, 'calls')) ? readFileSync(join(at, 'calls'), 'utf8').trim().split('\n') : []);
  return Object.assign(calls, { exe: p + EXE, at });
}
const written = (ctx, name) => existsSync(join(ctx.dir, `${name}.json`));
const slots = ctx => (existsSync(join(ctx.dir, 'refresh')) ? readdirSync(join(ctx.dir, 'refresh')) : []);

for (const [name, app] of Object.entries(APPS)) {
  for (const place of Object.keys(app.places)) {
    test(`PACT-364 C4: with no figures, ${name}'s own usage command is run from where ${place}, and the next event hears a passed line`, async t => {
      const ctx = setup(t);
      const calls = plant(ctx, name, { place });
      ctx.env = { ...ctx.env, CLAUDE_CODE_SESSION_ID: 'outer', CLAUDE_CONFIG_DIR: 'kept' };
      // As the installed entry starts it.
      assert.deepEqual(run(ctx, WEEKLY.slice(1), app.input('u'), join(ctx.h, '.pact', 'hooks', 'run.mjs')), QUIET);
      await until(() => written(ctx, name), "the background check's figures");
      assert.deepEqual(calls(), [`mark=1 session= config=kept ${app.call}`]);
      const s = snap(ctx, name);
      assert.deepEqual([s.weekly.used_pct, s.five_hour.used_pct], [96, 50]);
      assert.ok(Math.abs(s.at - NOW()) < 60 && Math.abs(s.weekly.resets_at - NOW() - 7200) < 60);
      assert.ok(!JSON.stringify(s).includes('example.com'), 'no email in the snapshot');
      assert.match(textOf(run(ctx, WEEKLY, app.input('u'))), /weekly usage is at 96% used.*the harness's own status line or usage command\.$/);
    });
  }

  test(`PACT-364 C5: the hook does not wait for ${name}'s command, and sessions side by side start it once`, async t => {
    const ctx = setup(t);
    const calls = plant(ctx, name);
    const hold = join(calls.at, 'hold');
    writeFileSync(hold, '');
    await Promise.all(['a', 'b', 'c', 'd', 'e'].map(id => runAtOnce(ctx, WEEKLY, app.input(id))));
    assert.equal(written(ctx, name), false, 'the hooks ended before the command did');
    rmSync(hold);
    await until(() => written(ctx, name), "the background check's figures");
    assert.equal(calls().length, 1);
  });

  test(`PACT-364 C6: ${name}'s last figures stay when it fails or its answer can't be read, and an older version is never asked`, t => {
    const ctx = setup(t);
    writeSnap(ctx, name, fresh(10));
    const before = snap(ctx, name);
    const calls = plant(ctx, name);
    const check = () => run(ctx, ['refresh', name, calls.exe], '');
    const kept = (what, asked) => {
      const n = calls().length;
      check();
      assert.deepEqual(snap(ctx, name), before, what);
      assert.equal(calls().length - n, asked, what);
    };
    for (const answer of [app.none, ...app.half, 'not JSON', '']) {
      plant(ctx, name, { answer });
      kept(answer, 1);
    }
    plant(ctx, name);
    writeFileSync(join(calls.at, 'fail'), '');
    kept('a failed exit', 1);
    rmSync(join(calls.at, 'fail'));
    for (const version of app.old) {
      plant(ctx, name, { version });
      kept(version, 0);
    }
    plant(ctx, name, { version: app.newer, answer: app.odd });
    check();
    assert.equal(snap(ctx, name).weekly.used_pct, 96);
  });

  test(`PACT-364 C7: ${name} is checked every 30 minutes, every 5 once the 5-hour one is past 80%, and no sooner after a failed check`, t => {
    const window = used => ({ used_pct: used, resets_at: NOW() + 86400 });
    // The figures, their age in seconds, the pace, and whether a check starts.
    for (const [figures, age, every, starts] of [
      [{ five_hour: window(80), weekly: window(99) }, 1700, 1800, false],
      [{ five_hour: window(80), weekly: window(99) }, 1900, 1800, true],
      [{ five_hour: window(81) }, 200, 300, false],
      [{ five_hour: window(81) }, 400, 300, true],
      [{ weekly: window(99) }, 1700, 1800, false],
      [{ five_hour: { used_pct: 81, resets_at: NOW() - 10 } }, 1700, 1800, false],
    ] as [Record<string, any>, number, number, boolean][]) {
      const ctx = setup(t);
      plant(ctx, name, { answer: app.none });
      writeSnap(ctx, name, fresh(10, { at: NOW() - age, ...figures }));
      const again = () => run(ctx, ['hook', '--weekly', '95'], app.input('u'));
      again();
      assert.equal(slots(ctx).length, starts ? 1 : 0, JSON.stringify([figures, age]));
      if (!starts) continue;
      // One earlier check, in a slot of either pace: it holds the next off for the whole time, and no longer.
      const dir = join(ctx.dir, 'refresh');
      for (const pace of [300, 1800]) {
        for (const [ago, held] of [[every - 60, true], [every + 60, false]] as [number, boolean][]) {
          for (const f of slots(ctx)) rmSync(join(dir, f));
          const earlier = `${name}-${pace}-1`;
          writeFileSync(join(dir, earlier), '');
          utimesSync(join(dir, earlier), NOW() - ago, NOW() - ago);
          again();
          assert.equal(slots(ctx).length, 1);
          assert.equal(slots(ctx)[0] === earlier, held, `${ago} seconds after a check, every ${every}`);
        }
      }
    }
  });

  test(`PACT-364 C11: ${name} is asked in its usual place first, then on the PATH, and never in a relative folder or the session's own repository`, async t => {
    const ctx = setup(t);
    const usual = plant(ctx, name, { version: app.old[0] });
    const onPath = plant(ctx, name, { place: 'the PATH has it' });
    run(ctx, WEEKLY, app.input('u'));
    await until(() => written(ctx, name), 'the figures of the second copy');
    assert.deepEqual([usual().length, onPath().length], [0, 1]);
    plant(ctx, name);
    rmSync(join(ctx.dir, `${name}.json`));
    rmSync(join(ctx.dir, 'refresh'), { recursive: true });
    run(ctx, WEEKLY, app.input('u'));
    await until(() => written(ctx, name), 'the figures of the first copy');
    assert.deepEqual([usual().length, onPath().length], [1, 1]);

    const own = setup(t);
    const repo = own.cwd;
    for (const d of ['.git', 'tools', 'work']) mkdirSync(join(repo, d));
    own.cwd = join(repo, 'work');
    for (const d of [join(repo, 'tools'), own.cwd]) for (const f of readdirSync(usual.at)) copyFileSync(join(usual.at, f), join(d, f));
    own.path = ['.', '', join(repo, 'tools')].join(delimiter);
    run(own, WEEKLY, app.input('u'));
    assert.deepEqual(slots(own), []);
  });

  test(`PACT-364 C8: inside what a check of ${name} starts, the hook does nothing`, t => {
    const ctx = setup(t);
    plant(ctx, name);
    writeSnap(ctx, name, fresh(99, { at: NOW() - 3000 }));
    ctx.env = { PACT_USAGE_REFRESH: '1' };
    assert.deepEqual(run(ctx, WEEKLY, app.input('u')), QUIET);
    assert.deepEqual(slots(ctx), []);
  });
}

// The system's own answer is the point here, so this asks the real one. HANG_MS only ends a hang.
test("PACT-364 C10: a process's own program is found from its id, and none for an id nothing has", () => {
  assert.equal(realpathSync(programOf(process.pid, HANG_MS)), realpathSync(process.execPath));
  assert.equal(programOf(2 ** 31 - 2, HANG_MS), null);
});

test("PACT-523: a slow look-up of the running session's program costs the check its figures only when another copy can give them", () => {
  const left = 50_000;
  /** A system that takes `ms` to name the program, and is stopped at the limit it is given. */
  const takes = ms => (pid, limit) => (pid === 7 && ms <= limit ? 'own' : null);
  assert.deepEqual(copiesToAsk(7, [], left, takes(12_000)), ['own']);
  assert.deepEqual(copiesToAsk(7, [], left, takes(60_000)), []);
  assert.deepEqual(copiesToAsk(7, ['usual', 'own'], left, takes(12_000)), ['usual', 'own']);
  assert.deepEqual(copiesToAsk(7, ['usual', 'own'], left, takes(1_000)), ['own', 'usual'], "the running session's comes first, and once");
  assert.deepEqual(copiesToAsk(7, ['usual'], 500, takes(1_000)), ['usual'], 'no longer than the check has left');
  assert.deepEqual(copiesToAsk(null, ['usual'], left, () => assert.fail('looked up with no session')), ['usual']);
});

// Only on Windows is the stand-in the program its process runs; elsewhere that is the shell.
test("PACT-364 C10: with claude in no usual place, the running session's own program is asked", { skip: !EXE && 'the stand-in is a shell script here' }, async t => {
  const ctx = setup(t);
  ctx.path = join(ctx.h, 'apart');
  const calls = plant(ctx, 'claude', { place: 'the PATH has it' });
  const { at } = calls;
  ctx.path = undefined;
  writeFileSync(join(at, 'hold'), '');
  const session = spawn(join(at, `claude${EXE}`), ['session'], { stdio: 'ignore' });
  await until(() => calls().length === 1, 'the running session');
  ctx.env = { CLAUDE_PID: String(session.pid) };
  run(ctx, WEEKLY, BATCH('u'));
  await until(() => calls().length === 2, 'the background check');
  rmSync(join(at, 'hold'));
  await until(() => written(ctx, 'claude'), "the background check's figures");
});

// Windows lets no test make a folder unreadable this simply, and root reads every folder.
if (!EXE && process.getuid() !== 0) {
  test('PACT-364 C11: a folder on the PATH that this user may not open stops no check', async t => {
    const ctx = setup(t);
    plant(ctx, 'claude');
    ctx.path = join(ctx.h, 'closed');
    mkdirSync(ctx.path, { mode: 0 });
    run(ctx, WEEKLY, BATCH('u'));
    rmdirSync(ctx.path);
    await until(() => written(ctx, 'claude'), "the background check's figures");
  });
}

test("PACT-364 C9: one app's check never holds off the other's, Codex has none, and with no line set nothing starts", t => {
  const ctx = setup(t);
  for (const name of Object.keys(APPS)) plant(ctx, name, { answer: '' });
  for (const app of Object.values(APPS)) run(ctx, ['hook', '--weekly', 'off', '--session', 'off'], app.input('u'));
  run(ctx, WEEKLY, CODEX('u', null));
  assert.deepEqual(slots(ctx), []);
  for (const app of Object.values(APPS)) run(ctx, WEEKLY, app.input('u'));
  assert.deepEqual(slots(ctx).map(f => f.split('-')[0]).sort(), ['antigravity', 'claude']);
});

// ---------------------------------------------------------------- the status-line wrap (T3)

// The owner's own status line, stood in for by a script that echoes the stdin it was given and exits 3.
function ownerLine(ctx) {
  const p = join(ctx.cwd, 'owner-line.mjs');
  writeFileSync(p, "let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',d=>s+=d).on('end',()=>{process.stdout.write('owner line: '+s+'\\n\\u00e9');process.exitCode=3;});");
  return `"${process.execPath}" "${p}"`;
}
const b64 = s => Buffer.from(s, 'utf8').toString('base64url');
// Spaced as JSON.stringify never writes it, so a re-serialised stdin shows.
const PAYLOAD = '{ "session_id": "s9",  "rate_limits": { "five_hour": { "used_percentage": 12, "resets_at": 1738425600 } } }';

// SHELL is cleared so the wrapped command runs in Node's default shell on every platform.
function runWrap(ctx, args, input) {
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.SHELL;
  const r = spawnSync(process.execPath, [ctx.script, ...args], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env, cwd: ctx.cwd });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test('PACT-152 C11: a wrapped status line gets the same stdin, its output and exit status come back unchanged, and the snapshot is written', t => {
  const ctx = setup(t);
  const r = runWrap(ctx, ['snapshot', 'claude', '--wrap', b64(ownerLine(ctx))], PAYLOAD);
  assert.deepEqual(r, { code: 3, out: `owner line: ${PAYLOAD}\né`, err: '' });
  assert.equal(snap(ctx, 'claude').five_hour.used_pct, 12);
});

test('PACT-152 C11: the wrapped line still shows when the payload carries no quota', t => {
  const ctx = setup(t);
  const r = runWrap(ctx, ['snapshot', 'antigravity', '--wrap', b64(ownerLine(ctx))], { session_id: 'q' });
  assert.equal(r.out, 'owner line: {"session_id":"q"}\né');
  assert.equal(existsSync(ctx.dir), false);
});

test('PACT-152 C11: a malformed --wrap runs nothing and is quiet', t => {
  const ctx = setup(t);
  const cmd = b64(ownerLine(ctx));
  for (const args of [['--wrap'], ['--wrap', 'not base64!'], ['--wrap', b64('  ')], ['--wrap', cmd, 'extra'], ['--other', cmd]]) {
    assert.deepEqual(runWrap(ctx, ['snapshot', 'claude', ...args], PAYLOAD), QUIET, JSON.stringify(args));
  }
  assert.equal(existsSync(ctx.dir), false);
});
