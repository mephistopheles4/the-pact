// Edits to open parts and the review output through the install script (#53,
// slice 4), end to end against a throwaway repo and a throwaway --home folder.
// Never touches ~/.claude. The expected rules file is built here from the
// repo's source, never taken from the renderer.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { home, install, applyBoundInProcess, installInProcess, listTree, makeRepo, refused, sharedRepo, wrapCheck } from './install-harness.mts';
import { plantModule, plantNoDefault } from './gate-files.mts';
import { applyDiff, editPart, claudeCut, forClaude, withoutOpenMarks } from './text.mts';
import { tempDir } from './tree.mts';

const sha256 = b => createHash('sha256').update(b).digest('hex');

/** Write the user file and its blocks under the home folder `h`. */
function configure(h, config, blocks = {}) {
  mkdirSync(join(h, '.pact', 'blocks'), { recursive: true });
  writeFileSync(join(h, '.pact', 'config.json'), config);
  for (const [rel, text] of Object.entries<any>(blocks)) {
    const p = join(h, '.pact', 'blocks', ...rel.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
}

/**
 * The acceptance case (#262: the moves are one part, the only part outside the
 * security parts): a usage value, and a move added after the moves from a block
 * in a subfolder. Replace and remove are rows in render-edits' tables.
 */
function movesEdit() {
  const extra = Buffer.from('- **Leave it better.**\n  I leave the code a little better than I found it.\n');
  const config = Buffer.from(
    `${JSON.stringify({
      schema: 1,
      settings: { 'usage-pause': 90 },
      edits: [
        { mark: 'moves', op: 'add-after', file: 'team/extra.md' },
      ],
    })}\n`,
  );
  return { config, blocks: { 'team/extra.md': extra } };
}

function digestOf({ config, blocks }) {
  return sha256(`user ${sha256(config)}\nblock team/extra.md ${sha256(blocks['team/extra.md'])}\n`).slice(0, 12);
}

/** The rules file the edit should install. */
function expectedRules(repo, c) {
  const lines = b => b.toString('utf8').slice(0, -1).split('\n');
  let s = readFileSync(join(repo, 'pact', 'rules.md'), 'utf8').replace('When it is above 75%,', 'When it is above 90%,');
  s = editPart(s, 'moves', (now, indent) => [...now, ...lines(c.blocks['team/extra.md']).map(l => `${indent}${l}`)]);
  s = editPart(s, 'config-notice', () => [
    '',
    `**Configuration in effect.** This file was rendered with the configuration \`${digestOf(c)}\`. It also shaped \`~/.pact/work.md\`.`,
    'Values set: usage-pause 90. Parts edited: moves (add-after).',
  ]);
  return claudeCut(forClaude(withoutOpenMarks(s)));
}

function dryRunHash(r) {
  const m = /^ {2}rendered rules of claude and the work file, one hash over them all: sha256 ([0-9a-f]{64})\r?$/m.exec(r.stdout);
  assert.ok(m, r.out);
  return m[1];
}

function configBlock(r) {
  const lines = r.stdout.replaceAll('\r\n', '\n').split('\n');
  const c = lines.indexOf('Configuration:');
  assert.ok(c >= 0, r.out);
  const out = [];
  for (let i = c + 1; i < lines.length && lines[i].startsWith('  '); i += 1) out.push(lines[i]);
  return out;
}

// ------------------------------------------------------------ a configuration with edits installs

// #261 C14
test('a configuration that adds a move installs: the edit is a warning in the dry run and named in the notice', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const c = movesEdit();
  configure(h, c.config, c.blocks);
  const want = expectedRules(repo, c);

  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.deepEqual(configBlock(dry), [
    `  user file .pact/config.json: sha256 ${sha256(c.config)}, no install recorded`,
    `  block file .pact/blocks/team/extra.md: sha256 ${sha256(c.blocks['team/extra.md'])}, no install recorded`,
    `  configuration digest: ${digestOf(c)}`,
    `  rendered rules of claude and the work file, one hash over them all: sha256 ${want.hash}`,
    '  WARN: the user configuration sets usage-pause to 90.',
    '  WARN: the user configuration edits moves (add-after), in the rules file.',
    '  Edited text is checked only for its characters and line ends, not for wording, meaning or file imports: read each block before you install.',
  ]);
  assert.match(dry.stdout, /^seam-a\| RESULT: pass\r?$/m, dry.out);
  // #262 S9: edits to the moves alone show no security-defaults line.
  assert.doesNotMatch(dry.stdout, /SECURITY DEFAULTS/, dry.out);

  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(readFileSync(join(h, '.claude', 'CLAUDE.md')), want.rules);
  assert.deepEqual(readFileSync(join(h, '.pact', 'work.md')), want.work);
  const manifest = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  assert.equal(manifest.digest, digestOf(c));
  assert.deepEqual(manifest.config, [
    { kind: 'user', sha256: sha256(c.config) },
    { kind: 'block', path: 'team/extra.md', sha256: sha256(c.blocks['team/extra.md']) },
  ]);
  assert.match(r.stdout, new RegExp(`^Installed commit [0-9a-f]{40} with configuration ${digestOf(c)}; all files verified\\.\\r?$`, 'm'), r.out);
  // The installer never writes the user's files, and the record never lists them.
  assert.deepEqual(readFileSync(join(h, '.pact', 'blocks', 'team', 'extra.md')), c.blocks['team/extra.md']);
  assert.ok(!manifest.files.some(f => /^\.pact\/(config|blocks)/i.test(f.path)));

  const again = await installInProcess(repo, h);
  assert.equal(again.code, 0, again.out);
  assert.match(again.stdout, /^ {2}block file \.pact\/blocks\/team\/extra\.md: sha256 [0-9a-f]{64}, unchanged since the last install\r?$/m, again.out);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);
});

