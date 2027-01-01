// The install harness's in-process installs (PACT-306): installInProcess gives
// what install()'s real bootstrap gives, loads a fresh runner for each install,
// falls back to the bootstrap for a dirty tree, and starts one git process and
// no node process for an install of a commit it has staged.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { BOOT_AGAIN, BOOT_KEEP, BOOT_NPM_KEEP, BOOT_PARTIAL, BOOT_REFRESH_DROP, BOOT_REFRESH_RE, BOOT_STAGED, applyBound, applyBoundInProcess, bootStaged, git, home, inProcessGitStarts, inProcessStrips, install, installInProcess, makeRepo, passed, refused, sharedRepo, starts } from './install-harness.mts';
import { isStaged } from '../install-request.mts';
import { REPO } from './text.mts';

// The leftover-folder note counts other test files' work folders, which come and go; a backup is named by the time.
const steady = (r, h) => ({ code: r.code, stdout: r.stdout.replace(/^NOTE: \d+ other pact-install-\* folder\(s\).*\n/gm, '').replace(/\.pact\/backups\/\d{8}T\d{9}Z-/g, '.pact/backups/<time>-').split(h).join('<home>') });

test('C1: a dry run, an apply and a refusal print what the bootstrap prints', async t => {
  const repo = sharedRepo();
  const [a, b] = [home(t), home(t)];
  assert.deepEqual(steady(await installInProcess(repo, a), a), steady(install(repo, b), b));
  const [c, d] = [home(t), home(t)];
  const inProc = await applyBoundInProcess(repo, c);
  assert.equal(inProc.code, 0, inProc.out);
  assert.deepEqual(steady(inProc, c), steady(applyBound(repo, d), d));
  const bad = await installInProcess(repo, repo);
  assert.equal(bad.code, 1);
  assert.deepEqual(steady(bad, repo), steady(install(repo, repo), repo));
});

// A runner that stops without a RESULT line: the bootstrap's own REFUSED and NEXT lines, before and after it began writing.
const stopAt = (from, to) => root => {
  const p = join(root, 'gates', 'install-run.mts');
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(from).length, 2, from);
  writeFileSync(p, s.replace(from, () => to));
};

test('C1: a runner that ends with no RESULT line gets the bootstrap\'s refusal, before and after CHECKS DONE', async t => {
  const early = makeRepo(t, stopAt('async function main() {', 'async function main() {\n  return;'));
  const [a, b] = [home(t), home(t)];
  const r = await installInProcess(early, a);
  assert.equal(r.code, 1, r.out);
  assert.deepEqual(steady(r, a), steady(install(early, b), b));
  const late = makeRepo(t, stopAt("\n  say('CHECKS DONE');\n  return true;\n", "\n  say('CHECKS DONE');\n  return;\n"));
  const [c, d] = [home(t), home(t)];
  const w = await applyBoundInProcess(late, c);
  assert.match(w.stdout, /REFUSED: the install runner failed after it began writing/, w.out);
  assert.deepEqual(steady(w, c), steady(applyBound(late, d), d));
});

test('C2: each install loads the runner afresh, even for the same commit', async t => {
  const counted = root => {
    const p = join(root, 'gates', 'install-run.mts');
    writeFileSync(p, readFileSync(p, 'utf8').replace('async function main() {', "globalThis.pactLoads = (globalThis.pactLoads ?? 0) + 1;\nasync function main() {\n  say(`LOADS ${globalThis.pactLoads}`);"));
  };
  const repo = makeRepo(t, counted);
  const first = await installInProcess(repo, home(t));
  const second = await installInProcess(repo, home(t));
  const n = r => Number(/^LOADS (\d+)$/m.exec(r.stdout)[1]);
  assert.equal(n(second), n(first) + 1, second.out);
});

