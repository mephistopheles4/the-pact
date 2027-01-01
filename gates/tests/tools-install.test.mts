// Pact tools through the install script (#280, T1), end to end against a
// throwaway repo and a throwaway --home folder: the poster on, off, over a
// file the pact didn't write, changed since the install, and named by a
// configuration whose commit lacks it. Each refusal checks that nothing
// changed. Never touches ~/.claude.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { CLEANER_ASK, CLEANER_DENY, SWITCH_DENY, TERMINAL_ASK } from '../install-core.mts';
import { guardRules, guardTableText } from '../install-guard.mts';
import { plainFile } from '../plain-copy.mts';
import { applyBound, applyBoundInProcess, home, install, installInProcess, listTree, makeRepo, passed, refused, sharedRepo, total } from './install-harness.mts';
import { START } from '../../pact/hooks/athanor.mts';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';

const LIVE = ['.pact', 'tools', 'poster.mjs'];

const entriesOf = h => JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8')).entries;
/** The values the record's settings entries hold under `key`, in order. */
const recorded = (h, key) => entriesOf(h).filter(e => e.key === key).map(e => e.value);
/** Add `rules` to the live deny list, leaving the rest of settings.json as it is. */
function addDeny(h, ...rules) {
  const p = join(h, '.claude', 'settings.json');
  const live = JSON.parse(readFileSync(p, 'utf8'));
  live.permissions.deny.push(...rules);
  writeFileSync(p, `${JSON.stringify(live)}\n`);
}
/** A settings entry as the install records one, for planting in a record. */
const planted = (key, value) => ({ harness: 'claude', path: '.claude/settings.json', key, value, sha256: createHash('sha256').update(JSON.stringify(value)).digest('hex') });

/** A home folder whose configuration sets `tools`. */
function homeWith(t, tools) {
  const h = home(t);
  mkdirSync(join(h, '.pact'), { recursive: true });
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools })}\n`);
  return h;
}

function dryRunHash(r) {
  const m = /^ {2}rendered rules of (?:[a-z]+, )*[a-z]+ and the work file, one hash over them all: sha256 ([0-9a-f]{64})\r?$/m.exec(r.stdout);
  assert.ok(m, r.out);
  return m[1];
}

// Outside any Claude Code session, cloud included, so agent identity is set up for Claude Code wherever the tests run;
// the identity step itself is the harness's stand-in.
const NO_SESSION = { CLAUDE_CODE_REMOTE: undefined, CLAUDECODE: undefined };

/** A dry run, then --apply with its hash, outside any Claude Code session; in this process, or with real: true through the bootstrap. */
async function installed(repo, h, { real = false } = {}) {
  const run = real ? install : installInProcess;
  const dry = await run(repo, h, { env: NO_SESSION });
  passed(dry);
  passed(await run(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)], env: NO_SESSION }));
  return dry;
}

/** An --apply that refused, leaving the home folder exactly as it was. */
async function refusedUnchanged(repo, h, says) {
  const before = listTree(h);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)], env: NO_SESSION });
  refused(r, says);
  assert.deepEqual(listTree(h), before, 'a refused install changes nothing');
  return r;
}

// #280 C2, C4
test('the poster on: the dry run warns, it installs at .pact/tools/poster.mjs as the plain copy holds it, and the installed copy refuses with no arguments and starts no gh', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['poster']);
  // The file's one install through the real bootstrap.
  const dry = await installed(repo, h, { real: true });
  assert.match(dry.stdout, /^Tools:\r?\n {2}poster: on\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration turns on the pact tool poster; it installs to \.pact\/tools\/poster\.mjs and posts and edits on GitHub as your gh account\. Permission rules on gh commands don't see its calls, and its scan is a backstop, not a guarantee\.\r?$/m, dry.out);
  assert.match(dry.stdout, /^Add: \d+\r?\n(?: {2}.*\r?\n)* {2}\.pact\/tools\/poster\.mjs\r?$/m, dry.out);
  assert.deepEqual(readFileSync(join(h, ...LIVE)), plainFile('pact/tools/poster.mts', readFileSync(join(repo, 'pact', 'tools', 'poster.mts'))).bytes);
  const record = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  assert.ok(record.files.some(f => f.path === '.pact/tools/poster.mjs'), 'the record lists the tool');
  assert.match(readFileSync(join(h, '.claude', 'CLAUDE.md'), 'utf8'), /^- \*\*Post through the poster,\*\*/m, 'the rules file carries its rule');
  // Run from its install path, from an empty folder, with no gh on the path: it refuses before any gh call.
  const empty = tempDir(t, 'pact-poster-run-');
  const r = spawnSync(process.execPath, [join(h, ...LIVE)], { cwd: empty, encoding: 'utf8', env: { PATH: empty, SystemRoot: process.env.SystemRoot ?? '' } });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  const lines = r.stdout.trim().split(/\r?\n/);
  assert.deepEqual([lines[0], lines.at(-1)], ['REFUSED usage/surface argument 1', 'RESULT: refused 1']);
  assert.match(lines[1], /^NEXT: give a surface first: /, 'the refusal names its next step');
  assert.equal(lines.length, 3);
  assert.equal(r.stderr, '');
});

// #280 C2: off is the default, and turning it off deletes the copy the record lists.
test('the poster off: by default it never installs, and turning it off deletes the live copy', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['poster']);
  await installed(repo, h);
  assert.ok(existsSync(join(h, ...LIVE)));
  assert.ok(existsSync(join(h, '.pact', 'tools', 'args.mjs')), 'the poster brings the argument reader');
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: [] })}\n`);
  const dry = await installed(repo, h);
  assert.match(dry.stdout, /^Delete: 2\r?\n {2}\.pact\/tools\/args\.mjs\r?\n {2}\.pact\/tools\/poster\.mjs\r?$/m, dry.out);
  assert.equal(total(dry, 'Delete'), 2, dry.out);
  assert.match(dry.stdout, /^ {2}poster: off\r?$/m, dry.out);
  assert.doesNotMatch(dry.stdout, /WARN: the user configuration turns on the pact tool/, dry.out);
  assert.ok(!existsSync(join(h, ...LIVE)), 'the tool turned off is deleted');
  // #272 C1: the apply that deleted it kept a copy in its backup, and nothing else holds one.
  const posters = listTree(h).map(f => f.split(/[\\/]/).join('/')).filter(f => /poster/.test(f));
  assert.equal(posters.length, 1, posters.join('\n'));
  assert.match(posters[0], /^\.pact\/backups\/\d{8}T\d{9}Z-[0-9a-f]{7}(-\d{2})?\/\.pact\/tools\/poster\.mjs$/);
});

