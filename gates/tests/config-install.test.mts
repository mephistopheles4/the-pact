// The user configuration file through the install script (#53, slice 3), end
// to end against a throwaway repo and a throwaway --home folder. Never touches
// ~/.claude.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyBoundInProcess, commitAll, home, install, installInProcess, listTree, makeRepo, nodeEnv, refused, sharedInstall, sharedRepo, spawnNodeInstall, total, WIN } from './install-harness.mts';
import { runCore } from './gate-run.mts';
import { plantModule } from './gate-files.mts';
import { REPO, claudeCut, forClaude, withoutOpenMarks } from './text.mts';
import { tempDir } from './tree.mts';

const CONFIG_REL = ['.pact', 'config.json'];
const EXAMPLE = readFileSync(join(REPO, 'examples', 'pact-config', 'config.json'));

const sha256 = b => createHash('sha256').update(b).digest('hex');
const digestOf = bytes => sha256(`user ${sha256(bytes)}\n`).slice(0, 12);

/** The user configuration file's path under the home folder `h`, with its folder made. */
function configPath(h) {
  mkdirSync(join(h, '.pact'), { recursive: true });
  return join(h, ...CONFIG_REL);
}

// ------------------------------------------------------------ fail-closed "no file"

test('bad case: a configuration path that is a folder refuses, and -Apply writes nothing', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(configPath(h));
  const r = await installInProcess(repo, h, { apply: true });
  refused(r);
  assert.match(r.stdout, /^render\| FAIL config-file: \.pact\/config\.json: the user configuration file is not a regular file\r?$/m, r.out);
  assert.ok(!existsSync(join(h, '.claude', 'CLAUDE.md')), listTree(h).join('\n'));
});

test('bad case: a configuration path that is a dangling link refuses, and -Apply writes nothing', async t => {
  const repo = sharedRepo();
  const h = home(t);
  // A junction to a folder that does not exist: plantable on Windows without
  // the symlink privilege, and a dangling link to Node and to the attribute test.
  symlinkSync(join(tempDir(t), 'gone'), configPath(h), 'junction');
  const r = await installInProcess(repo, h, { apply: true });
  refused(r);
  // The install's own attribute test refuses it, before the renderer runs.
  assert.match(r.stdout, /^REFUSED: the user configuration file, or the \.pact folder that holds it, is a link or other reparse point\./m, r.out);
  assert.doesNotMatch(r.stdout, /^render\| /m, r.out);
  assert.ok(!existsSync(join(h, '.claude', 'CLAUDE.md')), listTree(h).join('\n'));
});

/** Make `p` unreadable to this user; returns a function that undoes it, or null when it can't be planted. */
function denyRead(p) {
  if (WIN) {
    const deny = spawnSync('icacls', [p, '/deny', '*S-1-1-0:(R)'], { encoding: 'utf8' });
    if (deny.status !== 0) return null;
    const undo = () => spawnSync('icacls', [p, '/remove:d', '*S-1-1-0'], { encoding: 'utf8' });
    // An elevated account, such as GitHub's Windows runner's, reads past the
    // deny, so the plant didn't take: skip, as for root below (#351, q10).
    try {
      readFileSync(p);
      undo();
      return null;
    } catch {
      return undo;
    }
  }
  chmodSync(p, 0o000);
  try {
    readFileSync(p);
    chmodSync(p, 0o600);
    return null; // still readable (root): can't be planted here
  } catch {
    return () => chmodSync(p, 0o600);
  }
}

// #261 C10
test('bad case: an unreadable configuration file refuses, and -Apply writes nothing', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const p = configPath(h);
  writeFileSync(p, '{"schema": 1, "settings": {"usage-pause": 90}}\n');
  const undo = denyRead(p);
  if (!undo) {
    t.skip('cannot make a file unreadable here (not run)');
    return;
  }
  let r;
  try {
    assert.throws(() => readFileSync(p), 'the planted file is still readable, so the test would pass for the wrong reason');
    r = await installInProcess(repo, h, { apply: true });
  } finally {
    undo();
  }
  // On Windows the link test can't resolve a file it may not open, and fails
  // closed on any error but not-found (S7), so it refuses before the renderer
  // would. Elsewhere the link test passes, and the renderer refuses the file.
  if (WIN) {
    refused(r, /^REFUSED: the user configuration file, or the \.pact folder that holds it, is a link or other reparse point\./m);
    assert.doesNotMatch(r.stdout, /^render\| /m, r.out);
  } else {
    refused(r);
    assert.match(r.stdout, /^render\| FAIL config-file: \.pact\/config\.json: /m, r.out);
  }
  assert.ok(!existsSync(join(h, '.claude', 'CLAUDE.md')), listTree(h).join('\n'));
});

