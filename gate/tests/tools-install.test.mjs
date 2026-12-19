// Pact tools through the install script (#280, T1), end to end against a
// throwaway repo and a throwaway --home folder: the poster on, off, over a
// file the pact didn't write, changed since the install, and named by a
// configuration whose commit lacks it. Each refusal checks that nothing
// changed. Never touches ~/.claude.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { CLEANER_ASK, CLEANER_DENY, SWITCH_DENY, TERMINAL_ASK, guardRules, guardTableText, identityGitconfigText } from '../install-core.mjs';
import { applyBound, home, install, listTree, makeRepo, passed, refused, sharedRepo, total } from './install-harness.mjs';
import { tempDir } from './tree.mjs';

const LIVE = ['.pact', 'tools', 'poster.mjs'];

const entriesOf = h => JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8')).entries;
/** The values the record's settings entries hold under `key`, in order. */
const recorded = (h, key) => entriesOf(h).filter(e => e.key === key).map(e => e.value);
/** The env keys the record's settings entries hold, with their values. */
const recordedEnv = h => Object.fromEntries(entriesOf(h).filter(e => e.key.startsWith('env.')).map(e => [e.key.slice('env.'.length), e.value]));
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
  const m = /^ {2}rendered rules file: sha256 ([0-9a-f]{64})\r?$/m.exec(r.stdout);
  assert.ok(m, r.out);
  return m[1];
}

// PACT-186: the gh environment's gate shut on every platform, as under Claude Code cloud, so a test of the
// switch's own two keys sees the same install on Windows as elsewhere (guard-install.test.mjs tests the gh environment).
const GATE_SHUT = { CLAUDE_CODE_REMOTE: '1', CLAUDECODE: undefined };

/** A dry run, then --apply with its hash, with the gh environment's gate shut. */
function installed(repo, h) {
  const dry = install(repo, h, { env: GATE_SHUT });
  passed(dry);
  passed(install(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)], env: GATE_SHUT }));
  return dry;
}

/** An --apply that refused, leaving the home folder exactly as it was. */
function refusedUnchanged(repo, h, says) {
  const before = listTree(h);
  const r = install(repo, h, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)] });
  refused(r, says);
  assert.deepEqual(listTree(h), before, 'a refused install changes nothing');
  return r;
}

