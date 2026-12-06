// Every refusal names its way out (PACT-209). Each refusal a pact tool or the
// install prints says what failed and then, on a NEXT: line, what to do
// instead. Each tool keeps its next steps in a table beside its refusals: these
// cases hold every refusal word the tool's code can print to an entry there, and
// drive one refusal of each tool through its real printer to see the NEXT line
// come after the refusal line. poster-app.test.mjs runs the poster file itself
// into `as/not-app`, the refusal that started this. The hooks' texts are held
// by guard.test.mjs (PACT-202 C1) and athanor-guard.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as clef from '../../pact/tools/clef.mjs';
import * as cleaner from '../../pact/tools/cleaner.mjs';
import * as coverage from '../../pact/tools/coverage.mjs';
import * as ghApp from '../../pact/tools/gh-app.mjs';
import * as poster from '../../pact/tools/poster.mjs';
import * as signet from '../../pact/tools/signet.mjs';
import * as core from '../install-core.mjs';
import { childEnv } from './gate-run.mjs';
import { REPO } from './text.mjs';
import { tempDir } from './tree.mjs';

const source = rel => readFileSync(join(REPO, ...rel.split('/')), 'utf8');

/** The distinct first groups of `re` in `text`, sorted. */
const words = (text, re) => [...new Set([...text.matchAll(re)].map(m => m[1]))].sort();

/** The words of `text` that `has` gives no next step for. */
const unmapped = (text, re, has) => words(text, re).filter(w => !has(w));

/**
 * The refusal lines in printed output that no NEXT: line follows: each refusal
 * line needs a `NEXT: <words>` line after it, before the RESULT line or the end.
 */
function missingNext(lines, isRefusal = l => /^REFUSED[ :]/.test(l)) {
  const out = [];
  let open = [];
  for (const l of lines) {
    if (isRefusal(l)) open.push(l);
    else if (/^NEXT: \S/.test(l)) open = [];
    else if (l.startsWith('RESULT: ')) out.push(...open.splice(0));
  }
  return [...out, ...open];
}

const lines = text => text.split(/\r?\n/).filter(l => l !== '');

// The poster's and the cleaner's rule words: every `rule: '…'` or `rule = '…'` literal.
const RULE_RE = /\brule(?:: | = )'([a-z]+\/[a-z.-]+)'/g;

test('PACT-209: a refusal with no NEXT line is caught, before its RESULT line or at the end; one with it passes', () => {
  assert.deepEqual(missingNext(['REFUSED x/y where', 'RESULT: refused 1']), ['REFUSED x/y where']);
  assert.deepEqual(missingNext(['REFUSED: the install failed.']), ['REFUSED: the install failed.']);
  assert.deepEqual(missingNext(['REFUSED x/y where', 'NEXT: ', 'RESULT: refused 1']), ['REFUSED x/y where'], 'a NEXT line with no words');
  assert.deepEqual(missingNext(['REFUSED x/y where', 'NEXT: run again.', 'RESULT: refused 1']), []);
  // A planted rule word with no table entry is reported by the scan the tool cases use.
  assert.deepEqual(unmapped("refusals.push({ rule: 'post/planted', where })", RULE_RE, r => Object.hasOwn(poster.NEXT_FOR, r)), ['post/planted']);
  assert.equal(core.nextFor('planted-rule'), null);
});

test('PACT-209: every poster refusal rule has a NEXT line, and a usage refusal prints it', () => {
  const text = source('pact/tools/poster.mjs');
  const scan = /^const RULE = Object\.freeze\(\{([^}]*)\}\);$/m.exec(text);
  assert.ok(scan, 'the scan rule map');
  const all = [...words(text, RULE_RE), ...words(scan[1], /'([a-z]+\/[a-z-]+)'/g)];
  assert.ok(all.includes('as/not-app') && all.includes('secret/env') && all.includes('pin/check'), all.join(' '));
  assert.deepEqual(all.filter(r => !Object.hasOwn(poster.NEXT_FOR, r)), []);
  const r = poster.post(['issue-comment', '--post', 'post.json', '--bogus'], { env: {} });
  assert.equal(r.code, 2, r.lines.join('\n'));
  assert.deepEqual(missingNext(r.lines), [], r.lines.join('\n'));
});

