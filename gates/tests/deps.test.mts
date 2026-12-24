// The pact's npm packages (PACT-290): the lockfile's shape, finding npm, npm's
// environment, the printed registry, npm's error code and the tree hash.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { DEPS_DIR_REL, DEPS_FILES, extraDepsFiles, findNpm, KEYRING_PLATFORMS, lockProblems, nativeFile, NPM_ENV_KEYS, npmArgs, npmEnv, npmErrorCode, rootDepsProblems, shownRegistry, treeHash, treeMatchesLock } from '../deps.mts';
import * as core from '../install-core.mts';
import * as io from '../install-io.mts';
import { installedBytes } from './gate-files.mts';
import { unfetchedList } from './run.mjs';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';

const lockFile = () => JSON.parse(readFileSync(join(REPO, DEPS_DIR_REL, 'package-lock.json'), 'utf8'));

test("deps: pact/deps's lockfile takes each package from npm's registry, by hash, with no script, link or native binary", () => {
  const lock = lockFile();
  assert.ok(lock.packages['node_modules/yaml'], 'the listing holds yaml');
  assert.deepEqual(lockProblems(lock), []);
  // npm would take an npm-shrinkwrap.json over the lockfile, and another registry from an .npmrc.
  const tracked = execFileSync('git', ['ls-files', '-z', DEPS_DIR_REL], { cwd: REPO, encoding: 'utf8' }).split('\0').filter(Boolean);
  assert.deepEqual(tracked, DEPS_FILES.map(f => `${DEPS_DIR_REL}/${f}`));
});

// PACT-457: the table-of-contents script's own list, held to the same terms. Its folder holds nothing else npm would read.
test("deps: docs/toc's lockfile takes each package from npm's registry, by hash, with no script or link", () => {
  const lock = JSON.parse(readFileSync(join(REPO, 'docs', 'toc', 'package-lock.json'), 'utf8'));
  // Only what toc.mjs loads: a repo that copies the list takes all of it.
  assert.deepEqual(Object.keys(lock.packages[''].dependencies), ['github-slugger', 'mdast-util-from-markdown', 'mdast-util-frontmatter', 'mdast-util-to-string', 'micromark-extension-frontmatter']);
  assert.deepEqual(lockProblems(lock), []);
  const tracked = execFileSync('git', ['ls-files', '-z', 'docs/toc'], { cwd: REPO, encoding: 'utf8' }).split('\0').filter(Boolean);
  assert.deepEqual(tracked, ['package-lock.json', 'package.json', 'toc.config.json', 'toc.mjs'].map(f => `docs/toc/${f}`));
});

for (const [label, plant] of [
  ['from another host', e => (e.resolved = e.resolved.replace('registry.npmjs.org', 'registry.example.org'))],
  ['under another name', e => (e.resolved = e.resolved.replaceAll('yaml', 'yarnl'))],
  ['at another version', e => (e.version = '2.9.0')],
  ['by a version that walks the registry URL elsewhere', e => {
    e.version = '2.9.1/../../evil/-/evil-1.0.0';
    e.resolved = 'https://registry.npmjs.org/yaml/-/yaml-2.9.1/../../evil/-/evil-1.0.0.tgz';
  }],
  ['with no hash', e => delete e.integrity],
  ['with a sha1 hash only', e => (e.integrity = 'sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk=')],
  ['with an install script', e => (e.hasInstallScript = true)],
  ['as a link', e => (e.link = true)],
  ['from git', e => (e.resolved = 'git+https://github.com/eemeli/yaml.git#abc')],
  ['from a file', e => (e.resolved = 'file:../yaml')],
]) {
  test(`bad case: the deps lockfile check catches a package taken ${label}`, () => {
    const lock = lockFile();
    plant(lock.packages['node_modules/yaml']);
    assert.deepEqual(lockProblems(lock), ['node_modules/yaml']);
  });
}

