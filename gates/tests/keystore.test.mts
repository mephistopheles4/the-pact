// The shared key store (PACT-166, PACT-322): its namespace check, its
// per-namespace key folder, the platform stores through @napi-rs/keyring with
// the old names kept beside the new (PACT-315 spec V4, D9-D15), and that the
// module does nothing on import or when run. A Map-backed fake stands in for
// the package; the real stores run only in CI, with PACT_KEYRING_TESTS=1.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import * as fsMod from 'node:fs';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { NAMESPACES, Refusal, deletePassCliKey, keyFolder, makeStore } from '../../pact/tools/keystore.mts';
import { SECRET, fakeKeyring, fakeSecretTool } from './secret-service.mts';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';
import { alive, until } from './wait.mts';

const isStore = e => e instanceof Refusal && e.id === 'store' && e.message === 'store';
const isMigrate = e => e instanceof Refusal && e.id === 'store-migrate' && e.message === 'store-migrate';
const T = 'the-pact/signet/claude/token';
const SVC = 'the-pact/signet';

/** A fake /usr/bin/security on a Map keyed by service, as the macOS names are; a write comes on `security -i`'s stdin. */
function fakeSecurity() {
  const items = new Map();
  const spawns = [];
  const spawn = (file, args, opts) => {
    spawns.push([file, args, opts]);
    assert.equal(file, '/usr/bin/security');
    const words = args[0] === '-i' ? opts.input.trim().split(' ') : args;
    const svc = words[words.indexOf('-s') + 1];
    assert.equal(words[words.indexOf('-a') + 1], 'the-pact');
    if (words[0] === 'find-generic-password') return items.has(svc) ? { status: 0, stdout: `${items.get(svc)}\n`, stderr: '' } : { status: 44, stdout: '', stderr: '' };
    if (words[0] === 'add-generic-password') return items.set(svc, words[words.indexOf('-w') + 1]), { status: 0, stdout: '', stderr: '' };
    if (words[0] === 'delete-generic-password') return items.delete(svc) ? { status: 0, stdout: '', stderr: '' } : { status: 44, stdout: '', stderr: '' };
    return assert.fail(`security ${words[0]}`);
  };
  return { items, spawns, spawn };
}

/** An io for one platform, with the fake package, a fake secret-tool, a fake security and no key folder. */
function world(platform) {
  const kr = fakeKeyring();
  const st = fakeSecretTool();
  const sec = fakeSecurity();
  const io = {
    platform,
    env: {},
    home: '/nowhere',
    tmp: '.',
    keyring: kr.keyring,
    fs: { mkdtempSync: () => 'run', rmSync: () => {}, lstatSync: () => { throw Object.assign(new Error('none'), { code: 'ENOENT' }); } },
    spawn: (file, ...rest: [any, any]) => (file === '/usr/bin/security' ? sec.spawn(file, ...rest) : st.spawn(file, ...rest)),
  };
  return { io, kr, st, sec, store: makeStore(io, { namespace: 'signet' }) };
}

// The old name and the new name of T on Linux, the platform with two, as the fakes key them.
const OLD = {
  linux: w => ({ get: () => (w.st.items.has(`the-pact-signet|${T}`) ? Buffer.from(w.st.items.get(`the-pact-signet|${T}`), 'base64') : null), set: v => w.st.items.set(`the-pact-signet|${T}`, v.toString('base64')) }),
};
const NEW = w => ({ get: () => w.kr.items.get(`${SVC}|${T}`) ?? null, set: v => w.kr.items.set(`${SVC}|${T}`, Buffer.from(v)) });

// C13: a target outside the caller's namespace refuses `store` before any backend runs.
test('the key store refuses a target outside its namespace before any keyring call or spawn, on every platform', () => {
  for (const platform of ['win32', 'darwin', 'linux', 'freebsd']) {
    for (const namespace of NAMESPACES) {
      const other = NAMESPACES.find(n => n !== namespace);
      const w = world(platform);
      const store = makeStore(w.io, { namespace });
      for (const target of [`the-pact/${other}/claude/token`, `the-pact/${namespace}/../${other}/claude/token`, `the-pact/${namespace}/./key`, `the-pact/${namespace}/a b`, 'the-pact/', `the-pact/${namespace}`, `x/the-pact/${namespace}/key`, '', null]) {
        assert.throws(() => store.read(target), isStore, `${platform} ${namespace} read ${target}`);
        assert.throws(() => store.write(target, Buffer.from('secret')), isStore, `${platform} ${namespace} write ${target}`);
        assert.throws(() => store.delete(target), isStore, `${platform} ${namespace} delete ${target}`);
      }
      assert.deepEqual(w.kr.calls, [], `${platform} ${namespace}: no keyring call`);
      assert.equal(w.st.spawns.length + w.sec.spawns.length, 0, `${platform} ${namespace}: no spawn`);
    }
  }
});

