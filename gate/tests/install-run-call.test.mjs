// The install runner called as a function (PACT-305, ADR 0217). The bootstrap
// still spawns it; these tests hold that run() in a process gives what one
// spawned runner gives, twice in a row, and that a copy outside a stage refuses.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { git, home, nodeEnv, sharedRepo, spawnNodeInstall } from './install-harness.mjs';
import { REPO } from './text.mjs';

// The bootstrap's KEEP and NPM_KEEP (gate/install.mjs): what a spawned runner gets.
const ALLOWED = ['PATH', 'SystemRoot', 'windir', 'HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR', 'APPDATA', 'LOCALAPPDATA', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'npm_config_cache', 'npm_config_registry', 'npm_config_userconfig', 'http_proxy', 'https_proxy', 'no_proxy'];
const allowed = env => Object.fromEntries(Object.entries(env).filter(([k]) => ALLOWED.some(a => a.toLowerCase() === k.toLowerCase())));

// The staged set, as gate/install.mjs picks it.
const STAGED = rel => rel === 'AGENTS.md' || rel === 'docs/brand/scriptorium/scriptorium-mark.svg' || rel === 'examples/pact-config/builder.json' || (/^(builder|pact|familiars|gate|harnesses)\//.test(rel) && !rel.startsWith('gate/tests/'));

/** A work folder as the bootstrap makes one from `repo`'s clean HEAD: { work, commit }. */
function stageOf(t, repo) {
  const commit = git(repo, 'rev-parse', 'HEAD').trim();
  const work = mkdtempSync(join(tmpdir(), 'pact-install-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  restage(repo, work, commit);
  return { work, commit };
}

/** Fills the empty work folder `work` from `repo` at `commit`. */
function restage(repo, work, commit) {
  const listing = git(repo, 'ls-tree', '-r', '-z', '--full-tree', `${commit}^{tree}`);
  writeFileSync(join(work, 'tree'), listing);
  writeFileSync(join(work, 'reachable'), git(repo, 'rev-list', commit));
  const stage = join(work, 'stage');
  mkdirSync(stage);
  for (const rec of listing.split('\0')) {
    const rel = rec.split('\t')[1];
    if (rel && STAGED(rel)) cpSync(join(repo, ...rel.split('/')), join(stage, ...rel.split('/')));
  }
}

/** One in-process run: { code, out }. */
async function call(runner, argv, h) {
  let out = '';
  const { run } = await import(pathToFileURL(runner).href);
  const code = await run({ argv, env: allowed(nodeEnv()), write: s => { out += s; }, homedir: () => h });
  return { code, out };
}

test('run() twice in one process prints what one spawned runner prints (C2)', async t => {
  // A run writes into its stage, so each run gets its own, as the bootstrap gives it. The runner is
  // imported once, from the first stage; its work-folder check holds each run to that stage, so the
  // in-process runs reuse the spawned run's stage after it is made again.
  const repo = sharedRepo();
  const h = home(t);
  const { work, commit } = stageOf(t, repo);
  const runner = join(work, 'stage', 'gate', 'install-run.mjs');
  const argv = [work, commit, '0', '--', '--home', h];
  const spawned = spawnNodeInstall([runner, ...argv], { cwd: join(work, 'stage'), encoding: 'utf8', env: allowed(nodeEnv()), timeout: 180_000 });
  assert.equal(spawned.status, 0, spawned.stdout + spawned.stderr);
  assert.match(spawned.stdout, /RESULT: pass\n$/);
  const again = () => { rmSync(work, { recursive: true, force: true }); mkdirSync(work); restage(repo, work, commit); };
  // A refused call first, so the passing calls show its state (exit code, named release and home) is gone.
  again();
  const bad = await call(runner, [work, commit, '0', '--', '--home', repo], h);
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /RESULT: refused\n$/);
  again();
  const first = await call(runner, argv, h);
  again();
  const second = await call(runner, argv, h);
  // Other test files' installs run alongside, so the count of other work folders the leftover note names varies.
  const steady = r => ({ code: r.code, out: r.out.replace(/^NOTE: \d+ other pact-install-\* folder\(s\).*\n/gm, '') });
  assert.deepEqual(steady(first), steady({ code: 0, out: spawned.stdout }));
  assert.deepEqual(steady(second), steady(first));
});

test('run() from the repo\'s own copy refuses with its next step (C3)', async t => {
  const h = home(t);
  const r = await call(join(REPO, 'gate', 'install-run.mjs'), [join(tmpdir(), 'pact-install-none'), '0'.repeat(40), '0', '--', '--home', h], h);
  assert.equal(r.code, 1);
  assert.match(r.out, /^REFUSED: the install runner was not started by the install bootstrap.+\nNEXT: .+\nRESULT: refused\n$/);
});
