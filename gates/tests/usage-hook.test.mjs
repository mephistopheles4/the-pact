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
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { REPO } from './text.mjs';
import { tempDir } from './tree.mjs';

const SOURCE = join(REPO, 'pact', 'hooks', 'usage-pause.mjs');
const AGY = process.platform === 'win32' ? 'agy.exe' : 'agy';
const NOW = () => Math.floor(Date.now() / 1000);

function setup(t) {
  const h = tempDir(t, 'pact-usage-home-');
  mkdirSync(join(h, '.pact', 'hooks'), { recursive: true });
  const script = join(h, '.pact', 'hooks', 'usage-pause.mjs');
  cpSync(SOURCE, script);
  return { h, script, dir: join(h, '.pact', 'usage'), cwd: tempDir(t, 'pact-usage-cwd-') };
}

function run(ctx, args, input) {
  // No agy but the test's own: the hook would start it.
  const env = { ...process.env, HOME: ctx.h, USERPROFILE: ctx.h, LOCALAPPDATA: join(ctx.h, 'local'), PATH: ctx.path ?? (process.env.PATH ?? '').split(delimiter).filter(d => !existsSync(join(d, AGY))).join(delimiter) };
  delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [ctx.script, ...args], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env, cwd: ctx.cwd });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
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
const PTU = sid => ({ hook_event_name: 'PostToolUse', session_id: sid, tool_name: 'Bash' });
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
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95'], PTU('s-1')), QUIET, 'once per window and session');
  assert.match(run(ctx, ['hook', '--weekly', '95'], PTU('s-2')).out, /"hookEventName":"PostToolUse"/, 'another session hears it too');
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

const AFTER_REPLY = { claude: () => PTU('u'), codex: () => CODEX('u', null, 'PostToolUse'), antigravity: () => ({ ...PRE('u'), invocationNum: 2 }) };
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

const MISSING = ['missing', null];
const OTHER_WAYS = [['over an hour old', () => fresh(99, { at: NOW() - 3700 })], ['without the window a line is set for', () => fresh(0, { weekly: null, five_hour: { used_pct: 0, resets_at: NOW() + 3600 } })]];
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
  run(ctx, WEEKLY, PTU('u'));
  ageWait(ctx, 'claude', 60);
  writeSnap(ctx, 'claude', fresh(10, { at: NOW() - 3700 }));
  assert.deepEqual(run(ctx, WEEKLY, PTU('u')), QUIET);
  ageWait(ctx, 'claude', 60);
  assert.match(textOf(run(ctx, WEEKLY, PTU('u'))), /can't see your usage/);
});

test('PACT-364 C3: a subagent, a session with no line set, or one with figures for one of its two lines, starts no wait', t => {
  const ctx = setup(t);
  assert.deepEqual(run(ctx, WEEKLY, { ...PTU('u'), agent_id: 'a' }), QUIET);
  assert.deepEqual(run(ctx, ['hook', '--weekly', 'off', '--session', 'off'], PTU('u')), QUIET);
  writeSnap(ctx, 'claude', fresh(10));
  assert.deepEqual(run(ctx, ['hook', '--weekly', '95', '--session', '90'], PTU('u')), QUIET);
  assert.deepEqual(readdirSync(ctx.dir), ['claude.json']);
});

// ---------------------------------------------------------------- Antigravity's own usage command (PACT-364)

const AGY_PLACES = [['its installer', ctx => (process.platform === 'win32' ? join(ctx.h, 'local', 'agy', 'bin') : join(ctx.h, '.local', 'bin'))], ["the IDE's extension", ctx => join(ctx.h, '.gemini', 'bin')], ['the PATH', ctx => (ctx.path = join(ctx.h, 'on path'))]];
const bucket = (id, left) => ({ id, remaining_fraction: left, reset_time: new Date((NOW() + 7200) * 1000).toISOString() });
const usageOf = (...buckets) => ({ status: 'SUCCESS', account: 'someone@example.com', command: { name: 'usage', data: { groups: [{ buckets }, { buckets: [bucket('3p-weekly', 1)] }] } } });
/**
 * An agy that is Node itself under that name: run in the usage folder with
 * `usage --json`, it runs the file `usage` there, which notes the call and
 * then runs `body`. Its --version is Node's own.
 */