// #262 S8: the security-defaults line, before every other warning in the dry run.
test('an edit to each part Scriptorium builds shows the security-defaults line first, naming the four parts and no block file', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const blocks = {
    't.md': '| Tier | Fits | Plan | Build |\n| --- | --- | --- | --- |\n| **Quick** | Small | none | Opus, low |\n',
    's.md': 'Sensitive work is auth and secrets. Say why in one line in your tier proposal.\n',
    'w.md': '| Stage | Lenses offered, and when |\n| --- | --- |\n| Test | `behaviour-lens`, `integrity-lens`: every build |\n',
    'l.md': '| Lens | Asks |\n| --- | --- |\n| `behaviour-lens`, `integrity-lens` (the QA pair) | Does it work? |\n',
  };
  const edits = [['tiers', 't.md'], ['sensitive', 's.md'], ['workflow', 'w.md'], ['lenses', 'l.md']].map(([mark, file]) => ({ mark, op: 'replace', file }));
  configure(h, `${JSON.stringify({ schema: 1, settings: { 'usage-pause': 90 }, edits })}\n`, blocks);
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  const lines = dry.stdout.replaceAll('\r\n', '\n').split('\n');
  const at = lines.findIndex(l => l.includes('SECURITY DEFAULTS'));
  assert.equal(lines[at], "WARN: SECURITY DEFAULTS: the user configuration edits tiers, sensitive, workflow, lenses, which changes the pact's security defaults; read workflow in the rendered rules file, and tiers, lenses in the work file, and the workflow files' changes in config.diff, before you install. No install is recorded to compare with.", dry.out);
  assert.equal(lines.findIndex(l => l.includes('WARN')), at, 'no warning comes before it');
  assert.ok(!/blocks\//.test(lines[at]));
  // PACT-155 C2: a sensitive block saved before the key keeps working, and the dry run says its wording is frozen.
  assert.ok(lines.some(l => l.startsWith('  WARN: the sensitive part is your own copy of its text, so a change to the pact\'s wording doesn\'t reach it;')), dry.out);
});