test('the key store refuses a namespace it does not serve', () => {
  for (const file of [false, true]) {
    for (const namespace of [undefined, '', 'keystore', 'gh-app', 'SIGNET', 'signet/', '../signet', '__proto__']) assert.throws(() => makeStore(world('linux').io, { namespace, file }), isStore, `${namespace} file ${file}`);
  }
});

// PACT-165 C12: the one target outside a namespace the store touches is pass-cli's own session key, deleted
// only, only on Windows, only by its exact shape; any other target or platform refuses `store` before a call.
test("the key store deletes pass-cli's session key only by its exact shape, only on Windows", () => {
  const KEY = `cli-local-key:${'0'.repeat(64)}.ProtonPassCLI`;
  for (const platform of ['darwin', 'linux', 'freebsd']) {
    const w = world(platform);
    assert.throws(() => deletePassCliKey(w.io, KEY), isStore, platform);
    assert.deepEqual(w.kr.calls, [], `${platform}: no keyring call`);
  }
  const w = world('win32');
  for (const target of ['the-pact/signet/claude/key', 'ProtonPass-PAT', `cli-local-key:${'0'.repeat(63)}.ProtonPassCLI`, `cli-local-key:${'A'.repeat(64)}.ProtonPassCLI`, `${KEY}x`, `x${KEY}`, '', null]) {
    assert.throws(() => deletePassCliKey(w.io, target), isStore, String(target));
  }
  assert.deepEqual(w.kr.calls, [], 'no keyring call for a refused target');
  w.kr.items.set(`target|${KEY}`, Buffer.from('k'));
  deletePassCliKey(w.io, KEY);
  assert.deepEqual(w.kr.calls, [['withTarget', KEY, 'the-pact', 'the-pact'], 'deleteCredential']);
  assert.equal(w.kr.items.size, 0);
});

