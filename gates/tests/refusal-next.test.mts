// Every refusal names its way out (PACT-209). Each refusal a pact tool, the
// install, the release bootstrap, the builder, its save script, the test runner or docs/toc.mjs prints says
// what failed and then, on a NEXT: line, what to do instead. Each keeps its next
// steps in a table beside its refusals: these cases hold every refusal word its
// code can print to an entry there, and drive one refusal of each through its
// real printer to see the NEXT line come after the refusal line. The install
// harness's `refused` checks the NEXT line of every install a test refuses;
// poster-app.test.mts drives the poster into `as/not-app`, the refusal
// that started this. The hooks' texts are held by guard.test.mts (PACT-202 C1)
// and athanor-guard.test.mts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as clef from '../../pact/tools/clef.mts';
import * as cleaner from '../../pact/tools/cleaner.mts';
import * as poster from '../../pact/tools/poster.mts';
import * as searchMcp from '../../pact/tools/search-mcp.mts';
import * as signet from '../../pact/tools/signet.mts';
import * as linearApp from '../../pact/tools/linear-app.mts';
import * as builder from '../../builder/build.mts';
import * as saver from '../../builder/save.mts';
import * as toc from '../../docs/toc.mjs';
import * as bootstrap from '../../bin/pact.mjs';
import * as prTitle from '../../.github/scripts/check-pr-title.mjs';
import { core } from './install-modules.mts';
import * as runner from './run.mjs';
import { childEnv } from './gate-run.mts';
import { gateCode, moduleFiles } from './gate-files.mts';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';

const source = rel => readFileSync(join(REPO, ...rel.split('/')), 'utf8');

/** The distinct first groups of `re` in `text`, sorted. */
const words = (text, re) => [...new Set([...text.matchAll(re)].map(m => m[1]))].sort();

/** The words of `text` that `has` gives no next step for. */
const unmapped = (text, re, has) => words(text, re).filter(w => !has(w));

