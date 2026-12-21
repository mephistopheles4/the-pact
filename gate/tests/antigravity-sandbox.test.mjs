// Phase 1 (S2) of PACT-351: Antigravity auto-mode terminal sandbox access for node and pact tools.
// Pure planning/parsing/safety-guard tests run on all three OSes; refusal-next.test.mjs holds antigravity-acl.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as core from '../install-core.mjs';

test('PACT-351 S2: isUnsafeNodeDir blocks home, root, drive roots, ancestors of sensitive folders, and shared user bin dirs', () => {
  const winHome = 'C:\\Users\\alice';
  for (const dir of [
    'C:\\',
    'C:',
    'C:\\Users',
    'C:\\Users\\alice',
    'C:\\Users\\alice\\.local\\bin',
    'C:\\Users\\alice\\bin',
    'c:\\users\\alice\\.local\\bin\\',
  ]) {
    assert.equal(core.isUnsafeNodeDir(dir, winHome, 'win32'), true, `expected unsafe: ${dir}`);
  }
  for (const dir of [
    'C:\\Users\\alice\\.mise\\installs\\node\\26.15.0',
    'C:\\Program Files\\nodejs',
    'C:\\nvm4w\\nodejs',
  ]) {
    assert.equal(core.isUnsafeNodeDir(dir, winHome, 'win32'), false, `expected safe: ${dir}`);
  }

  const posixHome = '/home/alice';
  for (const dir of [
    '/',
    '/home',
    '/home/alice',
    '/home/alice/.local/bin',
    '/home/alice/bin',
  ]) {
    assert.equal(core.isUnsafeNodeDir(dir, posixHome, 'linux'), true, `expected unsafe: ${dir}`);
  }
  for (const dir of [
    '/home/alice/.mise/installs/node/26.15.0/bin',
    '/home/alice/.nvm/versions/node/v22.0.0/bin',
    '/opt/node/bin',
  ]) {
    assert.equal(core.isUnsafeNodeDir(dir, posixHome, 'linux'), false, `expected safe: ${dir}`);
  }
});

test('PACT-351 S2: Windows ACL targets grant RX-only on tools/deps/node, RX on deps-load.mjs, and traverse-only (X) on intermediate dirs', () => {
  const home = 'C:\\Users\\alice';
  const nodeReal = 'C:\\Users\\alice\\.mise\\installs\\node\\26.15.0\\node.exe';
  const plan = core.antigravityWindowsAclTargets({ home, nodeReal });
  assert.equal(plan.warnings.length, 0);
  const byPath = new Map(plan.targets.map(t => [t.path.toLowerCase(), t]));
  assert.equal(byPath.get('c:\\users\\alice\\.pact')?.grant, '(X)');
  assert.equal(byPath.get('c:\\users\\alice\\.pact\\tools')?.grant, '(OI)(CI)(RX)');
  assert.equal(byPath.get('c:\\users\\alice\\.pact\\deps')?.grant, '(OI)(CI)(RX)');
  assert.equal(byPath.get('c:\\users\\alice\\.pact\\deps-load.mjs')?.grant, '(RX)');
  assert.equal(byPath.get('c:\\users\\alice\\.mise')?.grant, '(X)');
  assert.equal(byPath.get('c:\\users\\alice\\.mise\\installs')?.grant, '(X)');
  assert.equal(byPath.get('c:\\users\\alice\\.mise\\installs\\node')?.grant, '(X)');
  assert.equal(byPath.get('c:\\users\\alice\\.mise\\installs\\node\\26.15.0')?.grant, '(OI)(CI)(RX)');
  // Never grant on home or any write permission.
  assert.equal(byPath.has('c:\\users\\alice'), false);
  for (const t of plan.targets) {
    assert.ok(!/[WFM]/i.test(t.grant), `unexpected write/full/modify mask on ${t.path}: ${t.grant}`);
  }
});

test('PACT-351 S2: Windows ACL targets fall back to node.exe alone when node sits in an unsafe folder', () => {
  const home = 'C:\\Users\\alice';
  const nodeReal = 'C:\\Users\\alice\\.local\\bin\\node.exe';
  const plan = core.antigravityWindowsAclTargets({ home, nodeReal });
  const byPath = new Map(plan.targets.map(t => [t.path.toLowerCase(), t]));
  assert.equal(byPath.has('c:\\users\\alice\\.local\\bin'), false, 'must never grant on shared user bin dir');
  assert.equal(byPath.get('c:\\users\\alice\\.local\\bin\\node.exe')?.grant, '(RX)');
  assert.equal(byPath.get('c:\\users\\alice\\.local')?.grant, '(X)');
  assert.ok(plan.warnings.length >= 1);

  const driveRootPlan = core.antigravityWindowsAclTargets({ home, nodeReal: 'C:\\node.exe' });
  const driveByPath = new Map(driveRootPlan.targets.map(t => [t.path.toLowerCase(), t]));
  assert.equal(driveByPath.has('c:\\'), false, 'must never grant on drive root');
  assert.equal(driveByPath.get('c:\\node.exe')?.grant, '(RX)');
});