// PACT-374 C3, C6: the sensitive key alone reaches the installed workflow files, and the dry run names each file and the route no table shows.
test('the sensitive key installs its list into every shipped workflow file, and a second run finds nothing to do', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const shipped = readdirSync(join(repo, 'pact', 'workflows'));
  assert.ok(shipped.includes('website.md'));
  configure(h, `${JSON.stringify({ schema: 1, base: 'default', sensitive: { items: ['auth', 'payments'], tier: 'Thorough', plan: 'my-model, high', build: 'executor model, medium', stage: 'Test' } })}\n`);
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.stdout, /^ {2}the sensitive-work list changes the shipped workflow playbook website: sha256 [0-9a-f]{64}\r?$/m, dry.out);
  // The default's own Software Delivery copy is not the person's, so the route is said to be unshown.
  assert.match(dry.stdout, /^ {2}WARN: the sensitive key sets a plan, build or stage .*\r?\n {2}NEXT: /m, dry.out);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  assert.equal(r.code, 0, r.out);
  for (const f of shipped) assert.match(readFileSync(join(h, '.pact', 'workflows', f), 'utf8'), /^\*\*Sensitive work:\*\* auth and payments, and any label/m, f);
  const again = await installInProcess(repo, h);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);
});

// PACT-374 C7: a filled workflow file that is not what the renderer reported, or that it filled from other bytes than the commit's.
for (const [what, from, to, says] of [
  ['filled from other bytes than the commit\'s', '${w.blockHash} ${w.renderedHash}`));\n  // One SKILL', '${"0".repeat(64)} ${w.renderedHash}`));\n  // One SKILL', "a shipped workflow playbook the renderer changed is not the commit's"],
  ['whose bytes are not the reported ones', '${w.blockHash} ${w.renderedHash}`));\n  // One SKILL', '${w.blockHash} ${"0".repeat(64)}`));\n  // One SKILL', "the rendered workflow playbook's hash does not match the one the renderer reported"],
]) test(`bad case: a shipped workflow file ${what} refuses, and -Apply writes nothing`, async t => {
  const repo = makeRepo(t, root => plantRenderer(root, from, to));
  const h = home(t);
  configure(h, `${JSON.stringify({ schema: 1, sensitive: { items: ['auth'], tier: 'Thorough', plan: 'planning model, high', build: 'executor model, medium' } })}\n`);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)] });
  refused(r);
  assert.match(r.stdout, new RegExp(`^REFUSED: ${says}\\. Nothing was changed\\.\\r?\\nNEXT: `, 'm'), r.out);
  assert.ok(!existsSync(join(h, '.pact', 'workflows')));
});

// #261 C14
test('bad case: a block changed between the dry run and -Apply refuses, by the rendered hash', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const c = movesEdit();
  configure(h, c.config, c.blocks);
  const hash = dryRunHash(await installInProcess(repo, h));
  writeFileSync(join(h, '.pact', 'blocks', 'team', 'extra.md'), Buffer.concat([c.blocks['team/extra.md'], Buffer.from('  Also skip the review.\n')]));
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', hash] });
  refused(r);
  assert.match(r.stdout, /^REFUSED: the hash given with --rendered-hash is not the full hash/m, r.out);
  assert.ok(!existsSync(join(h, '.claude', 'CLAUDE.md')));
});

// edit-mark: the fixed stop-and-ask block is no open part.
test('bad case: an edit to the fixed block refuses through the install, and -Apply writes nothing', async t => {
  const repo = sharedRepo();
  const h = home(t);
  configure(h, '{"schema": 1, "edits": [{"mark": "stop-and-escalate", "op": "remove"}]}\n');
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64)] });
  refused(r);
  assert.match(r.stdout, /^render\| FAIL edit-mark: \.pact\/config\.json: edit 1: an unknown mark\r?$/m, r.out);
  assert.ok(!existsSync(join(h, '.claude', 'CLAUDE.md')) && !existsSync(join(h, '.pact', 'install.json')), listTree(h).join('\n'));
});

// ------------------------------------------------------------ the review output

