// The project install (#53, slice 5), end to end: the install script against
// a throwaway repo, a throwaway home folder and throwaway projects.
// The throwaway home is <tmp>/home, given with --home, and holds .claude, so a
// project under <tmp>/home sits beside the Claude folder, as a real one does.
// No case names the real home folder (PACT-114).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { git, install, installInProcess, makeRepo, passed, refused, sharedRepo, WIN, wrapCheck } from './install-harness.mjs';
import { skipUnlessLinuxCi } from './text.mjs';
import { longTmp, tempDir } from './tree.mjs';

const sha256 = b => createHash('sha256').update(b).digest('hex');
const RULES = ['.claude', 'rules', 'pact-project.md'];
const RECORD = ['.claude', 'rules', 'pact-project.record.json'];
const FOLD = WIN || process.platform === 'darwin';
const under = (inner, outer) => {
  const f = s => (FOLD ? s.toLowerCase() : s);
  const a = f(inner).split(sep).filter(Boolean);
  const b = f(outer).split(sep).filter(Boolean);
  return b.length <= a.length && b.every((s, i) => s === a[i]);
};

/** A throwaway <tmp>/home, a home folder holding .claude. */
function layout(t) {
  const root = tempDir(t, 'pact-proj-');
  const homeDir = join(root, 'home');
  const ch = join(homeDir, '.claude');
  mkdirSync(ch, { recursive: true });
  return { root, homeDir, ch };
}

const projectJson = n => `{"schema": 1, "settings": {"usage-pause": ${n}}}\n`;

/** A project folder at `p` whose configuration sets the usage pause to `n`. */
function projectAt(p, n = 60) {
  mkdirSync(join(p, '.claude'), { recursive: true });
  writeFileSync(join(p, '.claude', 'pact-config.json'), projectJson(n));
  return p;
}

function userFile(homeDir, n) {
  mkdirSync(join(homeDir, '.pact'), { recursive: true });
  writeFileSync(join(homeDir, '.pact', 'config.json'), `{"schema": 1, "settings": {"usage-pause": ${n}}}\n`);
}

const projOptions = (proj, { apply = false, extra = [], ...rest } = {}) => ({ apply, extra: ['--project-folder', proj, ...extra], ...rest });
const projInstall = (repo, homeDir, proj, opts?) => installInProcess(repo, homeDir, projOptions(proj, opts));
/** projInstall through the real bootstrap. */
const projInstallSpawned = (repo, homeDir, proj, opts?) => install(repo, homeDir, projOptions(proj, opts));

function projectHash(r) {
  const m = /^ {2}rendered project rules file: sha256 ([0-9a-f]{64})\r?$/m.exec(r.stdout);
  assert.ok(m, r.out);
  return m[1];
}