// ------------------------------------------------------------ a configured install, bound to its dry run

/** The rules file a configuration with usage-pause `value` should install, built here from the repo's source. */
function expectedRules(repo, bytes, value) {
  let s = readFileSync(join(repo, 'pact', 'rules.md'), 'utf8');
  const usage = "When it is above 75%, it's a";
  const swapped = s.replace(usage, `When it is above ${value}%, it's a`);
  assert.notEqual(swapped, s, 'the usage line was found and replaced');
  s = swapped;
  const slot = '<!-- pact:begin config-notice -->\n';
  const noticed = s.replace(
    slot,
    `${slot}\n**Configuration in effect.** This file was rendered with the configuration \`${digestOf(bytes)}\`. It also shaped \`~/.pact/work.md\`.\nValues set: usage-pause ${value}. Parts edited: none.\n`,
  );
  assert.notEqual(noticed, s, 'the notice slot was found and filled');
  s = noticed;
  return claudeCut(forClaude(withoutOpenMarks(s)));
}

/** The full rendered hash a dry run printed in its Configuration block. */
function dryRunHash(r) {
  const m = /^ {2}rendered rules of claude and the work file, one hash over them all: sha256 ([0-9a-f]{64})\r?$/m.exec(r.stdout);
  assert.ok(m, r.out);
  return m[1];
}

/** Nothing of the install was written: no rules file, no record, no agents. */
function nothingWritten(h) {
  const tree = listTree(h).map(f => f.replaceAll('\\', '/'));
  assert.ok(!tree.some(f => f === '.claude/CLAUDE.md' || f === '.pact/install.json' || f.startsWith('.claude/agents')), tree.join('\n'));
}

// #261 C7
test('the shipped example installs: the dry run shows it, -Apply with the full rendered hash installs 90% with the notice, and the record names it', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  const want = expectedRules(repo, EXAMPLE, 90);

  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  const lines = dry.stdout.replaceAll('\r\n', '\n').split('\n');
  const c = lines.indexOf('Configuration:');
  assert.deepEqual(lines.slice(c + 1, c + 7), [
    `  user file .pact/config.json: sha256 ${sha256(EXAMPLE)}, no install recorded`,
    `  configuration digest: ${digestOf(EXAMPLE)}`,
    `  rendered rules of claude and the work file, one hash over them all: sha256 ${want.hash}`,
    '  WARN: the user configuration sets usage-pause to 90.',
    '  Edited text is checked only for its characters and line ends, not for wording, meaning or file imports: read each block before you install.',
    // The pact commands' block follows the configuration's (#203).
    'Commands:',
  ]);
  assert.ok(c < lines.findIndex(l => /^Gate: /.test(l)), dry.out);
  assert.match(dry.stdout, new RegExp(`^Dry run only\\. After the owner's go-ahead, run:\n {2}.* --apply --commit [0-9a-f]{40} --rendered-hash ${want.hash}$`, 'm'), dry.out);

  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(readFileSync(join(h, '.claude', 'CLAUDE.md')), want.rules);
  assert.deepEqual(readFileSync(join(h, '.pact', 'work.md')), want.work);
  const text = readFileSync(join(h, '.pact', 'work.md'), 'utf8');
  assert.ok(text.includes('When it is above 90%') && !text.includes('above 75%'));
  const manifest = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  assert.equal(manifest.digest, digestOf(EXAMPLE));
  assert.deepEqual(manifest.config, [{ kind: 'user', sha256: sha256(EXAMPLE) }]);
  assert.equal(manifest.files.find(f => f.path === '.claude/CLAUDE.md').sha256, sha256(want.rules));
  assert.equal(manifest.files.find(f => f.path === '.pact/work.md').sha256, sha256(want.work));
  assert.match(r.stdout, new RegExp(`^Installed commit [0-9a-f]{40} with configuration ${digestOf(EXAMPLE)}; all files verified\\.\\r?$`, 'm'), r.out);
  assert.deepEqual(readFileSync(configPath(h)), EXAMPLE, 'the install never writes the user file');

  const again = await installInProcess(repo, h);
  assert.equal(again.code, 0, again.out);
  assert.match(again.stdout, new RegExp(`^ {2}user file \\.pact/config\\.json: sha256 ${sha256(EXAMPLE)}, unchanged since the last install\\r?$`, 'm'), again.out);
  assert.match(again.stdout, new RegExp(`^Last install: [0-9a-f]{40} with configuration ${digestOf(EXAMPLE)}\\r?$`, 'm'), again.out);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);
});