test('PACT-209: every cleaner refusal rule has a NEXT line, and a usage refusal prints it', () => {
  assert.deepEqual(unmapped(source('pact/tools/cleaner.mjs'), RULE_RE, r => Object.hasOwn(cleaner.NEXT_FOR, r)), []);
  const r = cleaner.clean(['tidy'], { env: {}, home: REPO, cwd: REPO });
  assert.equal(r.code, 2, r.lines.join('\n'));
  assert.deepEqual(missingNext(r.lines), [], r.lines.join('\n'));
});

for (const [name, mod, files] of [
  ['gh-app', ghApp, ['pact/tools/gh-app.mjs', 'pact/tools/keystore.mjs']],
  ['signet', signet, ['pact/tools/signet.mjs', 'pact/tools/keystore.mjs']],
]) {
  test(`PACT-209: every ${name} refusal id has a NEXT line, printed straight after its reason`, async () => {
    // Every id the code refuses with is in REASONS, so none falls back to the bare `refused` line.
    const ids = files.flatMap(f => words(source(f), /\b(?:refuse|Refusal)\(\s*'([a-z]+(?:\/[a-z-]+)?)'/g));
    assert.ok(ids.length > 10, ids.join(' '));
    assert.deepEqual(ids.filter(id => !Object.hasOwn(mod.REASONS, id)), []);
    assert.deepEqual(Object.keys(mod.NEXT).sort(), Object.keys(mod.REASONS).sort());
    const isRefusal = l => l.startsWith(`${name}: `);
    for (const id of Object.keys(mod.REASONS)) {
      const printed = mod.refusalLines(id);
      assert.deepEqual(printed, [`${name}: ${mod.REASONS[id]}`, mod.NEXT[id]], id);
      assert.deepEqual(missingNext(printed, isRefusal), [], id);
    }
    // Driven: an unknown mode through main prints the reason, then its NEXT line, on stderr.
    const out = [];
    const err = [];
    const code = await mod.main(['bogus', '--provider', 'claude'], { env: {}, platform: process.platform, out: s => out.push(s), err: s => err.push(s), secrets: new Set() });
    assert.equal(code, 2, err.join(''));
    assert.deepEqual(lines(err.join('')), mod.refusalLines('mode'));
  });
}

test('PACT-209: every coverage refusal word has a NEXT line, and a usage refusal prints it', async () => {
  assert.deepEqual(unmapped(source('pact/tools/coverage.mjs'), /'(coverage\/[a-z-]+)'/g, w => Object.hasOwn(coverage.NEXT_FOR, w)), []);
  const out = [];
  const code = await coverage.main(['bogus'], { out: l => out.push(l), env: {}, account: REPO, homeDir: REPO, userName: 'x' });
  assert.equal(code, 2, out.join('\n'));
  assert.deepEqual(missingNext(out), [], out.join('\n'));
});

test('PACT-209: every clef refusal word has a NEXT line, and a usage refusal prints it', async () => {
  assert.deepEqual(unmapped(source('pact/tools/clef.mjs'), /'(clef-[a-z-]+)'/g, w => Object.hasOwn(clef.NEXT_FOR, w)), []);
  const out = [];
  const code = await clef.main(['bogus'], { out: l => out.push(l), err: () => {}, env: {} });
  assert.equal(code, 2, out.join('\n'));
  assert.deepEqual(missingNext(out), [], out.join('\n'));
});

test('PACT-209: every install rule has a NEXT line, and the bootstrap prints one after its refusal', t => {
  const re = /\b(?:refuse|Refusal|refusal)\(\s*'([a-z0-9-]+)'/g;
  const rules = [...words(source('gate/install-core.mjs'), re), ...words(source('gate/install-run.mjs'), re)];
  assert.ok(rules.length > 100, String(rules.length));
  assert.deepEqual(rules.filter(r => core.nextFor(r) === null), []);
  for (const r of rules) assert.match(/** @type {string} */ (core.nextFor(r)), /^NEXT: \S/, r);
  // Driven: GIT_DIR set refuses before the bootstrap reads or writes anything.
  const cwd = tempDir(t, 'pact-refusal-next-');
  const env = { ...childEnv(), GIT_DIR: cwd };
  const r = spawnSync(process.execPath, [join(REPO, 'gate', 'install.mjs')], { cwd, env, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(lines(r.stdout), ['REFUSED: GIT_DIR is set; it redirects git. Nothing was changed.', 'NEXT: unset it in this shell and run the install again.', 'RESULT: refused']);
});
