// Phase 1 (S2) of PACT-351: Antigravity auto-mode terminal sandbox access for node and pact tools.
// Pure planning/parsing/safety-guard tests run on all three OSes; refusal-next.test.mts holds antigravity-acl.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { core } from './install-modules.mts';
import { grantWindowsAcl } from '../install-io.mts';
import { applyBoundInProcess, home, installInProcess, makeRepo, passed, refused, sharedRepoFor, WIN } from './install-harness.mts';

test('PACT-351 S2: isUnsafeNodeDir blocks home, root, drive roots, ancestors of sensitive folders, and shared user bin dirs', () => {
  const winHome = 'C:\\Users\\alice';
  for (const dir of [
    'C:\\',
    'C:',
    'C:\\Users',
    'C:\\Users\\alice',
    'C:\\Users\\alice\\.pact',
    'C:\\Users\\alice\\.ssh',
    'C:\\Users\\alice\\.config',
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
  assert.equal(byPath.get('c:\\users\\alice\\.pact')?.required, 'X');
  assert.equal(byPath.get('c:\\users\\alice\\.pact\\tools')?.grant, '(OI)(CI)(RX)');
  assert.equal(byPath.get('c:\\users\\alice\\.pact\\tools')?.required, 'RX');
  assert.equal(byPath.get('c:\\users\\alice\\.pact\\deps')?.grant, '(OI)(CI)(RX)');
  assert.equal(byPath.get('c:\\users\\alice\\.pact\\deps')?.required, 'RX');
  assert.equal(byPath.get('c:\\users\\alice\\.pact\\deps-load.mjs')?.grant, '(RX)');
  assert.equal(byPath.get('c:\\users\\alice\\.pact\\deps-load.mjs')?.required, 'RX');
  assert.equal(byPath.get('c:\\users\\alice\\.mise')?.grant, '(X)');
  assert.equal(byPath.get('c:\\users\\alice\\.mise')?.required, 'X');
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
  assert.ok(!plan.warnings[0].toLowerCase().includes('alice'), plan.warnings[0]);

  const driveRootPlan = core.antigravityWindowsAclTargets({ home, nodeReal: 'C:\\node.exe' });
  const driveByPath = new Map(driveRootPlan.targets.map(t => [t.path.toLowerCase(), t]));
  assert.equal(driveByPath.has('c:\\'), false, 'must never grant on drive root');
  assert.equal(driveByPath.get('c:\\node.exe')?.grant, '(RX)');
  assert.ok(driveRootPlan.warnings.length >= 1);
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

  // Inherit-only (IO) and DENY/N ACEs must never count as granting access on the target itself.
  assert.equal(core.icaclsHasAppContainer('C:\\x *S-1-15-2-1:(OI)(CI)(IO)(RX)\n', 'RX'), false);
  assert.equal(core.icaclsHasAppContainer('C:\\x *S-1-15-2-1:(OI)(CI)(IO)(X)\n', 'X'), false);
  assert.equal(core.icaclsHasAppContainer('C:\\x *S-1-15-2-1:(DENY)(RX)\n', 'RX'), false);
  assert.equal(core.icaclsHasAppContainer('C:\\x *S-1-15-2-1:(N)(RX)\n', 'RX'), false);
  // Read-only (R) without execute is insufficient for RX or X; similar SID prefixes must not match.
  assert.equal(core.icaclsHasAppContainer('C:\\x *S-1-15-2-1:(R)\n', 'RX'), false);
  assert.equal(core.icaclsHasAppContainer('C:\\x *S-1-15-2-1:(R)\n', 'X'), false);
  assert.equal(core.icaclsHasAppContainer('C:\\x *S-1-15-2-2:(RX)\n', 'RX'), false);
  assert.equal(core.icaclsHasAppContainer('C:\\x *S-1-15-2-10:(RX)\n', 'RX'), false);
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
  const idGrants = core.antigravityIdentityGrants('/home/alice/.pact/gh-app-antigravity.gitconfig');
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

test('PACT-351 S2: recorded POSIX node read_file entries are replaced on node upgrade and removed when Antigravity leaves, without touching owner grants', () => {
  const homeDir = '/home/alice';
  const ownerRead = 'read_file(/home/alice/notes/)';
  const oldNode = 'read_file(/home/alice/.mise/installs/node/24.0.0/bin/)';
  const newNodeDir = '/home/alice/.mise/installs/node/26.15.0/bin';
  const recorded = [
    `read_file(${homeDir}/.pact/tools/)`,
    `read_file(${homeDir}/.pact/deps/)`,
    `read_file(${homeDir}/.pact/deps-load.mjs)`,
    oldNode,
  ];
  const unrelatedEntry = { harness: 'antigravity', path: '.gemini/config/hooks.json', key: 'guard.antigravity', value: 'x', sha256: '1'.repeat(64) };
  const recordJson = JSON.stringify({
    commit: '0123456789abcdef0123456789abcdef01234567',
    files: [],
    entries: [
      unrelatedEntry,
      ...recorded.map(value => ({ harness: 'antigravity', path: core.ANTIGRAVITY_CONFIG_REL, key: core.ANTIGRAVITY_READ_KEY, value, sha256: '0'.repeat(64) })),
    ],
  });
  const parsed = core.parseRecord(recordJson);
  assert.deepEqual(parsed.antigravityRead, recorded);
  assert.deepEqual(core.parseRecord(JSON.stringify({ commit: '0'.repeat(40), files: [] })).antigravityRead, []);

  // Node upgrade: old recorded node entry is replaced by the new one; owner read_file stays.
  const upgraded = core.antigravitySandboxReadPlan({ home: homeDir, nodeDir: newNodeDir, platform: 'linux', recorded: parsed.antigravityRead });
  const before = JSON.stringify({ userSettings: { globalPermissionGrants: { allow: [ownerRead, ...recorded] } } }, null, 2);
  const afterUpgrade = core.antigravityGrantsNext(before, upgraded.wanted, upgraded.isOurs);
  assert.equal(afterUpgrade?.changed, true);
  assert.deepEqual(JSON.parse(afterUpgrade.text).userSettings.globalPermissionGrants.allow, [ownerRead, ...upgraded.wanted]);

  // Antigravity removed: recorded node entry and pact entries go; owner read_file stays.
  const afterRemove = core.antigravityGrantsNext(afterUpgrade.text, [], core.antigravitySandboxReadPlan({ home: homeDir, nodeDir: null, platform: 'linux', recorded: upgraded.wanted }).isOurs);
  assert.equal(afterRemove?.changed, true);
  assert.deepEqual(JSON.parse(afterRemove.text).userSettings.globalPermissionGrants.allow, [ownerRead]);
});

test('PACT-351 S2: applyAntigravityWindowsAcls skips absent targets, logs redacted success, stops on first failure, and refuses with antigravity-acl', () => {
  const homeDir = 'C:\\Users\\alice';
  const absent = 'C:\\Users\\alice\\.pact\\missing';
  const tools = 'C:\\Users\\alice\\.pact\\tools';
  const deps = 'C:\\Users\\alice\\.pact\\deps';
  const calls = [];
  const said = [];
  core.applyAntigravityWindowsAcls(
    [{ path: absent, grant: '(RX)' }, { path: tools, grant: '(OI)(CI)(RX)' }],
    { present: p => p !== absent, grant: (p, g) => { calls.push([p, g]); return { ok: true, status: 0 }; }, home: homeDir, say: l => said.push(l) },
  );
  assert.deepEqual(calls, [[tools, '(OI)(CI)(RX)']]);
  assert.deepEqual(said, [`granted (OI)(CI)(RX) for ${core.APP_CONTAINER_SID} on ~/.pact/tools`]);

  const failCalls = [];
  const failSaid = [];
  assert.throws(
    () => core.applyAntigravityWindowsAcls(
      [{ path: tools, grant: '(OI)(CI)(RX)' }, { path: deps, grant: '(OI)(CI)(RX)' }],
      { present: () => true, grant: (p, g) => { failCalls.push([p, g]); return { ok: false, status: 5 }; }, home: homeDir, say: l => failSaid.push(l) },
    ),
    err => err instanceof core.Refusal && err.rule === 'antigravity-acl' && err.why.includes('~/.pact/tools') && !err.why.toLowerCase().includes('alice'),
  );
  assert.deepEqual(failCalls, [[tools, '(OI)(CI)(RX)']], 'must stop on first failure');
  assert.deepEqual(failSaid, []);

  assert.throws(
    () => core.applyAntigravityWindowsAcls(
      [{ path: tools, grant: '(OI)(CI)(RX)' }],
      { present: () => true, grant: () => ({ ok: false, status: null, timedOut: true }), home: homeDir, say: () => {} },
    ),
    err => err instanceof core.Refusal && err.rule === 'antigravity-acl-time' && /ran out of time/.test(err.why) && err.why.includes('~/.pact/tools'),
  );
});

test('PACT-351 S2: a failing ACL grant during apply still leaves settings.json and hooks written before verify', async t => {
  const repo = sharedRepoFor('acl-fail', root => {
    const p = join(root, 'gates', 'install-run.mts');
    const s = readFileSync(p, 'utf8');
    assert.equal(s.split('// @@TEST-ACL-HOOK@@').length, 2);
    const plant = "if (!agAclPending.length) agAclPending.push({ path: join(home, '.pact', 'tools'), grant: '(OI)(CI)(RX)' });\n  grantAcl = () => ({ ok: false, status: 5 });";
    writeFileSync(p, s.replace('// @@TEST-ACL-HOOK@@', () => plant));
  });
  const h = home(t);
  for (const d of ['.claude', '.codex', '.gemini/config', '.pact']) mkdirSync(join(h, d), { recursive: true });
  writeFileSync(join(h, '.pact', 'config.json'), JSON.stringify({ schema: 1, tools: ['cleaner'] }));
  const res = await applyBoundInProcess(repo, h);
  refused(res, /icacls could not grant/);
  assert.ok(res.stdout.includes(core.PARTIAL_NEXT), 'must print partial-install NEXT line after writes start');
  assert.equal(existsSync(join(h, '.claude', 'settings.json')), true, 'settings.json must be written before ACL step fails');
  assert.equal(existsSync(join(h, '.gemini', 'config', 'hooks.json')), true, 'Antigravity hooks must be written before ACL step fails');
  assert.equal(existsSync(join(h, '.codex', 'hooks.json')), true, 'Codex hooks must be written before ACL step fails');
  assert.ok(!/^OK\s+/m.test(res.stdout), 'verify step must not run after ACL refusal');
});

// PACT-444 C2, C4: the first apply gives the real icacls 1 ms for ~/.pact/tools, less than it needs to start, so it is cut off. The grants come after every
// write, and this refusal, unlike any other there, sends the person to a second run.
// PACT-371: every other install test answers for icacls, so this one runs the real program: what the apply grants, the next dry run reads back.
test('an apply whose Windows ACL grant runs out of time says to run the install again, and that run grants with the real icacls and leaves none to grant', { skip: !WIN && 'icacls is a Windows program' }, async t => {
  const repo = makeRepo(t, root => {
    const p = join(root, 'gates', 'install-run.mts');
    const s = readFileSync(p, 'utf8');
    assert.equal(s.split('// @@TEST-ACL-HOOK@@').length, 2);
    const plant = "const cut = join(home, '.pact', 'cut-once');\n  const real = grantAcl;\n  if (existsSync(cut)) grantAcl = (target, grant) => { if (!target.endsWith('tools')) return real(target, grant); unlinkSync(cut); return io.grantWindowsAcl(target, grant, ctx.env, 1); };";
    writeFileSync(p, s.replace('// @@TEST-ACL-HOOK@@', () => plant));
  }, { acl: 'real' });
  const h = home(t);
  for (const d of ['.gemini/config', '.pact']) mkdirSync(join(h, d), { recursive: true });
  writeFileSync(join(h, '.pact', 'config.json'), JSON.stringify({ schema: 1, tools: ['cleaner'] }));
  const grantsTools = /^ {2}grant \(OI\)\(CI\)\(RX\) on ~\/\.pact\/tools/m;
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, grantsTools, dry.out);
  writeFileSync(join(h, '.pact', 'cut-once'), '');
  const cut = await applyBoundInProcess(repo, h);
  refused(cut, /icacls ran out of time granting .* on ~\/\.pact\/tools\./);
  assert.ok(cut.stdout.includes(core.nextFor('antigravity-acl-time') ?? 'no NEXT line'), cut.out);
  assert.ok(!cut.stdout.includes(core.PARTIAL_NEXT), cut.out);
  assert.equal(grantWindowsAcl(join(h, 'missing'), '(RX)', process.env).timedOut, false, 'a plain failure is not one of time');
  assert.match((await installInProcess(repo, h)).stdout, grantsTools);
  passed(await applyBoundInProcess(repo, h));
  const again = await installInProcess(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, /^ {2}grant /m, again.out);
});

test('PACT-351 S2: absent Windows ACL target is pending only when this run plans to create it', () => {
  const h = 'C:\\Users\\alice';
  const tools = 'C:\\Users\\alice\\.pact\\tools';
  const deps = 'C:\\Users\\alice\\.pact\\deps';
  const loader = 'C:\\Users\\alice\\.pact\\deps-load.mjs';
  // Absent and not planned (no tools, no deps install, only unrelated prefix): not pending.
  assert.equal(core.aclTargetPlanned(tools, h, ['.pact/tools-extra/x.mjs'], false), false);
  assert.equal(core.aclTargetPlanned(deps, h, ['.pact/guard/rules.json'], false), false);
  assert.equal(core.aclTargetPlanned(loader, h, [], false), false);
  // Absent and planned (file at/under target, or depsWill): pending.
  assert.equal(core.aclTargetPlanned(tools, h, ['.pact/tools/cleaner.mjs'], false), true);
  assert.equal(core.aclTargetPlanned('C:\\Users\\alice\\.pact', h, [], true), true);
  assert.equal(core.aclTargetPlanned(deps, h, [], true), true);
  assert.equal(core.aclTargetPlanned(loader, h, ['.pact/deps-load.mjs'], false), true);
});