// #183 T4a C1: with no file of the person's, the pact's default renders, and none of it is the person's to record.
test('with no configuration file the install renders the pact\'s default: the notice names it, and the record holds its digest and no configuration file', async t => {
  const { repo, home: h, r } = sharedInstall();
  assert.equal(r.code, 0, r.out);
  const out = tempDir(t, 'pact-render-');
  const want = runCore('render', [join(repo, 'pact', 'rules.md'), out, tempDir(t, 'pact-nohome-'), join(repo, 'builder', 'default-config')]);
  assert.equal(want.failed, false, want.lines.join('\n'));
  const { rules: rendered, work } = claudeCut(forClaude(readFileSync(join(out, 'CLAUDE.md'), 'utf8')));
  assert.deepEqual(readFileSync(join(h, '.claude', 'CLAUDE.md')), rendered);
  assert.match(rendered.toString('utf8'), /^\*\*Configuration in effect\.\*\* This file was rendered with the pact's default configuration `[0-9a-f]{12}`\. It also shaped `~\/\.pact\/work\.md`\.$/m);
  assert.deepEqual(readFileSync(join(h, '.pact', 'work.md')), work);
  // C29: the default configuration replaces the tiers part, and the models line survives it.
  assert.match(rendered.toString('utf8'), /^Here the planning model is `opus`, the executor model `opus` and the light model `haiku`\. Where a table cell names `claude`, take the effort given there instead of the cell's first\.$/m);
  const digest = /^DIGEST ([0-9a-f]{12})$/m.exec(want.lines.join('\n'))[1];
  const manifest = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  assert.equal(manifest.digest, digest);
  assert.deepEqual(manifest.config, []);
  assert.equal(manifest.files.find(f => f.path === '.claude/CLAUDE.md').sha256, sha256(rendered), 'the record holds the installed file\'s hash');
  assert.match(r.stdout, /^render\| CONFIG default [0-9a-f]{64}\r?$/m, r.out);
  assert.match(r.stdout, /^OK {7}\.claude\/CLAUDE\.md\r?$/m, r.out);
  assert.match(r.stdout, new RegExp(`^Installed commit [0-9a-f]{40} with the pact's default configuration ${digest}; all files verified\\.\\r?$`, 'm'), r.out);
  const again = await installInProcess(repo, h);
  assert.match(again.stdout, new RegExp(`^Last install: [0-9a-f]{40} with the pact's default configuration ${digest}\\r?$`, 'm'), again.out);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);
});

// #183 T4a C1: the dry run names the default by its preset title and digest, warns of its security defaults, and binds the apply to its hash.
test('with no configuration file the dry run names the pact\'s default and its digest, warns of its security defaults, and prints an apply bound to its hash', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  const hash = dryRunHash(dry);
  const lines = dry.stdout.replaceAll('\r\n', '\n').split('\n');
  const c = lines.indexOf('Configuration:');
  assert.match(lines[c + 1], /^ {2}configuration: the pact's default, Level 3 · Full \([0-9a-f]{12}\): you have no \.pact\/config\.json$/, dry.out);
  assert.equal(lines[c + 2], `  rendered rules of claude and the work file, one hash over them all: sha256 ${hash}`);
  for (const mark of ['tiers', 'cost-limits']) assert.ok(lines.includes(`  WARN: the pact's default configuration edits ${mark} (replace), in the work file.`), dry.out);
  // PACT-376: the default's route gives Antigravity its own effort, so it sets the sensitive key.
  assert.ok(lines.includes("  WARN: the pact's default configuration sets the sensitive list and route."), dry.out);
  assert.ok(lines.includes("  WARN: the pact's default configuration sets workflow playbook software-delivery."), dry.out);
  assert.match(dry.stdout, /^WARN: SECURITY DEFAULTS: you have no configuration of your own, so the pact's default configuration \(Level 3 · Full\) renders; it edits tiers, sensitive, workflow, cost-limits, .* No install is recorded to compare with\.\r?$/m, dry.out);
  assert.match(dry.stdout, new RegExp(`^ {2}.* --apply --commit [0-9a-f]{40} --rendered-hash ${hash}\\r?$`, 'm'), dry.out);
  // C6 at home: the default's skill sources, if any, are listed, never fetched.
  const paths = (JSON.parse(readFileSync(join(repo, 'builder', 'default-config', 'config.json'), 'utf8')).skills || []).flatMap(e => e.paths);
  if (paths.length) assert.match(dry.stdout, new RegExp(`^skills: ${paths.length} paths? from \\d+ repos?, which nothing fetches\\r?$`, 'm'), dry.out);
  else assert.doesNotMatch(dry.stdout, /^skills: /m, dry.out);
  // D3: the default binds the apply as a person's configuration does; without the hash, nothing is written.
  const bare = await installInProcess(repo, h, { apply: true });
  refused(bare);
  assert.match(bare.stdout, new RegExp(`^REFUSED: ${NEEDS_HASH}`, 'm'), bare.out);
  nothingWritten(h);
  // The security-defaults line says whether the default changed since the default was last installed.
  assert.equal((await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', hash] })).code, 0);
  assert.match((await installInProcess(repo, h)).stdout, /^WARN: SECURITY DEFAULTS: you have no configuration .* The default is unchanged since the last install\.\r?$/m);
  const mf = join(h, '.pact', 'install.json');
  writeFileSync(mf, JSON.stringify({ ...JSON.parse(readFileSync(mf, 'utf8')), digest: 'b'.repeat(12) }));
  assert.match((await installInProcess(repo, h)).stdout, /^WARN: SECURITY DEFAULTS: you have no configuration .* The default CHANGED since the last install\.\r?$/m);
});

// #183 T4a C6: skill sources are listed, and the install fetches and writes none of them.
test('a configuration with skills: the dry run lists them by repo and says this install fetches none, and the apply writes no skill', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const pin = 'c'.repeat(40);
  writeFileSync(configPath(h), JSON.stringify({ ...JSON.parse(EXAMPLE as any), skills: [{ repo: 'someone/skills', commit: pin, paths: ['skills/alpha', 'skills/beta'] }] }));
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  const lines = dry.stdout.replaceAll('\r\n', '\n').split('\n');
  const at = lines.indexOf('skills: 2 paths from 1 repo, which nothing fetches');
  assert.ok(at > lines.indexOf('Configuration:'), dry.out);
  assert.deepEqual(lines.slice(at + 1, at + 3), [`  someone/skills at ${pin.slice(0, 12)}: 2 paths`, '  This install fetches and installs none of them; a session here uses one only if you installed it yourself, or if a repo you work in carries a skill of that name, which it then uses.']);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(listTree(h).filter(p => /(^|[\\/])(skills|alpha|beta)([\\/]|$)/.test(p)), []);
});

// #183 T4a C35: the default in place of a person's own configuration is said, not only shown.
test('after an install with your own configuration, a dry run with the file gone says it is gone and the default renders in its place', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  assert.equal((await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(await installInProcess(repo, h))] })).code, 0);
  rmSync(configPath(h));
  const r = await installInProcess(repo, h);
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^ {2}configuration: the pact's default, /m, r.out);
  assert.match(r.stdout, /^ {2}the last install had your own configuration; \.pact\/config\.json is gone now, so the pact's default renders in its place\r?$/m, r.out);
  assert.equal((await applyBoundInProcess(repo, h)).code, 0);
  assert.doesNotMatch((await installInProcess(repo, h)).stdout, /the last install had your own configuration/, 'once the default is installed, it is not said again');
});