// #280 C2, C4
test('the poster on: the dry run warns, it installs at .pact/tools/poster.mjs byte for byte, and the installed copy refuses with no arguments and starts no gh', t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['poster']);
  const dry = installed(repo, h);
  assert.match(dry.stdout, /^Tools:\r?\n {2}poster: on\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration turns on the pact tool poster; it installs to \.pact\/tools\/poster\.mjs and posts and edits on GitHub as your gh account\. Permission rules on gh commands don't see its calls, and its scan is a backstop, not a guarantee\.\r?$/m, dry.out);
  assert.match(dry.stdout, /^Add: \d+\r?\n(?: {2}.*\r?\n)* {2}\.pact\/tools\/poster\.mjs\r?$/m, dry.out);
  assert.deepEqual(readFileSync(join(h, ...LIVE)), readFileSync(join(repo, 'pact', 'tools', 'poster.mjs')));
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
test('the poster off: by default it never installs, and turning it off deletes the live copy', t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['poster']);
  installed(repo, h);
  assert.ok(existsSync(join(h, ...LIVE)));
  assert.ok(existsSync(join(h, '.pact', 'tools', 'args.mjs')), 'the poster brings the argument reader');
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: [] })}\n`);
  const dry = installed(repo, h);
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
test('bad case: a live file at the tool path the record does not list refuses, and is left alone', t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['poster']);
  mkdirSync(join(h, '.pact', 'tools'));
  writeFileSync(join(h, ...LIVE), 'my own poster\n');
  refused(install(repo, h), /^REFUSED: \.pact\/tools\/poster\.mjs already exists, and the install record does not list it, so the pact did not put it there\. Move it, or take its name out of the tools list\./m);
  refusedUnchanged(repo, h, /^REFUSED: \.pact\/tools\/poster\.mjs already exists/m);
  assert.equal(readFileSync(join(h, ...LIVE), 'utf8'), 'my own poster\n');
});

// apply-drift, #280 C2: a rewritten poster stops the next install, and is never the person's.
test('bad case: a changed live poster is drift, and --apply refuses', t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['poster']);
  installed(repo, h);
  writeFileSync(join(h, ...LIVE), 'rewritten\n');
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^Drift: 1\r?\n {2}\.pact\/tools\/poster\.mjs \(changed since the install\)\r?$/m, dry.out);
  assert.equal(total(dry, 'Drift'), 1, dry.out);
  assert.equal(total(dry, 'Yours, left as is'), 0, dry.out);
  const before = listTree(h);
  refused(install(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] }), /^REFUSED: installed files or settings entries changed since the last install\./m);
  assert.deepEqual(listTree(h), before, 'a refused install changes nothing');
  assert.equal(readFileSync(join(h, ...LIVE), 'utf8'), 'rewritten\n');
});

// tools-not-in-pact, #280 C2: a configuration that turns on a tool the commit doesn't carry.
test('bad case: the poster turned on in a commit that lacks it refuses at seam A', t => {
  const repo = makeRepo(t, root => rmSync(join(root, 'pact', 'tools'), { recursive: true, force: true }));
  const h = homeWith(t, ['poster']);
  const r = refusedUnchanged(repo, h, /^REFUSED: the check failed\./m);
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

// PACT-61 C1: with clef off, the apply writes and records what a commit without the tool writes; the dry run's tools block says off.
test('clef off: the apply writes and records the same files as a commit without the tool, and the dry run says clef: off', t => {
  const without = makeRepo(t, root => rmSync(join(root, 'pact', 'tools', 'clef.mjs'), { force: true }));
  const withClef = sharedRepo();
  const [h1, h2] = [homeWith(t, []), homeWith(t, [])];
  const base = installed(without, h1);
  const dry = installed(withClef, h2);
  assert.match(base.stdout, /^ {2}clef: off \(not in this commit\)\r?$/m, base.out);
  assert.match(dry.stdout, /^ {2}clef: off\r?$/m, dry.out);
  assert.deepEqual(differ(filesOf(h2), filesOf(h1)), [], 'the same bytes in the same places');
  const record = h => JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8')).files.map(f => `${f.path} ${f.sha256 ?? f.hash ?? ''}`).sort();
  assert.deepEqual(record(h2), record(h1), 'the same files recorded');
  assert.ok(!existsSync(join(h2, '.pact', 'tools', 'clef.mjs')));
});

// PACT-61 C2: with clef on, the apply adds .pact/tools/clef.mjs and nothing else; the dry run warns; the clef folder is left alone.
test('clef on: the dry run warns, the apply adds .pact/tools/clef.mjs and no other file, and an install and a turn-off leave the clef folder untouched', t => {
  const repo = sharedRepo();
  const [off, on] = [homeWith(t, []), homeWith(t, ['clef'])];
  installed(repo, off);
  const folder = join(on, '.claude', 'pact-clef');
  mkdirSync(join(folder, 'runtime', 'b12211'), { recursive: true });
  writeFileSync(join(folder, 'runtime', 'b12211', 'llama-server.exe'), 'a downloaded file');
  writeFileSync(join(folder, 'setup.json'), '{"tag":"b12211"}\n');
  const before = filesOf(folder);
  const dry = installed(repo, on);
  assert.match(dry.stdout, /^ {2}clef: on\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration turns on the pact tool clef; it installs to \.pact\/tools\/clef\.mjs and, when you run its setup, downloads a llama\.cpp server build \(about 12–38 MB\) and a Clef model \(about 6\.7 GB, or about 19\.5 GB for the full variant\) from GitHub and Hugging Face, then runs them on this machine, listening on 127\.0\.0\.1 only\.\r?$/m, dry.out);
  const added = Object.keys(filesOf(on)).filter(f => !f.startsWith('.claude/pact-clef/') && !(f in filesOf(off)));
  assert.deepEqual(added, ['.pact/tools/clef.mjs']);
  assert.deepEqual(readFileSync(join(on, '.pact', 'tools', 'clef.mjs')), readFileSync(join(repo, 'pact', 'tools', 'clef.mjs')));
  assert.deepEqual(differ(filesOf(folder), before), [], 'an install leaves the clef folder as it was');
  writeFileSync(join(on, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: [] })}\n`);
  installed(repo, on);
  assert.ok(!existsSync(join(on, '.pact', 'tools', 'clef.mjs')), 'taking clef off removes the script');
  assert.deepEqual(differ(filesOf(folder), before), [], 'a turn-off leaves the clef folder as it was');
});