test('bad case: the root package.json declares no dependency of any kind, so npx installs none', () => {
  assert.deepEqual(rootDepsProblems(JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'))), []);
  for (const key of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies']) {
    assert.deepEqual(rootDepsProblems({ name: 'the-pact', [key]: { yaml: '2.9.1' } }), [key], key);
  }
});

test("findNpm: Node's own npm-cli.js beside the node binary, never PATH, and the paths it tried when there is none", t => {
  const dir = tempDir(t);
  const win = join(dir, 'win');
  mkdirSync(join(win, 'node_modules', 'npm', 'bin'), { recursive: true });
  writeFileSync(join(win, 'node_modules', 'npm', 'bin', 'npm-cli.js'), '');
  assert.deepEqual(findNpm(join(win, 'node.exe')), { cli: join(win, 'node_modules', 'npm', 'bin', 'npm-cli.js'), tried: [join(win, 'node_modules', 'npm', 'bin', 'npm-cli.js')] });
  const unix = join(dir, 'unix');
  mkdirSync(join(unix, 'bin'), { recursive: true });
  mkdirSync(join(unix, 'lib', 'node_modules', 'npm', 'bin'), { recursive: true });
  writeFileSync(join(unix, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), '');
  assert.equal(findNpm(join(unix, 'bin', 'node')).cli, join(unix, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  const none = findNpm(join(dir, 'empty', 'bin', 'node'));
  assert.equal(none.cli, null);
  assert.deepEqual(none.tried, [join(dir, 'empty', 'bin', 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(dir, 'empty', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')]);
});

test("npmEnv: the runner's allow-list plus npm's own keys, never NODE_OPTIONS or another npm_config_", () => {
  const env = npmEnv({
    PATH: '/bin', HOME: '/h', APPDATA: 'a', LOCALAPPDATA: 'l', https_proxy: 'p', HTTP_PROXY: 'q', no_proxy: 'n',
    npm_config_cache: 'c', npm_config_registry: 'r', npm_config_userconfig: 'u',
    NODE_OPTIONS: '--require x', npm_config_ignore_scripts: 'false', npm_config_script_shell: 'sh', GH_TOKEN: 't', NPM_TOKEN: 's',
  });
  assert.deepEqual(Object.keys(env).sort(), ['APPDATA', 'HOME', 'HTTP_PROXY', 'LOCALAPPDATA', 'PATH', 'https_proxy', 'no_proxy', 'npm_config_cache', 'npm_config_registry', 'npm_config_userconfig'].sort());
});

test('npmArgs: every npm ci omits dev packages, runs no script, links no bin, writes no log, and asks nothing else of the registry', () => {
  for (const mode of ['offline', 'fetch']) {
    const a = npmArgs('ci', mode);
    for (const f of ['--omit=dev', '--ignore-scripts', '--no-bin-links', '--logs-max=0', '--no-update-notifier', '--no-audit', '--no-fund']) assert.ok(a.includes(f), `${mode}: ${f}`);
  }
  assert.ok(npmArgs('ci', 'offline').includes('--offline'));
  assert.ok(npmArgs('ci', 'fetch').includes('--prefer-offline'));
  assert.ok(!npmArgs('ci', 'fetch').includes('--offline'));
});

test('bad case: the printed registry drops a user, a password, a query and a hash', () => {
  assert.equal(shownRegistry('https://ann:s3cret@registry.example.org/npm/?token=abc#x\n'), 'https://registry.example.org/…');
  assert.equal(shownRegistry('https://npm-proxy.fury.io/T0KEN/acme/'), 'https://npm-proxy.fury.io/…');
  assert.equal(shownRegistry('https://registry.npmjs.org/'), 'https://registry.npmjs.org/');
  assert.equal(shownRegistry('not a url :s3cret'), '(a registry npm gave in a form the install does not print)');
});

test("npmErrorCode: npm's error code from its output, and nothing else of it", () => {
  assert.equal(npmErrorCode('npm error code ECONNREFUSED\nnpm error errno ECONNREFUSED\nnpm error request to https://ann:s3cret@x failed'), 'ECONNREFUSED');
  assert.equal(npmErrorCode('npm ERR! code EINTEGRITY\n'), 'EINTEGRITY');
  assert.equal(npmErrorCode('something https://ann:s3cret@x'), 'unknown');
});

test('treeHash: every path and its bytes, in order; an edit, a new file or a link changes it or refuses', t => {
  const dir = tempDir(t);
  mkdirSync(join(dir, 'yaml', 'dist'), { recursive: true });
  writeFileSync(join(dir, 'yaml', 'package.json'), '{}');
  writeFileSync(join(dir, 'yaml', 'dist', 'index.js'), 'a');
  const first = treeHash(dir);
  assert.match(first.hash, /^[0-9a-f]{64}$/);
  assert.equal(first.link, null);
  assert.equal(treeHash(dir).hash, first.hash);
  writeFileSync(join(dir, 'yaml', 'dist', 'index.js'), 'b');
  assert.notEqual(treeHash(dir).hash, first.hash);
  writeFileSync(join(dir, 'yaml', 'dist', 'index.js'), 'a');
  writeFileSync(join(dir, 'yaml', 'extra.js'), '');
  assert.notEqual(treeHash(dir).hash, first.hash);
  symlinkSync(join(dir, 'yaml'), join(dir, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(treeHash(dir).link, 'linked');
  assert.equal(treeHash(join(dir, 'missing')).hash, null);
});

test("bad case: treeMatchesLock, the runner's check, refuses a missing tree and one npm made from another lockfile", t => {
  const dir = tempDir(t);
  const lock = { name: 'x', lockfileVersion: 3, packages: { '': {}, 'node_modules/yaml': { version: '2.9.1', integrity: 'sha512-a' } } };
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(lock));
  assert.equal(treeMatchesLock(dir), false, 'no node_modules');
  mkdirSync(join(dir, 'node_modules'));
  writeFileSync(join(dir, 'node_modules', '.package-lock.json'), JSON.stringify({ ...lock, packages: { 'node_modules/yaml': { version: '2.9.1', integrity: 'sha512-a' } } }));
  assert.equal(treeMatchesLock(dir), true);
  writeFileSync(join(dir, 'node_modules', '.package-lock.json'), JSON.stringify({ ...lock, packages: { 'node_modules/yaml': { version: '2.9.0', integrity: 'sha512-b' } } }));
  assert.equal(treeMatchesLock(dir), false, 'another version');
  // Decision 442: only an optional package whose os, cpu or libc leaves out the running platform may be absent; any other may not.
  const LINUX = { os: 'linux', cpu: 'x64', libc: 'glibc' };
  const SUNOS = 'node_modules/@napi-rs/keyring-sunos-x64';
  const withOptional = { ...lock, packages: { ...lock.packages, [SUNOS]: { version: '2.1.3', integrity: 'sha512-c', optional: true, os: ['sunos'], cpu: ['x64'] } } };
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(withOptional));
  writeFileSync(join(dir, 'node_modules', '.package-lock.json'), JSON.stringify({ ...lock, packages: { 'node_modules/yaml': { version: '2.9.1', integrity: 'sha512-a' } } }));
  assert.equal(treeMatchesLock(dir, LINUX), true, 'an absent optional package for another OS');
  assert.equal(treeMatchesLock(dir, { os: 'sunos', cpu: 'x64', libc: null }), false, 'an absent optional package for the running platform');
  const musl = { ...lock, packages: { ...lock.packages, 'node_modules/k-musl': { version: '1', integrity: 'sha512-m', optional: true, os: ['linux'], cpu: ['x64'], libc: ['musl'] } } };
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(musl));
  assert.equal(treeMatchesLock(dir, LINUX), true, 'a musl build absent on glibc');
  assert.equal(treeMatchesLock(dir, { ...LINUX, libc: 'musl' }), false, 'a musl build absent on musl');
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ ...lock, packages: { ...lock.packages, 'node_modules/k-any': { version: '1', integrity: 'sha512-n', optional: true } } }));
  assert.equal(treeMatchesLock(dir, LINUX), false, 'an absent optional package that names no platform');
  // A present entry for another platform is still checked in full.
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(withOptional));
  writeFileSync(join(dir, 'node_modules', '.package-lock.json'), JSON.stringify({ ...lock, packages: { 'node_modules/yaml': { version: '2.9.1', integrity: 'sha512-a' }, [SUNOS]: { version: '2.1.3', integrity: 'sha512-x' } } }));
  assert.equal(treeMatchesLock(dir, LINUX), false, 'a present package for another platform with other contents');
  writeFileSync(join(dir, 'node_modules', '.package-lock.json'), JSON.stringify({ ...lock, packages: { 'node_modules/yaml': { version: '2.9.1', integrity: 'sha512-a' } } }));
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ ...withOptional, packages: { ...withOptional.packages, 'node_modules/kept': { version: '1.0.0', integrity: 'sha512-d' } } }));
  assert.equal(treeMatchesLock(dir, LINUX), false, 'an absent package that is not optional');
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(lock));
  writeFileSync(join(dir, 'node_modules', '.package-lock.json'), JSON.stringify({ ...lock, packages: { 'node_modules/yaml': { version: '2.9.1', integrity: 'sha512-a' }, 'node_modules/extra': { version: '1.0.0', integrity: 'sha512-e' } } }));
  assert.equal(treeMatchesLock(dir), false, 'a package the lockfile does not hold');
});

