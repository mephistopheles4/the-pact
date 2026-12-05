// PACT-153 C3 and C4: the type check passes only when tsc ran and its
// complaints match the baseline exactly. The compiler is handed in as a result,
// since no job has it on disk while the suite runs; what the real one catches
// is recorded on the issue.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../typecheck/check.mjs';

const A = "a.mjs(3,7): error TS2339: Property 'x' does not exist on type '{}'.";
const A2 = "a.mjs(9,1): error TS2339: Property 'y' does not exist on type '{}'.";
const B = 'lib/b.mjs(1,2): error TS2554: Expected 0 arguments, but got 1.\n  A line that explains it.';
const said = (...lines) => ({ status: lines.length ? 2 : 0, signal: null, stdout: lines.map(l => `${l}\n`).join(''), stderr: '' });
const BASELINE = { 'a.mjs': { TS2339: 1 }, 'lib/b.mjs': { TS2554: 1 } };

/** One run over a compiler result and a baseline, with what it wrote. */
function outcome({ result = said(A, B), baseline = JSON.stringify(BASELINE), args = [] } = {}) {
  const wrote = [];
  const r = check({ args, compile: () => result, baseline, write: text => wrote.push(JSON.parse(text)) });
  return { ...r, text: r.lines.join('\n'), wrote };
}

test('typecheck: base passes, and --lower then changes nothing', () => {
  assert.equal(outcome().ok, true);
  const lower = outcome({ args: ['--lower'] });
  assert.equal(lower.ok, true);
  assert.deepEqual(lower.wrote, [BASELINE]);
});

test('typecheck: no complaint and an empty baseline pass', () => {
  assert.equal(outcome({ result: said(), baseline: '{}' }).ok, true);
});

// C2: noImplicitAny is on for what else it catches, so its own complaints count for nothing.
test('typecheck: a missing type is not a complaint, beside others or alone', () => {
  const untyped = "a.mjs(1,1): error TS7006: Parameter 'p' implicitly has an 'any' type.";
  assert.equal(outcome({ result: said(A, untyped, B) }).ok, true);
  assert.equal(outcome({ result: said(untyped), baseline: '{}' }).ok, true);
});

for (const [label, over, says] of [
  ['a complaint more in a file the baseline names', { result: said(A, A2, B) }, A2],
  ['a complaint in a file the baseline does not name', { baseline: '{"a.mjs":{"TS2339":1}}' }, 'lib/b.mjs(1,2)'],
  ['a new kind of complaint with the same total', { baseline: '{"a.mjs":{"TS2339":1},"lib/b.mjs":{"TS2345":1}}' }, 'lib/b.mjs(1,2)'],
  ['a complaint fewer', { result: said(A) }, '--lower'],
  ['a compiler that never started', { result: { status: null, signal: null, error: new Error('spawn ENOENT'), stdout: '', stderr: '' } }, 'spawn ENOENT'],
  ['a compiler killed after the expected complaints', { result: { ...said(A, B), status: null, signal: 'SIGKILL' } }, 'SIGKILL'],
  ['a compiler that failed and said nothing', { result: { ...said(), status: 1 }, baseline: '{}' }, 'exit 1'],
  ['a compiler that crashed after the expected complaints', { result: { ...said(A, B), status: 134, stderr: 'fatal' } }, 'exit 134'],
  ['an error that names no file', { result: said(A, B, "error TS5023: Unknown compiler option 'x'.") }, 'TS5023'],
  ['a missing baseline', { baseline: null }, 'baseline.json'],
  ['a baseline that is not JSON', { baseline: '{' }, 'baseline.json'],
  ['an argument it does not know', { args: ['--raise'] }, '--raise'],
]) {
  test(`typecheck: fails on ${label}`, () => {
    const r = outcome(over);
    assert.equal(r.ok, false);
    assert.ok(r.text.includes(says), r.text);
    assert.deepEqual(r.wrote, []);
  });
}

test('typecheck: --lower drops a fixed complaint, and writes nothing while another count is above', () => {
  const lower = outcome({ result: said(A), args: ['--lower'] });
  assert.equal(lower.ok, true);
  assert.deepEqual(lower.wrote, [{ 'a.mjs': { TS2339: 1 } }]);
  const mixed = outcome({ result: said(A, A2), args: ['--lower'] });
  assert.equal(mixed.ok, false);
  assert.deepEqual(mixed.wrote, []);
});

test('typecheck: --lower writes the first baseline when there is none, and not after a compiler failure', () => {
  assert.deepEqual(outcome({ baseline: null, args: ['--lower'] }).wrote, [BASELINE]);
  const failed = outcome({ baseline: null, args: ['--lower'], result: { ...said(), status: 1 } });
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.wrote, []);
});