/**
 * The refusal lines in printed output that no NEXT: line follows: each refusal
 * line needs a `NEXT: <words>` line after it, before the RESULT line or the end.
 * One NEXT line answers every refusal above it, as the poster and the cleaner
 * print one per rule; the table scans hold each rule to its own entry.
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
  const text = source('pact/tools/poster.mts');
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
  assert.deepEqual(unmapped(source('pact/tools/cleaner.mts'), RULE_RE, r => Object.hasOwn(cleaner.NEXT_FOR, r)), []);
  const r = cleaner.clean(['tidy'], { env: {}, home: REPO, cwd: REPO });
  assert.equal(r.code, 2, r.lines.join('\n'));
  assert.deepEqual(missingNext(r.lines), [], r.lines.join('\n'));
});

for (const [name, mod, files] of ([
  ['signet', signet, ['pact/tools/signet.mts', 'pact/tools/keystore.mts']],
  ['linear-app', linearApp, ['pact/tools/linear-app.mts', 'pact/tools/keystore.mts']],
] as [string, any, string[]][])) {
  test(`PACT-209: every ${name} refusal id has a NEXT line, printed straight after its reason`, async () => {
    // Every id the code refuses with is in REASONS, so none falls back to the bare `refused` line.
    const ids = files.flatMap(f => words(source(f), /\b(?:refuse|Refusal)\(\s*'([a-z]+(?:[/-][a-z-]+)?)'/g));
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

test('PACT-209: every clef refusal word has a NEXT line, and a usage refusal prints it', async () => {
  assert.deepEqual(unmapped(source('pact/tools/clef.mts'), /'(clef-[a-z-]+)'/g, w => Object.hasOwn(clef.NEXT_FOR, w)), []);
  const out = [];
  const code = await clef.main(['bogus'], { out: l => out.push(l), err: () => {}, env: {} });
  assert.equal(code, 2, out.join('\n'));
  assert.deepEqual(missingNext(out), [], out.join('\n'));
});

test('PACT-368: every search server refusal has a NEXT line, and a usage refusal prints it on standard error', async () => {
  assert.deepEqual(unmapped(source('pact/tools/search-mcp.mts'), /'(search\/[a-z-]+)'/g, w => Object.hasOwn(searchMcp.NEXT_FOR, w)), []);
  const err = [];
  const code = await searchMcp.main(['bogus'], { err: s => err.push(s) });
  assert.equal(code, 2, err.join(''));
  assert.deepEqual(missingNext(lines(err.join(''))), [], err.join(''));
});

test('PACT-209: every install rule has a NEXT line, and the bootstrap prints one after its refusal', t => {
  const re = /\b(?:refuse|Refusal|refusal)\(\s*'([a-z0-9-]+)'/g;
  const install = moduleFiles(join(REPO, 'gates'), 'install').map(p => readFileSync(p, 'utf8')).join('\n');
  // The identity step also refuses through helpers that take the rule, so every identity-… word in it counts.
  const rules = [...words(source('gates/install-identity.mts'), /'(identity-[a-z0-9-]+)'/g), ...words(install, re), ...words(source('gates/install-identity.mts'), /\bstop\(\s*'([a-z0-9-]+)'/g), ...['gates/harnesses.mts', 'gates/harness-render.mts'].flatMap(f => words(source(f), re)), ...words(install, /\brule: '([a-z0-9-]+)'/g)];
  // The identity step's refusals (PACT-287) are held to the same table.
  assert.ok(words(source('gates/install-identity.mts'), /\bstop\(\s*'([a-z0-9-]+)'/g).length > 10);
  assert.ok(rules.length > 100, String(rules.length));
  assert.deepEqual(rules.filter(r => core.nextFor(r) === null), []);
  for (const r of rules) assert.match(core.nextFor(r) as string, /^NEXT: \S/, r);
  // PACT-387: "the install's own parts disagree" is chosen rule by rule, so a new rule of such a family has no next step until someone picks one.
  const own = rules.filter(r => /own parts disagree/.test(core.nextFor(r) ?? ''));
  assert.ok(own.length > 0);
  const starts = new Set(['identity-', 'harness-', 'dest-', ...own.flatMap(r => [...r.matchAll(/-/g)].map(m => r.slice(0, m.index + 1)))]);
  for (const start of starts) assert.equal(core.nextFor(`${start}planted`), null, start);
  // The pact's own faults keep that text; a person's own app entry, linked folder or project folder never gets it.
  for (const r of ['harness-known', 'verdict-failed']) assert.ok(own.includes(r), r);
  for (const r of rules.filter(x => x.startsWith('harness-') && x !== 'harness-known')) assert.match(core.nextFor(r) ?? '', /harnesses in ~\/\.pact\/config\.json/, r);
  assert.match(core.nextFor('dest-link') ?? '', /in place of the link/);
  assert.match(core.nextFor('dest-skip') ?? '', /your own app entry/);
  assert.throws(() => core.checkLinks({ blocked: [{ why: 'path through a link', path: '.claude/skills/pact-help' }] }), { rule: 'dest-link' });
  assert.match(core.nextFor('project-check') ?? '', /in the project folder/);
  // Driven: GIT_DIR set refuses before the bootstrap reads or writes anything.
  const cwd = tempDir(t, 'pact-refusal-next-');
  const env = { ...childEnv(), GIT_DIR: cwd };
  const r = spawnSync(process.execPath, [join(REPO, 'gates', 'install.mjs')], { cwd, env, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(lines(r.stdout), ['REFUSED: GIT_DIR is set; it redirects git. Nothing was changed.', 'NEXT: unset it in this shell and run the install again.', 'RESULT: refused']);
});

test('PACT-209: every release-bootstrap refusal rule has a NEXT line, and a usage refusal prints it', t => {
  assert.deepEqual(unmapped(source('bin/pact.mjs'), /\brefuse\(\s*'([a-z-]+)'/g, r => Object.hasOwn(bootstrap.NEXT_FOR, r)), []);
  const cwd = tempDir(t, 'pact-refusal-next-');
  const r = spawnSync(process.execPath, [join(REPO, 'bin', 'pact.mjs'), '--bogus'], { cwd, env: childEnv(), encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(lines(r.stdout).slice(-3).map(l => l.split(' ')[0]), ['REFUSED:', 'NEXT:', 'RESULT:'], r.stdout);
  assert.equal(lines(r.stdout).at(-2), bootstrap.NEXT_FOR['bootstrap-args'], r.stdout);
});

test("PACT-209: the builder's check and the test runner print a NEXT line after a refusal", t => {
  const cwd = tempDir(t, 'pact-refusal-next-');
  const page = join(cwd, 'page.html');
  writeFileSync(page, 'x');
  const built = spawnSync(process.execPath, [join(REPO, 'builder', 'build.mts'), '--overview', page], { cwd, env: childEnv(), encoding: 'utf8' });
  assert.equal(built.status, 1, built.stdout + built.stderr);
  assert.deepEqual(missingNext(lines(built.stdout), l => l.startsWith('REFUSE ')), [], built.stdout);
  assert.ok(lines(built.stdout).includes(builder.NEXT_FOR.path), built.stdout);
  const ran = spawnSync(process.execPath, [join(REPO, 'gates', 'tests', 'run.mjs'), 'bogus'], { cwd, env: childEnv(), encoding: 'utf8' });
  assert.equal(ran.status, 2, ran.stdout + ran.stderr);
  const said = lines(ran.stdout + ran.stderr);
  assert.ok(said.some(l => l.startsWith('RESULT: refused')), said.join('\n'));
  assert.equal(said[said.findIndex(l => l.startsWith('RESULT: refused')) - 1], runner.NEXT_FOR.usage, said.join('\n'));
});

test('PACT-154: every refusal of the save script has a NEXT line, and a usage refusal prints it', () => {
  const rules = words(source('builder/save.mts'), /\brefuse\('([a-z-]+)'/g);
  assert.ok(rules.length > 10, rules.join(' '));
  assert.deepEqual(rules.filter(r => !Object.hasOwn(saver.NEXT_FOR, r)), []);
  const r = saver.save([]);
  assert.equal(r.code, 1, r.lines.join('\n'));
  assert.deepEqual(r.lines.slice(1), [saver.NEXT_FOR.usage, 'RESULT: refused']);
});

// PACT-320: the page's script is bundled; a module that won't bundle, and a missing bundler, each print their NEXT line.
test("PACT-320: the builder's bundling refusal and its missing-package refusal each print a NEXT line", t => {
  const root = tempDir(t, 'pact-refusal-next-');
  const deps = join('pact', 'deps', 'node_modules');
  for (const d of ['builder', 'harnesses', 'pact', 'examples', join('docs', 'brand')]) cpSync(join(REPO, d), join(root, d), { recursive: true });
  cpSync(join(REPO, 'gates'), join(root, 'gates'), { recursive: true, filter: gateCode });
  const run = () => spawnSync(process.execPath, [join(root, 'builder', 'build.mts'), '--check'], { cwd: root, env: childEnv(), encoding: 'utf8' });
  const mod = join(root, 'builder', 'scriptorium.mjs');
  writeFileSync(mod, readFileSync(mod, 'utf8').replace("\n'use strict';\n", "\n'use strict';\nexport const x = 1;\n"));
  const bundled = run();
  assert.equal(bundled.status, 1, bundled.stdout + bundled.stderr);
  assert.deepEqual(missingNext(lines(bundled.stdout), l => l.startsWith('REFUSE ')), [], bundled.stdout);
  assert.ok(lines(bundled.stdout).includes(builder.NEXT_FOR.pageScript), bundled.stdout);
  // The bundler alone gone: the strict JSON reader's packages still load, so the refusal is the bundler's.
  rmSync(join(root, deps, 'esbuild-wasm'), { recursive: true, force: true });
  const missing = run();
  assert.equal(missing.status, 1, missing.stdout + missing.stderr);
  assert.match(missing.stdout, /^REFUSE .*esbuild-wasm/m, missing.stdout);
  assert.ok(lines(missing.stdout).includes(builder.NEXT_FOR.deps), missing.stdout);
  assert.deepEqual(missingNext(lines(missing.stdout), l => l.startsWith('REFUSE ')), [], missing.stdout);
});

test('PACT-298: docs/toc.mjs with no packages beside it prints its NEXT line after the refusal and exits 2', t => {
  const cwd = tempDir(t, 'pact-refusal-next-');
  mkdirSync(join(cwd, 'docs'));
  copyFileSync(join(REPO, 'docs', 'toc.mjs'), join(cwd, 'docs', 'toc.mjs'));
  const r = spawnSync(process.execPath, [join(cwd, 'docs', 'toc.mjs'), '--check'], { cwd, env: childEnv(), encoding: 'utf8' });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  const said = lines(r.stdout);
  assert.match(said[0], /^REFUSED toc\/deps: /);
  assert.deepEqual(said.slice(1), [toc.NEXT_FOR['toc/deps']]);
});

test('PACT-211: every docs/toc.mjs refusal and finding has a NEXT line, and a run prints it after them', t => {
  const text = source('docs/toc.mjs');
  assert.deepEqual(unmapped(text, /'(toc\/[a-z-]+)'/g, r => Object.hasOwn(toc.NEXT_FOR, r)), []);
  assert.deepEqual(text.split('\n').filter(l => /\bthrow new Refusal\(/.test(l) && !/\bRefusal\('toc\//.test(l)), []);
  const root = tempDir(t, 'pact-refusal-next-');
  for (const d of ['docs', 'pact']) mkdirSync(join(root, d));
  symlinkSync(join(REPO, 'pact', 'deps'), join(root, 'pact', 'deps'), 'junction');
  const script = join(root, 'docs', 'toc.mjs');
  const config = join(root, 'docs', toc.CONFIG_FILE);
  const doc = join(root, 'long.md');
  writeFileSync(script, text);
  const git = (...args) => assert.equal(spawnSync('git', args, { cwd: root, env: childEnv() }).status, 0, args.join(' '));
  const says = (args, status, first, ...next) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: root, env: childEnv(), encoding: 'utf8' });
    assert.equal(r.status, status, r.stdout + r.stderr);
    const said = lines(r.stdout);
    assert.ok(said[0]?.startsWith(first), r.stdout);
    assert.deepEqual(said.filter(l => l.startsWith('NEXT: ')), next.map(rule => toc.NEXT_FOR[rule]), r.stdout);
    assert.match(said.at(-1), /^NEXT: /);
  };
  says(['--check'], 2, 'REFUSED toc/git: ', 'toc/git');
  git('init', '-q');
  writeFileSync(config, '{"maxUncoveredLines": 0}');
  says(['--check'], 2, 'REFUSED toc/config: ', 'toc/config');
  rmSync(config);
  mkdirSync(config);
  says(['--check'], 2, 'REFUSED toc/config-read: ', 'toc/config-read');
  rmSync(config, { recursive: true });
  writeFileSync(doc, `# Long\n\n## One\n${'\nline\n'.repeat(60)}`);
  writeFileSync(join(root, 'open.md'), `# Open\n\n${toc.TOC_OPEN}\n\n## One\n`);
  // By name: on Windows, git would follow the link into the real packages, and the write below would edit them.
  git('add', 'long.md', 'open.md');
  says(['--check'], 1, 'long.md: no table of contents', 'toc/off', 'toc/unclosed');
  writeFileSync(config, '{}');
  // The write mode does what toc/off says, and still names the doc it can't write.
  says([], 1, 'wrote long.md', 'toc/unclosed');
  says(['--check'], 1, 'open.md: ', 'toc/unclosed');
});

test('PACT-238 C15: every pr-title refusal rule has a NEXT line, and missing env prints it', async () => {
  assert.deepEqual(unmapped(source('.github/scripts/check-pr-title.mjs'), /\brefuse\(\s*'(pr-title\/[a-z-]+)'/g, r => Object.hasOwn(prTitle.NEXT_FOR, r)), []);
  const out = [];
  const code = await prTitle.main({ env: {}, out: l => out.push(l) });
  assert.equal(code, 1, out.join('\n'));
  assert.deepEqual(missingNext(out), [], out.join('\n'));
  assert.equal(out.at(-1), prTitle.NEXT_FOR['pr-title/env']);
});

