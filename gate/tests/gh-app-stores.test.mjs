// Where the GitHub App helper keeps the app's key (PACT-37, spec 0024): the
// store each platform picks, the opt-in key folder on Linux, and the cloud
// refusal. Every case runs in-process in the fake world, so no case touches the
// network, a real keyring or a real key. The file store runs for real, on the
// world's temp home. The real Secret Service and Keychain cases are in
// gh-app-store-linux.test.mjs and gh-app-store-macos.test.mjs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { REASONS, Refusal, main, makeCredStore, mintToken } from '../../pact/tools/gh-app.mjs';
import { IDS, OWNER, derOf, keys, printed, readBack, world, writePem } from './gh-app-world.mjs';

const REPO = `${OWNER}/sandbox`;
const KEY = 'the-pact/gh-app/claude/key';
const folder = w => join(w.home, '.local', 'share', 'the-pact-gh-app');
const entryPath = (w, target) => join(folder(w), createHash('sha256').update(target).digest('hex'));
const setupArgs = (w, ...extra) => ['setup', '--provider', 'claude', '--app-id', String(IDS.app), '--key', writePem(w), ...extra];
const fresh = (t, o = {}) => {
  const w = world(t, { pin: false, key: false, ...o });
  readBack(w);
  return w;
};
const isStore = e => e instanceof Refusal && e.id === 'store';
// Windows has no POSIX modes, so the mode checks run on Linux and macOS.
const posix = process.platform !== 'win32';

/** Count every call the helper makes on the world's store. */
function countStore(w) {
  const calls = [];
  const inner = w.io.credStore;
  w.io.credStore = {
    kind: inner.kind,
    read: (...a) => (calls.push('read'), inner.read(...a)),
    write: (...a) => (calls.push('write'), inner.write(...a)),
    delete: (...a) => (calls.push('delete'), inner.delete(...a)),
    list: (...a) => (calls.push('list'), inner.list(...a)),
  };
  return calls;
}

// ---------------------------------------------------------------- C12: no key in a cloud session

// PACT-37 C12: a cloud sandbox is off the machine, so setup keeps no key there, whatever the store.
test('setup refuses in a cloud session before any store call, spawn, request or file read, on every platform', async t => {
  for (const [platform, extra] of [['win32', []], ['darwin', []], ['linux', []], ['linux', ['--store', 'file']]]) {
    const w = fresh(t, { platform, env: { CLAUDE_CODE_REMOTE: 'true' } });
    const argv = setupArgs(w, ...extra);
    const calls = countStore(w);
    const reads = [];
    const readFile = w.io.fs.readFileSync;
    w.io.fs.readFileSync = (...a) => (reads.push(String(a[0])), readFile(...a));
    assert.equal(await main(argv, w.io), 1, platform);
    assert.equal(printed(w).err, `gh-app: ${REASONS.cloud}\n`);
    assert.deepEqual([calls, reads, w.spy.spawns.length, w.spy.fetches.length], [[], [], 0, 0], platform);
    assert.equal(existsSync(folder(w)), false);
  }
  assert.equal(REASONS.cloud, 'a cloud session keeps no app key');
});

// ---------------------------------------------------------------- C4: the key folder

// PACT-37 C4: --store file keeps the key in a folder only the owner can read, and the next run finds it there.
test('setup --store file on Linux keeps the key in a 0700 folder as a 0600 file, and a mint reads it', async t => {
  const w = fresh(t, { platform: 'linux', realStore: true });
  assert.equal(await main(setupArgs(w, '--store', 'file'), w.io), 0, printed(w).err);
  const file = entryPath(w, KEY);
  const entry = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(entry.target, KEY);
  assert.deepEqual(Buffer.from(entry.data, 'base64'), derOf(keys().a.privateKey));
  assert.deepEqual(readdirSync(folder(w)), [file.slice(folder(w).length + 1)], 'one entry, no temp file left');
  if (posix) {
    assert.equal(statSync(folder(w)).mode & 0o777, 0o700);
    assert.equal(statSync(file).mode & 0o777, 0o600);
  }
  // A later run picks the file store by the folder alone, and mints from the key in it.
  w.io.credStore = makeCredStore(w.io);
  assert.equal(w.io.credStore.kind, 'file');
  const token = await mintToken({ provider: 'claude', repo: REPO, set: 'git' }, w.io);
  assert.ok(w.knownTokens.has(token));
});

// PACT-37 C4: a key file is read only as the store wrote it.
test('an entry that is not the JSON shape, or holds another target, refuses store; so does a file where the folder should be', t => {
  for (const body of ['not json', '[]', JSON.stringify({ target: KEY, data: 5 }), JSON.stringify({ target: 'the-pact/gh-app/codex/key', data: 'AAAA' })]) {
    const w = world(t, { platform: 'linux', realStore: true, key: false });
    mkdirSync(folder(w), { recursive: true });
    writeFileSync(entryPath(w, KEY), body);
    const store = makeCredStore(w.io);
    assert.equal(store.kind, 'file');
    assert.throws(() => store.read(KEY), isStore, body);
  }
  const w = world(t, { platform: 'linux', realStore: true, key: false });
  mkdirSync(join(w.home, '.local', 'share'), { recursive: true });
  writeFileSync(folder(w), 'not a folder');
  const store = makeCredStore(w.io);
  assert.equal(store.kind, 'file', 'the folder path in use picks the file store, whatever is there');
  for (const call of [() => store.read(KEY), () => store.write(KEY, Buffer.from('x')), () => store.delete(KEY), () => store.list('the-pact/')]) assert.throws(call, isStore);
});

