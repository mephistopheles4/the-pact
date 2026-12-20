// The shared key store (PACT-166): its namespace check, its
// per-namespace key folder, and that the module does nothing on import or when
// run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fsMod from 'node:fs';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { NAMESPACES, Refusal, deletePassCliKey, keyFolder, makeStore } from '../../pact/tools/keystore.mjs';
import { REPO } from './text.mjs';
import { tempDir } from './tree.mjs';

const isStore = e => e instanceof Refusal && e.id === 'store';

/** An io whose every spawn is counted and answers as an empty store would. */
function countingIo(platform) {
  const calls = [];
  const io = {
    platform,
    env: { SystemRoot: 'C:\\Windows' },
    home: '/nowhere',
    tmp: '.',
    secrets: new Set(),
    fs: { mkdtempSync: () => 'run', rmSync: () => {}, lstatSync: () => { throw Object.assign(new Error('none'), { code: 'ENOENT' }); } },
    spawn: (...a) => (calls.push(a), { status: 0, stdout: 'NONE', stderr: '' }),
  };
  return { io, calls };
}

// C2: a target or a list prefix outside the caller's namespace refuses `store` before any backend runs.
test('the key store refuses a target or prefix outside its namespace before any spawn, on every platform', () => {
  for (const platform of ['win32', 'darwin', 'linux', 'freebsd']) {
    for (const namespace of NAMESPACES) {
      const other = NAMESPACES.find(n => n !== namespace);
      const { io, calls } = countingIo(platform);
      const store = makeStore(io, { namespace });
      for (const target of [`the-pact/${other}/claude/token`, `the-pact/${namespace}/../${other}/claude/token`, `the-pact/${namespace}/./key`, `the-pact/${namespace}/a b`, 'the-pact/', `the-pact/${namespace}`, `x/the-pact/${namespace}/key`, '', null]) {
        assert.throws(() => store.read(target), isStore, `${platform} ${namespace} read ${target}`);
        assert.throws(() => store.write(target, Buffer.from('secret')), isStore, `${platform} ${namespace} write ${target}`);
        assert.throws(() => store.delete(target), isStore, `${platform} ${namespace} delete ${target}`);
        assert.throws(() => store.list(target), isStore, `${platform} ${namespace} list ${target}`);
      }
      assert.equal(calls.length, 0, `${platform} ${namespace}: no backend ran`);
    }
  }
});

// PACT-165 C12: the one target outside a namespace the store touches is pass-cli's own session key, deleted
// only, only on Windows, only by its exact shape; any other target or platform refuses `store` before a spawn.
test('the key store deletes pass-cli\'s session key only by its exact shape, only on Windows', () => {
  const KEY = `cli-local-key:${'0'.repeat(64)}.ProtonPassCLI`;
  for (const platform of ['darwin', 'linux', 'freebsd']) {
    const { io, calls } = countingIo(platform);
    assert.throws(() => deletePassCliKey(io, KEY), isStore, platform);
    assert.equal(calls.length, 0, `${platform}: no backend ran`);
  }
  const { io, calls } = countingIo('win32');
  for (const target of ['the-pact/signet/claude/key', 'ProtonPass-PAT', `cli-local-key:${'0'.repeat(63)}.ProtonPassCLI`, `cli-local-key:${'A'.repeat(64)}.ProtonPassCLI`, `${KEY}x`, `x${KEY}`, '', null]) {
    assert.throws(() => deletePassCliKey(io, target), isStore, String(target));
  }
  assert.equal(calls.length, 0, 'no backend ran for a refused target');
  io.spawn = (...a) => (calls.push(a), { status: 0, stdout: 'OK', stderr: '' });
  deletePassCliKey(io, KEY);
  assert.equal(calls.length, 1);
  assert.match(String(calls[0][2].input), /^delete\n/);
  assert.equal(Buffer.from(String(calls[0][2].input).split('\n')[1], 'base64').toString('utf8'), KEY);
});

// C2: a target inside the namespace reaches the backend.
test('the key store passes a target inside its namespace to the backend', () => {
  const { io, calls } = countingIo('win32');
  assert.equal(makeStore(io, { namespace: 'signet' }).read('the-pact/signet/claude/token'), null);
  assert.equal(calls.length, 1);
});

test('the key store refuses a namespace it does not serve', () => {
  for (const file of [false, true]) {
    for (const namespace of [undefined, '', 'keystore', 'gh-app', 'SIGNET', 'signet/', '../signet', '__proto__']) assert.throws(() => makeStore(countingIo('linux').io, { namespace, file }), isStore, `${namespace} file ${file}`);
  }
});

