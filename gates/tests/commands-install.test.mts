// Pact commands through the install script (#203, T1), end to end against a
// throwaway repo and a throwaway --home folder. Each repo plants its own
// pact/commands/finis.md over the shipped one (#203, T2), so a case doesn't
// depend on the shipped text. One case per new refusal, each
// checking that a refused install changed nothing. Never touches ~/.claude.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyBound, applyBoundInProcess, home, installInProcess, listTree, makeRepo, passed, refused, total, WIN, wrapCheck } from './install-harness.mts';
import { plantNoDefault } from './gate-files.mts';

const FINIS = ['---', 'description: Wrap this session up.', 'disable-model-invocation: true', '---', '', 'Wrap the session up, step by step.', ''].join('\n');

/** A repo holding the finis command, with `more` run after it is planted. */
function repoWithFinis(t, more?) {
  return makeRepo(t, root => {
    mkdirSync(join(root, 'pact', 'commands'), { recursive: true });
    writeFileSync(join(root, 'pact', 'commands', 'finis.md'), FINIS);
    if (more) more(root);
  });
}

/** A home folder whose configuration sets `commands` and optional `commandsOff`. */
function homeWith(t, commands?, commandsOff?) {
  const h = home(t);
  mkdirSync(join(h, '.pact'), { recursive: true });
  const doc = { schema: 1, ...(commands !== undefined ? { commands } : {}), ...(commandsOff !== undefined ? { commandsOff } : {}) };
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify(doc)}\n`);
  return h;
}

function dryRunHash(r) {
  const m = /^ {2}rendered rules of claude and the work file, one hash over them all: sha256 ([0-9a-f]{64})\r?$/m.exec(r.stdout);
  assert.ok(m, r.out);
  return m[1];
}

/** An --apply that refused, leaving the home folder exactly as it was. */
async function refusedUnchanged(repo, h, says) {
  const before = listTree(h);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)] });
  refused(r, says);
  assert.deepEqual(listTree(h), before, 'a refused install changes nothing');
  return r;
}

// ------------------------------------------------------------ the first-install line

// #PACT-162 C5, PACT-375 C1: a saved setup-offer is ignored, so it neither stops the install nor hides the line.
test('the first apply ends with the setup line before its result, a retired setup-offer false included; the next does not, and neither does a first one with the command off', async t => {
  const repo = repoWithFinis(t);
  const line = 'New here? Run /pact:inscribe in a project to set it up (pact-inscribe in Codex and Antigravity).';
  const lines = r => r.stdout.trimEnd().split(/\r?\n/);
  const h = home(t);
  const first = await applyBoundInProcess(repo, h, { fresh: true });
  passed(first);
  assert.deepEqual(lines(first).slice(-2), [line, 'RESULT: pass']);
  assert.equal(lines(first).filter(l => l === line).length, 1);
  const next = await applyBoundInProcess(repo, h, { fresh: true });
  passed(next);
  assert.ok(!lines(next).includes(line), next.out);
  const off = homeWith(t);
  writeFileSync(join(off, '.pact', 'config.json'), '{"schema": 1, "settings": {"setup-offer": false}}\n');
  const retired = await applyBoundInProcess(repo, off, { fresh: true });
  passed(retired);
  assert.deepEqual(lines(retired).slice(-2), [line, 'RESULT: pass']);
  const quiet = await applyBoundInProcess(repo, homeWith(t, undefined, ['inscribe']), { fresh: true });
  passed(quiet);
  assert.ok(!lines(quiet).includes(line), 'the command is off');
});

// ------------------------------------------------------------ the happy path (C2, C3)

// #PACT-141 C2, C3
test('C2/C3: default commands install under commands/pact/, make-it-so is opt-in, commandsOff deletes a default, and legacy config gets an upgrade NOTE', async t => {
  const repo = repoWithFinis(t);
  const defaults = ['augur', 'banish', 'chronicle', 'decipher', 'finis', 'help', 'inscribe', 'scriptorium', 'scry', 'trace', 'winnow'];

  // Fresh install with no commands key: installs all 10 defaults, omits make-it-so, and emits no upgrade NOTE.
  const hDefault = home(t);
  const dryDefault = await installInProcess(repo, hDefault);
  passed(dryDefault);
  assert.doesNotMatch(dryDefault.stdout, /NOTE: default pact commands now install automatically/, dryDefault.out);
  passed(applyBound(repo, hDefault, { fresh: true }));
  assert.deepEqual(readdirSync(join(hDefault, '.claude', 'commands', 'pact')).sort(), defaults.map(n => `${n}.md`), 'all 10 default commands, no make-it-so');

  // Empty commands array with no commandsOff emits the upgrade NOTE.
  const hEmpty = homeWith(t, []);
  const dryEmpty = await installInProcess(repo, hEmpty);
  passed(dryEmpty);
  assert.match(dryEmpty.stdout, /^ {2}NOTE: default pact commands now install automatically \([^)]*\); add any you do not want to "commandsOff" in \.pact\/config\.json\.\r?$/m, dryEmpty.out);

  // Opt in make-it-so beside defaults: WARN line + file under .claude/commands/pact/make-it-so.md.
  const h = homeWith(t, ['make-it-so']);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}\/pact:make-it-so: on \(opt-in\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}\/pact:finis: on \(default\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}\/pact:scriptorium: on, always: part of the pact, with the builder kit under \.pact\/builder\/\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}NOTE: default pact commands now install automatically \([^)]*\); add any you do not want to "commandsOff" in \.pact\/config\.json\.\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration turns on the pact command \/pact:make-it-so; it installs as commands\/pact\/make-it-so\.md in each harness's commands folder, or as skill pact-make-it-so in ~\/\.pact\/skills\.\r?$/m, dry.out);
  assert.match(dry.stdout, /^Add: \d+\r?\n(?: {2}.*\r?\n)* {2}\.claude\/commands\/pact\/finis\.md\r?$/m, dry.out);
  passed(await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] }));
  assert.equal(readFileSync(join(h, '.claude', 'commands', 'pact', 'finis.md'), 'utf8'), FINIS);
  assert.ok(existsSync(join(h, '.claude', 'commands', 'pact', 'make-it-so.md')), 'opt-in make-it-so installed');
  const record = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  assert.ok(record.files.some(f => f.path === '.claude/commands/pact/finis.md'), 'the record lists the command');

  // Turning off finis via commandsOff and dropping make-it-so deletes both files.
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, commands: [], commandsOff: ['finis'] })}\n`);
  const dry2 = await installInProcess(repo, h);
  passed(dry2);
  assert.match(dry2.stdout, /^Delete: 2\r?\n(?: {2}\.claude\/commands\/pact\/(?:finis|make-it-so)\.md\r?\n){2}/m, dry2.out);
  assert.equal(total(dry2, 'Delete'), 2, dry2.out);
  assert.match(dry2.stdout, /^ {2}\/pact:finis: off \(disabled in commandsOff\)\r?$/m, dry2.out);
  assert.doesNotMatch(dry2.stdout, /NOTE: default pact commands now install automatically/, dry2.out);
  passed(await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry2)] }));
  assert.ok(!existsSync(join(h, '.claude', 'commands', 'pact', 'finis.md')), 'the disabled default command is deleted');
  assert.ok(!existsSync(join(h, '.claude', 'commands', 'pact', 'make-it-so.md')), 'the dropped opt-in command is deleted');
});