// unlisted-live, #280 C2
test('bad case: a live file at the tool path the record does not list refuses, and is left alone', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['poster']);
  mkdirSync(join(h, '.pact', 'tools'));
  writeFileSync(join(h, ...LIVE), 'my own poster\n');
  refused(await installInProcess(repo, h), /^REFUSED: \.pact\/tools\/poster\.mjs already exists, and the install record does not list it, so the pact did not put it there\. Move it, or take its name out of the tools list\./m);
  await refusedUnchanged(repo, h, /^REFUSED: \.pact\/tools\/poster\.mjs already exists/m);
  assert.equal(readFileSync(join(h, ...LIVE), 'utf8'), 'my own poster\n');
});

// apply-drift, #280 C2: a rewritten poster stops the next install, and is never the person's.
test('bad case: a changed live poster is drift, and --apply refuses', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['poster']);
  await installed(repo, h);
  writeFileSync(join(h, ...LIVE), 'rewritten\n');
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^Drift: 1\r?\n {2}\.pact\/tools\/poster\.mjs \(changed since the install\)\r?$/m, dry.out);
  assert.equal(total(dry, 'Drift'), 1, dry.out);
  assert.equal(total(dry, 'Yours, left as is'), 0, dry.out);
  const before = listTree(h);
  refused(await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] }), /^REFUSED: installed files or settings entries changed since the last install\./m);
  assert.deepEqual(listTree(h), before, 'a refused install changes nothing');
  assert.equal(readFileSync(join(h, ...LIVE), 'utf8'), 'rewritten\n');
});

// tools-not-in-pact, #280 C2: a configuration that turns on a tool the commit doesn't carry.
test('bad case: the poster turned on in a commit that lacks it refuses at seam A', async t => {
  const repo = makeRepo(t, root => rmSync(join(root, 'pact', 'tools'), { recursive: true, force: true }));
  const h = homeWith(t, ['poster']);
  const r = await refusedUnchanged(repo, h, /^REFUSED: the check failed\./m);
  assert.match(r.stdout, /^seam-a\| FAIL tools-not-in-pact: --tools names poster, but the stage holds no pact\/tools\/poster\.mjs: it is not in this pact\r?$/m, r.out);
});

/**
 * Every file in a home folder but the install record and the backups (each
 * names the time it was made), as { 'rel/path': sha256 of its bytes }. The
 * home folder's own path is blanked in .claude/settings.json, which names it.
 */