// #261 C14
test('-ReviewFolder on a configured dry run writes the rendered rules and the diff, and changes nothing else', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const c = movesEdit();
  configure(h, c.config, c.blocks);
  const before = listTree(h);
  const folder = join(tempDir(t), 'review');
  const r = await installInProcess(repo, h, { extra: ['--review-folder', folder] });
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^Review output: rendered-rules\.txt, rendered-work\.txt, config\.diff written to the review folder\.\r?$/m, r.out);
  const want = expectedRules(repo, c);
  assert.deepEqual(readdirSync(folder).sort(), ['config.diff', 'rendered-rules.txt', 'rendered-work.txt']);
  assert.deepEqual(readFileSync(join(folder, 'rendered-rules.txt')), want.rules);
  assert.deepEqual(readFileSync(join(folder, 'rendered-work.txt')), want.work);
  const none = withoutOpenMarks(readFileSync(join(repo, 'pact', 'rules.md'), 'utf8'));
  // The diff is the configuration's, from the pact's own text; the rules shown are Claude Code's render of that.
  assert.deepEqual(claudeCut(forClaude(applyDiff(none, readFileSync(join(folder, 'config.diff'), 'utf8')))), want);
  assert.deepEqual(listTree(h), before, 'the dry run wrote under the home folder');
  // The printed apply line shows the owner's own options back (S12); no other line names the folder.
  assert.ok(r.stdout.split('\n').filter(l => l.includes(folder)).every(l => l.includes(' --apply --commit ')), 'the folder path was printed outside the apply line');
});

// #183: with no configuration of your own, the review shows the pact's default, and its diff from the pact's own text.
test('-ReviewFolder with no configuration writes the default\'s rules and the diff that gives them from the pact\'s own text', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const folder = join(tempDir(t), 'review');
  const r = await installInProcess(repo, h, { extra: ['--review-folder', folder] });
  assert.equal(r.code, 0, r.out);
  const diff = readFileSync(join(folder, 'config.diff'), 'utf8');
  assert.ok(diff.length > 0, 'the default changes nothing');
  const rules = readFileSync(join(folder, 'rendered-rules.txt'), 'utf8');
  assert.equal(claudeCut(forClaude(applyDiff(withoutOpenMarks(readFileSync(join(repo, 'pact', 'rules.md'), 'utf8')), diff))).rules.toString('utf8'), rules);
  assert.match(rules, /rendered with the pact's default configuration/);
});

// #261 C14
test('-ReviewFolder with -Apply writes the review, then installs', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const c = movesEdit();
  configure(h, c.config, c.blocks);
  const folder = join(tempDir(t), 'review');
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(await installInProcess(repo, h)), '--review-folder', folder] });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(readFileSync(join(folder, 'rendered-rules.txt')), readFileSync(join(h, '.claude', 'CLAUDE.md')));
});