// #PACT-141 C3, C4
test('C3/C4: legacy config ["scry", "finis"] upgrades flat recorded commands/skills to pact: namespace and deletes old flat paths', async t => {
  const repo = repoWithFinis(t);
  const h = homeWith(t, ['scry', 'finis']);
  mkdirSync(join(h, '.gemini', 'config'), { recursive: true });
  // Seed a prior install record holding legacy flat .claude/commands/*.md and .pact/skills/*/.
  mkdirSync(join(h, '.claude', 'commands'), { recursive: true });
  const seedFiles = [
    ['.claude/commands/scriptorium.md', 'old flat scriptorium\n', 'claude'],
    ['.claude/commands/scry.md', 'old flat scry\n', 'claude'],
    ['.claude/commands/finis.md', 'old flat finis\n', 'claude'],
    ['.claude/commands/make-it-so.md', 'old flat make-it-so\n', 'claude'],
    ['.pact/skills/scry/SKILL.md', 'old flat skill\n', 'pact'],
  ];
  const sha = s => createHash('sha256').update(s).digest('hex');
  for (const [rel, text] of seedFiles) {
    const p = join(h, ...rel.split('/'));
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, text);
  }
  const seedRecord = {
    commit: '0'.repeat(40),
    files: seedFiles.map(([path, text, harness]) => ({ harness, path, sha256: sha(text) })),
    harnesses: [
      { id: 'claude', rules: '.claude/CLAUDE.md', agents: '.claude/agents', commands: '.claude/commands' },
      { id: 'antigravity', rules: '.gemini/AGENTS.md', agents: '.gemini/config/agents', skills: '.gemini/config/skills' },
    ],
  };
  writeFileSync(join(h, '.pact', 'install.json'), `${JSON.stringify(seedRecord, null, 2)}\n`);

  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}NOTE: default pact commands now install automatically \([^)]*\); add any you do not want to "commandsOff" in \.pact\/config\.json\.\r?$/m, dry.out);
  passed(await applyBoundInProcess(repo, h, { fresh: true }));

  for (const [rel] of seedFiles) {
    assert.ok(!existsSync(join(h, ...rel.split('/'))), `old flat file deleted: ${rel}`);
  }
  assert.ok(existsSync(join(h, '.claude', 'commands', 'pact', 'help.md')), 'new /pact:help installed');
  assert.ok(existsSync(join(h, '.claude', 'commands', 'pact', 'finis.md')), 'new /pact:finis installed');
  assert.ok(existsSync(join(h, '.pact', 'skills', 'pact-scry', 'SKILL.md')), 'new pact-scry skill installed');
  assert.ok(existsSync(join(h, '.gemini', 'config', 'skills', 'pact-scry', 'SKILL.md')), 'Antigravity copy installed');
  const backups = readdirSync(join(h, '.pact', 'backups')).filter(b => existsSync(join(h, '.pact', 'backups', b, 'manifest.json')));
  assert.ok(backups.length >= 1, 'backup created for deleted flat files');
  const backupDir = join(h, '.pact', 'backups', backups.sort().at(-1));
  const manifest = JSON.parse(readFileSync(join(backupDir, 'manifest.json'), 'utf8'));
  for (const [rel, text] of seedFiles) {
    assert.ok(manifest.entries.some(e => e.path === rel && e.was === 'file'), `backup manifest lists ${rel}`);
    assert.equal(readFileSync(join(backupDir, ...rel.split('/')), 'utf8'), text, `backed-up bytes match ${rel}`);
  }
});