function filesOf(h) {
  const out = {};
  for (const rel of listTree(h)) {
    const p = join(h, rel);
    const name = rel.split(/[\\/]/).join('/');
    if (!statSync(p).isFile() || name === '.pact/install.json' || name.startsWith('.pact/backups/')) continue;
    let bytes = readFileSync(p);
    if (name === '.claude/settings.json') bytes = Buffer.from(bytes.toString('utf8').split(h).join('<home>').split(h.replaceAll('\\', '/')).join('<home>').split(h.replaceAll('\\', '\\\\')).join('<home>'));
    out[name] = createHash('sha256').update(bytes).digest('hex');
  }
  return out;
}
/** The paths where two such maps differ. */
const differ = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]).sort();

// PACT-61 C2: with clef on, the apply adds .pact/tools/clef.mjs and nothing else; the dry run warns; the clef folder is left alone.
test('clef on: the dry run warns, the apply adds .pact/tools/clef.mjs and no other file, and an install and a turn-off leave the clef folder untouched', async t => {
  const repo = sharedRepo();
  const [off, on] = [homeWith(t, []), homeWith(t, ['clef'])];
  await installed(repo, off);
  const folder = join(on, '.claude', 'pact-clef');
  mkdirSync(join(folder, 'runtime', 'b12211'), { recursive: true });
  writeFileSync(join(folder, 'runtime', 'b12211', 'llama-server.exe'), 'a downloaded file');
  writeFileSync(join(folder, 'setup.json'), '{"tag":"b12211"}\n');
  const before = filesOf(folder);
  const dry = await installed(repo, on);
  assert.match(dry.stdout, /^ {2}clef: on\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration turns on the pact tool clef; it installs to \.pact\/tools\/clef\.mjs and, when you run its setup, downloads a llama\.cpp server build \(about 12–38 MB\) and a Clef model \(about 6\.7 GB, or about 19\.5 GB for the full variant\) from GitHub and Hugging Face, then runs them on this machine, listening on 127\.0\.0\.1 only\.\r?$/m, dry.out);
  const added = Object.keys(filesOf(on)).filter(f => !f.startsWith('.claude/pact-clef/') && !(f in filesOf(off)));
  assert.deepEqual(added, ['.pact/tools/clef.mjs']);
  assert.deepEqual(readFileSync(join(on, '.pact', 'tools', 'clef.mjs')), plainFile('pact/tools/clef.mts', readFileSync(join(repo, 'pact', 'tools', 'clef.mts'))).bytes);
  assert.deepEqual(differ(filesOf(folder), before), [], 'an install leaves the clef folder as it was');
  writeFileSync(join(on, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: [] })}\n`);
  await installed(repo, on);
  assert.ok(!existsSync(join(on, '.pact', 'tools', 'clef.mjs')), 'taking clef off removes the script');
  assert.deepEqual(differ(filesOf(folder), before), [], 'a turn-off leaves the clef folder as it was');
});

// #438 C13: the cleaner's deny rules come and go with it, and only those it added.
test('the cleaner on adds its deny rules beside the owner\'s and records them; off removes only rules both recorded and fixed', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['cleaner']);
  const OWN = ['Bash(git branch -d *)', 'Bash(rm -rf ./mine *)'];
  const FOREIGN = 'Bash(foreign *)';
  writeFileSync(join(h, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { deny: OWN } })}\n`);
  const deny = () => JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).permissions.deny;
  const record = () => JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  const added = CLEANER_DENY.filter(r => r !== OWN[0]);
  const denies = () => recorded(h, 'permissions.deny');

  const on = await installed(repo, h);
  for (const r of added) assert.ok(on.stdout.includes(`  + permissions.deny: ${r}`), r);
  assert.ok(!on.stdout.includes('rm -rf ./mine'), 'the dry run shows no live entry');
  assert.deepEqual(deny(), [...new Set([...OWN, ...CLEANER_DENY])].sort());
  assert.deepEqual(denies(), added, 'an identical rule the owner wrote before is not recorded');
  await installed(repo, h);
  assert.deepEqual(denies(), added, 'a second install keeps the record');

  // A rule outside the fixed sixteen that the record lists stays.
  const r = record();
  r.entries.push(planted('permissions.deny', FOREIGN));
  writeFileSync(join(h, '.pact', 'install.json'), `${JSON.stringify(r, null, 2)}\n`);
  addDeny(h, FOREIGN);
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: [] })}\n`);
  const off = await installed(repo, h);
  for (const x of added) assert.ok(off.stdout.includes(`  - permissions.deny: ${x}`), x);
  assert.deepEqual(deny(), [OWN[0], FOREIGN, OWN[1]].sort());
  assert.deepEqual(denies(), []);

  // A malformed record refuses; an install that never turned the cleaner on removes nothing.
  const good = record();
  for (const bad of ['Bash(x)', ['Bash(x)', 5]]) {
    writeFileSync(join(h, '.pact', 'install.json'), `${JSON.stringify({ ...good, entries: bad }, null, 2)}\n`);
    refused(await installInProcess(repo, h), /^REFUSED: the install record's entries are not a list of settings entries/m);
  }
  const fresh = homeWith(t, []);
  writeFileSync(join(fresh, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { deny: [...CLEANER_DENY] } })}\n`);
  await installed(repo, fresh);
  assert.deepEqual(JSON.parse(readFileSync(join(fresh, '.claude', 'settings.json'), 'utf8')).permissions.deny, [...CLEANER_DENY].sort());
});