// #438 C13: the cleaner's deny rules come and go with it, and only those it added.
test('the cleaner on adds its deny rules beside the owner\'s and records them; off removes only rules both recorded and fixed', t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['cleaner']);
  const OWN = ['Bash(git branch -d *)', 'Bash(rm -rf ./mine *)'];
  const FOREIGN = 'Bash(foreign *)';
  writeFileSync(join(h, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { deny: OWN } })}\n`);
  const deny = () => JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).permissions.deny;
  const record = () => JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  const added = CLEANER_DENY.filter(r => r !== OWN[0]);
  const denies = () => recorded(h, 'permissions.deny');

  const on = installed(repo, h);
  for (const r of added) assert.ok(on.stdout.includes(`  + permissions.deny: ${r}`), r);
  assert.ok(!on.stdout.includes('rm -rf ./mine'), 'the dry run shows no live entry');
  assert.deepEqual(deny(), [...new Set([...OWN, ...CLEANER_DENY])].sort());
  assert.deepEqual(denies(), added, 'an identical rule the owner wrote before is not recorded');
  installed(repo, h);
  assert.deepEqual(denies(), added, 'a second install keeps the record');

  // A rule outside the fixed sixteen that the record lists stays.
  const r = record();
  r.entries.push(planted('permissions.deny', FOREIGN));
  writeFileSync(join(h, '.pact', 'install.json'), `${JSON.stringify(r, null, 2)}\n`);
  addDeny(h, FOREIGN);
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: [] })}\n`);
  const off = installed(repo, h);
  for (const x of added) assert.ok(off.stdout.includes(`  - permissions.deny: ${x}`), x);
  assert.deepEqual(deny(), [OWN[0], FOREIGN, OWN[1]].sort());
  assert.deepEqual(denies(), []);

  // A malformed record refuses; an install that never turned the cleaner on removes nothing.
  const good = record();
  for (const bad of ['Bash(x)', ['Bash(x)', 5]]) {
    writeFileSync(join(h, '.pact', 'install.json'), `${JSON.stringify({ ...good, entries: bad }, null, 2)}\n`);
    refused(install(repo, h), /^REFUSED: the install record's entries are not a list of settings entries/m);
  }
  const fresh = homeWith(t, []);
  writeFileSync(join(fresh, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { deny: [...CLEANER_DENY] } })}\n`);
  installed(repo, fresh);
  assert.deepEqual(JSON.parse(readFileSync(join(fresh, '.claude', 'settings.json'), 'utf8')).permissions.deny, [...CLEANER_DENY].sort());
});

// #523 C20: end to end, the ask rules come and go with the cleaner, and the dry run says so.
test('the cleaner on adds its two ask rules and records them; off removes only recorded ones; an untouched settings.json draws a WARN naming both', t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['cleaner']);
  const own = 'Bash(mine)';
  writeFileSync(join(h, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { ask: [own, CLEANER_ASK[0]] } })}\n`);
  const ask = () => JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).permissions.ask;
  const record = () => JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  const dry = install(repo, h);
  passed(dry);
  assert.ok(dry.stdout.includes(`  + permissions.ask: ${CLEANER_ASK[1]}`), dry.out);
  assert.ok(!dry.stdout.includes(`  + permissions.ask: ${CLEANER_ASK[0]}`), 'a rule the owner already has is not added');
  installed(repo, h);
  // PACT-240: the terminal ask rule comes with Claude Code, beside the cleaner's, in the same record.
  assert.deepEqual(ask(), [own, ...CLEANER_ASK, ...TERMINAL_ASK].sort());
  assert.deepEqual(recorded(h, 'permissions.ask'), [CLEANER_ASK[1], ...TERMINAL_ASK], 'an identical rule the owner wrote before is not recorded');
  installed(repo, h);
  assert.deepEqual(recorded(h, 'permissions.ask'), [CLEANER_ASK[1], ...TERMINAL_ASK], 'a second install keeps the record');
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: [] })}\n`);
  const off = installed(repo, h);
  assert.ok(off.stdout.includes(`  - permissions.ask: ${CLEANER_ASK[1]}`), off.out);
  assert.deepEqual(ask(), [own, CLEANER_ASK[0], ...TERMINAL_ASK].sort(), 'the cleaner off leaves the terminal rule');
  assert.deepEqual(recorded(h, 'permissions.ask'), [...TERMINAL_ASK]);

  // A malformed record refuses.
  const good = record();
  for (const bad of ['Bash(x)', ['Bash(x)', 5]]) {
    writeFileSync(join(h, '.pact', 'install.json'), `${JSON.stringify({ ...good, entries: bad }, null, 2)}\n`);
    refused(install(repo, h), /^REFUSED: the install record's entries are not a list of settings entries/m);
  }

  // settings.json that is not strict JSON is left untouched (the install refuses to merge into it); the cleaner on, the dry run and the apply name the rules that are missing.
  const lax = homeWith(t, ['cleaner']);
  writeFileSync(join(lax, '.claude', 'settings.json'), '{"permissions": {},}\n');
  const warn = new RegExp(`^WARN: settings\\.json is left untouched, so the cleaner's two ask rules on remove --override are not added: ${CLEANER_ASK.map(r => r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(', ')}\\r?$`, 'm');
  const laxDry = install(repo, lax);
  passed(laxDry);
  assert.match(laxDry.stdout, warn, laxDry.out);
  const laxApply = install(repo, lax, { apply: true, extra: ['--rendered-hash', dryRunHash(laxDry)] });
  refused(laxApply, /^REFUSED: settings\.json is not a strict JSON object/m);
  assert.match(laxApply.stdout, warn, laxApply.out);
  assert.equal(readFileSync(join(lax, '.claude', 'settings.json'), 'utf8'), '{"permissions": {},}\n');
  // With the cleaner off, no such line.
  const off2 = homeWith(t, []);
  writeFileSync(join(off2, '.claude', 'settings.json'), '{"permissions": {},}\n');
  assert.doesNotMatch(install(repo, off2).stdout, /two ask rules/);
});

