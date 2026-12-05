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
import { IDS, OWNER, derOf, keys, printed, readBack, world, writePem, writePin } from './gh-app-world.mjs';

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
  // Any non-empty value counts, and a platform the helper doesn't run on still hears `cloud`, not `platform`.
  for (const [platform, extra, value] of [['win32', [], 'true'], ['darwin', [], 'true'], ['linux', [], '1'], ['linux', ['--store', 'file'], 'true'], ['freebsd', [], 'true']]) {
    const w = fresh(t, { platform, env: { CLAUDE_CODE_REMOTE: value } });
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

// ---------------------------------------------------------------- C2, C3: the Secret Service (Linux and WSL)

const SECRET_TOOL = '/usr/bin/secret-tool';
const toolCalls = w => w.spy.spawns.filter(s => s.file === SECRET_TOOL);

// PACT-37 C2: the key goes to the Secret Service on standard input, never in an argument.
test('on Linux with a Secret Service, setup stores the key there through secret-tool, and a mint reads it', async t => {
  const w = fresh(t, { platform: 'linux', realStore: true });
  assert.equal(await main(setupArgs(w), w.io), 0, printed(w).err);
  const b64 = derOf(keys().a.privateKey).toString('base64');
  assert.equal(w.keyring.get(KEY), b64);
  const stored = toolCalls(w).find(s => s.args[0] === 'store');
  assert.deepEqual(stored.args, ['store', `--label=the-pact ${KEY}`, 'pact-store', 'the-pact', 'pact-target', KEY]);
  assert.equal(stored.input, b64, 'the key goes in on standard input, with no newline');
  for (const s of toolCalls(w)) assert.ok(!s.args.join(' ').includes(b64.slice(0, 40)), 'no argument holds the key');
  w.io.credStore = makeCredStore(w.io);
  assert.equal(w.io.credStore.kind, 'secret-service');
  const token = await mintToken({ provider: 'claude', repo: REPO, set: 'git' }, w.io);
  assert.ok(w.knownTokens.has(token));
});

// PACT-37 C2: "nothing stored", a failure and a missing program are told apart (spec 0024 S2.3).
test('secret-tool answers: exit 1 with no output is nothing stored, and any other failure refuses store', t => {
  const w = world(t, { platform: 'linux', realStore: true, key: false });
  const answer = r => {
    w.io.spawn = () => r;
    return makeCredStore(w.io);
  };
  assert.equal(answer({ status: 1, stdout: '', stderr: '' }).read(KEY), null);
  assert.deepEqual(answer({ status: 0, stdout: 'c2VjcmV0', stderr: '' }).read(KEY), Buffer.from('secret'));
  for (const r of [
    { status: 1, stdout: '', stderr: 'secret-tool: No such secret collection at path: /\n' },
    { status: 1, stdout: 'x', stderr: '' },
    { status: 0, stdout: 'not base64!', stderr: '' },
    { status: 0, stdout: '', stderr: '' },
    { error: Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }), status: null, stdout: '', stderr: '' },
  ]) assert.throws(() => answer(r).read(KEY), isStore, JSON.stringify(r));
  answer({ status: 1, stdout: '', stderr: '' }).delete(KEY);
  assert.throws(() => answer({ status: 1, stdout: '', stderr: 'secret-tool: locked\n' }).delete(KEY), isStore);
  // The write reads the item back, and refuses unless it holds what was written.
  assert.throws(() => answer({ status: 0, stdout: 'b3RoZXI=', stderr: '' }).write(KEY, Buffer.from('secret')), isStore);
  // A target outside the set never reaches the program.
  const calls = [];
  w.io.spawn = (...a) => (calls.push(a), { status: 0, stdout: '', stderr: '' });
  assert.throws(() => makeCredStore(w.io).read('the-pact/gh-app/claude/key x'), isStore);
  assert.equal(calls.length, 0);
});