test('C2: each install loads its own repo\'s runner, never one loaded before', async t => {
  const plant = mark => root => {
    const p = join(root, 'gates', 'install-run.mts');
    writeFileSync(p, readFileSync(p, 'utf8').replace('async function main() {', `async function main() {\n  say('${mark}');`));
  };
  for (const mark of ['PLANTED ONE', 'PLANTED TWO']) {
    const r = await installInProcess(makeRepo(t, plant(mark)), home(t));
    assert.match(r.stdout, new RegExp(`^${mark}$`, 'm'), r.out);
    assert.equal(r.stdout.match(/^PLANTED /gm).length, 1, r.out);
  }
});

// PACT-326: each repo is installed clean first, so the harness has kept its clean answer; the edit must still be seen.
test('C3: a tree made dirty after a clean install, untracked or modified, takes the real bootstrap', async t => {
  const untracked = makeRepo(t);
  const modified = makeRepo(t);
  const sameSize = makeRepo(t);
  for (const repo of [untracked, modified, sameSize]) passed(await installInProcess(repo, home(t)));
  writeFileSync(join(untracked, 'untracked.txt'), 'x');
  writeFileSync(join(modified, 'AGENTS.md'), 'changed\n', { flag: 'a' });
  // One byte flipped: the size stays, so only the change time tells the cache.
  const agents = readFileSync(join(sameSize, 'AGENTS.md'));
  agents[0] ^= 1;
  writeFileSync(join(sameSize, 'AGENTS.md'), agents);
  for (const repo of [untracked, modified, sameSize]) {
    const before = starts();
    const r = await installInProcess(repo, home(t));
    assert.equal(starts(), before + 1, repo);
    assert.match(r.stdout, /RESULT: (pass|refused)\n$/);
  }
});

test('C3: an option the bootstrap\'s own process acts on takes the real bootstrap, and refuses as it does', async t => {
  const repo = sharedRepo();
  for (const opts of [{ env: { GIT_DIR: join(repo, '.git') } }, { path: [dirname(process.execPath)] }]) {
    const before = starts();
    const r = await installInProcess(repo, home(t), opts);
    assert.equal(starts(), before + 1, JSON.stringify(opts));
    assert.equal(r.code, 1, r.out);
  }
});

test('C5: a staged commit\'s install, its tree unchanged, starts no git process and no node process', async t => {
  const repo = sharedRepo();
  await installInProcess(repo, home(t));
  const [git, node] = [inProcessGitStarts(), starts()];
  const r = await installInProcess(repo, home(t));
  assert.equal(r.code, 0, r.out);
  // The git count is the harness's own tally of its git calls; the node count is the starts the harness makes.
  assert.equal(inProcessGitStarts(), git);
  assert.equal(starts(), node);
});