test('PACT-351 S2: icaclsHasAppContainer parses locale-independent SID and name masks for RX and X', () => {
  const rxInherited = 'C:\\Program Files\\nodejs ALL APPLICATION PACKAGES:(I)(OI)(CI)(RX)\nSuccessfully processed 1 files.';
  assert.equal(core.icaclsHasAppContainer(rxInherited, 'RX'), true);
  assert.equal(core.icaclsHasAppContainer(rxInherited, 'X'), true);

  const sidX = 'C:\\Users\\alice\\.pact *S-1-15-2-1:(X)\n';
  assert.equal(core.icaclsHasAppContainer(sidX, 'X'), true);
  assert.equal(core.icaclsHasAppContainer(sidX, 'RX'), false);

  const authoritySid = 'C:\\x APPLICATION PACKAGE AUTHORITY\\ALL APPLICATION PACKAGES:(OI)(CI)(R,X)\n';
  assert.equal(core.icaclsHasAppContainer(authoritySid, 'RX'), true);

  const otherOnly = 'C:\\x BUILTIN\\Administrators:(F)\n';
  assert.equal(core.icaclsHasAppContainer(otherOnly, 'X'), false);
  assert.equal(core.icaclsHasAppContainer(otherOnly, 'RX'), false);
});

test('PACT-351 S2: redactHomePath replaces home prefix with ~ without leaking username', () => {
  assert.equal(core.redactHomePath('C:\\Users\\alice\\.pact\\tools', 'C:\\Users\\alice'), '~/.pact/tools');
  assert.equal(core.redactHomePath('/home/alice/.pact/deps-load.mjs', '/home/alice'), '~/.pact/deps-load.mjs');
});

test('PACT-351 S2: Linux/macOS sandbox read_file planning skips system node dirs and blocks unsafe folders with NEXT warning', () => {
  const home = '/home/alice';
  const mise = core.antigravitySandboxReadPlan({ home, nodeDir: '/home/alice/.mise/installs/node/26.15.0/bin', platform: 'linux' });
  assert.deepEqual(mise.wanted, [
    'read_file(/home/alice/.pact/tools/)',
    'read_file(/home/alice/.pact/deps/)',
    'read_file(/home/alice/.pact/deps-load.mjs)',
    'read_file(/home/alice/.mise/installs/node/26.15.0/bin/)',
  ]);
  assert.deepEqual(mise.warnings, []);

  const sys = core.antigravitySandboxReadPlan({ home, nodeDir: '/usr/bin', platform: 'linux' });
  assert.deepEqual(sys.wanted, [
    'read_file(/home/alice/.pact/tools/)',
    'read_file(/home/alice/.pact/deps/)',
    'read_file(/home/alice/.pact/deps-load.mjs)',
  ]);
  assert.deepEqual(sys.warnings, []);

  const brew = core.antigravitySandboxReadPlan({ home: '/Users/alice', nodeDir: '/opt/homebrew/Cellar/node/22/bin', platform: 'darwin' });
  assert.equal(brew.wanted.some(w => w.includes('homebrew')), false);

  const unsafe = core.antigravitySandboxReadPlan({ home, nodeDir: '/home/alice/.local/bin', platform: 'linux' });
  assert.equal(unsafe.wanted.some(w => w.includes('.local/bin')), false);
  assert.equal(unsafe.warnings.length, 1);
  assert.match(unsafe.warnings[0], /NEXT:/);
});

test('PACT-351 S2: antigravityGrantsNext partitions identity grants and sandbox read grants without clobbering either or owner grants', () => {
  const home = '/home/alice';
  const ownerGrant = 'read_url(github.com)';
  const ownerRead = 'read_file(/home/alice/notes/)';
  const idGrants = core.antigravityIdentityGrants('some-owner', '/home/alice/.pact/gh-app-antigravity.gitconfig');
  const s2 = core.antigravitySandboxReadPlan({ home, nodeDir: '/home/alice/.mise/installs/node/26.15.0/bin', platform: 'linux' });

  const start = JSON.stringify({ userSettings: { globalPermissionGrants: { allow: [ownerGrant, ownerRead, ...idGrants] } } }, null, 2);
  const afterS2 = core.antigravityGrantsNext(start, s2.wanted, s2.isOurs);
  assert.equal(afterS2?.changed, true);
  const doc1 = JSON.parse(afterS2.text);
  assert.deepEqual(doc1.userSettings.globalPermissionGrants.allow, [ownerGrant, ownerRead, ...idGrants, ...s2.wanted]);

  // Removing identity grants leaves S2 read_file grants and owner grants untouched.
  const afterIdOff = core.antigravityGrantsNext(afterS2.text, [], core.isIdentityGrant);
  assert.equal(afterIdOff?.changed, true);
  const doc2 = JSON.parse(afterIdOff.text);
  assert.deepEqual(doc2.userSettings.globalPermissionGrants.allow, [ownerGrant, ownerRead, ...s2.wanted]);

  // Removing S2 read_file grants leaves owner grants untouched.
  const afterS2Off = core.antigravityGrantsNext(afterIdOff.text, [], s2.isOurs);
  assert.equal(afterS2Off?.changed, true);
  const doc3 = JSON.parse(afterS2Off.text);
  assert.deepEqual(doc3.userSettings.globalPermissionGrants.allow, [ownerGrant, ownerRead]);
});

test('PACT-351 S2: antigravity-acl refusal has a NEXT line in core.nextFor', () => {
  const next = core.nextFor('antigravity-acl');
  assert.ok(typeof next === 'string' && next.startsWith('NEXT: '), String(next));
});