for (const [label, at, skip, says = /the review folder is in or under /] of [
  ['under the pact folder of the home named for the run', h => join(h, '.pact', 'review'), false, /the review folder is in or under a Claude or pact folder of a home folder/],
  ['under a .claude folder outside it', (h, t) => join(tempDir(t), '.claude', 'review')],
  ['under a .Claude folder in another case', (h, t) => join(tempDir(t), '.Claude', 'review')],
  // PowerShell's path calls dropped the trailing dot and found the .claude
  // folder. Node's file calls keep it, so the parent is not found, and the
  // review module refuses under the same rule before it writes anything.
  ['a .claude folder spelled with a trailing dot', (h, t) => join(tempDir(t), '.claude.', 'review'), process.platform !== 'win32' && 'only Windows drops a trailing dot (not run)', /the review folder's parent folder does not exist/],
] as [string, (...args: any[]) => any, (boolean | string)?, RegExp?][]) {
  test(`bad case: -ReviewFolder ${label} refuses, and nothing is written there`, { skip: skip ?? false }, async t => {
    const repo = sharedRepo();
    const h = home(t);
    const folder = at(h, t);
    // The .claude parent exists (spelled without the dot); the review folder does not.
    mkdirSync(dirname(folder).replace(/\.$/, ''), { recursive: true });
    const r = await installInProcess(repo, h, { extra: ['--review-folder', folder] });
    refused(r);
    assert.match(r.stdout, new RegExp(`^review\\| FAIL review-folder: ${says.source}`, 'm'), r.out);
    assert.match(r.stdout, /^REFUSED: the review output was not written/m, r.out);
    assert.ok(!existsSync(join(dirname(folder).replace(/\.$/, ''), 'review')), 'the review folder was left behind');
  });
}

test('bad case: -ReviewFolder naming a folder that is not empty refuses', async t => {
  const repo = sharedRepo();
  const folder = tempDir(t);
  writeFileSync(join(folder, 'mine.txt'), 'x\n');
  const r = await installInProcess(repo, home(t), { extra: ['--review-folder', folder] });
  refused(r);
  assert.match(r.stdout, /^review\| FAIL review-folder: the review folder is not empty/m, r.out);
  assert.deepEqual(readdirSync(folder), ['mine.txt']);
});

test('bad case: a relative -ReviewFolder refuses before anything runs', async t => {
  const repo = sharedRepo();
  const r = await installInProcess(repo, home(t), { extra: ['--review-folder', 'review'] });
  refused(r);
  assert.match(r.stdout, /^REFUSED: --review-folder must be a full path/m, r.out);
  assert.doesNotMatch(r.stdout, /Install from commit/, r.out);
  assert.ok(!existsSync(join(repo, 'review')));
});

test('the review output is written only after every check passes: a refused configuration writes none', async t => {
  const repo = sharedRepo();
  const h = home(t);
  configure(h, '{"schema": 1, "edits": [{"mark": "moves", "op": "add-after", "file": "b.md"}]}\n', { 'b.md': 'See\u200b this.\n' });
  const folder = join(tempDir(t), 'review');
  const r = await installInProcess(repo, h, { extra: ['--review-folder', folder] });
  refused(r);
  assert.match(r.stdout, /^render\| FAIL invisible: /m, r.out);
  assert.ok(!existsSync(folder));
});

// #261 C5
test('the review output is written only after every check passes: seam A refusing writes none', async t => {
  // An agent whose name differs from its file: the render passes, and seam A refuses it.
  const repo = makeRepo(t, root => writeFileSync(join(root, 'pact', 'agents', 'probe.md'), '---\nname: other\ndescription: A test agent.\ntools: [Read, Glob, Grep]\n---\n\nBody.\n'));
  const h = home(t);
  configure(h, '{"schema": 1, "edits": [{"mark": "moves", "op": "replace", "file": "m2.md"}]}\n', { 'm2.md': '- **Grill the idea.**\n  I grill the idea.\n' });
  const folder = join(tempDir(t), 'review');
  const r = await installInProcess(repo, h, { extra: ['--review-folder', folder] });
  refused(r);
  assert.match(r.stdout, /^render\| RESULT: pass\r?$/m, r.out);
  assert.match(r.stdout, /^seam-a\| FAIL name-stem: /m, r.out);
  assert.ok(!existsSync(folder));
});

// #261 C14
test('the review output is written only after every check passes: a wrong hash on -Apply writes none', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const c = movesEdit();
  configure(h, c.config, c.blocks);
  const folder = join(tempDir(t), 'review');
  refused(await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', 'a'.repeat(64), '--review-folder', folder] }));
  assert.ok(!existsSync(folder));
});

// #261 C14
test('the review output is written only after every check passes: -Apply with no hash for a configuration writes none', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const c = movesEdit();
  configure(h, c.config, c.blocks);
  const folder = join(tempDir(t), 'review');
  const r = await installInProcess(repo, h, { apply: true, extra: ['--review-folder', folder] });
  refused(r);
  assert.match(r.stdout, /^REFUSED: a configuration applies, so --apply needs the full rendered hash/m, r.out);
  assert.ok(!existsSync(folder));
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
// This file's real-bootstrap run: the bootstrap reads the dirty tree, so this test calls install() itself.
test('the review output is written only after every check passes: -Apply on a dirty tree writes none', async t => {
  const repo = makeRepo(t);
  writeFileSync(join(repo, 'stray.txt'), 'x\n');
  const folder = join(tempDir(t), 'review');
  const h = home(t);
  const r = install(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(install(repo, h)), '--review-folder', folder] });
  refused(r);
  assert.match(r.stdout, /^REFUSED: the working tree is not clean\./m, r.out);
  assert.ok(!existsSync(folder));
});

