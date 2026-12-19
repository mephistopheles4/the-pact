// The install harness's in-process installs (PACT-306): installInProcess gives
// what install()'s real bootstrap gives, loads a fresh runner for each install,
// falls back to the bootstrap for a dirty tree, and starts one git process and
// no node process for an install of a commit it has staged.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BOOT_AGAIN, BOOT_KEEP, BOOT_NPM_KEEP, BOOT_PARTIAL, applyBound, applyBoundInProcess, bootStaged, home, inProcessGitStarts, install, installInProcess, makeRepo, sharedRepo, starts } from './install-harness.mjs';
import { REPO } from './text.mjs';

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

test('C2: each install loads its own repo\'s runner, never one loaded before', async t => {
  const plant = mark => root => {
    const p = join(root, 'gate', 'install-run.mjs');
    writeFileSync(p, readFileSync(p, 'utf8').replace('async function main() {', `async function main() {\n  say('${mark}');`));
  };
  for (const mark of ['PLANTED ONE', 'PLANTED TWO']) {
    const r = await installInProcess(makeRepo(t, plant(mark)), home(t));
    assert.match(r.stdout, new RegExp(`^${mark}$`, 'm'), r.out);
    assert.equal(r.stdout.match(/^PLANTED /gm).length, 1, r.out);
  }
});

test('C3: a dirty tree takes the real bootstrap', async t => {
  const repo = makeRepo(t);
  writeFileSync(join(repo, 'untracked.txt'), 'x');
  const before = starts();
  const r = await installInProcess(repo, home(t));
  assert.equal(starts(), before + 1);
  assert.match(r.stdout, /RESULT: (pass|refused)\n$/);
});

test('C5: a staged commit\'s install starts one git process and no node process', async t => {
  const repo = sharedRepo();
  await installInProcess(repo, home(t));
  const [git, node] = [inProcessGitStarts(), starts()];
  const r = await installInProcess(repo, home(t));
  assert.equal(r.code, 0, r.out);
  assert.equal(inProcessGitStarts(), git + 1);
  assert.equal(starts(), node);
});

test('C4: the harness\'s copy of the bootstrap\'s lists, filter and next steps matches gate/install.mjs', () => {
  const boot = readFileSync(join(REPO, 'gate', 'install.mjs'), 'utf8');
  const list = name => JSON.parse(new RegExp(`^const ${name} = (\\[[^\\]]*\\]);$`, 'm').exec(boot)[1].replace(/'/g, '"'));
  assert.deepEqual(BOOT_KEEP, list('KEEP'));
  assert.deepEqual(BOOT_NPM_KEEP, list('NPM_KEEP'));
  assert.ok(boot.includes(`const AGAIN = '${BOOT_AGAIN}';`));
  assert.ok(boot.includes(`const PARTIAL = '${BOOT_PARTIAL}';`));
  const filter = /if \(!\((e\.rel === 'AGENTS\.md'.+)\)\) continue;/.exec(boot)[1].replaceAll('e.rel', 'rel');
  assert.ok(bootStaged.toString().includes(filter), `bootstrap filter: ${filter}`);
});
