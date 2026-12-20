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
import { check, keyringEntries, main, NEXT_FOR, registryFetch, SIGNER, signerProblem } from '../deps-provenance.mjs';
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
    await assert.rejects(async () => registryFetch({})('@napi-rs/keyring', '2.1.3'), e => e.id === 'provenance-ci', 'the fetch itself refuses outside CI');
  } finally {
    globalThis.fetch = real;
  }
});

// D8 (the wrong-ref case, and the runner): the signer is compared exactly, as read from the verified certificate; a fake sigstore stands in, so this runs offline.
const RUNNER = { oid: { id: [1, 3, 6, 1, 4, 1, 57264, 1, 11] }, value: Buffer.from([0x0c, 13, ...Buffer.from('github-hosted')]) };
const ID = { extensions: { issuer: SIGNER.issuer }, subjectAlternativeName: SIGNER.san, oids: [RUNNER] };
for (const [label, identity, why] of [
  ['a branch whose name starts with main', { ...ID, subjectAlternativeName: `${SIGNER.san}-x` }, 'identity'],
  ['a self-hosted runner', { ...ID, oids: [{ ...RUNNER, value: Buffer.from([0x0c, 11, ...Buffer.from('self-hosted')]) }] }, 'runner'],
]) {
  test(`bad case: provenance refuses a signer with ${label}`, async () => {
    assert.equal(signerProblem(identity), why);
    const sha = 'sha512-' + Buffer.alloc(64, 1).toString('base64');
    const payload = Buffer.from(JSON.stringify({ subject: [{ digest: { sha512: Buffer.alloc(64, 1).toString('hex') } }] })).toString('base64');
    const sigstore = { specs: { TrustedRoot: { fromJSON: r => r } }, bundle: { bundleFromJSON: b => b }, verify: { toTrustMaterial: () => ({}), toSignedEntity: b => b, Verifier: class { verify() { return { identity }; } } } };
    const r = await check({ lock: { packages: { 'node_modules/@napi-rs/keyring': { version: '2.1.3', integrity: sha } } }, root: {}, sigstore, fetch: async () => ({ attestations: [{ predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload } } }] }) });
    assert.deepEqual(r.failures.map(f => f.id), ['provenance-signer']);
  });
}