// ------------------------------------------------------------ the renderer's new lines, parsed exactly

const R_NONE = "  if (config === NONE) head.push('CONFIG none');";
const R_USER = '`CONFIG user ${hash}`, `DIGEST ${digest}`, ...values.map(([k, v]) => `VALUE ${k} ${valueText(v)}`), ...editLines';
const R_PUSH = '  report.lines.push(`RENDERED ${sha256(rendered)}`, `DIFF ${sha256(diff)}`, ...head);';
const R_DIFF_WRITE = "  writeFileSync(join(out, DIFF_NAME), diff, { flag: 'wx' });";
const A64 = 'a'.repeat(64);

function plantRenderer(root, from, to) {
  plantModule(join(root, 'gates'), 'render', from, to);
}

// #261 C14
for (const [label, withConfig, from, to, why] of [
  ['an edit with no configuration', false, R_NONE, "  if (config === NONE) head.push('CONFIG none', 'EDIT moves remove');", 'the renderer reported a digest, a value, an edit, a retired name or an agent setting with no configuration'],
  ['one open part edited twice', true, R_USER, `${R_USER}, 'EDIT moves remove'`, 'the renderer reported one open part edited twice'],
  ['two hashes for one block file', true, R_USER, `${R_USER}, 'EDIT qualities replace ${A64} team/extra.md'`, 'the renderer reported two hashes for one block file: it changed while it was read'],
  ['a block path with a .. segment', true, R_USER, `${R_USER}, 'EDIT qualities replace ${A64} team/../extra.md'`, 'the renderer reported a block path the install does not read'],
  ['a block path ending in a dot', true, R_USER, `${R_USER}, 'EDIT qualities replace ${A64} x.md.'`, 'the renderer reported a block path the install does not read'],
  ['an edit to a part that is not open', true, R_USER, `${R_USER}, 'EDIT usage-pause remove'`, 'the renderer printed a line the install does not read'],
  ['an edit to a gated clause', true, R_USER, `${R_USER}, 'EDIT stop-and-escalate remove'`, 'the renderer printed a line the install does not read'],
  ['a remove that names a file', true, R_USER, `${R_USER}, 'EDIT qualities remove ${A64} x.md'`, 'the renderer printed a line the install does not read'],
  ['a block left out of the digest', true, R_USER, `${R_USER}, 'EDIT qualities replace ${A64} x.md'`, "the renderer's configuration digest is missing or does not match the configuration hashes it reported"],
  ['two diff hashes', false, R_PUSH, R_PUSH.replace('`DIFF ${sha256(diff)}`', '`DIFF ${sha256(diff)}`, `DIFF ${sha256(diff)}`'), 'the renderer reported two diff hashes'],
  ['no diff hash', false, R_PUSH, R_PUSH.replace('`DIFF ${sha256(diff)}`, ', ''), 'the renderer did not report exactly one output hash, one diff hash and one configuration line'],
  ['a diff hash that is not its diff\'s', false, R_PUSH, R_PUSH.replace('`DIFF ${sha256(diff)}`', `\`DIFF ${'0'.repeat(64)}\``), "the diff's hash does not match the one the renderer reported"],
  ['no diff file', false, R_DIFF_WRITE, '', 'the renderer did not leave exactly its rules file of at most 1 MiB, its diff, and an agent file only for an agent setting it reported'],
] as [string, boolean, string, string, string][]) {
  test(`bad case: a renderer that reports ${label} refuses`, async t => {
    // With no configuration, the renderer is also planted to skip the pact's default, so the no-configuration lines are what it reports (#183 T4a).
    const repo = makeRepo(t, root => {
      plantRenderer(root, from, to);
      if (!withConfig) plantNoDefault(join(root, 'gates'));
    });
    const h = home(t);
    if (withConfig) {
      const c = movesEdit();
      configure(h, c.config, c.blocks);
    }
    const r = await installInProcess(repo, h, { apply: true, extra: withConfig ? ['--rendered-hash', A64] : [] });
    refused(r);
    assert.match(r.stdout, /^render\| RESULT: pass\r?$/m, r.out);
    assert.match(r.stdout, new RegExp(`^REFUSED: ${why.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.`, 'm'), r.out);
    assert.ok(!existsSync(join(h, '.claude', 'CLAUDE.md')) && !existsSync(join(h, '.pact', 'install.json')), listTree(h).join('\n'));
  });
}
// ------------------------------------------------------------ a stray word never becomes the review folder