// ------------------------------------------------------------ refusals against the live home folder (S8)

// #PACT-141 C4
test('bad case: a live file at a command path the record does not list refuses, and is left alone', async t => {
  const repo = repoWithFinis(t);
  const h = homeWith(t, ['finis']);
  mkdirSync(join(h, '.claude', 'commands', 'pact'), { recursive: true });
  writeFileSync(join(h, '.claude', 'commands', 'pact', 'finis.md'), 'my own finis\n');
  const dry = await installInProcess(repo, h);
  refused(dry, /^REFUSED: \.claude\/commands\/pact\/finis\.md already exists, and the install record does not list it, so the pact did not put it there\. Move it, or add finis to commandsOff in \.pact\/config\.json \(and remove it from commands if listed\)\./m);
  await refusedUnchanged(repo, h, /^REFUSED: \.claude\/commands\/pact\/finis\.md already exists/m);
  assert.equal(readFileSync(join(h, '.claude', 'commands', 'pact', 'finis.md'), 'utf8'), 'my own finis\n');
});

// #PACT-141 C4
test('bad case: a same-named skill folder refuses, in the dry run and on --apply, naming it home-relative', async t => {
  const repo = repoWithFinis(t);
  const h = homeWith(t, ['finis']);
  mkdirSync(join(h, '.claude', 'skills', 'pact-finis'), { recursive: true });
  writeFileSync(join(h, '.claude', 'skills', 'pact-finis', 'SKILL.md'), 'mine\n');
  const dry = await installInProcess(repo, h);
  refused(dry, /^REFUSED: \.claude\/skills\/pact-finis exists in your home folder, and Claude Code would run that skill in place of the pact command \/pact:finis\. Rename or move it, or add finis to commandsOff in \.pact\/config\.json \(and remove it from commands if listed\)\./m);
  assert.ok(!dry.stdout.split('\n').find(l => l.startsWith('REFUSED: ')).includes(h), 'the refusal names no full path');
  await refusedUnchanged(repo, h, /^REFUSED: \.claude\/skills\/pact-finis exists/m);
});

