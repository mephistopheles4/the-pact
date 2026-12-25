// PACT-105 C21, PACT-238 C5: the package npx runs holds one bin, no dependency of any kind
// and no install script, so fetching the pact installs and runs nothing but its
// bootstrap. The pact's packages live in pact/deps, locked and audited
// (PACT-290); the root stays empty because npx installs a package's
// dependencies without its lockfile, with scripts on.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { NODE_FLOOR, nodeTooOld } from '../shared.mts';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';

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
  if (!same(pkg.engines, { node: '>=24.15' })) out.push('does not require Node 24.15 or later');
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
  ['a lower Node floor', p => (p.engines.node = '>=24'), 'does not require Node 24.15 or later'],
  ['another shipped file', p => p.files.push('gates/'), 'ships other files than the bootstrap'],
  ['another package name', p => (p.name = 'the-pact'), 'is not named @mephistopheles4/the-pact'],
  ['a zero major version', p => (p.version = '0.1.0'), 'has no semver major >= 1 version'],
  ['a non-MIT license', p => (p.license = 'ISC'), 'is not MIT licensed'],
  ['another repository URL', p => (p.repository.url = 'git+https://github.com/other/repo.git'), 'does not name the repository URL'],
  ['restricted publishConfig', p => (p.publishConfig.access = 'restricted'), 'does not set publishConfig access public'],
] satisfies [string, (...args: any[]) => any, string][]) {
  test(`package: the check catches ${label}`, () => {
    const pkg = real();
    plant(pkg);
    assert.deepEqual(packageProblems(pkg), [says]);
  });
}

// PACT-440: the packages in pact/deps take Node 24 from 24.15, so the floor has a minor.
test('PACT-440: the package file names the shared Node floor, and the check compares minors as numbers', () => {
  assert.equal(real().engines.node, `>=${NODE_FLOOR}`);
  assert.deepEqual(['22.22.2', '24.2.0', '24.14.9', '24.15.0', '24.22.3', '26.0.0'].map(nodeTooOld), [true, true, true, false, false, false]);
});

/** Runs a script of the repo as if on Node `version`: a preload changes the version it reads. */
function runAs(t, version, script, args, extra = {}) {
  const as = `data:text/javascript,${encodeURIComponent(`Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '${version}' } });`)}`;
  const home = tempDir(t, 'pact-node-floor-');
  const { NODE_OPTIONS: _, ...env } = process.env;
  const r = spawnSync(process.execPath, ['--import', as, join(REPO, script), ...args], { cwd: home, env: { ...env, HOME: home, USERPROFILE: home, ...extra }, encoding: 'utf8', timeout: 60000 });
  return { status: r.status, lines: r.stdout.trim().split(/\r?\n/), out: r.stdout + r.stderr };
}

test('bad case (PACT-440): the install and the builder refuse a Node 24 below the floor and say to update Node, and the install takes 24.15', t => {
  for (const [script, args] of [['gates/install.mjs', []], ['builder/build.mts', ['--check']]]) {
    for (const version of ['24.9.0', '24.14.0']) {
      const r = runAs(t, version, script, args);
      assert.equal(r.status, 1, r.out);
      assert.match(r.lines[0], /^REFUSED?:? .*Node 24\.15 or later/);
      assert.ok(r.lines[0].includes(`this is Node ${version}`), r.out);
      assert.match(r.lines[1], /^NEXT: update Node to 24\.15 or later/);
    }
  }
  // The next check after the floor refuses GIT_DIR, so its words show the floor let 24.15 on, with no install run.
  const on = runAs(t, '24.15.0', 'gates/install.mjs', [], { GIT_DIR: 'x' });
  assert.match(on.lines[0], /^REFUSED: GIT_DIR is set/, on.out);
});
