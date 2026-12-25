// The install's backups end to end (#272, S7 to S9): what an apply copies
// before its first write, the copy-back that undoes it, the refusals a test
// can set up from outside, the modes, the output and the bootstrap's lines.
// Each other refusal the backup step raises itself is a case in the file
// system module's tests, with its file operations injected; the refusal for a
// source that is not a plain file is among the install decisions' tests.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { until } from './wait.mts';
import { applyBound, applyBoundInProcess, git, home, installInProcess, makeRepo, nodeEnv, passed, refused, renderedHash, sharedRepo, spawnNodeInstallAsync, WIN } from './install-harness.mts';
import { plainAgent } from './text.mts';
import { writeTree } from './tree.mts';

const NAME = /^\d{8}T\d{9}Z-[0-9a-f]{7}(-\d{2})?$/;
const STAGING_LEFT = /\.pact\/backups may hold a staging folder with a copy of your settings/;
const backupsDir = h => join(h, '.pact', 'backups');
const backups = h => (existsSync(backupsDir(h)) ? readdirSync(backupsDir(h)).sort() : []);
const manifestOf = (h, name) => JSON.parse(readFileSync(join(backupsDir(h), name, 'manifest.json'), 'utf8'));

/** A file in `root` with its one `from` replaced by `to`. */
function edit(root, rel, from, to) {
  const p = join(root, ...rel.split('/'));
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(from).length, 2, `${rel} holds the plant's target once`);
  writeFileSync(p, s.replace(from, () => to));
}

