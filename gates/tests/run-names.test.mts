// PACT-210 C2: the runner takes a test under either ending, and refuses a test-like name it would not run, so no test
// vanishes from a green run when it is renamed.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pick, readTests, skipList } from './run.mjs';
import { tempDir } from './tree.mts';

const entries = (...names: string[]) => names.map(name => ({ name, file: true }));
const copyList = { dirs: ['pact'], files: [] };
const files = (r: { files: { file: string }[] }) => r.files.map(f => f.file);

test('a .mts test runs, stays in its tier, and is picked by a change to a .mts helper it imports', () => {
  const sources = new Map([
    ['a.test.mts', "import { h } from './h.mts';"],
    ['b.test.mjs', "import './install-harness.mts';"],
    ['install-smoke.test.mts', "import './install-harness.mts';"],
    ['h.mts', ''],
    ['install-harness.mts', ''],
  ]);
  const all = entries(...sources.keys());
  assert.deepEqual(files(pick({ tier: 'full', entries: all, sources, copyList })), ['a.test.mts', 'b.test.mjs', 'install-smoke.test.mts']);
  assert.deepEqual(files(pick({ tier: 'fast', entries: all, sources, copyList })), ['a.test.mts']);
  const changed = (path: string) => files(pick({ tier: 'changed', entries: all, sources, copyList, changed: [path], withFast: false }));
  assert.deepEqual(changed('gates/tests/h.mts'), ['a.test.mts']);
  assert.ok(changed('pact/rules.md').includes('install-smoke.test.mts'));
  assert.deepEqual(skipList('a.test.mts a name\n').bad, []);
});

test('bad case: a test-like name the runner does not take is refused, and a helper is not', () => {
  const names = ['a.test.ts', 'b.test.js', 'c-test.mjs', 'd.spec.mts', 'e.Test.mts', 'f.test.cts', 'test-g.mts', 'test.mts'];
  const r = pick({ tier: 'full', entries: entries(...names, 'latest.mjs', 'g.test.mjs', 'old-scripts.txt'), sources: new Map(), copyList });
  assert.deepEqual(r.refused.map(x => x.name).sort(), names);
  assert.deepEqual(files(r), ['g.test.mjs']);
});

test('the runner reads a .mts file from the folder, and sees a test-like name there', t => {
  const dir = tempDir(t);
  for (const [name, text] of [['a.test.mts', "import './h.mts';"], ['h.mts', "import './install-harness.mts';"], ['install-harness.mts', ''], ['x.test.ts', '']]) writeFileSync(join(dir, name), text);
  const full = pick({ tier: 'full', ...readTests(dir), copyList });
  assert.deepEqual(files(full), ['a.test.mts']);
  assert.deepEqual(full.refused.map(x => x.name), ['x.test.ts']);
  // It runs the install, which only its helper's text says, so fast leaves it out.
  assert.deepEqual(files(pick({ tier: 'fast', ...readTests(dir), copyList })), []);
});
