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
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO } from './text.mjs';
import { tempDir } from './tree.mjs';

const SOURCE = join(REPO, 'pact', 'hooks', 'usage-pause.mjs');
const NOW = () => Math.floor(Date.now() / 1000);

function setup(t) {
  const h = tempDir(t, 'pact-usage-home-');
  mkdirSync(join(h, '.pact', 'hooks'), { recursive: true });
  const script = join(h, '.pact', 'hooks', 'usage-pause.mjs');
  cpSync(SOURCE, script);
  return { h, script, dir: join(h, '.pact', 'usage'), cwd: tempDir(t, 'pact-usage-cwd-') };
}

function run(ctx, args, input) {
  const env = { ...process.env };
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
  assert.match(c.additionalContext, /The call to cut or stop work over usage is the owner's/);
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