function plantAgy(ctx, dir, body) {
  mkdirSync(dir, { recursive: true });
  mkdirSync(ctx.dir, { recursive: true });
  if (process.platform !== 'win32') symlinkSync(process.execPath, join(dir, AGY));
  else try { linkSync(process.execPath, join(dir, AGY)); } catch { copyFileSync(process.execPath, join(dir, AGY)); }
  writeFileSync(join(ctx.dir, 'usage'), `require('node:fs').appendFileSync('calls', process.argv.slice(2).join(' ') + '\\n');\n${body}`);
}
const answers = doc => `console.log(${JSON.stringify(JSON.stringify(doc))});`;
const calls = ctx => (existsSync(join(ctx.dir, 'calls')) ? readFileSync(join(ctx.dir, 'calls'), 'utf8').trim().split('\n').length : 0);
/** Waits for the background run to do `what`, up to 20 seconds. */
async function until(what) {
  for (let i = 0; i < 200 && !what(); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(what(), 'the background run did not finish');
}
const slots = ctx => readdirSync(join(ctx.dir, 'refresh'));

for (const [place, dirOf] of AGY_PLACES) {
  test(`PACT-364 C4: with no figures, Antigravity's own command is run from where ${place} puts it, and the next model call hears a passed line`, async t => {
    const ctx = setup(t);
    plantAgy(ctx, dirOf(ctx), answers(usageOf(bucket('gemini-weekly', 0.04), bucket('gemini-5h', 0.5))));
    assert.deepEqual(run(ctx, WEEKLY, PRE('u')), QUIET);
    await until(() => existsSync(join(ctx.dir, 'antigravity.json')));
    const s = snap(ctx, 'antigravity');
    assert.deepEqual([s.weekly.used_pct, s.five_hour.used_pct], [96, 50]);
    assert.ok(Math.abs(s.at - NOW()) < 60);
    assert.ok(!JSON.stringify(s).includes('example.com'), 'no email in the snapshot');
    assert.match(textOf(run(ctx, WEEKLY, PRE('u'))), /weekly usage is at 96% used.*Antigravity's own status line or usage command\.$/);
  });
}

test('PACT-364 C5: the hook does not wait for the command, and side by side sessions start it once', async t => {
  const ctx = setup(t);
  plantAgy(ctx, AGY_PLACES[0][1](ctx), `setTimeout(() => { ${answers(usageOf(bucket('gemini-weekly', 0.5)))} }, 6000);`);
  for (const id of ['a', 'b', 'c']) assert.deepEqual(run(ctx, WEEKLY, PRE(id)), QUIET);
  assert.equal(existsSync(join(ctx.dir, 'antigravity.json')), false, 'three hooks ended before the command did');
  await until(() => existsSync(join(ctx.dir, 'antigravity.json')));
  assert.equal(calls(ctx), 1);
});

test('PACT-364 C6: figures up to ten minutes old start nothing, a failed run is not tried again in its ten minutes, and later it is', async t => {
  const ctx = setup(t);
  plantAgy(ctx, AGY_PLACES[0][1](ctx), 'process.exit(1);');
  writeSnap(ctx, 'antigravity', fresh(10, { at: NOW() - 500 }));
  run(ctx, WEEKLY, PRE('u'));
  assert.equal(existsSync(join(ctx.dir, 'refresh')), false);
  writeSnap(ctx, 'antigravity', fresh(10, { at: NOW() - 700 }));
  run(ctx, WEEKLY, PRE('u'));
  await until(() => calls(ctx) === 1);
  assert.equal(snap(ctx, 'antigravity').weekly.used_pct, 10, 'the last figures stay');
  // Over a minute later: this ten minutes' file (or the next one's, should they turn now) holds it off, and an older one doesn't.
  const claimed = (n, seconds) => {
    writeFileSync(join(ctx.dir, 'refresh', `antigravity-${n}`), '');
    utimesSync(join(ctx.dir, 'refresh', `antigravity-${n}`), NOW() - seconds, NOW() - seconds);
  };
  const slot = Math.floor(NOW() / 600);
  for (const n of [slot, slot + 1]) claimed(n, 90);
  const held = slots(ctx);
  run(ctx, WEEKLY, PRE('u'));
  assert.deepEqual(slots(ctx), held);
  for (const f of slots(ctx)) rmSync(join(ctx.dir, 'refresh', f));
  claimed(slot - 1, 90);
  run(ctx, WEEKLY, PRE('u'));
  await until(() => calls(ctx) === 2);
  assert.equal(slots(ctx).length, 1, 'the old file goes');
});

test('PACT-364 C7: neither Claude Code nor Codex starts the command, nor does a session with no line set', t => {
  const ctx = setup(t);
  plantAgy(ctx, AGY_PLACES[0][1](ctx), '');
  run(ctx, WEEKLY, PTU('u'));
  run(ctx, WEEKLY, CODEX('u', null));
  run(ctx, ['hook', '--weekly', 'off', '--session', 'off'], PRE('u'));
  assert.equal(existsSync(join(ctx.dir, 'refresh')), false);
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