// PACT-457: the runner refuses on either list, so a stale install of one can't pass unseen.
test("bad case: the runner finds pact/deps or docs/toc when its packages are not the lockfile's", t => {
  const root = tempDir(t);
  const lock = JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/yaml': { version: '2.9.1', integrity: 'sha512-a' } } });
  const fetch = (dir: string) => {
    mkdirSync(join(root, dir, 'node_modules'), { recursive: true });
    writeFileSync(join(root, dir, 'package-lock.json'), lock);
    writeFileSync(join(root, dir, 'node_modules', '.package-lock.json'), lock);
  };
  fetch('docs/toc');
  assert.equal(unfetchedList(root), 'pact/deps');
  fetch('pact/deps');
  assert.equal(unfetchedList(root), undefined);
  writeFileSync(join(root, 'docs', 'toc', 'node_modules', '.package-lock.json'), lock.replace('2.9.1', '2.9.0'));
  assert.equal(unfetchedList(root), 'docs/toc');
});

test("the Linux test image's copies of pact/deps and docs/toc match them, so a lockfile change rebuilds the image", () => {
  for (const [copy, dir] of [['deps', 'pact/deps'], ['toc-deps', 'docs/toc']]) {
    for (const f of ['package.json', 'package-lock.json']) assert.equal(readFileSync(join(REPO, 'gates', 'tests', 'fixtures', 'linux', copy, f), 'utf8'), readFileSync(join(REPO, ...dir.split('/'), f), 'utf8'), `${dir}/${f}`);
  }
});