// each namespace's file store keeps to its own folder, ~/.local/share/the-pact-<namespace>.
test('the file store writes to its own namespace folder only', t => {
  const home = tempDir(t);
  for (const namespace of NAMESPACES) mkdirSync(keyFolder(home, namespace), { recursive: true });
  const io = { platform: 'linux', env: {}, home, tmp: home, secrets: new Set(), fs: fsMod, spawn: () => assert.fail('no spawn') };
  makeStore(io, { namespace: 'signet', file: true }).write('the-pact/signet/claude/token', Buffer.from('a-secret-value'));
  assert.equal(readdirSync(keyFolder(home, 'signet')).length, 1);
  assert.equal(readdirSync(keyFolder(home, 'linear-app')).length, 0);
  assert.deepEqual(makeStore(io, { namespace: 'signet', file: true }).read('the-pact/signet/claude/token'), Buffer.from('a-secret-value'));
  assert.equal(makeStore(io, { namespace: 'linear-app', file: true }).list('the-pact/linear-app/').length, 0);
});

// PACT-166 round 2 (carried to PACT-167): on a Secret Service, each namespace keeps its items under its own pact-store value, so one tool's list decrypts no other tool's secrets.
test('on a Secret Service, every call carries its own namespace pact-store value', () => {
  for (const [namespace, value] of [['signet', 'the-pact-signet'], ['linear-app', 'the-pact-linear-app']]) {
    const { io, calls } = countingIo('linux');
    const store = makeStore(io, { namespace });
    const target = `the-pact/${namespace}/claude/token`;
    store.read(target);
    // The fake answers every lookup with the same text, so the write's read-back refuses; its store call is what counts here.
    assert.throws(() => store.write(target, Buffer.from('v')), isStore);
    store.delete(target);
    store.list(`the-pact/${namespace}/`);
    assert.deepEqual(calls.map(([, args]) => args[0]), ['lookup', 'store', 'lookup', 'clear', 'search']);
    for (const [file, args] of calls) {
      assert.equal(file, '/usr/bin/secret-tool');
      const at = args.indexOf('pact-store');
      assert.ok(at >= 0 && args[at + 1] === value, `${namespace}: ${args.join(' ')}`);
    }
  }
});

// PACT-293 C3: a store operation's helper calls end within 60 s together, so a tool's lease is never left unrefreshed
// past its stale window: each call gets the time left, and one that runs out, or finds none left, refuses store/slow.
test('PACT-293 C3: a key store step past 60 s is stopped and refuses store/slow', { timeout: 120_000 }, t => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const isSlow = e => e instanceof Refusal && e.id === 'store/slow';
  const target = 'the-pact/signet/claude/token';
  // The store call takes 50 s: the read-back gets the 10 s left, and runs out.
  const { io, calls } = countingIo('linux');
  io.spawn = (file, args, opts) => {
    calls.push([file, args, opts]);
    if (args[0] === 'store') {
      t.mock.timers.tick(50_000);
      return { status: 0, stdout: '', stderr: '' };
    }
    return { status: null, stdout: '', stderr: '', error: Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }) };
  };
  assert.throws(() => makeStore(io, { namespace: 'signet' }).write(target, Buffer.from('v')), isSlow);
  assert.deepEqual(calls.map(([, args, opts]) => [args[0], opts.timeout]), [['store', 60_000], ['lookup', 10_000]]);
  // A store call that takes the whole 60 s leaves nothing: the read-back is never started.
  const slow = countingIo('linux');
  slow.io.spawn = (file, args, opts) => (slow.calls.push([file, args, opts]), t.mock.timers.tick(60_000), { status: 0, stdout: '', stderr: '' });
  assert.throws(() => makeStore(slow.io, { namespace: 'signet' }).write(target, Buffer.from('v')), isSlow);
  assert.equal(slow.calls.length, 1);
  // The next operation has its own 60 s.
  slow.io.spawn = (file, args, opts) => (slow.calls.push([file, args, opts]), { status: 1, stdout: '', stderr: '' });
  assert.equal(makeStore(slow.io, { namespace: 'signet' }).read(target), null);
  assert.equal(slow.calls.at(-1)[2].timeout, 60_000);
});

// C2: the module does nothing on import or when run.
test('importing or running the key store writes nothing and prints nothing', t => {
  const dir = tempDir(t);
  const file = join(REPO, 'pact', 'tools', 'keystore.mjs');
  // The home and temp folders point into the run's own folder, so a write to either shows up there.
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, TMPDIR: dir, TEMP: dir, TMP: dir };
  const runs = [
    spawnSync(process.execPath, [file, 'read', 'the-pact/signet/claude/key'], { cwd: dir, env, encoding: 'utf8' }),
    spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(new URL(`file:///${file.replaceAll('\\', '/')}`).href)});`], { cwd: dir, env, encoding: 'utf8' }),
  ];
  for (const r of runs) {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
  }
  assert.deepEqual(readdirSync(dir), []);
});