// The rules the pact once added, written out here: an install drops each one both recorded and live.
// PACT-177: the cleaner's `claude rm` pair joined the retired stop rules (ADR 0188).
const RETIRED = ['stop', 'kill', 'daemon stop', 'respawn', 'rm'].map(c => `claude ${c} *`).flatMap(p => [`Bash(${p})`, `PowerShell(${p})`]).sort((a, b) => Number(a[0] === 'P') - Number(b[0] === 'P'));
const OWNER_RULE = 'Bash(rm -rf ./mine *)';
const denyOf = h => JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).permissions.deny;
/** An installed home whose record lists the retired rules and whose live deny list holds them beside one owner rule. */
function retiredHome(t, repo, tools) {
  const h = homeWith(t, []);
  writeFileSync(join(h, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { deny: [OWNER_RULE] } })}\n`);
  installed(repo, h);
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
test('a record listing the ten retired rules: the install drops each from settings.json and records none, with the cleaner off or on', t => {
  const repo = sharedRepo();
  for (const tools of [[], ['cleaner']]) {
    const h = retiredHome(t, repo, tools);
    const added = tools.length ? [...CLEANER_DENY] : [];
    const dry = installed(repo, h);
    assert.deepEqual(droppedLines(dry), RETIRED.map(r => `  - permissions.deny: ${r}`), dry.out);
    assert.deepEqual([...denyOf(h)].sort(), [OWNER_RULE, ...added].sort());
    assert.deepEqual(recorded(h, 'permissions.deny'), added);
  }
});

// PACT-116 C2
test('a retired rule the record does not list is the owner\'s own: it stays and is not recorded', t => {
  const repo = sharedRepo();
  const h = homeWith(t, []);
  writeFileSync(join(h, '.claude', 'settings.json'), `${JSON.stringify({ permissions: { deny: [RETIRED[0]] } })}\n`);
  installed(repo, h);
  const dry = installed(repo, h);
  assert.deepEqual(droppedLines(dry), []);
  assert.deepEqual(denyOf(h), [RETIRED[0]]);
  assert.deepEqual(recorded(h, 'permissions.deny'), []);
});

// PACT-116 C2: a settings file that is not strict JSON is left alone, and the record keeps the rules for the next install.
test('settings.json that is not strict JSON keeps the retired rules in the record until an install can read it', t => {
  const repo = sharedRepo();
  const h = retiredHome(t, repo, []);
  const settings = join(h, '.claude', 'settings.json');
  const recordFile = join(h, '.pact', 'install.json');
  const good = readFileSync(settings, 'utf8');
  const before = readFileSync(recordFile, 'utf8');
  const bad = `// a comment\n${good}`;
  writeFileSync(settings, bad);
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^WARN: settings\.json is not a strict JSON object/m, dry.out);
  assert.ok(!dry.stdout.includes('permissions.deny'), 'no rule is planned');
  refused(install(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] }), /settings\.json is not a strict JSON object/);
  assert.equal(readFileSync(recordFile, 'utf8'), before, 'the record is untouched');
  assert.equal(readFileSync(settings, 'utf8'), bad, 'settings.json is untouched');
  writeFileSync(settings, good);
  installed(repo, h);
  assert.deepEqual(denyOf(h), [OWNER_RULE]);
  assert.deepEqual(recorded(h, 'permissions.deny'), []);
});

