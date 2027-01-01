// PACT-517: a test of our own decision starts no program. program-starts.mts refuses one in a test file that is not on
// program-files.txt, and the list only shrinks. Each run below is of a copy in a folder of its own, with a list of its own.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { allProblems, mayStart, parseProgramFiles } from '../testlint/program-files.mts';
import { tempDir, writeTree } from './tree.mts';

const HERE = import.meta.dirname;
const own = (name: string) => readFileSync(join(HERE, '..', name), 'utf8');

/** Runs a test file `a.test.mts` holding `body` under the hook, as the runner does, where the list holds `listed`. */
function underHook(t, body: string, { listed = 'other.test.mts', full = false } = {}) {
  const dir = tempDir(t, 'pact-program-starts-');
  // Through hang-limits.mts, the preload the runner names (hang-limits.test.mts holds that).
  writeTree(dir, {
    ...Object.fromEntries(['tests/hang-limits.mts', 'tests/hang-watch.mts', 'tests/wait.mts', 'tests/program-starts.mts', 'testlint/program-files.mts'].map(f => [f, own(f)])),
    'testlint/program-files.txt': `${listed}\n`,
    'tests/a.test.mts': `import * as cp from 'node:child_process';\nimport { test } from 'node:test';\nimport { promisify } from 'node:util';\nconst NODE = process.execPath;\n${body}\n`,
  });
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: '', PACT_TEST_FULL: full ? '1' : '' };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [`--import=${pathToFileURL(join(dir, 'tests', 'hang-limits.mts')).href}`, '--test', '--test-reporter=spec', join(dir, 'tests', 'a.test.mts')], { encoding: 'utf8', env, timeout: 120_000 });
  return { code: r.status, out: (r.stdout + r.stderr).replaceAll('\r\n', '\n') };
}

const CALLS = ["cp.spawn(NODE, ['-v'])", "cp.spawnSync(NODE, ['-v'])", "cp.exec('node -v')", "cp.execSync('node -v')", "cp.execFile(NODE, ['-v'])", "cp.execFileSync(NODE, ['-v'])", "cp.fork('x.mjs')", "promisify(cp.execFile)(NODE, ['-v'])"];

test('bad case: every call that starts a program throws in a file that is not listed, and says what to do', t => {
  const r = underHook(t, CALLS.map((c, i) => `test('call ${i}', async () => { await ${c}; });`).join('\n'));
  assert.equal(r.code, 1, r.out);
  for (const i of CALLS.keys()) assert.match(r.out, new RegExp(`✖ call ${i} `), CALLS[i]);
  assert.match(r.out, /a\.test\.mts started a program \(node[^)]*\), and is not on gates\/testlint\/program-files\.txt for this system\n\s*NEXT: \S/);
});

test('bad case: the file fails at its end when our own code caught the refusal and every test in it passed', t => {
  const r = underHook(t, "test('swallowed', () => { try { cp.spawnSync('git', ['status']); } catch {} });");
  assert.match(r.out, /✔ swallowed /);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /REFUSED: a\.test\.mts started a program \(git\)/);
});

test('a listed file starts programs as before, promisified ones too; a file that starts none passes unlisted', t => {
  const body = "test('real', async () => { const r = cp.spawnSync(NODE, ['-p', '6 * 7'], { encoding: 'utf8' }); const p = await promisify(cp.execFile)(NODE, ['-p', '6 * 7']); if (r.stdout.trim() !== '42' || p.stdout.trim() !== '42') throw new Error('no answer'); });";
  const r = underHook(t, body, { listed: 'a.test.mts', full: true });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /STARTS a\.test\.mts 2\n/);
  const none = underHook(t, "test('none', () => {});", { full: true });
  assert.equal(none.code, 0, none.out);
});

test('the list: a file may start programs on every system, or only on the ones its line names', () => {
  const list = parseProgramFiles('# why\n\na.test.mts\nb.test.mts windows macos\n');
  assert.deepEqual(['linux', 'win32', 'darwin'].map(p => [mayStart(list, 'a.test.mts', p), mayStart(list, 'b.test.mts', p), mayStart(list, 'c.test.mts', p)]), [[true, false, false], [true, true, false], [true, true, false]]);
  for (const bad of ['a.test.mts linux', 'a.mts', 'x/a.test.mts', 'a.test.mts\na.test.mts']) assert.throws(() => parseProgramFiles(bad), /program-files\.txt line \d: .*\nNEXT: \S/, bad);
});

test('the list shrinks: on a full run, a listed file that started nothing fails on the system that judges its line', () => {
  const list = parseProgramFiles('a.test.mts\nb.test.mts windows');
  const problems = (file, platform, full = true, started = []) => allProblems({ list, file, platform, full, started }).length;
  assert.deepEqual([problems('a.test.mts', 'linux'), problems('b.test.mts', 'win32')], [1, 1]);
  // Linux alone judges a line with no system, and only a full run does; a start keeps the line.
  assert.deepEqual([problems('a.test.mts', 'win32'), problems('b.test.mts', 'linux'), problems('a.test.mts', 'linux', false), problems('a.test.mts', 'linux', true, ['git'])], [0, 0, 0, 0]);
  assert.match(allProblems({ list, file: 'a.test.mts', platform: 'linux', full: true, started: [] })[0], /started no program.*\nNEXT: take its line off/);
});

test('every line of the list names a test file that is there', () => {
  const tests = new Set(readdirSync(HERE));
  assert.deepEqual([...parseProgramFiles(own('testlint/program-files.txt')).keys()].filter(f => !tests.has(f)), []);
});