// #PACT-141 C4
test('bad case: a same-named skill that is a plain file refuses', async t => {
  const repo = repoWithFinis(t);
  const h = homeWith(t, ['finis']);
  mkdirSync(join(h, '.claude', 'skills'));
  writeFileSync(join(h, '.claude', 'skills', 'pact-finis'), 'mine\n');
  await refusedUnchanged(repo, h, /^REFUSED: \.claude\/skills\/pact-finis exists in your home folder/m);
});

// #PACT-141 C4
test('bad case: a same-named skill that is a dangling link refuses, read without following it', async t => {
  const repo = repoWithFinis(t);
  const h = homeWith(t, ['finis']);
  mkdirSync(join(h, '.claude', 'skills'));
  // A junction on Windows needs no privilege; elsewhere a directory symlink, both to a folder that does not exist.
  try {
    symlinkSync(join(h, 'gone'), join(h, '.claude', 'skills', 'pact-finis'), WIN ? 'junction' : 'dir');
  } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') return t.skip('this account may not make a link here');
    throw e;
  }
  await refusedUnchanged(repo, h, /^REFUSED: \.claude\/skills\/pact-finis exists in your home folder/m);
});

// ------------------------------------------------------------ refusals of the list (S7, S8)

test('bad case: a commands value that is not a list of pact commands refuses at the renderer', async t => {
  const repo = repoWithFinis(t);
  const h = homeWith(t, ['ship-it']);
  const r = await refusedUnchanged(repo, h, /^REFUSED: the renderer failed\./m);
  assert.match(r.stdout, /^render\| FAIL config-commands: \.pact\/config\.json: commands names a command this pact does not have/m, r.out);
});

// #PACT-141 C2, C3
test('bad case: a listed command that is not in this pact refuses at seam A', async t => {
  const repo = makeRepo(t, root => rmSync(join(root, 'pact', 'commands', 'make-it-so.md'), { force: true }));
  const h = homeWith(t, ['make-it-so']);
  const r = await refusedUnchanged(repo, h, /^REFUSED: the check failed\./m);
  assert.match(r.stdout, /^seam-a\| FAIL commands-not-in-pact: --commands names make-it-so, but the stage holds no pact\/commands\/make-it-so\.md: it is not in this pact\r?$/m, r.out);
});

// ------------------------------------------------------------ the seam between the renderer, seam A and the install (S8)

const RUNNER_ARGS = "[stage, '--commands', on.length ? on.join(',') : 'none', '--tools', toolsOn.length ? toolsOn.join(',') : 'none', '--compact', window > 0 ? 'on' : 'off', '--usage', usage ? 'on' : 'off', '--harness', filesPart.harnessArg(taken, { guard: wired.length > 0, claudeGuard: claudeGuardOn })]";
/** Replace the runner's seam A arguments with `to`, in the repo's committed runner. */
const plantRunnerArgs = to => root => {
  const p = join(root, 'gates', 'install-run.mts');
  const s = readFileSync(p, 'utf8');
  const planted = s.replace(RUNNER_ARGS, to);
  assert.notEqual(planted, s, 'the plant landed in the runner');
  writeFileSync(p, planted);
};

test('bad case: seam A given no --commands refuses', async t => {
  const repo = repoWithFinis(t, plantRunnerArgs('[stage]'));
  const r = await refusedUnchanged(repo, homeWith(t, ['finis']), /^REFUSED: the check failed\./m);
  assert.match(r.stdout, /^seam-a\| FAIL commands-arg: no --commands/m, r.out);
});