// #439 C7: a record whose settings entries are not a list of them refuses.
test('malformed settings entries in the record refuse', t => {
  const repo = sharedRepo();
  const h = homeWith(t, []);
  installed(repo, h);
  const good = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  for (const bad of ['Bash(x)', ['Bash(x)', 5], { a: 1 }]) {
    writeFileSync(join(h, '.pact', 'install.json'), `${JSON.stringify({ ...good, entries: bad }, null, 2)}\n`);
    refused(install(repo, h), /^REFUSED: the install record's entries are not a list of settings entries/m);
  }
});

// ---------------------------------------------------------------- the agent-identity switch (#603, S7; C5, C8)

const APP = { app_id: 2000001, slug: 'example-owner-claude', bot_login: 'example-owner-claude[bot]', bot_id: 3000001 };
const PIN = `${JSON.stringify({ owner: { login: 'example-owner', id: 1000001 }, apps: { claude: APP } })}\n`;
const GH_APP_LIVE = ['.pact', 'tools', 'gh-app.mjs'];
const KEYSTORE_LIVE = ['.pact', 'tools', 'keystore.mjs'];
const ENV_KEYS = ['GIT_CONFIG_GLOBAL', 'GIT_TERMINAL_PROMPT'];

/** The text setup writes for the claude app in this home folder, under the Node the install runs under. */
const gitconfigFor = h => identityGitconfigText({ userHome: h, nodePath: process.execPath, app: APP, xdg: existsSync(join(h, '.config', 'git', 'config')) });
/** The pact's text with `extra` put above its marker line, where the dry run still compares it; lines below the marker are the owner's. */
const aboveMarker = (text, extra) => text.replace('# pact: the lines below', `${extra}# pact: the lines below`);

/** A home folder whose configuration sets the identity switch, with setup's two files as asked: `pin` and `gitconfig` are the text to write, or null to leave the file out. */
function identityHome(t, on, { pin = PIN, gitconfig = gitconfigFor, tools = [], env } = {}) {
  const h = home(t);
  mkdirSync(join(h, '.pact'), { recursive: true });
  setIdentity(h, on, tools);
  if (pin !== null) writeFileSync(join(h, '.pact', 'github.json'), pin);
  const g = typeof gitconfig === 'function' ? gitconfig(h) : gitconfig;
  if (g !== null) writeFileSync(join(h, '.pact', 'gh-app-claude.gitconfig'), g);
  if (env !== undefined) writeFileSync(join(h, '.claude', 'settings.json'), `${JSON.stringify({ env })}\n`);
  return h;
}
function setIdentity(h, on, tools = []) {
  const doc = { schema: 1, tools, ...(on === undefined ? {} : { settings: { 'agent-identity': on } }) };
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify(doc)}\n`);
}
const liveEnv = h => JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).env;
const recordOf = h => JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));

// #603 C5: on, the dry run checks the gitconfig and warns, the install copies the helper, sets and records the two env keys beside the owner's own.
test('agent-identity on: the helper installs byte for byte, the two env keys are set and recorded beside the owner\'s, and the dry run says the gitconfig is as expected', t => {
  const repo = sharedRepo();
  const h = identityHome(t, true, { env: { KEEP: 'mine' } });
  const dry = installed(repo, h);
  assert.match(dry.stdout, /^agent-identity: on\r?\n {2}gitconfig as expected: yes\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}gh-app: on \(the agent-identity switch\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the agent-identity switch turns on the pact tool gh-app; it installs to \.pact\/tools\/gh-app\.mjs and mints GitHub App tokens/m, dry.out);
  assert.match(dry.stdout, /^ {2}set env\.GIT_CONFIG_GLOBAL \(the agent gitconfig\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set env\.GIT_TERMINAL_PROMPT = 0\r?$/m, dry.out);
  assert.deepEqual(readFileSync(join(h, ...GH_APP_LIVE)), readFileSync(join(repo, 'pact', 'tools', 'gh-app.mjs')));
  assert.deepEqual(liveEnv(h), { KEEP: 'mine', GIT_CONFIG_GLOBAL: `${h.replaceAll('\\', '/')}/.pact/gh-app-claude.gitconfig`, GIT_TERMINAL_PROMPT: '0' });
  assert.deepEqual(recordedEnv(h), { GIT_CONFIG_GLOBAL: liveEnv(h).GIT_CONFIG_GLOBAL, GIT_TERMINAL_PROMPT: '0' });
  assert.ok(recordOf(h).files.some(f => f.path === '.pact/tools/gh-app.mjs'), 'the record lists the tool');
  // PACT-166 C3: the key store gh-app imports installs beside it, byte for byte, and is recorded, with no tool line of its own.
  assert.deepEqual(readFileSync(join(h, ...KEYSTORE_LIVE)), readFileSync(join(repo, 'pact', 'tools', 'keystore.mjs')));
  assert.ok(recordOf(h).files.some(f => f.path === '.pact/tools/keystore.mjs'), 'the record lists the key store');
  assert.doesNotMatch(dry.stdout, /pact tool keystore|keystore: (?:on|off)/, dry.out);
  // A second install changes nothing.
  const again = installed(repo, h);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);
});

// #603 C5, #PACT-122 #PACT-119 C8: off removes the tool, guard files, PreToolUse hook and recorded env keys, and a missing gitconfig does not block turning it off.
test('agent-identity off: the tool and the two recorded env keys go, the owner\'s keys stay, and a missing gitconfig does not refuse', t => {
  const repo = sharedRepo();
  const h = identityHome(t, true, { env: { KEEP: 'mine' } });
  installed(repo, h);
  setIdentity(h, false);
  rmSync(join(h, '.pact', 'gh-app-claude.gitconfig'));
  const dry = installed(repo, h);
  assert.equal(total(dry, 'Delete'), process.platform === 'win32' ? 8 : 7, dry.out);
  assert.match(dry.stdout, /^ {2}\.pact\/tools\/gh-app\.mjs\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}\.pact\/tools\/keystore\.mjs\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}\.pact\/guard\/rules\.json\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}hook PreToolUse: removed\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}- env\.GIT_CONFIG_GLOBAL\r?$/m, dry.out);
  assert.ok(!dry.stdout.includes('gitconfig as expected'), 'the check is skipped');
  assert.ok(!existsSync(join(h, ...GH_APP_LIVE)));
  assert.ok(!existsSync(join(h, ...KEYSTORE_LIVE)), 'no tool needs the key store, so it goes');
  assert.ok(!existsSync(join(h, '.pact', 'guard', 'rules.json')));
  assert.deepEqual(liveEnv(h), { KEEP: 'mine' });
  assert.deepEqual(recordedEnv(h), {});
});

// #603 C5: a key the owner changed after the install is theirs, so turning the switch off leaves it.
// A changed recorded entry is drift, so the apply refuses and writes nothing.
test('agent-identity off refuses as drift while the owner\'s change to a recorded env key stands', t => {
  const repo = sharedRepo();
  const h = identityHome(t, true);
  installed(repo, h);
  const live = JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'));
  live.env.GIT_CONFIG_GLOBAL = 'D:/mine';
  writeFileSync(join(h, '.claude', 'settings.json'), `${JSON.stringify(live)}\n`);
  setIdentity(h, false);
  const before = readFileSync(join(h, '.claude', 'settings.json'));
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^Drift: 1\r?\n {2}\.claude\/settings\.json env\.GIT_CONFIG_GLOBAL \(the pact's entry changed since the install\)\r?$/m, dry.out);
  assert.equal(total(dry, 'Drift'), 1, dry.out);
  refused(install(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] }), /^REFUSED: installed files or settings entries changed since the last install\./m);
  assert.deepEqual(readFileSync(join(h, '.claude', 'settings.json')), before);
  assert.deepEqual(liveEnv(h), { GIT_CONFIG_GLOBAL: 'D:/mine', GIT_TERMINAL_PROMPT: '0' });
});

// #603 C8: unset or false, nothing of the switch lands: no tool, no env key, no record key, and no line in the dry run.
test('agent-identity unset or false: no helper, no env key, no record key, no identity line', t => {
  const repo = sharedRepo();
  for (const on of [undefined, false]) {
    const h = identityHome(t, on, { pin: null, gitconfig: null });
    const dry = installed(repo, h);
    assert.ok(!existsSync(join(h, ...GH_APP_LIVE)));
    assert.ok(!existsSync(join(h, ...KEYSTORE_LIVE)), 'no key store without a tool that needs it');
    assert.ok(ENV_KEYS.every(k => !(k in (liveEnv(h) ?? {}))), 'no env key');
    assert.deepEqual(recordedEnv(h), {});
    assert.doesNotMatch(dry.stdout, /^agent-identity:|gitconfig as expected|gh-app/m, dry.out);
  }
});

// PACT-167 C3: signet alone brings the key store with it, and its WARN line; turned off, both go.
test('signet alone: signet and the key store install byte for byte with its WARN line, gh-app does not, and turning signet off removes both', t => {
  const repo = sharedRepo();
  const h = identityHome(t, undefined, { pin: null, gitconfig: null, tools: ['signet'] });
  const dry = installed(repo, h);
  assert.ok(dry.stdout.includes('  WARN: the user configuration turns on the pact tool signet; it installs to .pact/tools/signet.mjs and runs Proton Pass'), dry.out);
  assert.deepEqual(readFileSync(join(h, '.pact', 'tools', 'signet.mjs')), readFileSync(join(repo, 'pact', 'tools', 'signet.mjs')));
  assert.deepEqual(readFileSync(join(h, ...KEYSTORE_LIVE)), readFileSync(join(repo, 'pact', 'tools', 'keystore.mjs')));
  // PACT-289: the argument reader comes with signet too, recorded like the key store.
  assert.deepEqual(readFileSync(join(h, '.pact', 'tools', 'args.mjs')), readFileSync(join(repo, 'pact', 'tools', 'args.mjs')));
  assert.ok(recordOf(h).files.some(f => f.path === '.pact/tools/args.mjs'), 'the record lists the argument reader');
  assert.ok(!existsSync(join(h, ...GH_APP_LIVE)), 'signet does not turn gh-app on');
  setIdentity(h, undefined, []);
  installed(repo, h);
  assert.ok(!existsSync(join(h, '.pact', 'tools', 'signet.mjs')));
  assert.ok(!existsSync(join(h, ...KEYSTORE_LIVE)), 'no tool needs the key store, so it goes');
  assert.ok(!existsSync(join(h, '.pact', 'tools', 'args.mjs')), 'no tool needs the argument reader, so it goes');
});

// PACT-168: the agent-identity switch never turns signet on, so the dry run says how.
test('agent-identity on with signet off: the dry run prints one INFO line on how to turn signet on; signet on, or the switch off, prints none', t => {
  const repo = sharedRepo();
  const INFO = "  INFO: signet, the agent's password-manager tool, is off: add `signet` to tools to turn it on (docs/signet.md)";
  const infos = h => {
    const r = install(repo, h);
    passed(r);
    return r.stdout.split(/\r?\n/).filter(l => l === INFO).length;
  };
  assert.equal(infos(identityHome(t, true)), 1);
  assert.equal(infos(identityHome(t, true, { tools: ['signet'] })), 0);
  assert.equal(infos(identityHome(t, false, { pin: null, gitconfig: null })), 0);
});

const denyEntries = h => entriesOf(h).filter(e => e.key === 'permissions.deny');
/** The deny rules the record holds under `recordKey`, null for the cleaner's, which carry none. */
const denyUnder = (h, recordKey) => denyEntries(h).filter(e => (e.recordKey ?? null) === recordKey).map(e => e.value);

// The WARN lines are the same whatever password-manager says.
test('password-manager: the dry run gives signet and linear-app the same WARN lines with either value', t => {
  const repo = sharedRepo();
  const warns = [];
  for (const v of ['1password', 'proton-pass']) {
    const h = homeWith(t, ['signet', 'linear-app']);
    writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: ['signet', 'linear-app'], settings: { 'password-manager': v } })}\n`);
    const dry = install(repo, h);
    passed(dry);
    const lines = dry.stdout.split(/\r?\n/).filter(l => /^ {2}WARN: the user configuration turns on the pact tool (signet|linear-app);/.test(l));
    assert.equal(lines.length, 2, dry.out);
    warns.push(lines);
  }
  assert.deepEqual(warns[0], warns[1]);
  assert.ok(warns[0].some(l => l.includes("runs Proton Pass's CLI or 1Password's for each provider")), warns[0].join('\n'));
});

