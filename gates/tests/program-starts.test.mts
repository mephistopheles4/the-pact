// PACT-517 C6: a test file off the list of those that may start a program is refused one at run time, through the preload the
// runner gives node. Each run below is of a copy in a folder of its own, with a list of its own.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { tempDir, writeTree } from './tree.mts';

const HERE = import.meta.dirname;
const own = (name: string) => readFileSync(join(HERE, '..', name), 'utf8');

/** Runs a test file `a.test.mts` holding `body` under the hook, as the runner does, where the list holds `listed`. */
function underHook(t, body: string, { listed = 'other.test.mts', full = false } = {}) {
  const dir = tempDir(t, 'pact-program-starts-');
  // Through hang-limits.mts, the preload the runner names (hang-limits.test.mts holds that).
  writeTree(dir, {
    ...Object.fromEntries(['tests/hang-limits.mts', 'tests/hang-watch.mts', 'tests/process-tree.mts', 'tests/wait.mts', 'tests/program-starts.mts', 'testlint/program-files.mts'].map(f => [f, own(f)])),
    'testlint/program-files.txt': `${listed}\n`,
    'tests/a.test.mts': `import * as cp from 'node:child_process';\nimport { test } from 'node:test';\nimport { promisify } from 'node:util';\nconst NODE = process.execPath;\n${body}\n`,
  });
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: '', PACT_TEST_FULL: full ? '1' : '' };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [`--import=${pathToFileURL(join(dir, 'tests', 'hang-limits.mts')).href}`, '--test', '--test-reporter=spec', join(dir, 'tests', 'a.test.mts')], { encoding: 'utf8', env, timeout: 120_000 });
  return { code: r.status, out: (r.stdout + r.stderr).replaceAll('\r\n', '\n') };
}

const CALLS = ["cp.spawn(NODE, ['-v'])", "cp.spawnSync(NODE, ['-v'])", "cp.exec('node -v')", "cp.execSync('node -v')", "cp.execFile(NODE, ['-v'])", "cp.execFileSync(NODE, ['-v'])", "cp.fork('x.mjs')", "promisify(cp.execFile)(NODE, ['-v'])"];

// PACT-517 C2 and C5.
test('bad case: every call that starts a program throws in a file that is not listed, and says what to do', t => {
  const r = underHook(t, CALLS.map((c, i) => `test('call ${i}', async () => { await ${c}; });`).join('\n'));
  assert.equal(r.code, 1, r.out);
  for (const i of CALLS.keys()) assert.match(r.out, new RegExp(`✖ call ${i} `), CALLS[i]);
  assert.match(r.out, /Error: a\.test\.mts started a program \(node[^)]*\), and is not on gates\/testlint\/program-files\.txt for this system\n\s*NEXT: \S/);
});

// PACT-517 C3.
test('bad case: the file fails at its end when our own code caught the refusal and every test in it passed', t => {
  const r = underHook(t, "test('swallowed', () => { try { cp.spawnSync('git', ['status']); } catch {} });");
  assert.match(r.out, /✔ swallowed /);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /REFUSED: a\.test\.mts started a program \(git\)/);
  // One started and caught as the process ends, after the check at the end has run.
  const late = underHook(t, "test('late', () => { process.on('exit', () => { try { cp.spawnSync('git', ['status']); } catch {} }); });");
  assert.match(late.out, /✔ late /);
  assert.equal(late.code, 1, late.out);
  assert.match(late.out, /REFUSED: a\.test\.mts started a program \(git\)/);
});

// PACT-517 C2 and C4.
test('a listed file starts programs as before, promisified ones too; a file that starts none passes unlisted, and fails listed', t => {
  const body = "test('real', async () => { const r = cp.spawnSync(NODE, ['-p', '6 * 7'], { encoding: 'utf8' }); const p = await promisify(cp.execFile)(NODE, ['-p', '6 * 7']); if (r.stdout.trim() !== '42' || p.stdout.trim() !== '42') throw new Error('no answer'); });";
  const r = underHook(t, body, { listed: 'a.test.mts', full: true });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /STARTS a\.test\.mts 2\n/);
  const none = underHook(t, "test('none', () => {});", { full: true });
  assert.equal(none.code, 0, none.out);
  // The line this system judges.
  const line = { win32: 'a.test.mts windows', darwin: 'a.test.mts macos' }[process.platform as string] ?? 'a.test.mts';
  const idle = underHook(t, "test('none', () => {});", { listed: line, full: true });
  assert.equal(idle.code, 1, idle.out);
  assert.match(idle.out, /REFUSED: a\.test\.mts is on gates\/testlint\/program-files\.txt and started no program\nNEXT: \S/);
});