test('a record that names another configuration hash is stale: the dry run says changed, and not "nothing to do"', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  assert.equal((await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(await installInProcess(repo, h))] })).code, 0);
  // Only the record changes: the render, and so every installed file, stays the same.
  const mf = join(h, '.pact', 'install.json');
  const m = JSON.parse(readFileSync(mf, 'utf8'));
  m.config[0].sha256 = 'b'.repeat(64);
  writeFileSync(mf, JSON.stringify(m));
  const r = await installInProcess(repo, h);
  assert.equal(r.code, 0, r.out);
  assert.equal(total(r, 'Overwrite'), 0, r.out);
  assert.match(r.stdout, /, CHANGED since the last install\r?$/m, r.out);
  assert.doesNotMatch(r.stdout, /^Nothing to do/m, r.out);
});

// #183 C1: with no configuration of the person's, the pact's default renders (ADR 0094).
test('after an install of the pact\'s default, the dry run says so, and a new file is "new since the last install"', async t => {
  const repo = sharedRepo();
  const h = home(t);
  assert.equal((await applyBoundInProcess(repo, h)).code, 0);
  writeFileSync(configPath(h), EXAMPLE);
  const r = await installInProcess(repo, h);
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^Last install: [0-9a-f]{40} with the pact's default configuration [0-9a-f]{12}\r?$/m, r.out);
  assert.match(r.stdout, new RegExp(`^ {2}user file \\.pact/config\\.json: sha256 ${sha256(EXAMPLE)}, new since the last install\\r?$`, 'm'), r.out);
});

