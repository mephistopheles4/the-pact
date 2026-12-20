// The keyring provenance check's folder and its offline paths (PACT-322, D8;
// claim 15). gate/provenance/ holds sigstore for CI's gate job alone: like
// typecheck/, its lockfile takes each package from npm's registry by hash, with
// no install script, and the folder holds only its own files. The fixtures that
// need sigstore run in CI's provenance step (provenance-fixtures.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { lockProblems } from '../deps.mjs';
import { keyringEntries, main, NEXT_FOR, registryFetch } from '../deps-provenance.mjs';
import { REPO } from './text.mjs';

const lockFile = () => JSON.parse(readFileSync(join(REPO, 'gate', 'provenance', 'package-lock.json'), 'utf8'));

test("provenance: gate/provenance's lockfile takes each package from npm's registry, by hash, with no script, and the folder holds only its files", () => {
  const lock = lockFile();
  assert.equal(lock.packages['node_modules/sigstore']?.version, '5.0.1');
  assert.deepEqual(lockProblems(lock), []);
  const tracked = execFileSync('git', ['ls-files', '-z', 'gate/provenance'], { cwd: REPO, encoding: 'utf8' }).split('\0').filter(Boolean);
  assert.deepEqual(tracked, ['package-lock.json', 'package.json', 'trusted_root.json'].map(f => `gate/provenance/${f}`));
});

test('bad case: the provenance lockfile check catches a package taken from another host', () => {
  const lock = lockFile();
  const e = lock.packages['node_modules/sigstore'];
  e.resolved = e.resolved.replace('registry.npmjs.org', 'registry.example.org');
  assert.deepEqual(lockProblems(lock), ['node_modules/sigstore']);
});

test("provenance: every keyring entry of pact/deps's lockfile is checked, whatever this OS", () => {
  const entries = keyringEntries(JSON.parse(readFileSync(join(REPO, 'pact', 'deps', 'package-lock.json'), 'utf8')));
  assert.equal(entries.length, 13);
  assert.ok(entries.every(e => e.version === '2.1.3' && /^[0-9a-f]{128}$/.test(e.sha512)));
});

test('provenance: outside CI the real fetch refuses provenance-ci; a registry that fails is provenance-network, apart from a mismatch', async () => {
  const lines = [];
  assert.equal(await main([], { env: {}, out: s => lines.push(s) }), 1);
  assert.deepEqual(lines.slice(-2), [NEXT_FOR['provenance-ci'], 'RESULT: provenance fail']);
  assert.ok(lines.every(l => !l.startsWith('ok ')));
  const real = globalThis.fetch;
  try {
    for (const [label, fake] of [['a refused connection', async () => { throw new TypeError('fetch failed'); }], ['a 503', async () => new Response('', { status: 503 })]]) {
      globalThis.fetch = fake;
      await assert.rejects(registryFetch({ CI: 'true' })('@napi-rs/keyring', '2.1.3'), e => e.id === 'provenance-network', label);
    }
    globalThis.fetch = async () => new Response('', { status: 404 });
    assert.equal(await registryFetch({ CI: 'true' })('@napi-rs/keyring', '2.1.3'), null, 'a 404 is no attestation, not a network error');
  } finally {
    globalThis.fetch = real;
  }
});
