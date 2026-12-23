// PACT-105 C21, PACT-238 C5: the package npx runs holds one bin, no dependency of any kind
// and no install script, so fetching the pact installs and runs nothing but its
// bootstrap. The pact's packages live in pact/deps, locked and audited
// (PACT-290); the root stays empty because npx installs a package's
// dependencies without its lockfile, with scripts on.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO } from './text.mjs';

const KEYS = ['name', 'version', 'description', 'license', 'repository', 'bin', 'engines', 'files', 'publishConfig'];

/** Where the package file breaks its shape, as plain sentences; empty when it keeps it. Every key is named, so a new one fails until it is added here. */
function packageProblems(pkg) {
  const out = [];
  for (const k of Object.keys(pkg)) {
    if (/dependencies|^workspaces$/i.test(k)) out.push(`declares dependencies (${k}); the pact's packages go in pact/deps, locked and audited, since npx ignores the root's lockfile`);
    else if (k === 'scripts') out.push('declares scripts');
    else if (!KEYS.includes(k)) out.push(`holds ${k}, which the allow-list doesn't name`);
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (pkg.name !== '@mephistopheles4/the-pact') out.push('is not named @mephistopheles4/the-pact');
  if (!/^[1-9]\d*\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(pkg.version ?? '')) out.push('has no semver major >= 1 version');
  if (typeof pkg.description !== 'string' || pkg.description.trim() === '') out.push('has no description');
  if (pkg.license !== 'MIT') out.push('is not MIT licensed');
  if (!same(pkg.repository, { type: 'git', url: 'git+https://github.com/mephistopheles4/the-pact.git' })) out.push('does not name the repository URL');
  if (!same(pkg.bin, { pact: 'bin/pact.mjs' })) out.push('does not hold exactly one bin, pact');
  if (!same(pkg.engines, { node: '>=24' })) out.push('does not require Node 24 or later');
  if (!same(pkg.files, ['bin/pact.mjs'])) out.push('ships other files than the bootstrap');
  if (!same(pkg.publishConfig, { access: 'public' })) out.push('does not set publishConfig access public');
  return out;
}

const real = () => JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));

test('package: the repo\'s package file keeps its shape', () => {
  assert.deepEqual(packageProblems(real()), []);
});

for (const [label, plant, says] of [
  ['a second bin', p => (p.bin.other = 'bin/other.mjs'), 'does not hold exactly one bin, pact'],
  ['a dependency', p => (p.dependencies = { left: '1' }), "declares dependencies (dependencies); the pact's packages go in pact/deps, locked and audited, since npx ignores the root's lockfile"],
  ['a development dependency', p => (p.devDependencies = { left: '1' }), "declares dependencies (devDependencies); the pact's packages go in pact/deps, locked and audited, since npx ignores the root's lockfile"],
  ['an optional dependency', p => (p.optionalDependencies = {}), "declares dependencies (optionalDependencies); the pact's packages go in pact/deps, locked and audited, since npx ignores the root's lockfile"],
  ['a peer dependency', p => (p.peerDependencies = {}), "declares dependencies (peerDependencies); the pact's packages go in pact/deps, locked and audited, since npx ignores the root's lockfile"],
  ['a bundled dependency', p => (p.bundleDependencies = []), "declares dependencies (bundleDependencies); the pact's packages go in pact/deps, locked and audited, since npx ignores the root's lockfile"],
  ['workspaces', p => (p.workspaces = ['a']), "declares dependencies (workspaces); the pact's packages go in pact/deps, locked and audited, since npx ignores the root's lockfile"],
  ['an install script', p => (p.scripts = { postinstall: 'node x.js' }), 'declares scripts'],
  ['a prepare script', p => (p.scripts = { prepare: 'node x.js' }), 'declares scripts'],
  ['an unnamed key', p => (p.gypfile = true), "holds gypfile, which the allow-list doesn't name"],
  ['a lower Node floor', p => (p.engines.node = '>=16'), 'does not require Node 24 or later'],
  ['another shipped file', p => p.files.push('gates/'), 'ships other files than the bootstrap'],
  ['another package name', p => (p.name = 'the-pact'), 'is not named @mephistopheles4/the-pact'],
  ['a zero major version', p => (p.version = '0.1.0'), 'has no semver major >= 1 version'],
  ['a non-MIT license', p => (p.license = 'ISC'), 'is not MIT licensed'],
  ['another repository URL', p => (p.repository.url = 'git+https://github.com/other/repo.git'), 'does not name the repository URL'],
  ['restricted publishConfig', p => (p.publishConfig.access = 'restricted'), 'does not set publishConfig access public'],
]) {
  test(`package: the check catches ${label}`, () => {
    const pkg = real();
    plant(pkg);
    assert.deepEqual(packageProblems(pkg), [says]);
  });
}