// The -Apply binding's bad cases, through whole runs in this process (PACT-307): that the runner binds the
// hash it rendered, before it writes. How the hash is compared (cut, capitals, spaces, empty) is
// install-core.test.mts's binding rows.
// Each refuses with nothing of the install written.
const BINDING = 'the hash given with --rendered-hash is not the full hash of the rules this run rendered';
const NEEDS_HASH = 'a configuration applies, so --apply needs the full rendered hash the dry run showed';

test('bad case: -Apply with a wrong hash refuses', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)] });
  refused(r);
  assert.match(r.stdout, new RegExp(`^REFUSED: ${BINDING}`, 'm'), r.out);
  nothingWritten(h);
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
// Through the real bootstrap: an empty --rendered-hash must reach the runner's binding as given, not as none.
test('bad case: -Apply with an empty hash refuses: a hash given is compared even when empty', t => {
  const repo = sharedRepo();
  const h = home(t);
  const r = install(repo, h, { apply: true, extra: ['--rendered-hash', ''] });
  refused(r);
  assert.match(r.stdout, new RegExp(`^REFUSED: ${BINDING}`, 'm'), r.out);
  nothingWritten(h);
});

// #183: a dry run with no configuration renders the default, so its hash binds the default, and a file that appears after it is refused.
test('bad case: a configuration that appears after a dry run of the pact\'s default refuses -Apply given the default\'s hash', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.stdout, /^ {2}configuration: the pact's default, /m, dry.out);
  writeFileSync(configPath(h), EXAMPLE);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  refused(r);
  assert.match(r.stdout, new RegExp(`^REFUSED: ${BINDING}`, 'm'), r.out);
  nothingWritten(h);
});

// #183 C1: with no configuration of the person's, the pact's default renders (ADR 0094).
test('bad case: a configuration deleted after a configured dry run refuses -Apply given its hash', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  const hash = dryRunHash(await installInProcess(repo, h));
  rmSync(configPath(h));
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', hash] });
  refused(r);
  // #183 T4a: with the file gone, the pact's default renders, and its hash is not the one given.
  assert.match(r.stdout, /^render\| CONFIG default [0-9a-f]{64}\r?$/m, r.out);
  assert.match(r.stdout, new RegExp(`^REFUSED: ${BINDING}`, 'm'), r.out);
  nothingWritten(h);
});

test('bad case: a configuration changed between the dry run and -Apply refuses', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  const hash = dryRunHash(await installInProcess(repo, h));
  writeFileSync(configPath(h), '{"schema": 1, "settings": {"usage-pause": 100}}\n');
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', hash] });
  refused(r);
  assert.match(r.stdout, new RegExp(`^REFUSED: ${BINDING}`, 'm'), r.out);
  nothingWritten(h);
});

test('bad case: a wrong hash refuses a dry run too', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  const r = await installInProcess(repo, h, { extra: ['--rendered-hash', '0'.repeat(64)] });
  refused(r);
  assert.match(r.stdout, new RegExp(`^REFUSED: ${BINDING}`, 'm'), r.out);
});

// config-value
test('bad case: a refused configuration changes nothing on disk under -Apply, and names only the setting', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(configPath(h), '{"schema": 1, "settings": {"usage-pause": 101}}\n');
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)] });
  refused(r);
  assert.match(r.stdout, /^render\| FAIL config-value: \.pact\/config\.json: usage-pause must be false, or a whole number from 0 to 100\r?$/m, r.out);
  assert.match(r.stdout, /^REFUSED: the renderer failed\./m, r.out);
  nothingWritten(h);
});