// #523 C20: end to end, the ask rules come and go with the cleaner, and the dry run says so.
test('the cleaner on adds its ask rules and records them; off removes only recorded ones; an untouched settings.json draws a WARN naming each', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['cleaner']);
  const own = 'Bash(mine)';
  writeFileSync(join(h, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { ask: [own, CLEANER_ASK[0]] } })}\n`);
  const ask = () => JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).permissions.ask;
  const record = () => JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  const dry = await installInProcess(repo, h);
  passed(dry);
  for (const rule of CLEANER_ASK.slice(1)) assert.ok(dry.stdout.includes(`  + permissions.ask: ${rule}`), dry.out);
  assert.ok(!dry.stdout.includes(`  + permissions.ask: ${CLEANER_ASK[0]}`), 'a rule the owner already has is not added');
  await installed(repo, h);
  // PACT-240: the terminal ask rule comes with Claude Code, beside the cleaner's, in the same record.
  assert.deepEqual(ask(), [own, ...CLEANER_ASK, ...TERMINAL_ASK].sort());
  assert.deepEqual(recorded(h, 'permissions.ask'), [...CLEANER_ASK.slice(1), ...TERMINAL_ASK].sort(), 'an identical rule the owner wrote before is not recorded');
  await installed(repo, h);
  assert.deepEqual(recorded(h, 'permissions.ask'), [...CLEANER_ASK.slice(1), ...TERMINAL_ASK].sort(), 'a second install keeps the record');
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: [] })}\n`);
  const off = await installed(repo, h);
  for (const rule of CLEANER_ASK.slice(1)) assert.ok(off.stdout.includes(`  - permissions.ask: ${rule}`), off.out);
  assert.deepEqual(ask(), [own, CLEANER_ASK[0], ...TERMINAL_ASK].sort(), 'the cleaner off leaves the terminal rule');
  assert.deepEqual(recorded(h, 'permissions.ask'), [...TERMINAL_ASK]);

  // A malformed record refuses.
  const good = record();
  for (const bad of ['Bash(x)', ['Bash(x)', 5]]) {
    writeFileSync(join(h, '.pact', 'install.json'), `${JSON.stringify({ ...good, entries: bad }, null, 2)}\n`);
    refused(await installInProcess(repo, h), /^REFUSED: the install record's entries are not a list of settings entries/m);
  }

  // settings.json that is not strict JSON is left untouched (the install refuses to merge into it); the cleaner on, the dry run and the apply name the rules that are missing.
  const lax = homeWith(t, ['cleaner']);
  writeFileSync(join(lax, '.claude', 'settings.json'), '{"permissions": {},}\n');
  const warn = new RegExp(`^WARN: settings\\.json is left untouched, so the cleaner's ask rules on remove --override are not added: ${CLEANER_ASK.map(r => r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(', ')}\\r?$`, 'm');
  const laxDry = await installInProcess(repo, lax);
  passed(laxDry);
  assert.match(laxDry.stdout, warn, laxDry.out);
  const laxApply = await installInProcess(repo, lax, { apply: true, extra: ['--rendered-hash', dryRunHash(laxDry)] });
  refused(laxApply, /^REFUSED: settings\.json is not a strict JSON object/m);
  assert.match(laxApply.stdout, warn, laxApply.out);
  assert.equal(readFileSync(join(lax, '.claude', 'settings.json'), 'utf8'), '{"permissions": {},}\n');
  // With the cleaner off, no such line.
  const off2 = homeWith(t, []);
  writeFileSync(join(off2, '.claude', 'settings.json'), '{"permissions": {},}\n');
  assert.doesNotMatch((await installInProcess(repo, off2)).stdout, /two ask rules/);
});

