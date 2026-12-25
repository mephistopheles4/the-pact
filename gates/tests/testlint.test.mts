// The test-hygiene lint's own refusals (PACT-471 C2, C4, C5 and C6), with Oxlint's answer planted: its packages are not on
// disk while the suite runs. What the rules catch is held by the canary, on every run of the lint in CI.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { CANARY, check, list } from '../testlint/check.mts';
import { REPO } from './text.mts';
import { tempDir, writeTree } from './tree.mts';

type Diagnostic = { message: string; code: string; filename: string; labels: { span: { line: number } }[] };
const says = (filename: string, line: number, rule: string): Diagnostic => ({ message: `test-hygiene/${rule}: planted.`, code: 'eslint-js(planted)', filename, labels: [{ span: { line } }] });
// What Oxlint reports on the canary: all that CANARY expects but the comments, which the check finds itself.
const CANARY_DIR = 'gates/testlint/canary/gates/tests';
const EXPECTED = Object.entries(CANARY).flatMap(([name, want]) => want.map(w => w.split(' ')).filter(([, rule]) => rule !== 'comment').map(([line, rule]) => says(`${CANARY_DIR}/${name}`, Number(line), rule)));

/** The check's outcome when Oxlint answers with `diagnostics`, over `skipped` files fewer than it was given. */
function outcome({ diagnostics = EXPECTED, skipped = 0, over = {}, present = (path: string) => !path.endsWith('oxlint-suppressions.json'), tests = undefined as string[] | undefined } = {}) {
  const run = (files: string[]) => ({ status: diagnostics.length ? 1 : 0, stdout: JSON.stringify({ diagnostics, number_of_files: files.length - skipped }), stderr: '', ...over });
  const { ok, out } = check([], { run, exists: present, tests });
  return { ok, text: out.join('\n') };
}

test('testlint: the expected canary and nothing else passes', () => {
  const { ok, text } = outcome();
  assert.equal(ok, true, text);
  assert.match(text, /\ntestlint: pass$/);
});

for (const [label, over, want] of [
  ['a finding in a test', { diagnostics: [...EXPECTED, says('gates/tests/a.test.mts', 3, 'timer')] }, 'gates/tests/a.test.mts:3 test-hygiene/timer'],
  ['a canary case no longer caught', { diagnostics: EXPECTED.slice(1) }, 'REFUSED testlint/canary'],
  ['a finding in a clean canary file', { diagnostics: [...EXPECTED, says(`${CANARY_DIR}/clean.mts`, 2, 'timer')] }, 'REFUSED testlint/canary'],
  ['no .mts test to lint', { tests: ['gates/tests/run.mjs'] }, 'REFUSED testlint/scope'],
  ['a second gates/tests/ that would take an exemption', { tests: ['gates/tests/a.test.mts', 'gates/tests/x/gates/tests/wait.mts'] }, 'REFUSED testlint/scope'],
  ['a file Oxlint left out', { skipped: 1 }, 'REFUSED testlint/failed'],
  ['output that is not JSON', { over: { stdout: 'Failed to parse oxlint configuration file.' } }, 'Failed to parse oxlint configuration file.'],
  ['findings with an exit of 0', { over: { status: 0 } }, 'REFUSED testlint/failed'],
  ['a suppressions file', { present: () => true }, 'REFUSED testlint/suppressions'],
  ['no packages', { present: () => false }, 'REFUSED testlint/missing'],
] as [string, Parameters<typeof outcome>[0], string][]) {
  test(`testlint: refuses ${label}`, () => {
    const { ok, text } = outcome(over);
    assert.equal(ok, false);
    assert.ok(text.includes(want), text);
    assert.match(text, /\nNEXT: .+$/);
  });
}

test('testlint: lists every script, one in a folder and one whose name starts with a dot too, and no folder', t => {
  const root = tempDir(t, 'testlint-');
  assert.deepEqual(list(root), []);
  writeTree(root, Object.fromEntries(['.a.test.mts', 'b.mjs', 'c.txt', '.x/y/d.mts', 'e.mts/f.txt'].map(f => [`gates/tests/${f}`, ''])));
  assert.deepEqual(list(root), ['gates/tests/.a.test.mts', 'gates/tests/.x/y/d.mts', 'gates/tests/b.mjs']);
});

// As CI starts it: the argument is refused before the packages are looked for, so the run is the same without them.
test('testlint: run as a script, a refusal exits 1', () => {
  const r = spawnSync(process.execPath, [join(REPO, 'gates', 'testlint', 'check.mts'), '--fix'], { encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^REFUSED testlint\/argument.*\nNEXT: /);
});