// PACT-168: signet's rules reach every harness with no other switch on.
test('signet as the only switch: the apply writes its guard rules into rules.json, wires the hook into Codex, and adds its deny rules to Claude Code under signetDeny', t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['signet']);
  mkdirSync(join(h, '.codex'));
  const dry = install(repo, h);
  passed(dry);
  passed(applyBound(repo, h));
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
test('signet over an install whose record holds the cleaner\'s rules under cleanerDeny: no rule twice, none unrecorded, and turning signet off removes only its own', t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['cleaner']);
  const tools = list => writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools: list })}\n`);
  installed(repo, h);
  assert.deepEqual(denyEntries(h).map(e => Object.keys(e).join()), CLEANER_DENY.map(() => 'harness,path,key,value,sha256'), 'the cleaner\'s entries in the form they always had');
  tools(['cleaner', 'signet']);
  installed(repo, h);
  const live = denyOf(h);
  assert.equal(new Set(live).size, live.length, 'no rule twice');
  assert.deepEqual([...live].sort(), [...new Set([...CLEANER_DENY, ...SWITCH_DENY.signet])].sort());
  assert.deepEqual(denyUnder(h, null), [...CLEANER_DENY]);
  assert.deepEqual(denyUnder(h, 'signetDeny'), [...SWITCH_DENY.signet]);
  tools(['cleaner']);
  installed(repo, h);
  assert.deepEqual([...denyOf(h)], [...CLEANER_DENY].sort());
  assert.deepEqual(denyUnder(h, null), [...CLEANER_DENY]);
  assert.deepEqual(denyUnder(h, 'signetDeny'), []);
});

// #603 C5: each way the switch's preconditions fail refuses, in the dry run and the apply, and changes nothing.
for (const row of [
  { id: 'no-pin', opts: { pin: null }, says: /\.pact\/github\.json holds no claude app; run gh-app\.mjs setup first/ },
  { id: 'pin-without-claude', opts: { pin: `${JSON.stringify({ owner: { login: 'o', id: 1 }, apps: {} })}\n` }, says: /holds no claude app/ },
  { id: 'pin-not-json', opts: { pin: '{' }, says: /holds no claude app/ },
  { id: 'no-gitconfig', opts: { gitconfig: null }, says: /gitconfig is missing; run gh-app\.mjs setup first/ },
  { id: 'other-node', opts: { gitconfig: h => gitconfigFor(h).replace(process.execPath.replaceAll('\\', '/'), '/usr/bin/other') }, says: /gitconfig as expected: no: node path differs, run gh-app.mjs refresh/ },
  { id: 'extra-include', opts: { gitconfig: h => gitconfigFor(h).replace('[user]', '  path = /elsewhere/config\n[user]') }, says: /gitconfig as expected: no: include list differs, run gh-app.mjs refresh/ },
  { id: 'other-line', opts: { gitconfig: h => aboveMarker(gitconfigFor(h), '[core]\n  hooksPath = /x\n') }, says: /gitconfig as expected: no: other lines differ, run gh-app.mjs refresh/ },
  { id: 'owner-config-global', opts: { env: { GIT_CONFIG_GLOBAL: 'D:/mine' } }, says: /settings\.json already sets env GIT_CONFIG_GLOBAL/ },
  { id: 'owner-terminal-prompt', opts: { env: { GIT_TERMINAL_PROMPT: '1' } }, says: /settings\.json already sets env GIT_TERMINAL_PROMPT/ },
]) {
  test(`bad case: agent-identity on refuses with ${row.id}, in the dry run and the apply, and changes nothing`, t => {
    const repo = sharedRepo();
    const h = identityHome(t, true, row.opts);
    const before = listTree(h);
    const dry = install(repo, h);
    refused(dry, row.says);
    refusedUnchanged(repo, h, row.says);
    assert.deepEqual(listTree(h), before);
  });
}

// #603 C5: a git config that appears under the user's XDG folder after setup is refused as a changed include list; setup run with it there passes.
test('agent-identity on: an XDG git config added after setup is refused, and one present at setup passes', t => {
  const repo = sharedRepo();
  const h = identityHome(t, true);
  const xdg = join(h, '.config', 'git', 'config');
  mkdirSync(dirname(xdg), { recursive: true });
  writeFileSync(xdg, '[core]\n  autocrlf = false\n');
  const dry = install(repo, h);
  refused(dry, /gitconfig as expected: no: include list differs, run gh-app.mjs refresh/);
  writeFileSync(join(h, '.pact', 'gh-app-claude.gitconfig'), gitconfigFor(h));
  assert.match(gitconfigFor(h), /\.config\/git\/config/, 'the rewritten gitconfig includes the XDG file');
  passed(install(repo, h));
});

// #603 C5: the refusal text names the part that differs and prints no line of the file.
test('the gitconfig refusal prints only the fixed line, never a line of the file', t => {
  const repo = sharedRepo();
  const h = identityHome(t, true, { gitconfig: hh => aboveMarker(gitconfigFor(hh), '[core]\n  hooksPath = CANARY-LINE\n') });
  const r = install(repo, h);
  refused(r, /gitconfig as expected: no: other lines differ, run gh-app.mjs refresh/);
  assert.ok(!r.out.includes('CANARY-LINE'));
});

// #603 C5: a settings file that is not strict JSON is left untouched, and the dry run says the env keys are not set.
test('agent-identity on with a settings.json that is not strict JSON: the dry run warns, the apply refuses, and settings.json and the record are untouched', t => {
  const repo = sharedRepo();
  const h = identityHome(t, true);
  const bad = '{ // a comment\n  "permissions": { "deny": [] }\n}\n';
  writeFileSync(join(h, '.claude', 'settings.json'), bad);
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^WARN: settings\.json is left untouched, so the agent-identity switch's two env keys are not set/m, dry.out);
  // Its key store deny rule is missing too, and the dry run says so.
  assert.match(dry.stdout, /^WARN: settings\.json is left untouched, so the deny rules of agent-identity are not added;/m, dry.out);
  refused(install(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] }), /settings\.json is not a strict JSON object/);
  assert.equal(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'), bad, 'settings.json is untouched');
  assert.ok(!existsSync(join(h, '.pact', 'install.json')), 'no record is written');
});

// PACT-128 C13
test('coverage on: the dry run warns and names its next step, the apply adds the script byte for byte, and the chosen model sets what else it asks for', t => {
  const repo = sharedRepo();
  const h = homeWith(t, ['coverage']);
  const dry = installed(repo, h);
  const lines = r => r.stdout.split(/\r?\n/);
  const needs = '  WARN: coverage needs a decision model: turn on clef, or set "decision-model": "jev" in .pact/config.json.';
  assert.ok(lines(dry).includes('  coverage: on'), dry.out);
  assert.ok(lines(dry).includes('  WARN: the user configuration turns on the pact tool coverage; it installs to .pact/tools/coverage.mjs and asks a local Clef by default; with `jev` chosen as the decision model, it sends the security findings and threat-model entries of each repo listed in ~/.pact/coverage.json to TypeSafe.'), dry.out);
  assert.ok(lines(dry).includes(needs) && lines(dry).includes('  coverage next step: set up clef; or, for jev, set "decision-model" to "jev", set TYPESAFE_API_KEY and list each repo in ~/.pact/coverage.json; docs/coverage.md says what it does.'), dry.out);
  assert.deepEqual(readFileSync(join(h, '.pact', 'tools', 'coverage.mjs')), readFileSync(join(repo, 'pact', 'tools', 'coverage.mjs')));
  const chosen = (tools, model) => {
    const dir = homeWith(t, tools);
    writeFileSync(join(dir, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, tools, 'decision-model': model })}\n`);
    const r = install(repo, dir);
    passed(r);
    return lines(r);
  };
  const jev = chosen(['coverage'], 'jev');
  assert.ok(!jev.includes(needs));
  assert.ok(jev.includes('  coverage next step: set TYPESAFE_API_KEY and list each repo in ~/.pact/coverage.json; docs/coverage.md says what it does.'));
  assert.ok(chosen(['clef', 'coverage'], 'clef-full').some(l => l.includes('clef.mjs setup --variant full`')));
});
