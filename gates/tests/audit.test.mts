// The audit gate (PACT-290, the owner's ask): npm audit at high and above over
// pact/deps, with pact/deps/audit-ignore.json the one home for exceptions.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { LOCK_DIRS, auditProblems } from '../audit.mts';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';

const GHSA = 'GHSA-9wv6-86v2-598j';
// npm audit --json (v2) with one high advisory in yaml, and one moderate in another package.
const REPORT = {
  auditReportVersion: 2,
  vulnerabilities: {
    yaml: { name: 'yaml', severity: 'high', via: [{ source: 1, name: 'yaml', title: 'Stack overflow', url: `https://github.com/advisories/${GHSA}`, severity: 'high', range: '<2.9.2' }] },
    other: { name: 'other', severity: 'moderate', via: [{ source: 2, name: 'other', title: 'Minor', url: 'https://github.com/advisories/GHSA-mmmm-pppp-qqqq', severity: 'moderate', range: '<1' }] },
    wrapper: { name: 'wrapper', severity: 'high', via: ['yaml'] },
  },
};
const TODAY = '2026-12-18';
const entry = (over?) => ({ ghsa: GHSA, reason: 'No fixed version yet; the pact never parses untrusted YAML deeper than one level.', added: '2026-12-10', expires: '2027-01-09', ...over });

test('bad case: the audit gate fails on a high advisory nobody excepted, and names it', () => {
  assert.deepEqual(auditProblems(REPORT, { exceptions: [] }, TODAY), [{ rule: 'advisory', ghsa: GHSA, pkg: 'yaml', severity: 'high' }]);
});

test('bad case: the audit gate fails on a critical advisory', () => {
  const critical = JSON.parse(JSON.stringify(REPORT).replaceAll('"high"', '"critical"'));
  assert.deepEqual(auditProblems(critical, { exceptions: [] }, TODAY), [{ rule: 'advisory', ghsa: GHSA, pkg: 'yaml', severity: 'critical' }]);
});

test('the audit gate passes a high advisory excepted with a reason and a current date, and ignores a moderate one', () => {
  assert.deepEqual(auditProblems(REPORT, { exceptions: [entry()] }, TODAY), []);
  assert.deepEqual(auditProblems({ vulnerabilities: {} }, { exceptions: [] }, TODAY), []);
});

for (const [label, over, rule] of [
  ['that has expired', { expires: '2026-12-17' }, 'expired'],
  ['that is dated after today', { added: '2029-01-01', expires: '2029-01-30' }, 'future'],
  ['that runs past 30 days', { expires: '2027-01-10' }, 'too-long'],
  ['with no reason', { reason: ' ' }, 'shape'],
  ['that is no GHSA id', { ghsa: 'CVE-2026-1' }, 'shape'],
] as [string, Record<string, string>, string][]) {
  test(`bad case: the audit gate fails on an exception ${label}`, () => {
    assert.ok(auditProblems(REPORT, { exceptions: [entry(over)] }, TODAY).some(p => p.rule === rule), rule);
  });
}

test('bad case: the audit gate fails on an exception that matches no advisory, since nobody revisits a stale one', () => {
  assert.deepEqual(auditProblems({ vulnerabilities: {} }, { exceptions: [entry()] }, TODAY), [{ rule: 'stale', ghsa: GHSA }]);
});

test('the audit gate as CI runs it: a failure exits 1 with a NEXT line and a last line of RESULT: fail; the repo exceptions file is well formed', t => {
  const dir = tempDir(t);
  writeFileSync(join(dir, 'report.json'), JSON.stringify(REPORT));
  writeFileSync(join(dir, 'ignore.json'), JSON.stringify({ exceptions: [] }));
  const r = spawnSync(process.execPath, [join(REPO, 'gates', 'audit.mts'), '--from', join(dir, 'report.json'), '--ignore', join(dir, 'ignore.json'), '--today', TODAY], { encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`FAIL advisory: ${GHSA} \\(high\\) in yaml`));
  assert.match(r.stdout, /^NEXT: /m);
  assert.match(r.stdout, /\nRESULT: fail\n$/);
  writeFileSync(join(dir, 'ignore.json'), JSON.stringify({ exceptions: [entry()] }));
  const ok = spawnSync(process.execPath, [join(REPO, 'gates', 'audit.mts'), '--from', join(dir, 'report.json'), '--ignore', join(dir, 'ignore.json'), '--today', TODAY], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /(?:^|\n)RESULT: pass\n$/);
  // The repo's own file parses and holds only well-formed exceptions.
  const own = spawnSync(process.execPath, [join(REPO, 'gates', 'audit.mts'), '--from', join(dir, 'report.json'), '--today', TODAY], { encoding: 'utf8' });
  assert.equal(own.status, 1, own.stdout + own.stderr);
  assert.match(own.stdout, /\nRESULT: fail\n$/);
  assert.doesNotMatch(own.stdout, /FAIL (shape|too-long)/);
});

// The Linux test image's copy of pact/deps's lockfile is left out: deps.test.mts holds it equal to pact/deps's own.
test('the audit gate reads every npm lockfile the repo tracks, and no other', () => {
  const locks = execFileSync('git', ['ls-files', '-z', '*package-lock.json'], { cwd: REPO, encoding: 'utf8' }).split('\0').filter(p => p && p !== 'gates/tests/fixtures/linux/deps/package-lock.json');
  assert.deepEqual(locks.map(p => p.slice(0, -'/package-lock.json'.length)).sort(), [...LOCK_DIRS].sort());
});

test('the audit gate takes an exception on its last day', () => {
  assert.deepEqual(auditProblems(REPORT, { exceptions: [entry({ added: '2026-12-01', expires: TODAY })] }, TODAY), []);
});