test('bad case: seam A given --commands twice refuses', async t => {
  const repo = repoWithFinis(t, plantRunnerArgs("[stage, '--commands', 'finis', '--commands', 'finis']"));
  const r = await refusedUnchanged(repo, homeWith(t, ['finis']), /^REFUSED: the check failed\./m);
  assert.match(r.stdout, /^seam-a\| FAIL commands-arg: --commands is given more than once/m, r.out);
});

test('bad case: a render with no COMMANDS line refuses', async t => {
  const repo = repoWithFinis(t, root => wrapCheck(root, 'render-core', { after: "r.lines = r.lines.filter(l => !l.startsWith('COMMANDS '));" }));
  await refusedUnchanged(repo, homeWith(t, ['finis']), /^REFUSED: the renderer did not report which pact commands are on\./m);
});

// #PACT-141 C3, render-commands-off-missing
test('bad case: a render with no COMMANDS_OFF line refuses', async t => {
  const repo = repoWithFinis(t, root => wrapCheck(root, 'render-core', { after: "r.lines = r.lines.filter(l => !l.startsWith('COMMANDS_OFF '));" }));
  await refusedUnchanged(repo, homeWith(t, ['finis']), /^REFUSED: the renderer did not report which default pact commands are off\./m);
});

test('bad case: a render with two COMMANDS lines refuses', async t => {
  const repo = repoWithFinis(t, root => wrapCheck(root, 'render-core', { after: "r.lines.splice(r.lines.length - 1, 0, 'COMMANDS finis');" }));
  await refusedUnchanged(repo, homeWith(t, ['finis']), /^REFUSED: the renderer reported two commands lines\./m);
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('bad case: a render that names a command with CONFIG none refuses', async t => {
  // The renderer is also planted to skip the pact's default, so it reports CONFIG none (#183 T4a).
  const repo = repoWithFinis(t, root => {
    wrapCheck(root, 'render-core', { after: "r.lines = r.lines.map(l => (l === 'COMMANDS none' ? 'COMMANDS finis' : l));" });
    plantNoDefault(join(root, 'gates'));
  });
  await refusedUnchanged(repo, home(t), /^REFUSED: the renderer reported a pact command with no configuration\./m);
});

test('bad case: seam A reading another list than the install refuses as a copy-set mismatch', async t => {
  const repo = repoWithFinis(t, root => wrapCheck(root, 'seam-a-core', { before: "if (argv[1] === '--commands') argv[2] = 'none';" }));
  await refusedUnchanged(repo, homeWith(t, ['finis']), /^REFUSED: the check's copy set does not match the install's own reading of commit [0-9a-f]{40}\./m);
});

test('bad case: an extra copy-set pair refuses', async t => {
  const extra = "const h = process.getBuiltinModule('node:crypto').createHash('sha256').update(fs.readFileSync(argv[0] + '/pact/commands/finis.md')).digest('hex'); r.lines.splice(r.lines.findIndex(l => l.startsWith('SETTINGS ')), 0, 'INSTALL ' + h + ' pact/commands/finis.md @claude/commands/extra.md');";
  const repo = repoWithFinis(t, root => wrapCheck(root, 'seam-a-core', { after: extra }));
  await refusedUnchanged(repo, homeWith(t, ['finis']), /^REFUSED: the check's copy set does not match the install's own reading/m);
});

test('bad case: a gate file listed for install outside the builder kit refuses', async t => {
  const plant = "r.lines.splice(r.lines.findIndex(l => l.startsWith('SETTINGS ')), 0, 'INSTALL ' + 'a'.repeat(64) + ' gates/seam-a-core.mjs .pact/builder/gates/seam-a-core.mjs');";
  const repo = repoWithFinis(t, root => wrapCheck(root, 'seam-a-core', { after: plant }));
  await refusedUnchanged(repo, homeWith(t, ['finis']), /^REFUSED: the check listed a gate file for install outside the builder kit: gates\/seam-a-core\.mjs\./m);
});
