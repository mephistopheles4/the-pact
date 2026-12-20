// The keyring provenance check's fixtures (PACT-322, D8; claim 15), each
// failing with its own id, offline, with the pinned trust root. Not a suite
// file: sigstore lives in gate/provenance/, which CI's gate job fetches only
// after the suite, so the job's provenance step runs this first, then the real
// check. Any fetch beyond the fake one fails the run.
//
//   node --test gate/tests/provenance-fixtures.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { check, PROVENANCE_DIR } from '../deps-provenance.mjs';
import { GATE } from './text.mjs';

const FIX = join(GATE, 'tests', 'fixtures', 'provenance');
const ROOT = JSON.parse(readFileSync(join(PROVENANCE_DIR, 'trusted_root.json'), 'utf8'));
const KEYRING = JSON.parse(readFileSync(join(FIX, 'keyring-win32-x64-msvc-2.1.3.json'), 'utf8'));
// A real, validly signed attestation from another repository (squirrelchat/smol-toml).
const OTHER = JSON.parse(readFileSync(join(FIX, 'smol-toml-1.9.1.json'), 'utf8'));
const KEYRING_SHA = 'sha512-7RFxXj5lub4qW7aLYlsbbV8wnow/OPvrB7TIFI2Na7RQjYKmnGXzdB2kTKcsbSM+vcve6n9DJi1ifx/thQPFww==';
const OTHER_SHA = 'sha512-j7WyPdf0CJoutMzMoPLF/bVXHtKZIT9Rb4eGeEbWw8X2t5oirjPgpL+OpaENZrILYaXqYwnVH+qgUwVbl+pUJQ==';
const SLSA = 'https://slsa.dev/provenance/v1';

const lock = integrity => ({ lockfileVersion: 3, packages: { '': {}, 'node_modules/@napi-rs/keyring-win32-x64-msvc': { version: '2.1.3', integrity } } });
const answer = bundle => async () => ({ attestations: [{ predicateType: 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1', bundle: {} }, { predicateType: SLSA, bundle }] });

// No network: the real fetch is never reached.
globalThis.fetch = () => assert.fail('a network call');

test('provenance: the real keyring binary verifies offline against the pinned root, with its signer and digest', async () => {
  const r = await check({ lock: lock(KEYRING_SHA), root: ROOT, fetch: answer(KEYRING) });
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.lines, ['ok @napi-rs/keyring-win32-x64-msvc@2.1.3']);
});

const tamper = b => {
  const c = structuredClone(b);
  const sig = Buffer.from(c.dsseEnvelope.signatures[0].sig, 'base64');
  sig[sig.length - 4] ^= 0xff;
  c.dsseEnvelope.signatures[0].sig = sig.toString('base64');
  return c;
};

for (const [label, args, id] of [
  ['an entry with no attestation', { lock: lock(KEYRING_SHA), fetch: async () => null }, 'provenance-missing'],
  ['a bad signature', { lock: lock(KEYRING_SHA), fetch: answer(tamper(KEYRING)) }, 'provenance-signature'],
  // Its digest is in the lockfile, so only the signer check can fail it.
  ['a wrong signer: a real attestation from another repository', { lock: lock(OTHER_SHA), fetch: answer(OTHER) }, 'provenance-signer'],
  ['a subject digest that differs from the lockfile', { lock: lock(OTHER_SHA), fetch: answer(KEYRING) }, 'provenance-digest'],
]) {
  test(`provenance: bad case, ${label}, fails as ${id}`, async () => {
    const r = await check({ root: ROOT, ...args });
    assert.equal(r.ok, false);
    assert.deepEqual(r.failures.map(f => f.id), [id]);
  });
}