// C9: the D9 names and the raw bytes, on each platform, and the D10 old names beside them.
test('the key store reads, writes and deletes through the package under the D9 names, with the raw bytes; macOS keeps /usr/bin/security', () => {
  const bytes = Buffer.from([0, 1, 2, 250, 255, 10, 13]);
  const win = world('win32');
  win.store.write(T, bytes);
  assert.deepEqual(win.kr.calls.filter(Array.isArray), [['withTarget', T, SVC, T]], 'Windows: the target is the TargetName, the service and the account');
  assert.deepEqual([...win.kr.items], [[`target|${T}`, bytes]]);
  assert.deepEqual(win.store.read(T), bytes);
  win.store.delete(T);
  assert.equal(win.kr.items.size, 0);
  assert.equal(win.st.spawns.length, 0, 'Windows spawns nothing');

  // S9: on macOS the package's reads prompt for an item another program wrote, so the Keychain stays on /usr/bin/security, one name.
  const mac = world('darwin');
  mac.store.write(T, bytes);
  assert.deepEqual([...mac.sec.items], [[T, bytes.toString('base64')]], 'macOS: service the target, account the-pact, base64 text');
  const add = mac.sec.spawns.find(([, args]) => args[0] === '-i');
  assert.ok(add && !add[1].includes(bytes.toString('base64')), 'the value goes on stdin, never in an argument');
  assert.deepEqual(mac.store.read(T), bytes);
  mac.store.delete(T);
  assert.equal(mac.sec.items.size, 0);
  mac.store.delete(T);
  assert.equal(mac.store.read(T), null, 'nothing stored reads as null, and deleting it again succeeds');
  assert.deepEqual(mac.kr.calls, [], 'macOS never loads the package');
  // A failed security call, or a value that is not base64, refuses store.
  const bad = world('darwin');
  bad.sec.items.set(T, 'not base64!');
  assert.throws(() => bad.store.read(T), isStore);
  bad.io.spawn = () => ({ status: 1, stdout: '', stderr: SECRET });
  for (const call of [() => bad.store.read(T), () => bad.store.write(T, bytes), () => bad.store.delete(T)]) assert.throws(call, (e: any) => isStore(e) && !String(e.stack).includes(SECRET));

  const lin = world('linux');
  lin.store.write(T, bytes);
  assert.deepEqual(OLD.linux(lin).get(), bytes, 'Linux old name: pact-store and pact-target attributes');
  assert.deepEqual(NEW(lin).get(), bytes);
  const made = lin.kr.calls.filter(c => Array.isArray(c) && c[0] === 'new');
  assert.ok(made.length && made.every(c => c[1] === SVC && c[2] === T && c[3]?.linux?.store === 'secret-service'), 'Linux: every entry names the Secret Service');
  const stored = lin.st.spawns.find(([, args]) => args[0] === 'store');
  assert.ok(!stored[1].includes(bytes.toString('base64')), 'the value goes on stdin, never in an argument');
  lin.store.delete(T);
  assert.equal(lin.kr.items.size + lin.st.items.size, 0);

  // An error the package throws is the fixed store refusal: its message, which here carries a secret, is dropped.
  for (const platform of ['win32', 'linux']) {
    // Each failing call is paired with the store call that reaches it, on a stored item, so a swallowed error fails the test.
    for (const [op, call] of [['getSecret', s => s.read(T)], ['setSecret', s => s.write(T, bytes)], ['deleteCredential', s => s.delete(T)]] as [string, (...args: any[]) => any][]) {
      const w = world(platform);
      w.store.write(T, bytes);
      w.kr.fail.add(op);
      assert.throws(() => call(w.store), (e: any) => isStore(e) && !String(e.stack).includes(SECRET), `${platform} ${op}`);
    }
  }
});

// C11: D11's five read cases on Linux, the platform with two names, write and delete order, and only delete removing an old name.
for (const platform of ['linux']) {
  test(`D11 on ${platform}: the old name decides, migration copies without loss, and only delete removes an old-name item`, () => {
    const a = Buffer.from('value-a');
    const b = Buffer.from('value-b');

    // Old there, new missing: copied to the new name and read back; the old item stays.
    let w = world(platform);
    OLD[platform](w).set(a);
    assert.deepEqual(w.store.read(T), a);
    assert.deepEqual(NEW(w).get(), a);
    assert.deepEqual(OLD[platform](w).get(), a, 'the old item stays');

    // The same, with a read-back that differs: store-migrate, and the old item stays.
    w = world(platform);
    OLD[platform](w).set(a);
    const set = w.io.keyring.Entry.prototype.setSecret;
    w.io.keyring.Entry.prototype.setSecret = function (u8) {
      set.call(this, u8.subarray(1));
    };
    assert.throws(() => w.store.read(T), isMigrate);
    assert.deepEqual(OLD[platform](w).get(), a, 'a failed migration leaves the old item');
    w.io.keyring.Entry.prototype.setSecret = set;
    // And with a write that fails.
    w = world(platform);
    OLD[platform](w).set(a);
    w.kr.fail.add('setSecret');
    assert.throws(() => w.store.read(T), isMigrate);
    assert.deepEqual(OLD[platform](w).get(), a);

    // Both there and equal: read, nothing written.
    w = world(platform);
    OLD[platform](w).set(a);
    NEW(w).set(a);
    assert.deepEqual(w.store.read(T), a);
    assert.ok(!w.kr.calls.includes('setSecret'));

    // Both there, different (a rollback rotated the old name): the old value, and the new name rewritten with it.
    w = world(platform);
    OLD[platform](w).set(a);
    NEW(w).set(b);
    assert.deepEqual(w.store.read(T), a);
    assert.deepEqual(NEW(w).get(), a);

    // New there, old gone (a rollback forgot it): absent, and the new copy removed.
    w = world(platform);
    NEW(w).set(b);
    assert.equal(w.store.read(T), null);
    assert.equal(NEW(w).get(), null);

    // Neither: absent.
    assert.equal(world(platform).store.read(T), null);

    // write: both names hold the new value; delete: both go.
    w = world(platform);
    OLD[platform](w).set(a);
    NEW(w).set(a);
    w.store.write(T, b);
    assert.deepEqual(OLD[platform](w).get(), b);
    assert.deepEqual(NEW(w).get(), b);
    w.store.delete(T);
    assert.equal(OLD[platform](w).get(), null);
    assert.equal(NEW(w).get(), null);

    // A failed half of write or delete refuses store, so the caller never sees a forget done with a copy left.
    for (const [op, call] of [['setSecret', s => s.write(T, b)], ['deleteCredential', s => s.delete(T)]] as [string, (...args: any[]) => any][]) {
      w = world(platform);
      OLD[platform](w).set(a);
      NEW(w).set(a);
      w.kr.fail.add(op);
      assert.throws(() => call(w.store), isStore, op);
    }
    // The old half fails: store refuses, and the new name is untouched, since the old name goes first.
    for (const [op, call] of [['store', s => s.write(T, b)], ['clear', s => s.delete(T)]] as [string, (...args: any[]) => any][]) {
      w = world(platform);
      OLD[platform](w).set(a);
      NEW(w).set(a);
      w.st.fail.add(op);
      assert.throws(() => call(w.store), isStore, `secret-tool ${op}`);
      assert.deepEqual(NEW(w).get(), a, `secret-tool ${op}: the new name is not reached`);
    }

    // Only delete removes an old-name item: no read or write leaves the old name empty.
    for (const run of [s => s.read(T), s => s.write(T, b)]) {
      w = world(platform);
      OLD[platform](w).set(a);
      NEW(w).set(b);
      run(w.store);
      assert.ok(OLD[platform](w).get(), 'the old item is still there');
    }
  });
}