// The rules the pact once added, written out here: an install drops each one both recorded and live.
// PACT-177: the cleaner's `claude rm` pair joined the retired stop rules (ADR 0188).
const RETIRED = ['stop', 'kill', 'daemon stop', 'respawn', 'rm'].map(c => `claude ${c} *`).flatMap(p => [`Bash(${p})`, `PowerShell(${p})`]).sort((a, b) => Number(a[0] === 'P') - Number(b[0] === 'P'));
const OWNER_RULE = 'Bash(rm -rf ./mine *)';
const denyOf = h => JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).permissions.deny;
/** An installed home whose record lists the retired rules and whose live deny list holds them beside one owner rule. */
async function retiredHome(t, repo, tools) {
  const h = homeWith(t, []);
  writeFileSync(join(h, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { deny: [OWNER_RULE] } })}\n`);
  await installed(repo, h);
  const file = join(h, '.pact', 'install.json');
  const rec = JSON.parse(readFileSync(file, 'utf8'));
  rec.entries.push(...RETIRED.map(r => planted('permissions.deny', r)));
  writeFileSync(file, `${JSON.stringify(rec, null, 2)}\n`);
  addDeny(h, ...RETIRED);
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools })}\n`);
  return h;
}
const droppedLines = r => r.stdout.split(/\r?\n/).filter(l => l.includes('- permissions.deny'));

// PACT-116 C2
test('a record listing the ten retired rules: the install drops each from settings.json and records none, with the cleaner off or on', async t => {
  const repo = sharedRepo();
  for (const tools of [[], ['cleaner']]) {
    const h = await retiredHome(t, repo, tools);
    const added = tools.length ? [...CLEANER_DENY] : [];
    const dry = await installed(repo, h);
    assert.deepEqual(droppedLines(dry), RETIRED.map(r => `  - permissions.deny: ${r}`), dry.out);
    assert.deepEqual([...denyOf(h)].sort(), [OWNER_RULE, ...added].sort());
    assert.deepEqual(recorded(h, 'permissions.deny'), added);
  }
});

// PACT-116 C2
test('a retired rule the record does not list is the owner\'s own: it stays and is not recorded', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, []);
  writeFileSync(join(h, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { deny: [RETIRED[0]] } })}\n`);
  await installed(repo, h);
  const dry = await installed(repo, h);
  assert.deepEqual(droppedLines(dry), []);
  assert.deepEqual(denyOf(h), [RETIRED[0]]);
  assert.deepEqual(recorded(h, 'permissions.deny'), []);
});

// PACT-116 C2: a settings file that is not strict JSON is left alone, and the record keeps the rules for the next install.
test('settings.json that is not strict JSON keeps the retired rules in the record until an install can read it', async t => {
  const repo = sharedRepo();
  const h = await retiredHome(t, repo, []);
  const settings = join(h, '.claude', 'settings.json');
  const recordFile = join(h, '.pact', 'install.json');
  const good = readFileSync(settings, 'utf8');
  const before = readFileSync(recordFile, 'utf8');
  const bad = `// a comment\n${good}`;
  writeFileSync(settings, bad);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^WARN: settings\.json is not a strict JSON object/m, dry.out);
  assert.ok(!dry.stdout.includes('permissions.deny'), 'no rule is planned');
  refused(await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] }), /settings\.json is not a strict JSON object/);
  assert.equal(readFileSync(recordFile, 'utf8'), before, 'the record is untouched');
  assert.equal(readFileSync(settings, 'utf8'), bad, 'settings.json is untouched');
  writeFileSync(settings, good);
  await installed(repo, h);
  assert.deepEqual(denyOf(h), [OWNER_RULE]);
  assert.deepEqual(recorded(h, 'permissions.deny'), []);
});

// ---------------------------------------------------------------- signet's own files and rules

const KEYSTORE_LIVE = ['.pact', 'tools', 'keystore.mjs'];

