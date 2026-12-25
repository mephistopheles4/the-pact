// PACT-153 C3 and C4: the type check passes only when tsc ran and its
// complaints match the baseline exactly. Step 3's claim 9: tsc runs twice, and
// the page project counts only the page script's complaints. The compiler is handed in as a result,
// since no job has it on disk while the suite runs; what the real one catches
// is recorded on the issue. The lock file's test at the end backs the threat
// model's line on the checks' packages.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { check } from '../typecheck/check.mts';
import { REPO } from './text.mts';

const A = "a.mjs(3,7): error TS2339: Property 'x' does not exist on type '{}'.";
const A2 = "a.mjs(9,1): error TS2339: Property 'y' does not exist on type '{}'.";
const B = 'lib/b.mjs(1,2): error TS2554: Expected 0 arguments, but got 1.\n  A line that explains it.';
const said = (...lines) => ({ status: lines.length ? 2 : 0, signal: null, stdout: lines.map(l => `${l}\n`).join(''), stderr: '' });
const BASELINE = { 'a.mjs': { TS2339: 1 }, 'lib/b.mjs': { TS2554: 1 } };
// What the page project says: the page script, and a shared file it imports, seen again with the browser's types.
const P = "builder/scriptorium.mjs(5,3): error TS2339: Property 'gone' does not exist on type 'PactData'.";
const T = "gates/tests/t.test.mts(4,1): error TS2339: Property 'z' does not exist on type '{}'.";
const PAGE_BASELINE = { ...BASELINE, 'builder/scriptorium.mjs': { TS2339: 1 } };

/** One run over a compiler result and a baseline, with what it wrote. */
function outcome({ result = said(A, B), page = said(), baseline = JSON.stringify(BASELINE), unchecked = '', args = [] } = {}) {
  const wrote = [];
  const runs = [];
  const r = check({ args, compile: project => (runs.push(project), project === 'tsconfig.json' ? result : page), baseline, unchecked, write: text => wrote.push(JSON.parse(text)) });
  if (r.ok) assert.deepEqual(runs, ['tsconfig.json', 'gates/typecheck/tsconfig.page.json']);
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
  ['a baseline that holds null', { baseline: 'null' }, 'baseline.json'],
  ['a baseline that holds null under --lower', { baseline: 'null', args: ['--lower'] }, 'baseline.json'],
  ['a page script complaint the baseline does not name', { page: said(P) }, P],
  ['a complaint in a TypeScript test the list does not name', { result: said(A, B, T) }, T],
  ['a complaint in a test helper with an odd name', { result: said(A, B, T.replace('t.test', 'a+b')) }, 'gates/tests/a+b.mts'],
  ['a listed test with no complaint left', { unchecked: 'gates/tests/t.test.mts\n' }, 'gates/tests/t.test.mts'],
  ['a shipped script on the list of tests', { unchecked: 'a.mts\n' }, 'may name only .mts files'],
  ['a page project that never started', { page: { status: null, signal: null, error: new Error('spawn ENOENT'), stdout: '', stderr: '' } }, 'spawn ENOENT'],
  ['a page project that crashed', { page: { ...said(P), status: 134, stderr: 'fatal' }, baseline: JSON.stringify(PAGE_BASELINE) }, 'exit 134'],
] as [string, Record<string, any>, string][]) {
  test(`typecheck: fails on ${label}`, () => {
    const r = outcome(over);
    assert.equal(r.ok, false);
    assert.ok(r.text.includes(says), r.text);
    assert.deepEqual(r.wrote, []);
  });
}

// PACT-210 C4: with the tests' folder left out, no TypeScript test would be compiled and the check would still pass.
test('typecheck: tsc is given every .mts file, and of the tests leaves out only those in .mjs', () => {
  const { include, exclude } = JSON.parse(readFileSync(join(REPO, 'tsconfig.json'), 'utf8'));
  assert.ok(include.includes('**/*.mts'), include.join(' '));
  assert.deepEqual(exclude, ['**/node_modules', 'gates/tests/**/*.mjs', 'gates/testlint/canary', '**/private', 'site', 'builder/scriptorium.mjs']);
});

