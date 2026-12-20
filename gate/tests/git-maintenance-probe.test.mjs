// PACT-327 probe, removed before the PR goes ready: does a commit leave git's detached automatic maintenance
// changing .git/objects after it returns, as the cleaner fixture's copy met on macOS? Prints one PROBE line per arm.
// Counted reads, no waits; it fails only when the fixture's arm (maintenance off) sees a change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from './tree.mjs';

const RUNS = 40;
const READS = 400;

function arm(t, label, extra) {
  const cfg = join(tempDir(t, 'pact-probe327-cfg-'), 'gitconfig');
  writeFileSync(cfg, '');
  const env = { ...process.env, GIT_CONFIG_GLOBAL: cfg, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
  let changed = 0;
  const names = new Set();
  for (let i = 0; i < RUNS; i += 1) {
    const dir = tempDir(t, 'pact-probe327-');
    const git = (...args) => assert.equal(spawnSync('git', [...extra, ...args], { cwd: dir, env, encoding: 'utf8', timeout: 30_000 }).status, 0, args.join(' '));
    git('init', '-q', '-b', 'main');
    writeFileSync(join(dir, 'a.txt'), 'a\n');
    git('add', '.');
    git('commit', '-q', '-m', 'first');
    const first = readdirSync(join(dir, '.git', 'objects')).sort().join(',');
    for (let r = 0; r < READS; r += 1) {
      const now = readdirSync(join(dir, '.git', 'objects')).sort();
      if (now.join(',') !== first) {
        changed += 1;
        for (const n of now) if (!first.split(',').includes(n)) names.add(n);
        for (const n of first.split(',')) if (n && !now.includes(n)) names.add(`-${n}`);
        break;
      }
    }
  }
  const version = spawnSync('git', ['--version'], { encoding: 'utf8' }).stdout.trim();
  console.log(`PROBE 327 ${label}: ${version}; .git/objects changed after the commit returned in ${changed} of ${RUNS} runs; names [${[...names].join(' ')}]`);
  return changed;
}

test('PACT-327 probe: git maintenance after a commit, as git runs it by default and as the cleaner fixture runs it', { timeout: 300_000 }, t => {
  arm(t, 'default', []);
  assert.equal(arm(t, 'fixture', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0']), 0, 'the fixture arm sees no change');
});