// PACT-167 C3: signet alone brings the key store with it, and its WARN line; turned off, both go.
test('signet alone: signet and the key store install as the plain copy holds them, with its WARN line, gh-app does not, and turning signet off removes both', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['signet']);
  const plain = file => plainFile(`pact/tools/${file}`, readFileSync(join(repo, 'pact', 'tools', file))).bytes;
  const dry = await installed(repo, h);
  assert.ok(dry.stdout.includes('  WARN: the user configuration turns on the pact tool signet; it installs to .pact/tools/signet.mjs and runs Proton Pass'), dry.out);
  assert.deepEqual(readFileSync(join(h, '.pact', 'tools', 'signet.mjs')), plain('signet.mts'));
  assert.deepEqual(readFileSync(join(h, ...KEYSTORE_LIVE)), plain('keystore.mts'));
  // PACT-289: the argument reader comes with signet too, recorded like the key store.
  assert.deepEqual(readFileSync(join(h, '.pact', 'tools', 'args.mjs')), plain('args.mts'));
  assert.ok(JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8')).files.some(f => f.path === '.pact/tools/args.mjs'), 'the record lists the argument reader');
  assert.ok(!existsSync(join(h, '.pact', 'tools', 'gh-app.mjs')), 'signet does not turn gh-app on');
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: [] })}\n`);
  await installed(repo, h);
  assert.ok(!existsSync(join(h, '.pact', 'tools', 'signet.mjs')));
  assert.ok(!existsSync(join(h, ...KEYSTORE_LIVE)), 'no tool needs the key store, so it goes');
  assert.ok(!existsSync(join(h, '.pact', 'tools', 'args.mjs')), 'no tool needs the argument reader, so it goes');
});

const denyEntries = h => entriesOf(h).filter(e => e.key === 'permissions.deny');
/** The deny rules the record holds under `recordKey`, null for the cleaner's, which carry none. */
const denyUnder = (h, recordKey) => denyEntries(h).filter(e => (e.recordKey ?? null) === recordKey).map(e => e.value);

// PACT-168: signet's rules reach every harness with no other switch on.
test('signet as the only switch: the apply writes its guard rules into rules.json, wires the hook into Codex, and adds its deny rules to Claude Code under signetDeny', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['signet']);
  mkdirSync(join(h, '.codex'));
  const dry = await installInProcess(repo, h);
  passed(dry);
  passed(await applyBoundInProcess(repo, h));
  const rules = guardRules(['signet']);
  assert.ok(rules.length > 0 && rules.every(r => r.switch === 'signet'));
  assert.ok(dry.stdout.split(/\r?\n/).includes(`Guard rules (.pact/guard/rules.json): ${rules.map(r => `${r.id} (${r.decision})`).join(', ')}`), dry.out);
  assert.equal(readFileSync(join(h, '.pact', 'guard', 'rules.json'), 'utf8'), guardTableText(rules));
  const codex = JSON.parse(readFileSync(join(h, '.codex', 'hooks.json'), 'utf8'));
  assert.deepEqual(codex.hooks.PreToolUse.map(g => g.hooks[0].statusMessage), ['pact-guard']);
  assert.deepEqual([...denyOf(h)], [...SWITCH_DENY.signet].sort());
  assert.deepEqual(denyUnder(h, 'signetDeny'), [...SWITCH_DENY.signet]);
  assert.equal(denyEntries(h).length, SWITCH_DENY.signet.length, 'every deny rule is recorded under signetDeny');
});

// PACT-168: each switch removes only the deny rules it added.
test('signet over an install whose record holds the cleaner\'s rules under cleanerDeny: no rule twice, none unrecorded, and turning signet off removes only its own', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['cleaner']);
  const tools = list => writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: list })}\n`);
  await installed(repo, h);
  assert.deepEqual(denyEntries(h).map(e => Object.keys(e).join()), CLEANER_DENY.map(() => 'harness,path,key,value,sha256'), 'the cleaner\'s entries in the form they always had');
  tools(['cleaner', 'signet']);
  await installed(repo, h);
  const live = denyOf(h);
  assert.equal(new Set(live).size, live.length, 'no rule twice');
  assert.deepEqual([...live].sort(), [...new Set([...CLEANER_DENY, ...SWITCH_DENY.signet])].sort());
  assert.deepEqual(denyUnder(h, null), [...CLEANER_DENY]);
  assert.deepEqual(denyUnder(h, 'signetDeny'), [...SWITCH_DENY.signet]);
  tools(['cleaner']);
  await installed(repo, h);
  assert.deepEqual([...denyOf(h)], [...CLEANER_DENY].sort());
  assert.deepEqual(denyUnder(h, null), [...CLEANER_DENY]);
  assert.deepEqual(denyUnder(h, 'signetDeny'), []);
});