// PACT-480: a locked keyring has its own refusal, under either name.
test('a locked Secret Service refuses store/locked, and an unlocked one with nothing reads as none', () => {
  const locked = e => e instanceof Refusal && e.id === 'store/locked' && e.message === 'store/locked';
  for (const names of [['old'], ['new'], ['old', 'new']]) {
    for (const service of [false, true]) {
      const w = world('linux');
      if (names.includes('old')) OLD.linux(w).set(Buffer.from(SECRET));
      if (names.includes('new')) NEW(w).set(Buffer.from(SECRET));
      const store = makeStore(w.io, { namespace: 'signet', service });
      const absent = 'the-pact/signet/codex/token';
      for (const how of ['locked', 'hidden']) {
        for (const { fail } of [w.st, w.kr]) fail.add(how);
        // Beside a key folder, the two refusals are told apart.
        for (const t of [T, absent]) {
          const id = service && (t === absent || how === 'hidden') ? 'store/unlisted' : 'store/locked';
          for (const op of ['read', 'delete']) assert.throws(() => store[op](t), (e: any) => e instanceof Refusal && e.id === id, `${how}, ${names} ${op} ${t}, service ${service}`);
        }
        if (!service && how === 'locked') assert.throws(() => store.write(absent, Buffer.from('v')), locked);
        for (const { fail } of [w.st, w.kr]) fail.clear();
      }
      // No dbus-send to ask.
      for (const { fail } of [w.st, w.kr]) for (const no of ['locked', 'dbus-send']) fail.add(no);
      for (const op of ['read', 'delete']) assert.throws(() => store[op](T), locked, `no dbus-send, ${names} ${op}, service ${service}`);
      assert.equal(store.read(absent), null);
      for (const { fail } of [w.st, w.kr]) fail.clear();
      // Unlocked, and with no dbus-send to ask.
      for (const no of ['none', 'dbus-send']) {
        w.st.fail.add(no);
        assert.equal(store.read(absent), null);
        store.delete(absent);
      }
    }
  }
  // An unlocked item one lookup missed: search prints its value, and the refusal carries none of it.
  const missed = world('linux');
  const value = Buffer.from(SECRET);
  OLD.linux(missed).set(value);
  const { spawn } = missed.io;
  missed.io.spawn = (file, args, opts) => (args[0] === 'lookup' ? { status: 1, stdout: '', stderr: '' } : spawn(file, args, opts));
  assert.throws(() => missed.store.read(T), (e: any) => locked(e) && !String(e.stack).includes(value.toString('base64')));
  // One name doesn't answer and the other is locked: forget hears that a token is there.
  const w = world('linux');
  NEW(w).set(Buffer.from(SECRET));
  w.st.fail.add('lookup');
  w.kr.fail.add('locked');
  assert.throws(() => makeStore(w.io, { namespace: 'signet', service: true }).read(T), locked);
});