// PACT-387: the next step names the person's file, not the install's own parts.
for (const [what, config, next, block] of [
  ['a wrong setting', { settings: { 'setup-offer': 'yes' } }, /^NEXT: fix what the FAIL line above names .*~\/\.pact\/config\.json/m],
  ['a missing block file', { edits: [{ mark: 'moves', op: 'replace', file: 'moves.md' }] }, /^NEXT: fix what the FAIL line above names .*~\/\.pact\/blocks/m],
  ['a part edited twice', { edits: [{ mark: 'moves', op: 'remove' }, { mark: 'moves', op: 'remove' }] }, /^NEXT: fix what the FAIL line above names .*~\/\.pact\/config\.json/m],
  ['a wrong app entry', { harnesses: { own: [{ id: 'antigravity', agentModelNames: { 'a b': 'x' } }] } }, /^NEXT: fix what the line above names under harnesses in ~\/\.pact\/config\.json/m],
  ['an app entry that takes another app\'s path', { harnesses: { install: ['claude', 'mine'], own: [{ id: 'mine', name: 'Mine', detect: '~/.mine', rules: { path: '~/.claude/CLAUDE.md' } }] } }, /^NEXT: give your own app entry paths no other app uses .*~\/\.pact\/config\.json/m],
  ['an app-only block never closed', { edits: [{ mark: 'moves', op: 'replace', file: 'moves.md' }] }, /^NEXT: close each pact:if .*~\/\.pact\/blocks/m, '<!-- pact:if subagents -->\nMine.\n'],
  ['a rules cap too small', { harnesses: { own: [{ id: 'claude', rules: { path: '~/.claude/CLAUDE.md', cap: 100 } }] } }, /^NEXT: shorten .*rules\.cap if ~\/\.pact\/config\.json/m],
] satisfies [string, Record<string, any>, RegExp, string?][]) {
  test(`bad case: ${what} in the configuration refuses a dry run, and its next step is to fix that file`, async t => {
    const h = home(t);
    writeFileSync(configPath(h), JSON.stringify({ schema: 1, ...config }));
    if (block) {
      mkdirSync(join(h, '.pact', 'blocks'));
      writeFileSync(join(h, '.pact', 'blocks', 'moves.md'), block);
    }
    refused(await installInProcess(sharedRepo(), h), next);
  });
}

// ------------------------------------------------------------ the reparse-attribute test, before the renderer

test('bad case: a pact folder that is a link refuses before the renderer runs', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const elsewhere = tempDir(t);
  writeFileSync(join(elsewhere, 'config.json'), EXAMPLE);
  symlinkSync(elsewhere, join(h, '.pact'), 'junction');
  const r = await installInProcess(repo, h, { apply: true });
  refused(r);
  assert.match(r.stdout, /^REFUSED: the user configuration file, or the \.pact folder that holds it, is a link or other reparse point\./m, r.out);
  assert.doesNotMatch(r.stdout, /^render\| /m, r.out);
  nothingWritten(h);
});

test('bad case: a blocks folder that is a link refuses before the renderer runs', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.pact'));
  symlinkSync(tempDir(t), join(h, '.pact', 'blocks'), 'junction');
  const r = await installInProcess(repo, h);
  refused(r);
  assert.match(r.stdout, /^REFUSED: the configuration blocks folder is a link or other reparse point\./m, r.out);
  assert.doesNotMatch(r.stdout, /^render\| /m, r.out);
});

test('bad case: a link deep in the blocks folder, under a hidden name, refuses before the renderer runs', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const deep = join(h, '.pact', 'blocks', 'sub', '.hidden');
  mkdirSync(deep, { recursive: true });
  if (WIN) spawnSync('attrib', ['+h', deep]);
  symlinkSync(tempDir(t), join(deep, 'link'), 'junction');
  const r = await installInProcess(repo, h);
  refused(r);
  assert.match(r.stdout, /^REFUSED: the configuration blocks folder holds a link or other reparse point\./m, r.out);
  assert.doesNotMatch(r.stdout, /^render\| /m, r.out);
});

test('a blocks folder of plain files and folders passes the attribute test', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.pact', 'blocks', 'sub'), { recursive: true });
  writeFileSync(join(h, '.pact', 'blocks', 'sub', 'a.md'), 'Text.\n');
  const r = await installInProcess(repo, h);
  assert.equal(r.code, 0, r.out);
});

// ------------------------------------------------------------ protected paths

test('the user file and its blocks folder are never deleted, whatever the record says', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  mkdirSync(join(h, '.pact', 'blocks'));
  writeFileSync(join(h, '.pact', 'blocks', 'a.md'), 'Text.\n');
  assert.equal((await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(await installInProcess(repo, h))] })).code, 0);
  const mf = join(h, '.pact', 'install.json');
  const m = JSON.parse(readFileSync(mf, 'utf8'));
  const planted = ['.pact/config.json', '.PACT/Config.JSON', '.pact/config.json.', '.pact/blocks/a.md', '.Pact/Blocks/a.md', '.pact/blocks', '.pact/presets/p.json', '.Pact/Presets/p.json', '.pact/presets'];
  for (const path of planted) m.files.push({ harness: 'pact', path, sha256: 'a'.repeat(64) });
  writeFileSync(mf, JSON.stringify(m));
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  for (const path of planted) assert.ok(dry.stdout.includes(`WARN: protected path in the install record, skipped: ${path}`), `${path}\n${dry.out}`);
  assert.equal(total(dry, 'Delete'), 0, dry.out);
  assert.equal(total(dry, 'Drift'), 0, dry.out);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(readFileSync(configPath(h)), EXAMPLE);
  assert.ok(existsSync(join(h, '.pact', 'blocks', 'a.md')));
  // #264 S7: the live-file check names the review file now the script is gone.
  assert.ok(existsSync(join(h, '.pact', 'review.md')), 'the review file still installs beside the user file');
  const after = JSON.parse(readFileSync(mf, 'utf8'));
  assert.ok(!after.files.some(f => /^\.pact\/(config|blocks|presets)/i.test(f.path)), 'the record never lists the user file, its blocks or the presets folder');
});