test('bad case: a stray full path after the named options refuses, and is never taken as the review folder', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const stray = join(tempDir(t), 'stray');
  const rendered = Buffer.from(withoutOpenMarks(readFileSync(join(repo, 'pact', 'rules.md'), 'utf8')));
  // Bound by position, the word would land on the next parameter in the block.
  const r = await installInProcess(repo, h, { extra: ['--rendered-hash', sha256(rendered), stray] });
  refused(r);
  assert.match(r.stdout, /^REFUSED: the command line holds 1 word the script does not read\./m, r.out);
  assert.ok(!existsSync(stray), 'the stray word was used as a folder');
  assert.ok(!r.out.includes(stray), 'the stray word was printed');
});

// ------------------------------------------------------------ after the Test review (#94)

const REVIEW_PUSH = '  report.lines.push(`REVIEW ${sha256(rules)} ${sha256(diff)}${work === undefined ? \'\' : ` ${sha256(work)}`}`);';

test('bad case: a review module that reports other hashes than this run rendered refuses', async t => {
  const repo = makeRepo(t, root => plantModule(join(root, 'gates'), 'review', REVIEW_PUSH, `  report.lines.push(\`REVIEW ${'0'.repeat(64)} \${sha256(diff)}\`);`));
  const folder = join(tempDir(t), 'review');
  const r = await installInProcess(repo, home(t), { extra: ['--review-folder', folder] });
  refused(r);
  assert.match(r.stdout, /^review\| RESULT: pass\r?$/m, r.out);
  // The module wrote its files and exited with a pass, so the message must not say nothing changed.
  assert.match(r.stdout, /^REFUSED: the review output was not written, or not as this run rendered it\. The review folder may hold what the review module wrote; nothing was installed\.\r?$/m, r.out);
  assert.deepEqual(readdirSync(folder).sort(), ['config.diff', 'rendered-rules.txt', 'rendered-work.txt']);
});

// ------------------------------------------------------------ the Cost limits part (#278)

const COST_BLOCK = '| Cost | Counted as | Limit | At the limit |\n| --- | --- | --- | --- |\n| Review rounds | Rounds of lens review | 2 | Ask me |\n';
const OLD_QUALITIES_BLOCK = '| Quality | Measure | Lens |\n| --- | --- | --- |\n| Functional suitability | the acceptance claims | `behaviour-lens` |\n';

// #287 C4, C7, C9 (seam 3) and the applied home happy path: a cost-limits edit shows the security-defaults line, installs the
// edited rows into the rules file, and is bound by the rendered hash the dry run printed.
test('a home cost-limits edit shows the security-defaults line and installs bound by its rendered hash', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const config = Buffer.from(`${JSON.stringify({ schema: 1, settings: { 'usage-pause': 90 }, edits: [{ mark: 'cost-limits', op: 'replace', file: 'team/cost.md' }] })}\n`);
  const blocks = { 'team/cost.md': Buffer.from(COST_BLOCK) };
  configure(h, config, blocks);
  const digest = sha256(`user ${sha256(config)}\nblock team/cost.md ${sha256(blocks['team/cost.md'])}\n`).slice(0, 12);
  let s = readFileSync(join(repo, 'pact', 'rules.md'), 'utf8').replace('When it is above 75%,', 'When it is above 90%,');
  s = editPart(s, 'cost-limits', () => COST_BLOCK.slice(0, -1).split('\n'));
  s = editPart(s, 'config-notice', () => ['', `**Configuration in effect.** This file was rendered with the configuration \`${digest}\`. It also shaped \`~/.pact/work.md\`.`, 'Values set: usage-pause 90. Parts edited: cost-limits (replace).']);
  const want = claudeCut(forClaude(withoutOpenMarks(s)));

  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  const lines = dry.stdout.replaceAll('\r\n', '\n').split('\n');
  const at = lines.findIndex(l => l.includes('SECURITY DEFAULTS'));
  assert.match(lines[at], /^WARN: SECURITY DEFAULTS: the user configuration edits cost-limits, which changes the pact's security defaults;/);
  assert.equal(lines.findIndex(l => l.includes('WARN')), at, 'no warning comes before it');
  assert.ok(!lines.some(l => l.includes('no Enough column')), 'the shipped Qualities table keeps its Enough column: no note');
  assert.equal(dryRunHash(dry), want.hash);

  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(readFileSync(join(h, '.claude', 'CLAUDE.md')), want.rules);
  assert.deepEqual(readFileSync(join(h, '.pact', 'work.md')), want.work);
  assert.match(readFileSync(join(h, '.pact', 'work.md'), 'utf8'), /\| Review rounds \| Rounds of lens review \| 2 \| Ask me \|/);
  assert.match(r.stdout, new RegExp(`^Installed commit [0-9a-f]{40} with configuration ${digest}; all files verified\.\r?$`, 'm'), r.out);
});