// C14: --store file never loads the package: it works with the package missing, and a platform store then refuses store.
test('--store file works with the package missing, and a platform store refuses store', t => {
  const dir = tempDir(t);
  mkdirSync(join(dir, 'pact', 'tools'), { recursive: true });
  copyFileSync(join(REPO, 'pact', 'tools', 'keystore.mts'), join(dir, 'pact', 'tools', 'keystore.mts'));
  copyFileSync(join(REPO, 'pact', 'deps-load.mts'), join(dir, 'pact', 'deps-load.mts'));
  const home = join(dir, 'home');
  mkdirSync(join(home, '.local', 'share', 'the-pact-signet'), { recursive: true });
  const code = `
    import * as fs from 'node:fs';
    const { makeStore, Refusal } = await import(${JSON.stringify(pathToFileURL(join(dir, 'pact', 'tools', 'keystore.mts')).href)});
    const io = { platform: 'linux', env: {}, home: ${JSON.stringify(home)}, tmp: ${JSON.stringify(dir)}, fs, spawn: () => { throw new Error('no spawn'); } };
    const file = makeStore(io, { namespace: 'signet', file: true });
    file.write('${T}', Buffer.from('v'));
    const read = file.read('${T}').toString();
    let platform = 'none';
    try { makeStore({ ...io, platform: 'win32' }, { namespace: 'signet' }).read('${T}'); } catch (e) { platform = e instanceof Refusal ? e.id : 'other'; }
    process.stdout.write(read + ' ' + platform);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.stderr, '');
  assert.equal(r.stdout, 'v store');
});

// each namespace's file store keeps to its own folder, ~/.local/share/the-pact-<namespace>.
test('the file store writes to its own namespace folder only', t => {
  const home = tempDir(t);
  for (const namespace of NAMESPACES) mkdirSync(keyFolder(home, namespace), { recursive: true });
  const io = { platform: 'linux', env: {}, home, tmp: home, fs: fsMod, spawn: () => assert.fail('no spawn') };
  makeStore(io, { namespace: 'signet', file: true }).write(T, Buffer.from('a-secret-value'));
  assert.equal(readdirSync(keyFolder(home, 'signet')).length, 1);
  assert.equal(readdirSync(keyFolder(home, 'linear-app')).length, 0);
  assert.deepEqual(makeStore(io, { namespace: 'signet', file: true }).read(T), Buffer.from('a-secret-value'));
});

// PACT-166 round 2 (carried to PACT-167): on a Secret Service, each namespace keeps its old-name items under its own pact-store value.
test('on a Secret Service, every old-name call carries its own namespace pact-store value', () => {
  for (const [namespace, value] of [['signet', 'the-pact-signet'], ['linear-app', 'the-pact-linear-app']]) {
    const w = world('linux');
    const store = makeStore(w.io, { namespace });
    const target = `the-pact/${namespace}/claude/token`;
    store.write(target, Buffer.from('v'));
    store.read(target);
    store.delete(target);
    assert.deepEqual(w.st.spawns.map(([, args]) => args[0]), ['store', 'lookup', 'lookup', 'clear', '--session', 'search']);
    for (const [file, args] of w.st.spawns) if (file === '/usr/bin/secret-tool') assert.equal(args[args.indexOf('pact-store') + 1], value, args.join(' '));
  }
});

// PACT-293 C3: a store operation's helper calls end within 60 s together, so a tool's lease is never left unrefreshed
// past its stale window: each call gets the time left, and one that runs out, or finds none left, refuses store/slow.
test('PACT-293 C3: a key store step past 60 s is stopped and refuses store/slow', { timeout: 120_000 }, t => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const isSlow = e => e instanceof Refusal && e.id === 'store/slow';
  const target = 'the-pact/signet/claude/token';
  // The Keychain is the store that still runs a helper. Its write takes 50 s: the read-back gets the 10 s left, and runs out.
  const mac = () => {
    const { io } = world('darwin');
    return { io, calls: [] };
  };
  const { io, calls } = mac();
  io.spawn = (file, args, opts) => {
    calls.push([file, args, opts]);
    if (args[0] === '-i') {
      t.mock.timers.tick(50_000);
      return { status: 0, stdout: '', stderr: '' };
    }
    return { status: null, stdout: '', stderr: '', error: Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }) };
  };
  assert.throws(() => makeStore(io, { namespace: 'signet' }).write(target, Buffer.from('v')), isSlow);
  assert.deepEqual(calls.map(([, args, opts]) => [args[0], opts.timeout]), [['-i', 60_000], ['find-generic-password', 10_000]]);
  // A write that takes the whole 60 s leaves nothing: the read-back is never started.
  const slow = mac();
  slow.io.spawn = (file, args, opts) => (slow.calls.push([file, args, opts]), t.mock.timers.tick(60_000), { status: 0, stdout: '', stderr: '' });
  assert.throws(() => makeStore(slow.io, { namespace: 'signet' }).write(target, Buffer.from('v')), isSlow);
  assert.equal(slow.calls.length, 1);
  // The next operation has its own 60 s.
  slow.io.spawn = (file, args, opts) => (slow.calls.push([file, args, opts]), { status: 44, stdout: '', stderr: '' });
  assert.equal(makeStore(slow.io, { namespace: 'signet' }).read(target), null);
  assert.equal(slow.calls.at(-1)[2].timeout, 60_000);
});

// C2: the module does nothing on import or when run.
test('importing or running the key store writes nothing and prints nothing', t => {
  const dir = tempDir(t);
  const file = join(REPO, 'pact', 'tools', 'keystore.mts');
  // The home and temp folders point into the run's own folder, so a write to either shows up there.
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, TMPDIR: dir, TEMP: dir, TMP: dir };
  const runs = [
    spawnSync(process.execPath, [file, 'read', T], { cwd: dir, env, encoding: 'utf8' }),
    spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(file).href)});`], { cwd: dir, env, encoding: 'utf8' }),
  ];
  for (const r of runs) {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
  }
  assert.deepEqual(readdirSync(dir), []);
});