// PACT-517: the harness keeps what Node made of each script, so a changed one must still be converted, and a bad one refused again.
test('a script is converted once for all installs, a changed one again and as it is now, and one that can\'t be refuses each time', async t => {
  const hook = ['pact', 'hooks', 'compact-handoff.mts'];
  const adding = line => makeRepo(t, root => writeFileSync(join(root, ...hook), `${readFileSync(join(root, ...hook), 'utf8')}\n${line}\n`));
  const placed = h => join(h, '.pact', 'hooks', 'compact-handoff.mjs');
  const [one, two] = [home(t), home(t)];
  passed(await applyBoundInProcess(sharedRepo(), one));
  const first = inProcessStrips();
  assert.ok(first > 0, 'the control: the first install converts');
  const copy = readFileSync(placed(one), 'utf8');
  writeFileSync(placed(one), '// changed in its home\n');
  passed(await applyBoundInProcess(sharedRepo(), two));
  assert.equal(inProcessStrips(), first);
  assert.equal(readFileSync(placed(two), 'utf8'), copy, 'the first home\'s edit stays there');
  const h = home(t);
  passed(await applyBoundInProcess(adding('export const planted = (a: string) => a;'), h));
  assert.equal(inProcessStrips(), first + 1, 'the one script that changed');
  assert.match(readFileSync(placed(h), 'utf8'), /^export const planted = \(a {8}\) => a;$/m);
  const bad = adding('enum Planted { A }');
  for (const n of [2, 3]) {
    refused(await installInProcess(bad, home(t)), /^REFUSED: the types in the commit's pact\/hooks\/compact-handoff\.mts could not be taken out\./m);
    assert.equal(inProcessStrips(), first + n);
  }
});

test('C4: the harness\'s copy of the bootstrap\'s lists, filter and next steps matches gates/install.mjs', () => {
  const boot = readFileSync(join(REPO, 'gates', 'install.mjs'), 'utf8');
  const list = name => JSON.parse(new RegExp(`^const ${name} = (\\[[^\\]]*\\]);$`, 'm').exec(boot)[1].replace(/'/g, '"'));
  assert.deepEqual(BOOT_KEEP, list('KEEP'));
  assert.deepEqual(BOOT_NPM_KEEP, list('NPM_KEEP'));
  assert.ok(boot.includes(`const AGAIN = '${BOOT_AGAIN}';`));
  assert.ok(boot.includes(`const PARTIAL = '${BOOT_PARTIAL}';`));
  assert.ok(boot.includes(`const STAGED = '${BOOT_STAGED}';`));
  assert.ok(boot.includes(`const REFRESH_RE = ${BOOT_REFRESH_RE};`));
  assert.ok(boot.includes(`const REFRESH_DROP = ${BOOT_REFRESH_DROP};`));
  const filter = /if \(!\((e\.rel === 'AGENTS\.md'.+)\)\) continue;/.exec(boot)[1].replaceAll('e.rel', 'rel');
  assert.ok(bootStaged.toString().includes(filter), `bootstrap filter: ${filter}`);
  // PACT-395: and it stages what the core's filter does, over every file git tracks in gates/.
  const tracked = git(REPO, 'ls-files', '-z', 'gates').split('\0').filter(Boolean);
  assert.deepEqual(tracked.filter(bootStaged), tracked.filter(isStaged));
});

// PACT-326: the npm stand-in writes, for each package pact/deps/package.json names, a folder that loads it by name
// from this checkout's tree. An installed home holds exactly those packages; every install's checks load them.
test('the npm stand-in installs one folder per package the manifest names, and no other', async t => {
  const h = home(t);
  passed(await applyBoundInProcess(sharedRepo(), h));
  const manifest = JSON.parse(readFileSync(join(REPO, 'pact', 'deps', 'package.json'), 'utf8'));
  const tree = join(h, '.pact', 'deps', 'node_modules');
  const names = readdirSync(tree).flatMap(n => (n.startsWith('@') ? readdirSync(join(tree, n)).map(m => `${n}/${m}`) : [n]));
  assert.deepEqual(names.sort(), Object.keys(manifest.dependencies).sort());
});

// Bad case: the stand-in writes only what the manifest names, so with a package taken out of it the install's
// checks cannot load it, and the install refuses, as it would with npm.
test('bad case: with yaml taken out of the manifest, the stand-in installs no yaml and the install refuses', async t => {
  const repo = makeRepo(t, root => {
    const p = join(root, 'pact', 'deps', 'package.json');
    const m = JSON.parse(readFileSync(p, 'utf8'));
    delete m.dependencies.yaml;
    writeFileSync(p, `${JSON.stringify(m, null, 2)}\n`);
  });
  const r = await installInProcess(repo, home(t));
  assert.equal(r.code, 1, r.out);
  // The check that loads yaml fails as a whole; the install's line names no package.
  assert.match(r.out, /^seam-a\| FAIL internal: the check itself failed$/m);
  assert.match(r.out, /^seam-a\| RESULT: fail$/m);
  assert.match(r.out, /^RESULT: refused$/m);
});