/** Every file under `h` with its bytes, leaving out .pact/backups; folders, empty or not, are not listed (C2). */
function files(h, rel = '') {
  const out = [];
  for (const d of readdirSync(join(h, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (r === '.pact/backups') continue;
    if (d.isDirectory()) out.push(...files(h, r));
    else out.push(`${r} ${readFileSync(join(h, r)).toString('base64')}`);
  }
  return out.sort();
}

/** The documented copy-back: each copied file put back, each added path deleted. */
function copyBack(h, name) {
  for (const e of manifestOf(h, name).entries) {
    const live = join(h, ...e.path.split('/'));
    if (e.was === 'file') {
      mkdirSync(dirname(live), { recursive: true });
      copyFileSync(join(backupsDir(h), name, ...e.path.split('/')), live);
    } else rmSync(live, { force: true });
  }
}

/**
 * A home that holds the person's own settings and agent, as before a first
 * install. No rules file: an unlisted one refuses the apply (unrecorded-target).
 */
function ownHome(t) {
  const h = home(t);
  writeTree(h, { '.claude/settings.json': '{"env": {"K": "v"}}\n', '.claude/agents/my-own.md': plainAgent('my-own') });
  return h;
}

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('#272 C1: an apply first copies what it replaces into a dated backup, whose manifest lists each added path', async t => {
  const repo = makeRepo(t);
  const h = ownHome(t);
  passed(await applyBoundInProcess(repo, h));
  const commit = git(repo, 'rev-parse', 'HEAD').trim();
  const [first] = backups(h);
  assert.equal(backups(h).length, 1);
  assert.match(first, NAME);
  assert.ok(first.endsWith(`-${commit.slice(0, 7)}`), first);
  assert.equal(readFileSync(join(backupsDir(h), first, '.claude', 'settings.json'), 'utf8'), '{"env": {"K": "v"}}\n');
  const m = manifestOf(h, first);
  assert.deepEqual(Object.keys(m), ['format', 'commit', 'created', 'entries']);
  assert.equal(m.format, 'pact-backup-2');
  assert.equal(m.commit, commit);
  const paths = m.entries.map(e => e.path);
  assert.deepEqual(paths, [...paths].sort());
  assert.deepEqual(m.entries.find(e => e.path === '.claude/settings.json'), { path: '.claude/settings.json', harness: 'claude', was: 'file', sha256: createHash('sha256').update('{"env": {"K": "v"}}\n').digest('hex'), bytes: 20 });
  assert.deepEqual(m.entries.find(e => e.path === '.pact/install.json'), { path: '.pact/install.json', harness: 'pact', was: 'absent' });
  const record = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  for (const f of record.files) assert.deepEqual(m.entries.find(e => e.path === f.path), { path: f.path, harness: f.path.startsWith('.claude/') ? 'claude' : 'pact', was: 'absent' }, f.path);
  assert.ok(!paths.includes('.claude/agents/my-own.md'), "the person's own agent is not the apply's to copy");
  // A later apply copies the record, and each overwritten pact file; settings.json only when the apply writes it.
  const rulesBefore = readFileSync(join(h, '.claude', 'CLAUDE.md'));
  // A line above the work line, so the rules file itself changes (PACT-382).
  writeFileSync(join(repo, 'pact', 'rules.md'), readFileSync(join(repo, 'pact', 'rules.md'), 'utf8').replace('<!-- pact:work -->', 'A changed line.\n\n<!-- pact:work -->'));
  writeFileSync(join(repo, 'pact', 'agents', 'scout.md'), `${readFileSync(join(repo, 'pact', 'agents', 'scout.md'), 'utf8')}A changed line.\n`);
  git(repo, 'commit', '-qam', 'change the rules and scout');
  const scoutBefore = readFileSync(join(h, '.claude', 'agents', 'scout.md'));
  const recordBefore = readFileSync(join(h, '.pact', 'install.json'));
  passed(await applyBoundInProcess(repo, h));
  const second = backups(h).find(n => n !== first);
  assert.deepEqual(readFileSync(join(backupsDir(h), second, '.claude', 'agents', 'scout.md')), scoutBefore);
  assert.deepEqual(readFileSync(join(backupsDir(h), second, '.pact/install.json')), recordBefore);
  assert.deepEqual(readFileSync(join(backupsDir(h), second, '.claude', 'CLAUDE.md')), rulesBefore);
  assert.deepEqual(manifestOf(h, second).entries.find(e => e.path === '.claude/CLAUDE.md'), { path: '.claude/CLAUDE.md', harness: 'claude', was: 'file', sha256: createHash('sha256').update(rulesBefore).digest('hex'), bytes: rulesBefore.length });
  assert.ok(!manifestOf(h, second).entries.some(e => e.path === '.claude/settings.json'), 'settings.json is copied only when the apply writes it');
});

// PACT-330 C1: lens references install, record, and on a later apply back up a changed one and remove, with a backup, one the commit no longer ships.
test('PACT-330 C1: references install to .pact/references, and a later apply backs up what it replaces or removes', async t => {
  const repo = makeRepo(t, root => writeTree(root, { 'pact/references/extra.md': '# Extra\n' }));
  const h = home(t);
  const dry = await installInProcess(repo, h);
  passed(dry);
  for (const f of ['tests.md', 'extra.md']) assert.match(dry.stdout, new RegExp(`^ {2}\\.pact/references/${f.replace('.', '\\.')}$`, 'm'));
  passed(await applyBoundInProcess(repo, h));
  const live = f => join(h, '.pact', 'references', f);
  for (const f of ['tests.md', 'extra.md']) assert.deepEqual(readFileSync(live(f)), readFileSync(join(repo, 'pact', 'references', f)), f);
  const recorded = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8')).files.map(e => e.path);
  assert.ok(recorded.includes('.pact/references/tests.md') && recorded.includes('.pact/references/extra.md'), recorded.join('\n'));
  const testsBefore = readFileSync(live('tests.md'));
  const first = backups(h);
  writeFileSync(join(repo, 'pact', 'references', 'tests.md'), `${testsBefore}A changed line.\n`);
  git(repo, 'rm', '-q', 'pact/references/extra.md');
  git(repo, 'commit', '-qam', 'change one reference and drop another');
  passed(await applyBoundInProcess(repo, h));
  const second = backups(h).find(n => !first.includes(n));
  assert.ok(second, backups(h).join(' '));
  assert.equal(readFileSync(live('tests.md'), 'utf8'), `${testsBefore}A changed line.\n`);
  assert.ok(!existsSync(live('extra.md')), 'the reference the commit no longer ships is removed');
  assert.deepEqual(readFileSync(join(backupsDir(h), second, '.pact', 'references', 'tests.md')), testsBefore);
  assert.equal(readFileSync(join(backupsDir(h), second, '.pact', 'references', 'extra.md'), 'utf8'), '# Extra\n');
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('#272 C2: copying a backup back by its manifest returns the home folder to its files before the apply', async t => {
  const repo = sharedRepo();
  const h = ownHome(t);
  const before = files(h);
  passed(await applyBoundInProcess(repo, h));
  assert.notDeepEqual(files(h), before);
  copyBack(h, backups(h)[0]);
  // PACT-290: the backup holds no copy of the pact's packages; the tree npm made stays, and docs/install.md says to delete it by hand.
  assert.ok(files(h).some(f => f.startsWith('.pact/deps/node_modules/')), 'the apply installed the packages');
  assert.deepEqual(files(h).filter(f => !f.startsWith('.pact/deps/node_modules/')), before);
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('#272 C4: a staging folder an earlier apply left refuses --apply before any install write', async t => {
  const repo = sharedRepo();
  const h = ownHome(t);
  mkdirSync(join(backupsDir(h), '.staging-left'), { recursive: true });
  const before = files(h);
  refused(await applyBoundInProcess(repo, h), /^REFUSED: \.pact\/backups holds 1 staging folder.* Nothing was changed\.$/m);
  assert.deepEqual(files(h), before);
  assert.deepEqual(backups(h), ['.staging-left']);
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('#272 C9: the dry run and the apply say what the backup takes, and a refusal after the first write names it', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(join(h, '.claude', 'settings.json'), '{}\n');
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^settings\.json: would be merged\n(?:.*\n)*?Backup: 1 file\(s\) to copy into \.pact\/backups\/ before the first write \(settings\.json included\)$/m);
  const applyLine = dry.stdout.split('\n').find(l => l.includes(' --apply --commit '));
  mkdirSync(join(backupsDir(h), `.staging-x${String.fromCharCode(0x200b)}y`), { recursive: true });
  const warned = await installInProcess(repo, h);
  passed(warned);
  assert.match(warned.stdout, /^WARN: \.pact\/backups holds 1 leftover staging folder\(s\) \(\.staging-x\?y\); each may hold a copy of your settings\. Check and delete them; --apply refuses while they are there\.$/m);
  assert.equal(warned.stdout.split('\n').find(l => l.includes(' --apply --commit ')), applyLine, 'the apply command does not change');
  rmSync(backupsDir(h), { recursive: true });
  // An entry the prune does not recognise is counted, and a .pact/backups that is not a folder warns and refuses.
  mkdirSync(join(backupsDir(h), 'mine'), { recursive: true });
  assert.match((await installInProcess(repo, h)).stdout, /^WARN: \.pact\/backups holds 1 entry\(ies\) the install does not recognise as backups; the prune leaves them as they are, and they may hold copies of your settings\.$/m);
  rmSync(backupsDir(h), { recursive: true });
  writeFileSync(backupsDir(h), 'not a folder\n');
  const blocked = await installInProcess(repo, h);
  passed(blocked);
  assert.match(blocked.stdout, /^WARN: \.pact\/backups is not a plain folder: a link, a file or another reparse point; --apply refuses until it is moved out of the way\.$/m);
  refused(await applyBoundInProcess(repo, h), /^REFUSED: \.pact\/backups, on the backup's path, is a link, another reparse point or not what the backup expects; .* Nothing was changed\.$/m);
  rmSync(backupsDir(h));
  const r = await applyBoundInProcess(repo, h);
  passed(r);
  const lines = r.stdout.split('\n');
  const name = backups(h)[0];
  const at = s => lines.indexOf(s);
  assert.ok(at('BACKUP STARTED') >= 0 && at('BACKUP STARTED') < at(`backed up 1 file(s) to .pact/backups/${name}`) && at(`backed up 1 file(s) to .pact/backups/${name}`) < at('Applying.'), r.out);
  // With nothing to merge, settings.json is not copied, and the line says so by leaving the note off.
  assert.match((await installInProcess(repo, h)).stdout, /^Backup: 1 file\(s\) to copy into \.pact\/backups\/ before the first write$/m);
  const broken = makeRepo(t, root => edit(root, 'gates/install-run.mts', "  writing = true;\n  say('Applying.');\n  for", "  writing = true;\n  say('Applying.');\n  throw new Error('planted');\n  for"));
  const h2 = ownHome(t);
  const after = await applyBoundInProcess(broken, h2);
  refused(after, new RegExp(`^REFUSED: the install failed while it ran\\. The home folder may hold part of this install\\. The files it replaced are in \\.pact/backups/${backups(h2)[0]}; see Undo an apply in docs/install\\.md\\.$`, 'm'));
  // PACT-209: a run that began writing names only the owner's step, never the rule's own.
  assert.match(after.stdout, /^REFUSED: the install failed while it ran\..*\r?\nNEXT: stop and tell the owner: the home folder may hold part of this install\./m, after.out);
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('#272 C7: a refused apply prunes nothing, and the next verified apply prunes past the ten newest', async t => {
  const h = ownHome(t);
  const old = Array.from({ length: 12 }, (_, i) => `2025${String(i + 101).padStart(4, '0')}T000000000Z-bbbbbbb`);
  for (const name of old) {
    mkdirSync(join(backupsDir(h), name), { recursive: true });
    writeFileSync(join(backupsDir(h), name, 'manifest.json'), `${JSON.stringify({ format: 'pact-backup-2', commit: 'b'.repeat(40), created: '', entries: [{ path: '.pact/install.json', was: 'file', sha256: 'f'.repeat(64), bytes: 1 }] })}\n`);
  }
  const broken = makeRepo(t, root => edit(root, 'gates/install-run.mts', "  writing = true;\n  say('Applying.');\n  for", "  writing = true;\n  say('Applying.');\n  throw new Error('planted');\n  for"));
  refused(await applyBoundInProcess(broken, h));
  assert.equal(backups(h).length, 13, 'the refused apply took its backup and pruned nothing');
  const r = await applyBoundInProcess(sharedRepo(), h);
  passed(r);
  // Both new backups were taken with no record before them (q8); the ten newest are those two and eight of the old.
  assert.deepEqual(backups(h).filter(n => old.includes(n)), old.slice(4));
  assert.match(r.stdout, new RegExp(`^pruned 4 old backup\\(s\\)\\n${old.slice(0, 4).map(n => `  ${n}`).join('\\n')}$`, 'm'));
});

// The four ways a run can end between BACKUP STARTED and CHECKS DONE (S9),
// each planted in the backup's started hook and committed, so the apply
// reaches it.
// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('#272 C17: a run that ends after BACKUP STARTED, other than by the backup\'s own refusal, names the staging folder', async t => {
  const at = (plant, more?) =>
    makeRepo(t, root => {
      edit(root, 'gates/install-run.mts', '// @@TEST-BACKUP-STARTED-HOOK@@', plant);
      if (more) more(root);
    });
  const ended = (r, says) => {
    refused(r, says);
    assert.match(r.stdout, STAGING_LEFT, r.out);
    assert.doesNotMatch(r.stdout, /Nothing was changed\./, r.out);
  };
  ended(applyBound(at("throw new Error('planted');"), ownHome(t)), /^REFUSED: the install failed while it ran\. /m);
  ended(applyBound(at('process.exit(3);'), ownHome(t)), /^REFUSED: the install runner did not end with a pass\. /m);
  // The planted limit is armed at BACKUP STARTED, so it times the planted hang alone and never
  // the dry run before it, whose npm ci takes what time it takes (PACT-290, decision 164).
  const armAtBackup = root => {
    edit(root, 'gates/install.mjs', 'const LIMIT_MS = 300000;', 'const LIMIT_MS = 1000;');
    edit(root, 'gates/install.mjs', '  const timer = setTimeout(() => {\n    timedOut = true;\n    killTree();\n  }, LIMIT_MS);', '  let timer;');
    edit(root, 'gates/install.mjs', "    backupStarted = line === 'BACKUP STARTED' || (backupStarted && line !== 'CHECKS DONE');", "    backupStarted = line === 'BACKUP STARTED' || (backupStarted && line !== 'CHECKS DONE');\n    if (line === 'BACKUP STARTED') timer = setTimeout(() => ((timedOut = true), killTree()), LIMIT_MS);");
  };
  ended(applyBound(at('for (;;) {}', armAtBackup), ownHome(t)), /^REFUSED: the install's checks did not finish within 1 s\. /m);
  if (WIN) return t.diagnostic('the signal case runs on Linux only: a console signal cannot be sent to one process on Windows');
  const repo = at('for (;;) {}');
  const signalHome = ownHome(t);
  const hash = renderedHash(await installInProcess(repo, signalHome));
  const p = spawnNodeInstallAsync([join(repo, 'gates', 'install.mjs'), '--home', signalHome, '--apply', '--commit', git(repo, 'rev-parse', 'HEAD').trim(), '--rendered-hash', hash], { cwd: repo, env: nodeEnv() });
  let out = '';
  p.stdout.on('data', d => (out += d));
  await until(() => out.includes('BACKUP STARTED'), 'the install prints BACKUP STARTED');
  const code = await new Promise(r => {
    p.on('close', r);
    p.kill('SIGTERM');
  });
  ended({ code, stdout: out, out }, /^REFUSED: the install was stopped by a signal\. /m);
});