// ---------------------------------------------------------------- the real stores (CI only)

const REAL = Boolean(process.env.CI) && process.env.PACT_KEYRING_TESTS === '1';
const realIo = () => ({ platform: process.platform, env: process.env, home: process.env.HOME ?? process.env.USERPROFILE, tmp: tmpdir(), fs: fsMod, spawn: spawnSync });
const probe = () => `${SVC}/probe-${randomBytes(6).toString('hex')}`;

// The base's Windows writer, test-only: CredWriteW with Persist 2, UserName the-pact and the raw bytes, as the base wrote.
const PS_WRITE = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class BaseCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct CREDENTIAL {
    public uint Flags; public uint Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist;
    public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredWriteW(ref CREDENTIAL c, uint flags);
  public static void Write(string target, string b64) {
    byte[] blob = Convert.FromBase64String(b64);
    IntPtr buf = Marshal.AllocHGlobal(blob.Length);
    try {
      Marshal.Copy(blob, 0, buf, blob.Length);
      CREDENTIAL c = new CREDENTIAL();
      c.Type = 1; c.TargetName = target; c.UserName = "the-pact"; c.CredentialBlobSize = (uint)blob.Length; c.CredentialBlob = buf; c.Persist = 2;
      if (!CredWriteW(ref c, 0)) throw new Exception("CredWriteW " + Marshal.GetLastWin32Error());
    } finally { Marshal.FreeHGlobal(buf); }
  }
}
'@
[BaseCred]::Write([Console]::In.ReadLine(), [Console]::In.ReadLine())`;

/** Write an item under the base's old name for `target`, with the OS's own tool. */
function baseWrite(target, data) {
  const r =
    process.platform === 'win32'
      ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS_WRITE, 'utf16le').toString('base64')], { input: `${target}\n${data.toString('base64')}\n`, encoding: 'utf8', timeout: 60_000 })
      : process.platform === 'darwin'
        ? spawnSync('/usr/bin/security', ['add-generic-password', '-a', 'the-pact', '-s', target, '-w', data.toString('base64')], { encoding: 'utf8', timeout: 60_000 })
        : spawnSync('/usr/bin/secret-tool', ['store', `--label=the-pact ${target}`, 'pact-store', 'the-pact-signet', 'pact-target', target], { input: data.toString('base64'), encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, 'the base writer ran');
}

/** Runs each step in order, whatever the one before did, and gives their errors. */
const errorsOf = (steps: (() => void)[]) =>
  steps.flatMap(fn => {
    try {
      fn();
      return [];
    } catch (e) {
      return [e];
    }
  });
/** Throws what `errors` holds: one as it is, more under a message that names each. */
function report(errors) {
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, errors.map(e => e.message).join('; then '));
}

/**
 * Gives the errors of `steps`, run on a real gnome-keyring of this test's own (PACT-506), with a keyring program that
 * ended by itself named first. Its bus starts no program, so a dead keyring is never replaced by a locked one. It stops
 * the two programs it started, and no other.
 */
async function onOwnKeyring(t, steps: (() => void)[]) {
  const dir = tempDir(t, 'pact-keyring-');
  const conf = join(dir, 'bus.conf');
  writeFileSync(conf, `<busconfig><type>session</type><listen>unix:dir=${dir}</listen><auth>EXTERNAL</auth><policy context="default"><allow send_destination="*"/><allow receive_sender="*"/><allow own="*"/></policy></busconfig>`);
  const { DBUS_SESSION_BUS_ADDRESS: shared, ...env } = process.env;
  const started = [];
  const start = (file, args, own) => {
    const child = spawn(file, args, { env: { ...env, ...own }, stdio: ['pipe', 'pipe', 'ignore'] });
    // How it ended: a signal, an exit code, or the error of a program that couldn't start.
    const ended = once(child, 'exit').then(([code, signal]) => signal ?? `exit ${code}`, e => e.code);
    // A program that dies before it reads its input is named by how it ended, not by the broken pipe.
    child.stdin.on('error', () => {});
    started.push({ child, ended });
    return { child, ended };
  };
  try {
    let address = '';
    start('dbus-daemon', [`--config-file=${conf}`, '--nofork', '--print-address'], {}).child.stdout.on('data', d => (address += d));
    await until(() => address.includes('\n'), "the test's own bus gave its address");
    process.env.DBUS_SESSION_BUS_ADDRESS = address.trim();
    const keyring = start('gnome-keyring-daemon', ['--foreground', '--unlock', '--components=secrets'], { DBUS_SESSION_BUS_ADDRESS: address.trim(), HOME: dir, XDG_RUNTIME_DIR: dir, XDG_DATA_HOME: join(dir, 'data') });
    keyring.child.stdin.end('made-up');
    const dead = () => !alive(keyring.child.pid);
    const answers = () => spawnSync('dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/', 'org.freedesktop.DBus.NameHasOwner', 'string:org.freedesktop.secrets'], { encoding: 'utf8', timeout: 60_000 }).stdout.includes('true');
    await until(() => dead() || answers(), "the test's own keyring answers");
    const errors = errorsOf(steps);
    return dead() ? [new Error(`the keyring program this test started ended by itself: ${await keyring.ended}`), ...errors] : errors;
  } finally {
    if (shared === undefined) delete process.env.DBUS_SESSION_BUS_ADDRESS;
    else process.env.DBUS_SESSION_BUS_ADDRESS = shared;
    for (const { child } of started) child.kill('SIGKILL');
    await Promise.all(started.map(p => p.ended));
  }
}

// C10: an item the base stored reads back unchanged; on macOS in a child under 60 s, so an access prompt fails rather than hangs
// (S9: the package's own read of it timed out there). C11's Linux case: after a write, the legacy attributes hold the new value.
test('real store: an item stored at the base reads back unchanged, migrates, and a write keeps the old name current', { skip: !REAL && 'CI and PACT_KEYRING_TESTS=1 only' }, async ctx => {
  const t = probe();
  const data = randomBytes(31);
  const next = randomBytes(17);
  const store = makeStore(realIo(), { namespace: 'signet' });
  const body = () => {
    baseWrite(t, data);
    if (process.platform === 'darwin') {
      const ks = pathToFileURL(join(REPO, 'pact', 'tools', 'keystore.mts')).href;
      const code = `import * as fs from 'node:fs'; import { spawnSync } from 'node:child_process'; import { tmpdir } from 'node:os'; const { makeStore } = await import(${JSON.stringify(ks)}); const v = makeStore({ platform: 'darwin', env: process.env, home: process.env.HOME, tmp: tmpdir(), fs, spawn: spawnSync }, { namespace: 'signet' }).read(process.argv[1]); process.stdout.write(v ? v.toString('base64') : 'none');`;
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, t], { encoding: 'utf8', timeout: 60_000 });
      assert.equal(r.error, undefined, 'the read answered within 60 s, with no access prompt');
      assert.equal(r.stdout, data.toString('base64'));
    } else {
      assert.deepEqual(store.read(t), data);
    }
    assert.deepEqual(store.read(t), data, 'read again, after the migration');
    store.write(t, next);
    assert.deepEqual(store.read(t), next);
    if (process.platform === 'linux') {
      const r = spawnSync('/usr/bin/secret-tool', ['lookup', 'pact-store', 'the-pact-signet', 'pact-target', t], { encoding: 'utf8', timeout: 60_000 });
      assert.equal(r.stdout.trim(), next.toString('base64'), 'the legacy attributes hold the new value');
    }
  };
  // The clean-up runs whatever the body did, and hides none of its errors.
  const steps = [body, () => store.delete(t), () => assert.equal(store.read(t), null, 'delete removed both names')];
  report(process.platform === 'linux' ? await onOwnKeyring(ctx, steps) : errorsOf(steps));
});

// PACT-480, on a real gnome-keyring: its own D-Bus session, home and made-up password, so it is never the machine's keyring.
test('real store: a locked keyring refuses store/locked, and unlocking gives the item back', { skip: !(REAL && process.platform === 'linux') && 'CI and PACT_KEYRING_TESTS=1 only, on Linux' }, t => {
  const dir = tempDir(t);
  const ks = pathToFileURL(join(REPO, 'pact', 'tools', 'keystore.mts')).href;
  const code = `
    import * as fs from 'node:fs'; import { spawnSync } from 'node:child_process'; import { tmpdir } from 'node:os';
    const { makeStore } = await import(${JSON.stringify(ks)});
    const store = makeStore({ platform: 'linux', env: process.env, home: process.env.HOME, tmp: tmpdir(), fs, spawn: spawnSync }, { namespace: 'signet' });
    if (process.env.STEP === 'write') store.write('${T}-new', Buffer.from('v'));
    else for (const t of ['${T}', '${T}-new', '${T}-none']) for (const op of ['read', 'delete']) try { store[op](t); console.log(op, 'ok'); } catch (e) { console.log(op, e.id); }`;
  const script = `
    # Up to 10 s for a command to pass: the daemon answers a little after it starts.
    wait_for() { for i in $(seq 100); do "$@" > /dev/null 2>&1 && return; sleep 0.1; done; return 1; }
    owned() { dbus-send --session --print-reply --dest=org.freedesktop.DBus / org.freedesktop.DBus.NameHasOwner string:org.freedesktop.secrets | grep -q true; }
    unlock() { printf made-up | gnome-keyring-daemon --replace --daemonize --unlock > /dev/null; }
    attrs="pact-store the-pact-signet pact-target ${T}"
    unlock && wait_for owned && printf dg== | secret-tool store --label=probe $attrs
    # An item under each name alone.
    STEP=write "$NODE" --input-type=module -e "$CODE" && secret-tool clear $attrs-new
    dbus-send --session --print-reply --dest=org.freedesktop.secrets /org/freedesktop/secrets org.freedesktop.Secret.Service.Lock array:objpath:/org/freedesktop/secrets/collection/login > /dev/null
    "$NODE" --input-type=module -e "$CODE" > "$HOME/answers"
    unlock && wait_for secret-tool lookup $attrs && secret-tool lookup $attrs >> "$HOME/answers"`;
  const { DISPLAY, WAYLAND_DISPLAY, GNOME_KEYRING_CONTROL, ...env } = process.env;
  const r = spawnSync('dbus-run-session', ['--', 'bash', '-c', script], { env: { ...env, HOME: dir, XDG_RUNTIME_DIR: dir, XDG_DATA_HOME: join(dir, 'data'), NODE: process.execPath, CODE: code }, encoding: 'utf8', timeout: 60_000 });
  assert.deepEqual(readFileSync(join(dir, 'answers'), 'utf8').trim().split('\n'), [...Array(3).fill(['read store/locked', 'delete store/locked']).flat(), 'dg=='], r.stderr);
});