test("the bootstrap hands the runner npm's keys, the same list as NPM_ENV_KEYS", () => {
  const src = readFileSync(join(REPO, 'gates', 'install.mjs'), 'utf8');
  const m = /^const NPM_KEEP = (\[[^\]]*\]);$/m.exec(src);
  assert.ok(m, 'install.mjs names NPM_KEEP on one line');
  assert.deepEqual(JSON.parse(m[1].replaceAll("'", '"')), [...NPM_ENV_KEYS]);
});

test('bad case: nativeFile finds a native binary in an installed tree, and passes WebAssembly and the listed keyring binaries (PACT-322, D17)', t => {
  const fresh = () => {
    const root = tempDir(t);
    mkdirSync(join(root, 'pkg', 'build'), { recursive: true });
    writeFileSync(join(root, 'pkg', 'index.js'), '');
    writeFileSync(join(root, 'pkg', 'build', 'parser.wasm'), '');
    return root;
  };
  const plant = (root: string, rel: string) => {
    mkdirSync(join(root, ...rel.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(root, ...rel.split('/')), '');
  };
  const allowed = '@napi-rs/keyring-win32-x64-msvc/keyring.win32-x64-msvc.node';
  const ok = fresh();
  assert.equal(nativeFile(ok), null);
  for (const p of KEYRING_PLATFORMS) plant(ok, `@napi-rs/keyring-${p}/keyring.${p}.node`);
  assert.equal(nativeFile(ok), null, 'every listed platform binary passes');
  // The list is the one @napi-rs/keyring's own manifest names, and the lockfile pins.
  const lock = lockFile();
  assert.deepEqual(Object.keys(lock.packages['node_modules/@napi-rs/keyring'].optionalDependencies).sort(), KEYRING_PLATFORMS.map(p => `@napi-rs/keyring-${p}`).sort());
  for (const [label, rel] of [
    ['in any other package', 'pkg/build/binding.node'],
    ['nested below a keyring package root', '@napi-rs/keyring-win32-x64-msvc/sub/keyring.node'],
    ['in a keyring package not on the list', '@napi-rs/keyring-sunos-x64/keyring.sunos-x64.node'],
    ['in a keyring platform package nested under another package', 'pkg/node_modules/@napi-rs/keyring-win32-x64-msvc/keyring.win32-x64-msvc.node'],
  ]) {
    const root = fresh();
    plant(root, rel);
    assert.equal(nativeFile(root), rel, label);
  }
  // An allowed binary beside an unlisted one in the same tree: the unlisted one is found.
  const both = fresh();
  plant(both, allowed);
  plant(both, 'pkg/build/binding.node');
  assert.equal(nativeFile(both), 'pkg/build/binding.node', 'an allowed binary beside an unlisted one');
});

test('bad case: the install refuses, as deps-not-cached, when npm offline finds a package missing from its cache', t => {
  const dir = tempDir(t);
  for (const f of ['package.json', 'package-lock.json']) writeFileSync(join(dir, f), readFileSync(join(REPO, 'pact', 'deps', f)));
  const cache = tempDir(t);
  const { cli } = findNpm(process.execPath);
  assert.ok(cli, 'this Node has its npm beside it');
  const got = io.npmCi({ dir, mode: 'offline', env: { ...npmEnv(process.env), npm_config_cache: cache }, cli });
  assert.equal(got?.rule, 'deps-not-cached', JSON.stringify(got));
  assert.match(core.nextFor('deps-not-cached') ?? '', /--fetch/, 'its next step names --fetch');
});

// PACT-396: each check of the package step refuses by its own rule. The npm here is a stand-in beside a planted node path.
for (const [label, rule, { file, text, npm = {} }] of ([
  ['an .npmrc beside the lockfile', 'deps-lock', { file: '.npmrc', text: 'registry=https://registry.example.org/' }],
  ['a lockfile that is not JSON', 'deps-lock', { file: 'package-lock.json', text: '{' }],
  ['a lockfile entry from another host', 'deps-lock', { file: 'package-lock.json', text: readFileSync(join(REPO, DEPS_DIR_REL, 'package-lock.json'), 'utf8').replace('https://registry.npmjs.org/', 'https://registry.example.org/') }],
  ['a Node with no npm beside it', 'deps-npm-missing', { npm: { missing: true } }],
  ['an npm older than 10', 'deps-npm-old', { npm: { version: '9.9.9' } }],
  ['a native binary in the tree', 'deps-native', { npm: { makes: "fs.mkdirSync('node_modules/a', { recursive: true }); fs.writeFileSync('node_modules/a/b.node', '');" } }],
  ['no tree from npm', 'deps-tree', { npm: { makes: '' } }],
] as [string, string, { file?: string, text?: string, npm?: { missing?: boolean, version?: string, makes?: string } }][])) {
  test(`bad case: the package step refuses ${label}, as ${rule}`, t => {
    const dir = tempDir(t);
    for (const f of DEPS_FILES) writeFileSync(join(dir, f), readFileSync(join(REPO, DEPS_DIR_REL, f)));
    if (file) writeFileSync(join(dir, file), text ?? '');
    const node = tempDir(t);
    const bin = join(node, 'node_modules', 'npm', 'bin');
    mkdirSync(bin, { recursive: true });
    if (!npm.missing) writeFileSync(join(bin, 'npm-cli.js'), `const fs = require('node:fs'); const a = process.argv[2]; if (a === '--version') console.log('${npm.version ?? '11.0.0'}'); else if (a === 'config') console.log('https://registry.npmjs.org/'); else { ${npm.makes ?? "fs.mkdirSync('node_modules');"} }`);
    const got = io.installPackages({ dir, env: process.env, fetch: false, execPath: join(node, 'node'), say: () => {} });
    assert.equal('rule' in got && got.rule, rule, JSON.stringify(got));
  });
}

test("PACT-396: on the launcher's Scriptorium choice, each package refusal's next step names the launcher's command, never the install's", () => {
  assert.match(core.nextForBuilder('deps-not-cached'), /--builder and --fetch\.$/);
  for (const rule of ['deps-busy', 'deps-lock', 'deps-not-cached', 'deps-npm-missing', 'deps-npm-old', 'deps-npm-failed', 'deps-native', 'deps-tree']) {
    assert.match(core.nextForBuilder(rule), /^NEXT: .*run the same command again/, rule);
    assert.doesNotMatch(core.nextForBuilder(rule), /dry run|gates\/install\.mjs/, rule);
  }
});

test('PACT-302, PACT-238 C7: through a release, the deps-not-cached next step names the npm npx command with --fetch', () => {
  const plain = core.nextForRun('deps-not-cached', { release: null, home: null });
  assert.equal(plain, core.nextFor('deps-not-cached'));
  const got = core.nextForRun('deps-not-cached', { release: 'v1.4.2', home: null }) ?? '';
  assert.match(got, /^NEXT: .*from your home folder: npx @mephistopheles4\/the-pact@1\.4\.2 --default --fetch$/);
  const homed = core.nextForRun('deps-not-cached', { release: 'v1.4.0', home: '/tmp/a home' }) ?? '';
  assert.match(homed, /npx @mephistopheles4\/the-pact@1\.4\.0 --default --fetch --home '\/tmp\/a home'$/);
  assert.equal(core.nextForRun('args-unread', { release: 'v1.4.0', home: null }), core.nextFor('args-unread'));
});

test('bad case: the swap refuses a link where ~/.pact/deps/node_modules goes, and changes nothing', t => {
  const home = tempDir(t);
  const depsHome = join(home, '.pact', 'deps');
  const elsewhere = join(home, 'elsewhere');
  mkdirSync(depsHome, { recursive: true });
  mkdirSync(elsewhere);
  symlinkSync(elsewhere, join(depsHome, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const got = io.swapDeps({ depsHome, stageDeps: join(REPO, 'pact', 'deps'), want: '0'.repeat(64), env: npmEnv(process.env), cli: 'unused' });
  assert.equal(got?.rule, 'deps-link');
  assert.deepEqual(readdirSync(depsHome), ['node_modules']);
  assert.deepEqual(readdirSync(elsewhere), []);
});

test('bad case: the install finds a file in pact/deps npm would read beside the lockfile, and an old-format lockfile', () => {
  assert.deepEqual(extraDepsFiles([...DEPS_FILES, 'npm-shrinkwrap.json', '.npmrc']), ['npm-shrinkwrap.json', '.npmrc']);
  assert.deepEqual(extraDepsFiles([...DEPS_FILES]), []);
  assert.equal(lockProblems({ ...lockFile(), lockfileVersion: 1 }).length, 1);
  assert.equal(lockProblems({ ...lockFile(), dependencies: {} }).length, 1);
});

// PACT-297: the one package loader takes a bare package name only, so the premise check's exemption for it can't load a file by path.
test('bad case: depsRequire refuses a relative, absolute or drive path, and loads a bare name', async () => {
  const { depsRequire, DepsMissing } = await import('../../pact/deps-load.mts');
  for (const bad of ['./x', '../deps/x', '/etc/x', 'C:/x', 'c:x', 'a\\b', 'yaml/../x', '', '.bin']) assert.throws(() => depsRequire(bad), TypeError, bad);
  assert.equal(typeof depsRequire('yaml').parseDocument, 'function');
  assert.throws(() => depsRequire('no-such-package-pact'), e => e instanceof DepsMissing && e.next.startsWith('NEXT: ') && !/[\\/]/.test(e.message.replace("pact's npm", '')));
});

// PACT-297: the builder kit's copy of the loader, at ~/.pact/builder/pact/, finds the packages in ~/.pact/deps;
// with no deps folder at either root it throws DepsMissing, and its message names no path.
test('bad case: the loader in the builder kit layout loads from ~/.pact/deps, and with none refuses with no path', async t => {
  const home = tempDir(t);
  const kit = join(home, '.pact', 'builder', 'pact');
  mkdirSync(kit, { recursive: true });
  writeFileSync(join(kit, 'deps-load.mjs'), installedBytes('pact/deps-load.mts'));
  const bare = await import(pathToFileURL(join(kit, 'deps-load.mjs')).href);
  assert.throws(() => bare.depsRequire('yaml'), e => e instanceof bare.DepsMissing && !/[\\/]/.test(e.message.replace("pact's npm", '')));
  symlinkSync(join(REPO, 'pact', 'deps'), join(home, '.pact', 'deps'), 'junction');
  const kitLoader = await import(`${pathToFileURL(join(kit, 'deps-load.mjs')).href}?kit`);
  assert.equal(typeof kitLoader.depsRequire('yaml').parseDocument, 'function');
});

// PACT-453: a leftover's name taken by a link is never followed, and what is not a leftover stays.
test('bad case: the sweep of old packages deletes the folders swaps leave, follows no link and keeps every other name', t => {
  const home = tempDir(t);
  const depsHome = join(home, 'deps');
  const elsewhere = join(home, 'elsewhere');
  const link = process.platform === 'win32' ? 'junction' : 'dir';
  for (const d of ['.deps-old/a', '.deps-old-2', '.deps-next', '.deps-next-10', '.deps-older', 'node_modules']) mkdirSync(join(depsHome, d), { recursive: true });
  mkdirSync(join(elsewhere, '.deps-old'), { recursive: true });
  symlinkSync(elsewhere, join(depsHome, '.deps-old-3'), link);
  assert.deepEqual(io.sweepDeps(depsHome), []);
  assert.deepEqual(readdirSync(depsHome).sort(), ['.deps-old-3', '.deps-older', 'node_modules']);
  symlinkSync(elsewhere, join(home, 'linked'), link);
  assert.deepEqual(io.sweepDeps(join(home, 'linked')), []);
  assert.deepEqual(readdirSync(elsewhere), ['.deps-old'], 'neither link was followed');
});