// PACT-210 C4: a test that moved with its old complaints is on the list, and one that has not moved is not checked.
test('typecheck: a listed test and a .mjs test may complain', () => {
  assert.equal(outcome({ result: said(A, B, T, T.replace('.mts', '.mjs')), unchecked: '# why\ngates/tests/t.test.mts\n' }).ok, true);
});

test('typecheck: the page project counts the page script once, and nothing in the files it imports', () => {
  assert.equal(outcome({ page: said(P, A, B), baseline: JSON.stringify(PAGE_BASELINE) }).ok, true);
  assert.equal(outcome({ page: said(A2) }).ok, true);
});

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

// C4, as CI starts it: a failure reaches the exit code. The argument is refused before the compiler is looked for, so the run is the same with and without the packages.
test('typecheck: run as a script, a failure exits 1 and says so last', () => {
  const r = spawnSync(process.execPath, [join(REPO, 'gates', 'typecheck', 'check.mts'), '--raise'], { encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /--raise[^]*\ntypecheck: fail\n$/);
});

/** Where a lock file takes a package from anywhere but its own name and version on npm's registry, or without a hash. */
function lockProblems(lock) {
  return Object.entries<any>(lock.packages).flatMap(([path, { version, resolved, integrity }]) => {
    if (path === '') return [];
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const want = `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz`;
    return resolved === want && /^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity ?? '') ? [] : [path];
  });
}
const lockFile = () => JSON.parse(readFileSync(join(REPO, 'gates', 'package-lock.json'), 'utf8'));

// The three checks (PACT-395): each pin, and the files git tracks for them in gates/.
const PINS = ['@types/node', 'markdownlint-cli2', 'oxlint', 'oxlint-plugin-eslint', 'typescript'];
const FILES = [
  ...['canary/bad.markdown', 'canary/fixable.markdown', 'canary/off.markdown', 'check.mts', 'markdownlint-cli2.d.ts'].map(f => `mdlint/${f}`),
  'package-lock.json', 'package.json',
  ...['bad.test.mts', 'cast.test.mts', 'clean.mts', 'source-pins.test.mts', 'wait.mts'].map(f => `testlint/canary/gates/tests/${f}`),
  ...['check.mts', 'oxlint.config.mts'].map(f => `testlint/${f}`),
  ...['baseline.json', 'check.mts', 'tsconfig.page.json', 'unchecked-tests.txt'].map(f => `typecheck/${f}`),
];
test("checks: the lock file takes each package from npm's registry, by hash", () => {
  const lock = lockFile();
  for (const pin of PINS) assert.ok(lock.packages[`node_modules/${pin}`], `the listing holds ${pin}`);
  assert.deepEqual(lockProblems(lock), []);
  // npm would take an npm-shrinkwrap.json over this lock file, and another registry from an .npmrc.
  const tracked = execFileSync('git', ['ls-files', '-z', 'gates'], { cwd: REPO, encoding: 'utf8' }).split('\0').filter(Boolean);
  // All of gates/ but its tests and the gate's own files, so a new folder or npm setting there is seen.
  const own = p => p.startsWith('gates/tests/') || /^gates\/[a-z-]+\.m[jt]s$/.test(p) || p === 'gates/settings-allowlist.json';
  assert.deepEqual(tracked.filter(p => !own(p)), FILES.map(f => `gates/${f}`));
});

for (const [label, plant] of [
  ['from another host', e => (e.resolved = e.resolved.replace('registry.npmjs.org', 'registry.example.org'))],
  ['under another name', e => (e.resolved = e.resolved.replaceAll('typescript', 'typescrlpt'))],
  ['with no hash', e => delete e.integrity],
] as [string, (...args: any[]) => any][]) {
  test(`checks: the lock file check catches a package taken ${label}`, () => {
    const lock = lockFile();
    plant(lock.packages['node_modules/typescript']);
    assert.deepEqual(lockProblems(lock), ['node_modules/typescript']);
  });
}
