// The test-hygiene lint's own refusals (PACT-471), with Oxlint's answer planted: its packages are not on disk while the
// suite runs. What the rules catch is held by the canary, on every run of gates/testlint/check.mts in CI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CANARY, check } from '../testlint/check.mts';

type Diagnostic = { message: string; code: string; filename: string; labels: { span: { line: number } }[] };
const says = (filename: string, line: number, rule: string): Diagnostic => ({ message: `test-hygiene/${rule}: planted.`, code: 'eslint-js(planted)', filename, labels: [{ span: { line } }] });
// What Oxlint reports on the canary: all that CANARY expects but the comments, which the check finds itself.
const EXPECTED = Object.entries(CANARY).flatMap(([name, want]) => want.map(w => w.split(' ')).filter(([, rule]) => rule !== 'comment').map(([line, rule]) => says(`gates/testlint/canary/${name}`, Number(line), rule)));

/** The check's outcome when Oxlint answers with `diagnostics`, over `skipped` files fewer than it was given. */
function outcome({ diagnostics = EXPECTED, skipped = 0, over = {}, present = (path: string) => !path.endsWith('oxlint-suppressions.json') } = {}) {
  const run = (files: string[]) => ({ status: diagnostics.length ? 1 : 0, stdout: JSON.stringify({ diagnostics, number_of_files: files.length - skipped }), stderr: '', ...over });
  const { ok, out } = check([], { run, exists: present });
  return { ok, text: out.join('\n') };
}

test('testlint: the expected canary and nothing else passes', () => {
  assert.deepEqual(outcome().text.split('\n').at(-1), 'testlint: pass');
});

for (const [label, over, want] of [
  ['a finding in a test', { diagnostics: [...EXPECTED, says('gates/tests/a.test.mts', 3, 'timer')] }, 'gates/tests/a.test.mts:3 test-hygiene/timer'],
  ['a canary case no longer caught', { diagnostics: EXPECTED.slice(1) }, 'REFUSED testlint/canary'],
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