// PACT-37 C4: the key folder is a Linux choice only, and the flag has one value.
test('--store file refuses usage on Windows and macOS, and --store takes no value but file', async t => {
  for (const [platform, value] of [['win32', 'file'], ['darwin', 'file'], ['linux', 'keychain']]) {
    const w = fresh(t, { platform });
    assert.equal(await main(setupArgs(w, '--store', value), w.io), 2, platform);
    assert.equal(printed(w).err, `gh-app: ${REASONS.usage}\n`);
    assert.equal(w.spy.spawns.length + w.spy.fetches.length, 0);
  }
});

// ---------------------------------------------------------------- C5: which store Linux uses

// PACT-37 C5: the folder's presence picks the store, for every mode.
test('Linux uses the file store while the key folder is there, and the Secret Service without it', t => {
  const w = world(t, { platform: 'linux', realStore: true, key: false });
  assert.equal(makeCredStore(w.io).kind, 'secret-service');
  mkdirSync(folder(w), { recursive: true });
  assert.equal(makeCredStore(w.io).kind, 'file');
});

// PACT-37 C5: a key goes into a file only on a setup that asks for it.
test('setup on Linux without --store file refuses store/file while the key folder exists, before any spawn or request', async t => {
  const w = fresh(t, { platform: 'linux', realStore: true });
  mkdirSync(folder(w), { recursive: true });
  assert.equal(await main(setupArgs(w), w.io), 1);
  assert.equal(printed(w).err, `gh-app: ${REASONS['store/file']}\n`);
  assert.equal(w.spy.spawns.length + w.spy.fetches.length, 0);
  assert.deepEqual(readdirSync(folder(w)), []);
});

// PACT-37 C4: setup's rollback takes back the folder it made.
test('a setup --store file that fails after the key write removes the key and the folder it made', async t => {
  const w = fresh(t, { platform: 'linux', realStore: true });
  w.state.git = () => ({ status: 0, stdout: '\n!evil\n', stderr: '' });
  assert.equal(await main(setupArgs(w, '--store', 'file'), w.io), 1);
  assert.equal(existsSync(folder(w)), false);
  assert.equal(existsSync(join(w.home, '.pact', 'github.json')), false, 'no pin kept');
});

// PACT-37 C5: forget clears the store in use, its leftovers, and the folder when it is empty.
test('forget clears the file store and its leftover temp files, and removes the empty folder', async t => {
  const w = fresh(t, { platform: 'linux', realStore: true });
  assert.equal(await main(setupArgs(w, '--store', 'file'), w.io), 0, printed(w).err);
  writeFileSync(`${entryPath(w, KEY)}.0a1b2c3d4e5f6071.tmp`, '{"target":"the-pact/gh-app/claude/key","data":"AAAA"}');
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.equal(existsSync(folder(w)), false);
  assert.match(printed(w).out, /^forget: claude forgotten$/m);
});

test('forget leaves the key folder while another provider has an entry in it, and says so', async t => {
  const w = fresh(t, { platform: 'linux', realStore: true });
  assert.equal(await main(setupArgs(w, '--store', 'file'), w.io), 0, printed(w).err);
  const other = 'the-pact/gh-app/codex/key';
  w.io.credStore.write(other, Buffer.from('another key'));
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.equal(existsSync(entryPath(w, KEY)), false);
  assert.deepEqual(w.io.credStore.read(other), Buffer.from('another key'));
  assert.match(printed(w).out, /^forget: the key folder still holds another provider's entries$/m);
});

// ---------------------------------------------------------------- C6: status names the store

// PACT-37 C6: status says which store it read the key from.
test('status prints the store line for each backend, and a store that does not answer', async t => {
  for (const [platform, kind] of [['win32', 'credential-manager'], ['darwin', 'keychain'], ['linux', 'secret-service']]) {
    const w = world(t, { platform });
    await main(['status', '--provider', 'claude'], w.io);
    assert.match(printed(w).out, new RegExp(`^key: present\\nstore: ${kind}\\n`, 'm'), platform);
  }
  const w = fresh(t, { platform: 'linux', realStore: true });
  assert.equal(await main(setupArgs(w, '--store', 'file'), w.io), 0, printed(w).err);
  await main(['status', '--provider', 'claude'], w.io);
  assert.match(printed(w).out, /^key: present\nstore: file\n/m);
  const down = world(t, { platform: 'linux' });
  down.io.credStore = { kind: 'secret-service', read: () => { throw new Refusal('store'); }, write() {}, delete() {}, list: () => [] };
  await main(['status', '--provider', 'claude'], down.io);
  assert.match(printed(down).out, /^key: absent\nstore: secret-service \(not answering\)\n/m);
});