/** Every entry under `dir`, by kind, with each file's hash; links are recorded, never followed. */
function snapshot(dir) {
  const out = [];
  const walk = d => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const st = lstatSync(p);
      const rel = p.slice(dir.length);
      if (st.isSymbolicLink()) out.push(`link ${rel}`);
      else if (st.isDirectory()) {
        out.push(`dir ${rel}`);
        walk(p);
      } else if (!st.isFile()) out.push(`special ${rel}`); // never read: a named pipe would block
      else out.push(`file ${rel} ${sha256(readFileSync(p))}`);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

/** The project rules file the tests expect, for the usage pause at `n`. */
function expectedRules(n) {
  return [
    '# Pact settings for this project',
    '',
    "The pact's installer wrote this file from this project's pact configuration. Each line can only make the pact stricter here.",
    '',
    `- **Usage pause.** In this project, it's a checkpoint when the weekly limit is above ${n}% or above the line in my user rules, whichever is lower.`,
    '',
  ].join('\n');
}

/** Plant a file link, or skip when this system can't make one. */
function fileLink(t, target, at) {
  try {
    symlinkSync(target, at, 'file');
    return true;
  } catch {
    t.skip('cannot create a file link here (not run)');
    return false;
  }
}

// ------------------------------------------------------------ projects that install

// PACT-443 C2, C4
test('a project nested under the throwaway home installs: only its rules file and record, the home untouched', async t => {
  const repo = sharedRepo();
  const { homeDir } = layout(t);
  userFile(homeDir, 90);
  const proj = projectAt(join(homeDir, 'proj'), 80);
  // The team's own files for Codex and Antigravity, which the install never touches.
  for (const [dir, name] of [['.', 'AGENTS.md'], ['.codex', 'config.toml'], ['.agents', 'team.md']]) {
    mkdirSync(join(proj, dir), { recursive: true });
    writeFileSync(join(proj, dir, name), "# the team's own\n");
  }
  const homeBefore = snapshot(homeDir).filter(e => !e.includes(`${sep}proj`));
  const projBefore = snapshot(proj);

  const dry = await projInstall(repo, homeDir, proj);
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.stdout, /^ {2}rules file \.claude\/rules\/pact-project\.md: would be written \(new\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^Check: passed on commit /m, dry.out);
  assert.deepEqual(snapshot(proj), projBefore, 'a dry run writes nothing');
  assert.doesNotMatch(dry.stdout, /^project\| ROOT /m, 'the real path is never shown');
  const hash = projectHash(dry);
  const line = dry.stdout.split(/\r?\n/).find(l => l.includes(' --apply --commit '));
  assert.ok(line.includes(`--project-folder '${proj}'`) && line.endsWith(`--rendered-hash ${hash}`), dry.out);

  const r = await projInstall(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', hash] });
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^Installed commit [0-9a-f]{40} with configuration [0-9a-f]{12} into the project folder; all files verified\.\r?$/m, r.out);
  for (const rel of [RULES, RECORD]) assert.ok(r.stdout.split(/\r?\n/).includes(`OK       ${rel.join('/')}`), r.out);
  const rules = readFileSync(join(proj, ...RULES));
  assert.equal(rules.toString('utf8'), expectedRules(80));
  assert.equal(sha256(rules), hash);
  const record = JSON.parse(readFileSync(join(proj, ...RECORD), 'utf8'));
  assert.deepEqual(Object.keys(record), ['file', 'sha256']);
  assert.equal(record.file, 'pact-project.md');
  assert.equal(record.sha256, hash);
  const after = snapshot(proj);
  assert.deepEqual(projBefore.filter(e => !after.includes(e)), [], 'nothing is taken out or changed');
  const added = after.filter(e => !projBefore.includes(e));
  assert.deepEqual(added.map(e => e.split(' ').slice(0, 2).join(' ')), [
    `dir ${sep}.claude${sep}rules`,
    `file ${sep}.claude${sep}rules${sep}pact-project.md`,
    `file ${sep}.claude${sep}rules${sep}pact-project.record.json`,
  ]);
  assert.deepEqual(snapshot(homeDir).filter(e => !e.includes(`${sep}proj`)), homeBefore, 'nothing is installed in the home folder');

  // Again: the recorded file may be replaced, and a same render reads unchanged.
  const again = await projInstall(repo, homeDir, proj);
  assert.equal(again.code, 0, again.out);
  assert.match(again.stdout, /^ {2}rules file \.claude\/rules\/pact-project\.md: unchanged\r?$/m, again.out);
  writeFileSync(join(proj, '.claude', 'pact-config.json'), projectJson(70));
  const next = await projInstall(repo, homeDir, proj);
  assert.match(next.stdout, /would replace the existing file its record names .*not proof the pact wrote it/, next.out);
  const r2 = await projInstall(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', projectHash(next)] });
  assert.equal(r2.code, 0, r2.out);
  assert.equal(readFileSync(join(proj, ...RULES), 'utf8'), expectedRules(70));
});

// #262 C21, C22: a project's own qualities list installs, and its dry run leads with the security-defaults line.
test('a project with only a qualities list installs its table, and the dry run names it before every other warning', async t => {
  const repo = sharedRepo();
  const { homeDir } = layout(t);
  const proj = join(homeDir, 'proj');
  mkdirSync(join(proj, '.claude'), { recursive: true });
  writeFileSync(join(proj, '.claude', 'pact-config.json'), `${JSON.stringify({ schema: 1, qualities: [{ quality: 'Security', measure: 'ASVS 5.0 level 2', lenses: ['adversarial-lens', 'data-lens'] }] })}\n`);
  const dry = await projInstall(repo, homeDir, proj);
  assert.equal(dry.code, 0, dry.out);
  const lines = dry.stdout.replaceAll('\r\n', '\n').split('\n');
  const at = lines.findIndex(l => l.includes('SECURITY DEFAULTS'));
  assert.equal(lines[at], "WARN: SECURITY DEFAULTS: the project configuration sets its own qualities list (1 row), which takes the place of yours in this project; read its rows in the project's .claude/pact-config.json before you install.", dry.out);
  assert.equal(lines.findIndex(l => l.includes('WARN')), at, 'no warning comes before it');
  const r = await projInstall(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', projectHash(dry)] });
  assert.equal(r.code, 0, r.out);
  assert.match(readFileSync(join(proj, ...RULES), 'utf8'), /^\| Security \| ASVS 5\.0 level 2 \| `adversarial-lens`, `data-lens` \|$/m);
  // #288 C11: with its own qualities and no costLimits, the home Cost limits bind none of them there; the dry run says so, once.
  assert.equal(lines[at + 1], "NOTE: the project configuration sets its own qualities list and no Cost limits, so none of its qualities names your Cost limits and they limit the review itself there; add costLimits, and name them in the enoughCosts of each quality they should hold back.", dry.out);
  assert.equal(lines.filter(l => l.startsWith('NOTE: the project configuration sets its own qualities')).length, 1, 'the note shows once');
});

// #288 C10, C13: a project with its own Cost limits installs end to end; the dry run names them with their row count and has no note.
test('a project with a qualities list and costLimits installs both tables, and the dry run names the Cost limits with their row count', async t => {
  const repo = sharedRepo();
  const { homeDir } = layout(t);
  const proj = join(homeDir, 'proj');
  mkdirSync(join(proj, '.claude'), { recursive: true });
  const config = {
    schema: 1,
    qualities: [{ quality: 'Security', measure: 'ASVS 5.0 level 1', lenses: ['adversarial-lens'], enough: 'ASVS L1', enoughCosts: ['Hardening'] }],
    // Nine rows, the cap: the render and the installer's one-digit count both take the top of the range.
    costLimits: [{ cost: 'Hardening', counted: 'Guards beyond the threat model', limit: '0', atLimit: 'Reported, never built unasked' }, { cost: 'Tests added' }, ...Array.from({ length: 7 }, (_, i) => ({ cost: 'Cost ' + (i + 3) }))],
  };
  // Not a template: the changed tier's string-literal scan (#151) loses its place after a multi-line one here, and stops tying this file to the agents.
  writeFileSync(join(proj, '.claude', 'pact-config.json'), JSON.stringify(config) + '\n');
  const dry = await projInstall(repo, homeDir, proj);
  assert.equal(dry.code, 0, dry.out);
  const lines = dry.stdout.replaceAll('\r\n', '\n').split('\n');
  const at = lines.findIndex(l => l.includes('SECURITY DEFAULTS'));
  assert.equal(lines[at], "WARN: SECURITY DEFAULTS: the project configuration sets its own qualities list (1 row) and its own Cost limits (9 rows), which take the place of yours in this project; read its rows in the project's .claude/pact-config.json before you install.", dry.out);
  assert.equal(lines.findIndex(l => l.includes('WARN')), at, 'no warning comes before it');
  assert.ok(!dry.stdout.includes('NOTE: the project configuration sets its own qualities'), 'Cost limits are set: no note');
  // #299 C5, #377 C5: only row 1 is named, so one NOTE line names the other eight rows by position; the install still goes ahead.
  const unnamed = lines.filter(l => l.includes('named by no quality'));
  assert.deepEqual(unnamed, ["  NOTE: the project configuration's Cost limits rows 2, 3, 4, 5, 6, 7, 8 and 9 are named by no quality's enoughCosts, so they limit the review itself in this project; to hold back a quality's lenses instead, name each in that quality's enoughCosts in the project's .claude/pact-config.json."], dry.out);
  const named = { ...config, qualities: [{ ...config.qualities[0], enoughCosts: config.costLimits.map(c => c.cost) }] };
  writeFileSync(join(proj, '.claude', 'pact-config.json'), JSON.stringify(named) + '\n');
  const allNamed = await projInstall(repo, homeDir, proj);
  assert.equal(allNamed.code, 0, allNamed.out);
  assert.ok(!allNamed.stdout.includes('named by no quality'), 'every row named: no note');
  writeFileSync(join(proj, '.claude', 'pact-config.json'), JSON.stringify(config) + '\n');
  const r = await projInstall(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', projectHash(dry)] });
  assert.equal(r.code, 0, r.out);
  const rules = readFileSync(join(proj, ...RULES), 'utf8');
  assert.match(rules, /^\| Security \| ASVS 5\.0 level 1 \| `adversarial-lens` \| ASVS L1 · Hardening \|$/m);
  assert.match(rules, /^\| Hardening \| Guards beyond the threat model \| 0 \| Reported, never built unasked \|$/m);
  assert.match(rules, /^\| Tests added \|  \|  \|  \|$/m);
  assert.equal(sha256(Buffer.from(rules)), projectHash(dry));
});

test('siblings whose names share a prefix with the Claude folder install', async t => {
  const repo = sharedRepo();
  const { root, homeDir } = layout(t);
  const dotClaude2 = projectAt(join(homeDir, '.claude2'));
  const r = await projInstall(repo, homeDir, dotClaude2, { apply: true, extra: ['--rendered-hash', projectHash(await projInstall(repo, homeDir, dotClaude2))] });
  assert.equal(r.code, 0, r.out);
  assert.ok(existsSync(join(dotClaude2, ...RULES)));
  // A home folder <tmp>/kh beside a project <tmp>/kh2.
  const kh = join(root, 'kh');
  mkdirSync(kh);
  const kh2 = projectAt(join(root, 'kh2'));
  const r2 = await projInstall(repo, kh, kh2);
  assert.equal(r2.code, 0, r2.out);
});

// ------------------------------------------------------------ refusals with nothing written

test('bad case: a project install with no project file refuses, saying there is no project configuration', async t => {
  const repo = sharedRepo();
  const { homeDir } = layout(t);
  const proj = join(homeDir, 'proj');
  mkdirSync(join(proj, '.claude'), { recursive: true });
  const r = await projInstall(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)] });
  refused(r);
  assert.match(r.stdout, /there is no project configuration/, r.out);
  assert.deepEqual(snapshot(proj), [`dir ${sep}.claude`]);
});

test('bad case: -Apply on a project install with no hash, a wrong hash or a cut-short hash refuses, with nothing written', async t => {
  const repo = sharedRepo();
  const { homeDir } = layout(t);
  const proj = projectAt(join(homeDir, 'proj'));
  const hash = projectHash(await projInstall(repo, homeDir, proj));
  const before = snapshot(proj);
  for (const extra of [[], ['--rendered-hash', 'b'.repeat(64)], ['--rendered-hash', hash.slice(0, 12)]]) {
    const r = await projInstall(repo, homeDir, proj, { apply: true, extra });
    refused(r);
    // The Node install words this refusal as a home install does; the run's first line shows it was the project branch.
    assert.match(r.stdout, /^Project install from commit /m, r.out);
    assert.match(r.stdout, extra.length ? /^REFUSED: the hash given with --rendered-hash/m : /^REFUSED: a configuration applies, so --apply needs/m, r.out);
  }
  assert.deepEqual(snapshot(proj), before);
});

test('bad case: -Apply on a project install from a dirty tree refuses, with nothing written', async t => {
  const repo = makeRepo(t);
  const { homeDir } = layout(t);
  const proj = projectAt(join(homeDir, 'proj'));
  const hash = projectHash(await projInstall(repo, homeDir, proj));
  const before = snapshot(proj);
  writeFileSync(join(repo, 'stray'), 'x');
  refused(await projInstall(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', hash] }), /the working tree is not clean/);
  assert.deepEqual(snapshot(proj), before);
});

test('a project dry run counts the work folders a hard stop left', async t => {
  const { homeDir } = layout(t);
  const tmp = tempDir(t, 'pact-tmp-');
  mkdirSync(join(tmp, 'pact-install-left'));
  const r = await projInstall(sharedRepo(), homeDir, projectAt(join(homeDir, 'proj')), { env: { TEMP: tmp, TMP: tmp, TMPDIR: tmp } });
  passed(r);
  assert.match(r.stdout, /^NOTE: 1 other pact-install-\* folder\(s\) in the temp folder/m);
});

test('bad case: a project configuration changed after the dry run refuses, with nothing written', async t => {
  const repo = sharedRepo();
  const { homeDir } = layout(t);
  const proj = projectAt(join(homeDir, 'proj'), 60);
  const hash = projectHash(await projInstall(repo, homeDir, proj));
  writeFileSync(join(proj, '.claude', 'pact-config.json'), projectJson(50));
  const r = await projInstall(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', hash] });
  refused(r);
  assert.ok(!existsSync(join(proj, '.claude', 'rules')));
});

// ------------------------------------------------------------ containment

/** Run a containment case: plant, then -Apply; refused, the project and the outside folder unchanged. */
async function containment(t, plant, why) {
  const repo = sharedRepo();
  const { root, homeDir } = layout(t);
  const proj = projectAt(join(homeDir, 'proj'));
  const outside = join(root, 'outside');
  mkdirSync(outside);
  if (plant(proj, outside) === false) return;
  const before = [snapshot(proj), snapshot(outside)];
  const r = await projInstall(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)] });
  refused(r);
  if (why) assert.match(r.stdout, why, r.out);
  assert.deepEqual([snapshot(proj), snapshot(outside)], before, 'nothing was written');
}

test('bad case: a linked rules folder refuses, with nothing written outside the project', async t => {
  await containment(t, (proj, outside) => symlinkSync(outside, join(proj, '.claude', 'rules'), 'junction'), /project\| FAIL project-link: the project's \.claude\/rules folder is a link/);
});

// The runner tests the project's paths for links itself, after the project
// module has (S7, J2): a link that appears once the module has checked is
// refused by the runner's own test, under its own rule.
test('bad case: a link that appears after the project module checked is refused by the runner', async t => {
  const target = tempDir(t, 'pact-proj-target-');
  const repo = makeRepo(t, root => wrapCheck(root, 'project-core', { after: `if (argv[0] === 'check') fs.symlinkSync(${JSON.stringify(target)}, argv[1] + '/.claude/rules', 'junction');` }));
  const { homeDir } = layout(t);
  const r = await installInProcess(repo, homeDir, { extra: ['--project-folder', projectAt(join(homeDir, 'proj'))] });
  refused(r, /^REFUSED: a project path is a link or other reparse point, or could not be read: \.claude\/rules\./m);
  assert.match(r.stdout, /^project\| RESULT: pass$/m, 'the project module passed first');
  assert.deepEqual(readdirSync(target), []);
});

test('bad case: a linked .claude folder refuses', async t => {
  await containment(t, (proj, outside) => {
    rmSync(join(proj, '.claude'), { recursive: true });
    projectAt(outside);
    symlinkSync(join(outside, '.claude'), join(proj, '.claude'), 'junction');
  }, /FAIL project-link: the project's \.claude folder is a link/);
});

test('bad case: a linked rules file refuses', async t => {
  await containment(t, (proj, outside) => {
    mkdirSync(join(proj, '.claude', 'rules'));
    writeFileSync(join(outside, 'victim.md'), 'theirs\n');
    return fileLink(t, join(outside, 'victim.md'), join(proj, ...RULES));
  }, /pact-project\.md is a link/);
});

test('bad case: a pre-existing rules file with no record refuses', async t => {
  await containment(t, proj => {
    mkdirSync(join(proj, '.claude', 'rules'));
    writeFileSync(join(proj, ...RULES), 'the repo\'s own rules\n');
  }, /FAIL project-unrecorded: /);
});

test('bad case: a pre-existing rules file whose record names another file refuses', async t => {
  await containment(t, proj => {
    mkdirSync(join(proj, '.claude', 'rules'));
    writeFileSync(join(proj, ...RULES), 'x\n');
    writeFileSync(join(proj, ...RECORD), JSON.stringify({ file: '../../CLAUDE.md', sha256: sha256('x\n') }));
  }, /FAIL project-record: /);
});

test('bad case: a linked configuration file refuses', async t => {
  await containment(t, (proj, outside) => {
    writeFileSync(join(outside, 'pact-config.json'), projectJson(60));
    rmSync(join(proj, '.claude', 'pact-config.json'));
    return fileLink(t, join(outside, 'pact-config.json'), join(proj, '.claude', 'pact-config.json'));
  }, /FAIL project-link: the project configuration file is a link/);
});

test('bad case: a linked record refuses', async t => {
  await containment(t, (proj, outside) => {
    mkdirSync(join(proj, '.claude', 'rules'));
    writeFileSync(join(outside, 'record.json'), '{}\n');
    return fileLink(t, join(outside, 'record.json'), join(proj, ...RECORD));
  }, /pact-project\.record\.json is a link/);
});

for (const [which, why] of [
  ['configuration', /FAIL project-file: \.claude\/pact-config\.json: the project configuration file is not a regular file/],
  ['record', /FAIL project-file: pact-project\.record\.json is not a regular file/],
]) {
  test(`bad case: a special-file ${which} refuses`, { skip: WIN && 'Windows has no named pipes in the file system to plant (not run)' }, async t => {
    await containment(t, proj => {
      const at = which === 'record' ? join(proj, ...RECORD) : join(proj, '.claude', 'pact-config.json');
      if (which === 'record') mkdirSync(join(proj, '.claude', 'rules'));
      else rmSync(at);
      const r = spawnSync('mkfifo', [at]);
      if (r.status !== 0) {
        // #311: an image without mkfifo fails here on Linux CI rather than skip.
        skipUnlessLinuxCi(t, 'mkfifo is not available (not run)');
        return false;
      }
    }, why);
  });
}

test('bad case: a rules file that no longer matches its record refuses, saying how to recover', async t => {
  await containment(t, proj => {
    mkdirSync(join(proj, '.claude', 'rules'));
    writeFileSync(join(proj, ...RULES), 'edited\n');
    writeFileSync(join(proj, ...RECORD), JSON.stringify({ file: 'pact-project.md', sha256: sha256('written\n') }));
  }, /is not the file its record names: it was edited, or an earlier write stopped partway\. If the pact wrote it, delete it and pact-project\.record\.json, then install again/);
});

// PACT-446 C1, C2: a team commits the settings, and git converts them on a teammate's clone.
test('a clone that converts line endings installs again, and a real edit in it still refuses', async t => {
  const repo = sharedRepo();
  const { root, homeDir } = layout(t);
  const proj = projectAt(join(root, 'team'));
  const first = await projInstall(repo, homeDir, proj);
  assert.equal((await projInstall(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', projectHash(first)] })).code, 0);
  git(proj, 'init', '-q');
  git(proj, 'config', 'core.autocrlf', 'false');
  git(proj, 'add', '-A');
  git(proj, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'settings');
  git(root, 'clone', '-q', '-c', 'core.autocrlf=true', 'team', 'clone');
  const clone = join(root, 'clone');
  const converted = readFileSync(join(clone, ...RULES), 'utf8');
  assert.equal(converted, expectedRules(60).replaceAll('\n', '\r\n'), 'the clone converted the file');

  const dry = await projInstall(repo, homeDir, clone);
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.stdout, /^ {2}rules file \.claude\/rules\/pact-project\.md: unchanged\r?$/m, dry.out);
  writeFileSync(join(clone, ...RULES), converted.replace('60%', '90%'));
  refused(await projInstall(repo, homeDir, clone), /is not the file its record names: it was edited/);

  writeFileSync(join(clone, ...RULES), converted);
  const r = await projInstall(repo, homeDir, clone, { apply: true, extra: ['--rendered-hash', projectHash(dry)] });
  assert.equal(r.code, 0, r.out);
  assert.equal(readFileSync(join(clone, ...RULES), 'utf8'), expectedRules(60), 'written back with LF');
});

// ------------------------------------------------------------ home-folder relations

/** -Apply on the project `proj` (and its trailing-separator spelling); each refuses with the home-folder rule and nothing written under `watch`. */
async function relation(t, repo, homeDir, proj, watch, why) {
  for (const spelled of [proj, `${proj}${sep}`]) {
    const before = snapshot(watch);
    const r = await projInstall(repo, homeDir, spelled, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)] });
    refused(r);
    assert.match(r.stdout, why, r.out);
    assert.deepEqual(snapshot(watch), before, 'nothing was written');
  }
}

const NAMED_CLAUDE = /FAIL project-home: the project folder is the Claude folder in the home folder named for this install, holds it, or is inside it/;
const NAMED_HOME = /FAIL project-home: the project folder is the home folder named for this install, or holds it/;

test('bad case: a project equal to the Claude folder refuses', async t => {
  const repo = sharedRepo();
  const { root, homeDir, ch } = layout(t);
  projectAt(ch);
  await relation(t, repo, homeDir, ch, root, NAMED_CLAUDE);
});

test('bad case: a project holding the Claude folder refuses', async t => {
  const repo = sharedRepo();
  const { root, homeDir } = layout(t);
  projectAt(homeDir);
  await relation(t, repo, homeDir, homeDir, root, NAMED_HOME);
});

test('bad case: a project inside the Claude folder refuses', async t => {
  const repo = sharedRepo();
  const { root, homeDir, ch } = layout(t);
  const proj = projectAt(join(ch, 'proj'));
  await relation(t, repo, homeDir, proj, root, NAMED_CLAUDE);
});

/** A new folder outside the real home folder: under the temp folder when that is outside it, else under ProgramData on Windows; null when neither can be made. */
function outsideHome(t) {
  const bases = [longTmp(), WIN ? process.env.ProgramData : null].filter(b => b && !under(b, homedir()));
  for (const b of bases) {
    try {
      const d = mkdtempSync(join(b, 'pact-proj-'));
      t.after(() => rmSync(d, { recursive: true, force: true }));
      return d;
    } catch {}
  }
  return null;
}

test('bad case: a project holding the home folder named with --home, outside your own home folder, refuses', async t => {
  const root = outsideHome(t);
  if (!root) {
    t.skip('no folder outside the home folder can be made here (not run)');
    return;
  }
  const repo = sharedRepo();
  const homeDir = join(root, 'home');
  mkdirSync(join(homeDir, '.claude'), { recursive: true });
  projectAt(homeDir);
  assert.ok(!under(homeDir, homedir()));
  await relation(t, repo, homeDir, homeDir, root, NAMED_HOME);
});

// ------------------------------------------------------------ git and Node stay out of the project

test('git is never pointed at the project folder', t => {
  const repo = sharedRepo();
  const { root, homeDir } = layout(t);
  const proj = projectAt(join(homeDir, 'proj'));
  const marker = join(root, 'fsmonitor-ran');
  const hook = join(root, 'mark.cjs');
  writeFileSync(hook, `require('fs').writeFileSync(${JSON.stringify(marker)}, 'x');\n`);
  git(proj, 'init', '-q');
  git(proj, 'config', 'core.fsmonitor', `node "${hook.replace(/\\/g, '/')}"`);
  // Control: git pointed at the folder runs the hook.
  spawnSync('git', ['-C', proj, 'status'], { encoding: 'utf8' });
  assert.ok(existsSync(marker), 'control: the fsmonitor hook runs when git is pointed at the project');
  rmSync(marker);
  const r = projInstallSpawned(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', projectHash(projInstallSpawned(repo, homeDir, proj))] });
  assert.equal(r.code, 0, r.out);
  assert.ok(!existsSync(marker), 'git ran against the project folder');
});

test('Node never runs with the project folder as its working folder', t => {
  const { root, homeDir } = layout(t);
  // The checks run in-process in the install's runner (S3), so each logs the runner's working folder.
  const log = join(root, 'cwd.log');
  const repo = makeRepo(t, r => {
    for (const core of ['render-core', 'project-core', 'seam-a-core']) wrapCheck(r, core, { before: `fs.appendFileSync(${JSON.stringify(log)}, process.cwd() + '\\n');` });
  });
  const proj = projectAt(join(homeDir, 'proj'));
  const r = projInstallSpawned(repo, homeDir, proj, { apply: true, extra: ['--rendered-hash', projectHash(projInstallSpawned(repo, homeDir, proj))] });
  assert.equal(r.code, 0, r.out);
  const cwds = readFileSync(log, 'utf8').trim().split('\n');
  // Two renders, the project check and its write, and seam A.
  assert.ok(cwds.length >= 5, `each check logged its folder: ${cwds.length}`);
  for (const c of cwds) assert.ok(!under(c, proj), `a Node run had the project as its working folder: ${c}`);
});