// PACT-37 C2: list reads the target attributes from either stream, or the labels when no attribute line is there.
test('the Secret Service list reads each target from the attribute lines on either stream, else the labels', t => {
  const w = world(t, { platform: 'linux', realStore: true, key: false });
  const item = (t2, v) => `[/1]\nlabel = the-pact ${t2}\nsecret = ${v}\n`;
  const attr = t2 => `attribute.pact-store = the-pact\nattribute.pact-target = ${t2}\n`;
  const a = 'the-pact/gh-app/claude/token/o/r/git';
  const b = 'the-pact/gh-app/codex/key';
  const cases = [
    [{ status: 0, stdout: item(a, 'c2VjcmV0') + item(b, 'c2VjcmV0'), stderr: attr(a) + attr(b) }, [a]],
    [{ status: 0, stdout: item(a, 'c2VjcmV0') + attr(a), stderr: '' }, [a]],
    [{ status: 0, stdout: item(a, 'c2VjcmV0'), stderr: '' }, [a]],
    [{ status: 0, stdout: '', stderr: '' }, []],
    [{ status: 1, stdout: '', stderr: '' }, []],
  ];
  for (const [r, want] of cases) {
    w.io.spawn = () => r;
    assert.deepEqual(makeCredStore(w.io).list('the-pact/gh-app/claude/'), want, JSON.stringify(r));
  }
  w.io.spawn = () => ({ status: 1, stdout: '', stderr: 'secret-tool: Cannot autolaunch D-Bus without X11 $DISPLAY\n' });
  assert.throws(() => makeCredStore(w.io).list('the-pact/'), isStore);
});

// PACT-37 C2: search --all prints every item's secret; each is withheld before anything prints.
test('no output of setup, status or forget holds a secret that search --all returned', async t => {
  const w = fresh(t, { platform: 'linux', realStore: true });
  assert.equal(await main(setupArgs(w), w.io), 0, printed(w).err);
  const cached = Buffer.from(JSON.stringify({ token: 'ghs_0123456789abcdefghijklmnopqrstuvwx', expires_at: '2026-11-21T13:00:00Z' })).toString('base64');
  w.keyring.set('the-pact/gh-app/claude/token/example-owner/sandbox/git', cached);
  w.keyring.set('the-pact/gh-app/codex/key', 'b3RoZXIgcHJvdmlkZXIncyBrZXkgYnl0ZXM=');
  await main(['status', '--provider', 'claude'], w.io);
  await main(['forget', '--provider', 'claude'], w.io);
  const search = toolCalls(w).filter(s => s.args[0] === 'search');
  assert.ok(search.length > 0, 'a list ran');
  for (const secret of [cached, 'b3RoZXIgcHJvdmlkZXIncyBrZXkgYnl0ZXM=']) {
    assert.ok(w.io.secrets.has(secret), 'withheld');
    assert.ok(!`${printed(w).out}${printed(w).err}`.includes(secret));
  }
});

// PACT-37 C3: with no Secret Service and no key folder, setup stops before GitHub or the key file.
test('on Linux with no Secret Service, setup refuses store/none before any request, gh call or key file read, and a mint refuses store', async t => {
  for (const keyring of ['down', 'missing']) {
    const w = fresh(t, { platform: 'linux', realStore: true });
    w.state.keyring = keyring;
    const argv = setupArgs(w);
    const reads = [];
    const readFile = w.io.fs.readFileSync;
    w.io.fs.readFileSync = (...a) => (reads.push(String(a[0])), readFile(...a));
    assert.equal(await main(argv, w.io), 1, keyring);
    assert.equal(printed(w).err, `gh-app: ${REASONS['store/none']}\n`);
    assert.equal(w.spy.fetches.length, 0);
    assert.deepEqual([...new Set(w.spy.spawns.map(s => s.file))], [SECRET_TOOL]);
    assert.deepEqual(reads, [], 'no file read, the key file included');
    assert.equal(w.keyring.size, 0);
    assert.equal(existsSync(join(w.home, '.pact', 'github.json')), false);
    writePin(w);
    await assert.rejects(mintToken({ provider: 'claude', repo: REPO, set: 'git' }, w.io), isStore);
  }
});

// ---------------------------------------------------------------- C1: the Keychain (macOS)

const SECURITY = '/usr/bin/security';
const securityCalls = w => w.spy.spawns.filter(s => s.file === SECURITY);