// PACT-392: the coverage hint is gone, and a home folder that had it on updates with its configuration as it is.
test('a configuration that still turns the coverage hint on installs in every harness: one line says it is gone, the script an earlier install left is deleted, and its log and the configuration stay', async t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['clef']);
  for (const dir of ['.codex', '.gemini']) mkdirSync(join(h, dir));
  const configFile = join(h, '.pact', 'config.json');
  writeFileSync(configFile, JSON.stringify({ schema: 1, tools: ['clef'], 'decision-model': 'clef-full' }));
  const first = await installed(repo, h);
  assert.match(first.stdout, /clef\.mjs setup --variant full/, 'the full model chosen in the configuration reaches clef\'s next step');
  // An earlier pact's install: its script, recorded, and the log and repo list the hint left.
  const script = join(h, '.pact', 'tools', 'coverage.mjs');
  const text = 'console.log(1);\n';
  writeFileSync(script, text);
  const recordFile = join(h, '.pact', 'install.json');
  const record = JSON.parse(readFileSync(recordFile, 'utf8'));
  const like = record.files.find(f => f.path === '.pact/tools/clef.mjs');
  assert.ok(like, 'control: a tool is recorded');
  record.files.push({ ...like, path: '.pact/tools/coverage.mjs', sha256: createHash('sha256').update(text).digest('hex') });
  writeFileSync(recordFile, JSON.stringify(record));
  const log = join(h, '.claude', 'pact-coverage', 'log.jsonl');
  mkdirSync(join(h, '.claude', 'pact-coverage'));
  writeFileSync(log, '{}\n');
  const repoList = join(h, '.pact', 'coverage.json');
  writeFileSync(repoList, '[]\n');
  const config = `${JSON.stringify({ schema: 1, tools: ['clef', 'coverage'], 'decision-model': 'jev', harnesses: { install: ['claude', 'codex', 'antigravity'] } })}\n`;
  writeFileSync(configFile, config);
  const dry = await installed(repo, h);
  const said = dry.stdout.split(/\r?\n/).filter(l => l.includes('coverage hint'));
  assert.deepEqual(said, ['  NOTE: the pact removed the coverage hint, so this install skips `coverage` and `jev` in .pact/config.json; you need not change the file. If you set TYPESAFE_API_KEY for it, unset it and revoke the key.'], dry.out);
  assert.ok(!existsSync(script), 'the installed script is deleted');
  assert.ok(existsSync(join(h, '.pact', 'tools', 'clef.mjs')), 'the tool listed beside it stays');
  assert.deepEqual([readFileSync(log, 'utf8'), readFileSync(repoList, 'utf8'), readFileSync(configFile, 'utf8')], ['{}\n', '[]\n', config]);
  const after = JSON.parse(readFileSync(recordFile, 'utf8'));
  assert.ok(!after.files.some(f => f.path === '.pact/tools/coverage.mjs'));
  assert.deepEqual([...new Set<any>(after.files.map(f => f.harness))].filter(x => ['claude', 'codex', 'antigravity'].includes(x)).sort(), ['antigravity', 'claude', 'codex'], 'all three harnesses installed');
});