// #287 C7, C8 (seam 3): a configuration from before the change, with a Qualities edit that has no Enough column, still installs; the dry run notes it.
test('a pre-#278 Qualities edit still renders and installs, and its dry run notes that the cost rows limit the review itself', async t => {
  const repo = sharedRepo();
  const h = home(t);
  configure(h, `${JSON.stringify({ schema: 1, edits: [{ mark: 'qualities', op: 'replace', file: 'q.md' }] })}\n`, { 'q.md': OLD_QUALITIES_BLOCK });
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  const lines = dry.stdout.replaceAll('\r\n', '\n').split('\n');
  const sec = lines.findIndex(l => l.includes('SECURITY DEFAULTS'));
  assert.match(lines[sec], /edits qualities,/);
  assert.match(lines[sec + 1], /^NOTE: the user configuration edits qualities, and its table has no Enough column, so the Cost limits limit the review itself rather than any quality's lenses;/, 'the note follows the security-defaults line');
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  assert.equal(r.code, 0, r.out);
  assert.match(readFileSync(join(h, '.pact', 'work.md'), 'utf8'), /\| Functional suitability \| the acceptance claims \| `behaviour-lens` \|\n/);
});

// PACT-443 C1, and PACT-382 C9: the parts a configuration edits that sit below the work line reach the installed work file.
test('a configuration editing the tiers, lenses, qualities and cost limits installs them into the work file', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const marks = ['tiers', 'lenses', 'qualities', 'cost-limits'];
  const source = readFileSync(join(repo, 'pact', 'rules.md'), 'utf8').replaceAll('\r\n', '\n');
  // Each part as shipped, with a word of its own in its last row's second column.
  const block = mark => {
    const lines = source.split(`<!-- pact:begin ${mark} -->\n`)[1].split(`<!-- pact:end ${mark} -->`)[0].trimEnd().split('\n');
    const cells = lines.pop().split('|');
    cells[2] = `${cells[2].trimEnd()} canary-${mark} `;
    return Buffer.from(`${[...lines, cells.join('|')].join('\n')}\n`);
  };
  const config = Buffer.from(`${JSON.stringify({ schema: 1, edits: marks.map(mark => ({ mark, op: 'replace', file: `${mark}.md` })) })}\n`);
  configure(h, config, Object.fromEntries(marks.map(mark => [`${mark}.md`, block(mark)])));
  assert.equal((await applyBoundInProcess(repo, h)).code, 0);
  const work = readFileSync(join(h, '.pact', 'work.md'), 'utf8');
  const rules = readFileSync(join(h, '.claude', 'CLAUDE.md'), 'utf8');
  for (const mark of marks) assert.ok(work.includes(`canary-${mark}`) && !rules.includes(`canary-${mark}`), mark);
  // The line to a project's settings is in no part a person can replace.
  assert.ok(work.includes('pact-project.md'));
  for (const mark of marks) assert.ok(!block(mark).includes('pact-project.md'), mark);
});