// ------------------------------------------------------------ the renderer's lines, parsed exactly

const R_USER = '`CONFIG user ${hash}`, `DIGEST ${digest}`, ...values.map(([k, v]) => `VALUE ${k} ${valueText(v)}`)';

function plantRenderer(root, from, to) {
  plantModule(join(root, 'gates'), 'render', from, to);
}

// What each line may hold is parseRenderLines' rows in install-core.test.mts; this holds that the install refuses on one.
test('bad case: a renderer that reports one setting twice refuses', async t => {
  const repo = makeRepo(t, root => plantRenderer(root, R_USER, `${R_USER}, 'VALUE usage-pause 90'`));
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)] });
  refused(r);
  assert.match(r.stdout, /^render\| RESULT: pass\r?$/m, r.out);
  assert.match(r.stdout, /^REFUSED: the renderer reported one setting twice\./m, r.out);
  nothingWritten(h);
});

// ------------------------------------------------------------ how the script reads its own command line

test('bad case: a hash typed after -Apply without its parameter name, and no --home, refuses and installs nowhere', async t => {
  const repo = sharedRepo();
  // A throwaway home folder, so the default home folder can never be the real one.
  const fakeHome = tempDir(t, 'pact-fakehome-');
  const hash = 'a'.repeat(64);
  // As typed: node gates/install.mjs --apply <hash>. A word with no option of its own is never read as one.
  const r = spawnNodeInstall([join(repo, 'gates', 'install.mjs'), '--apply', hash], { cwd: repo, encoding: 'utf8', env: nodeEnv({ HOME: fakeHome, USERPROFILE: fakeHome }), timeout: 180_000 });
  const out = `${r.stdout}${r.stderr}`;
  refused({ code: r.status, stdout: r.stdout, out }, /^REFUSED: the command line holds 1 word the script does not read\./m);
  assert.ok(!existsSync(join(repo, hash)), `a folder named after the hash was created:\n${out}`);
  assert.doesNotMatch(r.stdout, /Install from commit/, out);
  assert.ok(!r.stdout.includes(hash), out);
  assert.ok(!existsSync(join(fakeHome, '.claude')), out);
  assert.ok(!existsSync(join(fakeHome, '.pact')), out);
});
test('bad case: a relative --home refuses before anything runs, even after a change of location', async t => {
  // A relative path names a different folder for each reader, so it is
  // refused outright, wherever the process starts (S4).
  const repo = sharedRepo();
  const procAt = tempDir(t, 'pact-proccwd-');
  mkdirSync(join(procAt, 'h', '.pact', 'blocks', 'sub'), { recursive: true });
  symlinkSync(tempDir(t), join(procAt, 'h', '.pact', 'blocks', 'sub', 'link'), 'junction');
  const r = await installInProcess(repo, 'h', { cwd: procAt });
  refused(r, /^REFUSED: --home must be a full path/m);
  assert.doesNotMatch(r.stdout, /Install from commit/, r.out);
});

// ------------------------------------------------------------ an upgrade from a slice-2 record, and the user file's edit guard

// #183 C35: with no configuration of the person's, the pact's default renders (ADR 0094).
test('a record from before configurations (no config, no digest) reads as no configuration: a new file is "new since the last install"', async t => {
  const repo = sharedRepo();
  const h = home(t);
  assert.equal((await applyBoundInProcess(repo, h)).code, 0);
  const mf = join(h, '.pact', 'install.json');
  const m = JSON.parse(readFileSync(mf, 'utf8'));
  delete m.config;
  delete m.digest;
  writeFileSync(mf, JSON.stringify(m));
  const none = await installInProcess(repo, h);
  assert.equal(none.code, 0, none.out);
  // #183 T4a: the pact's default renders, and the record names no file of the person's to say is gone.
  assert.match(none.stdout, /^ {2}configuration: the pact's default, /m, none.out);
  assert.doesNotMatch(none.stdout, /the last install had (a|your own) configuration/, none.out);
  writeFileSync(configPath(h), EXAMPLE);
  const r = await installInProcess(repo, h);
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^Last install: [0-9a-f]{40} with no configuration\r?$/m, r.out);
  assert.match(r.stdout, /, new since the last install\r?$/m, r.out);
  assert.doesNotMatch(r.stdout, /^Nothing to do/m, r.out);
  const a = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(r)] });
  assert.equal(a.code, 0, a.out);
});