// PACT-497 C1 to C4: one install without athanor, one with it, and one after unticking, in all three harnesses.
test('athanor on: the apply adds its launcher, its hook and its rules line in every harness and nothing else; the launcher runs the locked copy; off takes them out and leaves the rest', async t => {
  const repo = sharedRepo();
  const RULES = ['.claude/CLAUDE.md', '.codex/AGENTS.md', '.gemini/AGENTS.md'];
  const LINE = /^- \*\*Test runs through athanor\.\*\* .*If Docker is off, start it .*at most one test file on the machine, with a reason, and leave whole suites to CI\. .*$/m;
  const config = (h, tools) => writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools, harnesses: { install: ['claude', 'codex', 'antigravity'] } })}\n`);
  const start = tools => {
    const h = homeWith(t, tools);
    for (const dir of ['.codex', '.gemini']) mkdirSync(join(h, dir));
    config(h, tools);
    return h;
  };
  const [off, on] = [start([]), start(['athanor'])];
  const mine = join(on, '.athanor', 'config.json');
  mkdirSync(join(on, '.athanor'));
  writeFileSync(mine, '{ "maxRuns": 1 }\n');
  const hook = { matcher: 'Bash', hooks: [{ type: 'command', command: 'my-own-hook' }] };
  writeFileSync(join(on, '.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse: [hook] } }));
  const settings = () => readFileSync(join(on, '.claude', 'settings.json'), 'utf8');
  // Every file in the apps' own folders: a rules line, a hook entry or a permission would name it.
  const naming = h => Object.keys(filesOf(h)).filter(f => /^\.(?:claude|codex|gemini)\//.test(f) && readFileSync(join(h, f), 'utf8').includes('athanor'));

  const none = await installed(repo, off);
  assert.match(none.stdout, /^ {2}athanor: off\r?$/m, none.out);
  assert.ok(!Object.keys(filesOf(off)).some(f => f.includes('athanor') && !f.startsWith('.pact/deps/')), 'off, no file outside the packages is named for it');
  assert.deepEqual(naming(off), []);

  const dry = await installed(repo, on);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration turns on the pact tool athanor; .*folders of this machine, environment values and open ports\. It needs Docker\.\r?$/m, dry.out);
  assert.deepEqual(Object.keys(filesOf(on)).filter(f => !(f in filesOf(off))), ['.athanor/config.json', '.pact/guard/env-glob.mjs', '.pact/guard/github-commands.mjs', '.pact/guard/guard.mjs', '.pact/hooks/athanor.mjs', '.pact/tools/athanor.mjs']);
  const HOOKS = ['.claude/settings.json', '.codex/hooks.json', '.gemini/config/hooks.json'];
  assert.deepEqual(naming(on).sort(), [...RULES, ...HOOKS].sort());
  for (const f of RULES) {
    const [line] = LINE.exec(readFileSync(join(on, f), 'utf8')) ?? assert.fail(f);
    for (const start of Object.values(START)) assert.ok(line.includes(start), `${f}: the start command the hook gives`);
  }

  const json = f => JSON.parse(readFileSync(join(on, f), 'utf8'));
  const [, entry] = json(HOOKS[0]).hooks.PreToolUse;
  assert.equal(entry.matcher, 'Bash|PowerShell');
  assert.deepEqual(entry.hooks[0].args, [join(on, '.pact', 'hooks', 'run.mjs'), '--athanor']);
  assert.equal(json(HOOKS[1]).hooks.PreToolUse[0].matcher, '^Bash$');
  assert.match(json(HOOKS[1]).hooks.PreToolUse[0].hooks[0].command, /\/run\.mjs" --athanor$/);
  assert.equal(json(HOOKS[2])['pact-athanor'].PreToolUse[0].matcher, 'run_command');
  assert.match(json(HOOKS[2])['pact-athanor'].PreToolUse[0].hooks[0].command, /\/run\.mjs" --athanor$/);

  const run = (...args) => {
    const r = spawnSync(process.execPath, [join(on, '.pact', 'tools', 'athanor.mjs'), ...args], { cwd: tempDir(t, 'pact-athanor-run-'), encoding: 'utf8', timeout: 60_000 });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  // The harness installs a stand-in for each package, with no program in it: what a missing or broken package looks like.
  const missing = run('--version');
  assert.equal(missing.code, 125, missing.err);
  assert.match(missing.err, /^REFUSED: athanor is not among the pact's installed packages\.\r?\nNEXT: /);
  const work = tempDir(t, 'pact-athanor-work-');
  mkdirSync(join(work, '.git'));
  writeFileSync(join(work, 'athanor.json'), '{"commands": {"test": ["npm", "test"]}}');
  const call = () => spawnSync(process.execPath, entry.hooks[0].args, { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npm test' }, cwd: work }), encoding: 'utf8', env: { PATH: work, SystemRoot: process.env.SystemRoot ?? '' }, timeout: 60_000 });
  const quiet = call();
  assert.deepEqual([quiet.status, quiet.stdout], [0, ''], 'without the package, the hook says nothing');
  const at = ['deps', 'node_modules', '@mephistopheles4', 'athanor'];
  cpSync(join(REPO, 'pact', ...at), join(on, '.pact', ...at), { recursive: true });
  const locked = JSON.parse(readFileSync(join(REPO, 'pact', 'deps', 'package.json'), 'utf8')).dependencies['@mephistopheles4/athanor'];
  assert.deepEqual(run('--version'), { code: 0, out: `${locked}\n`, err: '' });
  // With no Docker to find: the installed copies load each other, and the call is refused.
  const said = call();
  assert.match(JSON.parse(said.stdout).hookSpecificOutput.permissionDecisionReason, /^There is no `docker` program here/, said.stderr);
  // A stand-in program: a real run needs Docker, and reads the athanor folder of whoever runs this test.
  writeFileSync(join(on, '.pact', ...at, 'bin', 'athanor.mjs'), 'console.log(JSON.stringify(process.argv.slice(2)));\nprocess.exitCode = 137;\n');
  const args = ['run', 'fast', '--', '--list', 'two words'];
  assert.deepEqual(run(...args), { code: 137, out: `${JSON.stringify(args)}\n`, err: '' });

  config(on, []);
  await installed(repo, on);
  assert.deepEqual(Object.keys(filesOf(on)).filter(f => /athanor|\.pact\/guard/.test(f) && !f.startsWith('.pact/deps/')), ['.athanor/config.json'], 'off, the launcher and the hook go');
  assert.deepEqual(naming(on), []);
  assert.ok(existsSync(join(on, '.pact', ...at)), 'the package stays');
  assert.equal(readFileSync(mine, 'utf8'), '{ "maxRuns": 1 }\n', 'the person\'s own athanor settings stay');
  assert.ok(settings().includes('my-own-hook'), 'the person\'s own hook stays');
});