// PACT-37 C1: the key goes to the Keychain as one command line on security -i's standard input.
test('on macOS, setup stores the key in the Keychain through security -i, and a mint reads it', async t => {
  const w = fresh(t, { platform: 'darwin', realStore: true });
  assert.equal(await main(setupArgs(w), w.io), 0, printed(w).err);
  const b64 = derOf(keys().a.privateKey).toString('base64');
  assert.equal(w.keychainItems.get(KEY), b64);
  const add = securityCalls(w).find(s => s.args[0] === '-i');
  assert.deepEqual(add.args, ['-i'], 'the command and the key go on standard input');
  assert.equal(add.input, `add-generic-password -U -a the-pact -s ${KEY} -w ${b64}\n`);
  for (const s of securityCalls(w)) assert.ok(!s.args.join(' ').includes(b64.slice(0, 40)), 'no argument holds the key');
  w.io.credStore = makeCredStore(w.io);
  assert.equal(w.io.credStore.kind, 'keychain');
  const token = await mintToken({ provider: 'claude', repo: REPO, set: 'git' }, w.io);
  assert.ok(w.knownTokens.has(token));
});

// PACT-37 C1: security -i exits 0 whatever its command did, so only the read-back tells.
test('a Keychain write that does not read back refuses store, and a locked keychain refuses every call', t => {
  const w = world(t, { platform: 'darwin', realStore: true, key: false });
  w.state.keychain = 'locked';
  const store = makeCredStore(w.io);
  assert.throws(() => store.write(KEY, Buffer.from('secret')), isStore);
  assert.equal(w.keychainItems.size, 0);
  for (const call of [() => store.read(KEY), () => store.delete(KEY), () => store.list('the-pact/')]) assert.throws(call, isStore);
});

// PACT-37 C1: 44 is "nothing stored"; anything else that is not the shape refuses store.
test('security answers: 44 is nothing stored, and any other failure refuses store', t => {
  const w = world(t, { platform: 'darwin', realStore: true, key: false });
  const answer = r => {
    w.io.spawn = () => r;
    return makeCredStore(w.io);
  };
  assert.equal(answer({ status: 44, stdout: '', stderr: 'not found\n' }).read(KEY), null);
  assert.deepEqual(answer({ status: 0, stdout: 'c2VjcmV0\n', stderr: '' }).read(KEY), Buffer.from('secret'));
  for (const r of [{ status: 0, stdout: 'not base64!\n', stderr: '' }, { status: 0, stdout: '', stderr: '' }, { status: 51, stdout: '', stderr: 'x' }, { error: new Error('spawn ENOENT'), status: null, stdout: '', stderr: '' }]) {
    assert.throws(() => answer(r).read(KEY), isStore, JSON.stringify(r));
  }
  answer({ status: 44, stdout: '', stderr: '' }).delete(KEY);
  assert.throws(() => answer({ status: 36, stdout: '', stderr: '' }).delete(KEY), isStore);
  assert.throws(() => answer({ status: 1, stdout: '', stderr: '' }).list('the-pact/'), isStore);
});

// PACT-37 C1: every word on the -i line is checked before it is sent, so security's own word splitting can't be steered.
test('a Keychain call with a word outside the set never runs, and the throwaway keychain is the last argument', t => {
  const w = world(t, { platform: 'darwin', realStore: true, key: false });
  w.io.keychain = '/tmp/a keychain with spaces.keychain-db';
  assert.throws(() => makeCredStore(w.io).write(KEY, Buffer.from('secret')), isStore);
  assert.equal(securityCalls(w).length, 0);
  w.io.keychain = '/tmp/pact-test.keychain-db';
  const store = makeCredStore(w.io);
  store.write(KEY, Buffer.from('secret'));
  store.read(KEY);
  store.list('the-pact/');
  store.delete(KEY);
  const [add, ...rest] = securityCalls(w);
  assert.match(add.input, / \/tmp\/pact-test\.keychain-db\n$/);
  for (const s of rest) assert.equal(s.args.at(-1), '/tmp/pact-test.keychain-db', s.args[0]);
});

// PACT-37 C1: list reads the services of this account's items from dump-keychain, which decrypts nothing.
test('the Keychain list reads the service of each item whose account is the-pact', t => {
  const w = world(t, { platform: 'darwin', realStore: true, key: false });
  const store = makeCredStore(w.io);
  const tok = 'the-pact/gh-app/claude/token/example-owner/sandbox/git';
  store.write(KEY, Buffer.from('a'));
  store.write(tok, Buffer.from('b'));
  store.write('the-pact/gh-app/codex/key', Buffer.from('c'));
  assert.deepEqual(store.list('the-pact/gh-app/claude/').sort(), [KEY, tok].sort());
  assert.deepEqual(securityCalls(w).find(s => s.args[0] === 'dump-keychain').args, ['dump-keychain']);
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