test('bad case: a misspelled hash option is not dropped: after a configured dry run and a deleted configuration, -Apply refuses', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  const hash = dryRunHash(await installInProcess(repo, h));
  rmSync(configPath(h));
  const r = await installInProcess(repo, h, { apply: true, extra: ['-RenderHash', hash] });
  refused(r);
  assert.match(r.stdout, /^REFUSED: the command line holds 2 words the script does not read \(-RenderHash\)/m, r.out);
  assert.ok(!r.stdout.includes(hash), 'a value from the command line was printed');
  nothingWritten(h);
});

test('bad case: a stray word after the named options refuses, and is not printed', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const rendered = Buffer.from(withoutOpenMarks(readFileSync(join(repo, 'pact', 'rules.md'), 'utf8')));
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', sha256(rendered), 'CANARYstray'] });
  refused(r);
  assert.match(r.stdout, /^REFUSED: the command line holds 1 word the script does not read\./m, r.out);
  assert.ok(!r.out.includes('CANARYstray'), r.out);
  nothingWritten(h);
});
// #PACT-142 C3: user-added non-shipped config.json.workflows playbook round-trips cleanly through dry run, apply, idempotent re-run, and cleanup on removal.
test('C3: user config with custom workflow playbook installs under .pact/workflows/, keeps builder kit unedited, and cleans up when removed', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const body = '# Newsletter\n\nWhen to use: Weekly digest.\n\n| Stage | Quick |\n| --- | --- |\n| Build | executor model, medium (gone: low) |\n';
  mkdirSync(join(h, '.pact', 'blocks'), { recursive: true });
  writeFileSync(join(h, '.pact', 'blocks', 'workflow-newsletter.md'), body);
  writeFileSync(configPath(h), `${JSON.stringify({ schema: 1, workflows: [{ id: 'newsletter', file: 'workflow-newsletter.md' }] })}\n`);

  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration sets workflow playbook newsletter\.$/m, dry.out);
  assert.match(dry.stdout, /^WARN: SECURITY DEFAULTS: .* edits workflow\b/m, dry.out);
  // PACT-376 C4: the install hands the renderer the workflow files and every id described, so a name no harness has warns.
  assert.match(dry.stdout, /a tier or workflow table gives gone its own effort, and no harness has that id/, dry.out);

  const applied = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  assert.equal(applied.code, 0, applied.out);
  assert.equal(readFileSync(join(h, '.pact', 'workflows', 'newsletter.md'), 'utf8'), body);
  assert.equal(existsSync(join(h, '.pact', 'builder', 'pact', 'workflows', 'newsletter.md')), false);

  const second = await installInProcess(repo, h);
  assert.equal(second.code, 0, second.out);
  assert.match(second.stdout, /^Nothing to do\.\r?$/m, second.out);

  writeFileSync(configPath(h), '{"schema": 1}\n');
  const dryDrop = await installInProcess(repo, h);
  assert.equal(dryDrop.code, 0, dryDrop.out);
  const dropApplied = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dryDrop)] });
  assert.equal(dropApplied.code, 0, dropApplied.out);
  assert.equal(existsSync(join(h, '.pact', 'workflows', 'newsletter.md')), false);
});

// PACT-382 C11: the hash --apply binds covers the work file, so a change to its text alone refuses.
test('bad case: the work text changed between the dry run and -Apply refuses', async t => {
  const repo = makeRepo(t);
  const h = home(t);
  writeFileSync(configPath(h), EXAMPLE);
  const dry = await installInProcess(repo, h);
  const md = join(repo, 'pact', 'rules.md');
  const [head, work] = readFileSync(md, 'utf8').split('<!-- pact:work -->');
  writeFileSync(md, `${head}<!-- pact:work -->${work}\nOne line more.\n`);
  commitAll(repo);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  refused(r);
  assert.match(r.stdout, new RegExp(`^REFUSED: ${BINDING}`, 'm'), r.out);
  nothingWritten(h);
});
