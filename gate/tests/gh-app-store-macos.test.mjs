// The GitHub App helper's Keychain store for real (PACT-37, spec 0024 S6.5),
// on macOS only; elsewhere it skips. It makes a throwaway keychain with a
// random password in a temp folder, passes it as io.keychain, and deletes it
// afterwards, so the login keychain is never touched. The stored bytes are
// random, made here, and the size of a real 4096-bit key, so security -i's
// one-line input is tried at full length.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { realIo } from '../../pact/tools/gh-app.mjs';
import { tempDir } from './tree.mjs';

const SECURITY = '/usr/bin/security';
const skip = process.platform !== 'darwin' ? 'needs macOS' : false;

// PACT-37 C1, C9: the real store in a throwaway keychain, at a real key's size.
test('the Keychain for real: write, read, list, delete and nothing stored, in a throwaway keychain', { skip }, t => {
  const keychain = join(tempDir(t, 'pact-keychain-'), 'pact-test.keychain-db');
  // A test keychain's password, random and thrown away with it; it guards nothing.
  const password = randomBytes(18).toString('base64url');
  const security = (...args) => {
    const r = spawnSync(SECURITY, args, { encoding: 'utf8' });
    assert.equal(r.status, 0, `security ${args[0]}: ${r.stderr}`);
  };
  security('create-keychain', '-p', password, keychain);
  t.after(() => spawnSync(SECURITY, ['delete-keychain', keychain]));
  security('unlock-keychain', '-p', password, keychain);
  // No lock after a timeout, so a slow runner can't lock it mid-case.
  security('set-keychain-settings', keychain);

  const store = realIo({ platform: 'darwin', keychain }).credStore;
  assert.equal(store.kind, 'keychain');
  const key = 'the-pact/gh-app/claude/key';
  const token = 'the-pact/gh-app/claude/token/example-owner/sandbox/git';
  // A 4096-bit RSA key as PKCS#1 DER is about 2,350 bytes: write more than that.
  const bytes = randomBytes(2400);
  store.write(key, bytes);
  assert.deepEqual(store.read(key), bytes, 'a key-sized write reads back');
  store.write(token, Buffer.from('{"token":"not a real token"}'));
  assert.deepEqual(store.list('the-pact/gh-app/claude/').sort(), [key, token].sort(), 'list finds both targets');
  store.write(key, Buffer.from('replaced'));
  assert.deepEqual(store.read(key), Buffer.from('replaced'), 'a write replaces');
  store.delete(key);
  assert.equal(store.read(key), null, 'nothing stored after a delete');
  store.delete(key);
  assert.deepEqual(store.list('the-pact/gh-app/claude/'), [token]);
});
