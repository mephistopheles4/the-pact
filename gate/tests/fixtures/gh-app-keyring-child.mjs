// The child of gh-app-store-linux.test.mjs (PACT-37, spec 0024 S6.3). It runs
// inside one dbus-run-session, in a temp HOME the parent made: it starts a
// throwaway gnome-keyring, then runs the helper's real Secret Service store
// through write, read, list, delete and nothing-stored. It prints one result
// line, and exits non-zero on the first failed assertion. The keyring password
// and the stored bytes are random, made here; nothing real is stored.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { realIo } from '../../../pact/tools/gh-app.mjs';

const DAEMON = '/usr/bin/gnome-keyring-daemon';

// --unlock makes the login keyring with this password, unlocked, as the default collection;
// --start then adds the secrets component and prints the variables it wants set.
const unlock = spawnSync(DAEMON, ['--unlock'], { input: randomBytes(18).toString('base64url'), encoding: 'utf8' });
assert.equal(unlock.status, 0, 'gnome-keyring-daemon --unlock');
const start = spawnSync(DAEMON, ['--start', '--components=secrets'], { encoding: 'utf8' });
assert.equal(start.status, 0, 'gnome-keyring-daemon --start');
for (const line of start.stdout.split('\n')) {
  const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
  if (m) process.env[m[1]] = m[2];
}

const store = realIo({ platform: 'linux' }).credStore;
assert.equal(store.kind, 'secret-service');
const key = 'the-pact/gh-app/claude/key';
const token = 'the-pact/gh-app/claude/token/example-owner/sandbox/git';
// A 4096-bit RSA key as PKCS#1 DER is about 2,350 bytes: write more than that, so a real key's size is tried.
const bytes = randomBytes(2400);
store.write(key, bytes);
assert.deepEqual(store.read(key), bytes, 'a written key reads back');
store.write(token, Buffer.from('{"token":"not a real token"}'));
assert.deepEqual(store.list('the-pact/gh-app/claude/').sort(), [key, token].sort(), 'list finds both targets');
store.write(key, Buffer.from('replaced'));
assert.deepEqual(store.read(key), Buffer.from('replaced'), 'a write replaces');
store.delete(key);
assert.equal(store.read(key), null, 'nothing stored after a delete');
store.delete(key);
assert.deepEqual(store.list('the-pact/gh-app/claude/'), [token]);
process.stdout.write('keyring cases: pass\n');
