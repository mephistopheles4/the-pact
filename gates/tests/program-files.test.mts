// PACT-517 C4 and C5: the list of the test files that may start a program. A listed file that starts none fails, so the list shrinks.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { allProblems, mayStart, parseProgramFiles } from '../testlint/program-files.mts';

const HERE = import.meta.dirname;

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
  assert.deepEqual([...parseProgramFiles(readFileSync(join(HERE, '..', 'testlint', 'program-files.txt'), 'utf8')).keys()].filter(f => !tests.has(f)), []);
});
