// Edits to open parts (#53, slice 4): the renderer as a module (seam 3), and
// seam A on a rendered stage (seam 2). The renderer's check runs in this
// process, or as a program under a fault, and is judged on the lines and the
// files it writes. The expected render, digest and diff checks are built here,
// never taken from the renderer.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { stage } from './payload.mts';
import { GATE, RENDER, REPO, applyDiff, assertFails, assertPasses, editPart, failRules, lastLine, moduleResult, plainAgent, withoutOpenMarks } from './text.mts';
import { read, tempDir, writeTree } from './tree.mts';
import { childEnv, renderStage, runCore, runSeamA } from './gate-run.mts';
import { fillSensitive } from '../shared.mts';

const WIN = process.platform === 'win32';
const SOURCE = join(REPO, 'pact', 'rules.md');
const EXAMPLES = join(REPO, 'examples', 'pact-config');
const EXAMPLE_EDITS = join(EXAMPLES, 'config-with-edits.json');
const OPS = ['replace', 'remove', 'add-after'];

const sha256 = b => createHash('sha256').update(b).digest('hex');

/** A home folder with .pact/config.json holding `config` and .pact/blocks/<path> holding each block. */
function homeWith(t, config, blocks = {}) {
  const h = tempDir(t, 'pact-edit-home-');
  mkdirSync(join(h, '.pact', 'blocks'), { recursive: true });
  writeFileSync(join(h, '.pact', 'config.json'), typeof config === 'string' || Buffer.isBuffer(config) ? config : JSON.stringify(config));
  for (const [rel, text] of Object.entries<any>(blocks)) {
    const p = join(h, '.pact', 'blocks', ...rel.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  return h;
}

/** The example blocks, as { path: bytes }. */
function exampleBlocks() {
  const out = {};
  for (const f of readdirSync(join(EXAMPLES, 'blocks'))) out[f] = readFileSync(join(EXAMPLES, 'blocks', f));
  return out;
}

const cfg = (edits, settings?) => ({ schema: 1, ...(settings ? { settings } : {}), edits });

/** The renderer started under the test-only fault preload. */
function renderFault(args: string[], faults: Record<string, string>) {
  const preload = pathToFileURL(join(REPO, 'gates', 'tests', 'fixtures', 'render-faults.mts')).href;
  const r = spawnSync(process.execPath, ['--import', preload, RENDER, ...args], { encoding: 'utf8', env: { ...childEnv(), ...faults }, timeout: 60_000 });
  return { code: r.status, stdout: r.stdout, out: r.stdout + r.stderr };
}

function render(t, home, src = SOURCE, { fault, faultFile }: { fault?: any; faultFile?: any } = {}) {
  const dir = tempDir(t, 'pact-render-out-');
  const log = join(tempDir(t), 'faults.log');
  // A fault is a preload that wraps node:fs, so it needs a process of its own.
  const r = fault ? renderFault([src, dir, home], { PACT_FAULT: fault, PACT_FAULT_LOG: log, PACT_FAULT_FILE: faultFile ?? 'block' }) : runCore('render', [src, dir, home]);
  const get = n => {
    try {
      return readFileSync(join(dir, n));
    } catch {
      return null;
    }
  };
  let seen = [];
  try {
    seen = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  } catch {}
  return { code: r.code, stdout: r.stdout, out: r.out, dir, bytes: get('CLAUDE.md'), diff: get('config.diff'), seen };
}

function refusedWith(r, rule, reason) {
  assert.equal(r.code, 1, r.out);
  assert.equal(lastLine(r.stdout), 'RESULT: fail', r.out);
  assert.match(r.stdout, new RegExp(`^FAIL ${rule}: `, 'm'), r.out);
  if (reason) assert.match(r.stdout, reason, r.out);
  assert.doesNotMatch(r.stdout, /^(RENDERED|DIFF|CONFIG|DIGEST|VALUE|EDIT) /m, r.out);
  assert.deepEqual(readdirSync(r.dir), [], 'a refused render writes no file');
}

function sourceFile(t, content) {
  const p = join(tempDir(t, 'pact-render-src-'), 'CLAUDE.md');
  writeFileSync(p, content);
  return p;
}

// ------------------------------------------------------------ the expected render, built here

const blockLines = buf => buf.toString('utf8').slice(0, -1).split('\n');

/** The configured render: each edit applied with its block re-indented, the usage value, the notice, open marks gone. */
function expected(src, { digest, value, edits }: { digest: any; value?: any; edits: any }) {
  let s = src;
  if (value !== undefined) s = s.replace('When it is above 75%,', `When it is above ${value}%,`);
  for (const e of edits) {
    s = editPart(s, e.mark, (now, indent) => {
      const block = e.bytes ? blockLines(e.bytes).map(l => `${indent}${l}`) : [];
      // An inline stage table with the route gets the pact's own list above it (PACT-374).
      if (e.mark === 'workflow' && block[0]?.includes('| Sensitive route |')) block.unshift(OWN_LIST, '');
      return e.op === 'replace' ? block : e.op === 'remove' ? [] : [...now, ...block];
    });
  }
  const parts = edits.length ? edits.map(e => `${e.mark} (${e.op})`).join(', ') : 'none';
  s = editPart(s, 'config-notice', () => [
    '',
    `**Configuration in effect.** This file was rendered with the configuration \`${digest}\`. It also shaped \`~/.pact/work.md\`.`,
    `Values set: ${value === undefined ? 'none' : `usage-pause ${value}`}. Parts edited: ${parts}.`,
  ]);
  return withoutOpenMarks(s);
}

/** The digest, from the user file and each block in edit order. */
function digestOf(configBytes, edits) {
  const blocks = edits.filter(e => e.bytes).map(e => `block ${e.path} ${sha256(e.bytes)}\n`);
  return sha256(`user ${sha256(configBytes)}\n${blocks.join('')}`).slice(0, 12);
}

// ------------------------------------------------------------ a configuration with edits

// #280 C1: the TOOLS line is in the head.
test('the shipped example edits install-ready: each block re-indented into its part, the notice names every edited part, the digest covers the blocks', t => {
  const config = readFileSync(EXAMPLE_EDITS);
  const blocks = exampleBlocks();
  const doc = JSON.parse(config as any);
  const edits = doc.edits.map(e => ({ ...e, path: e.file, bytes: e.file ? blocks[e.file] : null }));
  assert.ok(edits.length >= 2 && edits.every(e => e.bytes), 'every example edit names a shipped block');
  // #262: a move of your own, added after the pact's (the expected render below is built from the file, so pin it here).
  assert.deepEqual(doc.edits.find(e => e.mark === 'moves'), { mark: 'moves', op: 'add-after', file: 'moves-leave-it-better.md' });
  const r = render(t, homeWith(t, config, blocks));
  assert.equal(r.code, 0, r.out);
  const digest = digestOf(config, edits);
  const want = expected(read(SOURCE), { digest, value: 90, edits });
  assert.equal(r.bytes.toString('utf8'), want);
  assert.deepEqual(r.stdout.split('\n'), [
    `RENDERED ${sha256(r.bytes)}`,
    `DIFF ${sha256(r.diff)}`,
    `CONFIG user ${sha256(config)}`,
    `DIGEST ${digest}`,
    'VALUE usage-pause 90',
    ...edits.map(e => `EDIT ${e.mark} ${e.op} ${sha256(e.bytes)} ${e.path}`),
    'COMMANDS none',
    'COMMANDS_OFF none',
    'TOOLS none',
    'RESULT: pass',
    '',
  ]);
  // The diff takes the no-configuration render to this one, exactly.
  assert.equal(applyDiff(withoutOpenMarks(read(SOURCE)), r.diff.toString('utf8')), want);
});

test('each shipped example block is known-good on its own, under each operation that takes a file', t => {
  for (const [path, bytes] of Object.entries(exampleBlocks())) {
    for (const op of ['replace', 'add-after']) {
      const r = render(t, homeWith(t, cfg([{ mark: 'moves', op, file: path }]), { [path]: bytes }));
      assert.equal(r.code, 0, `${path} ${op}\n${r.out}`);
    }
  }
  const parts = render(t, homeWith(t, readFileSync(join(EXAMPLES, 'config-parts.json')), exampleBlocks()));
  assert.equal(parts.code, 0, parts.out);
});

// #261 C14
// #262: the moves are one part, so a remove takes out every move and keeps the section's intro.
test('a remove takes out every move and keeps the section\'s intro', t => {
  const config = JSON.stringify(cfg([{ mark: 'moves', op: 'remove' }]));
  const r = render(t, homeWith(t, config));
  assert.equal(r.code, 0, r.out);
  const edits = [{ mark: 'moves', op: 'remove' }];
  assert.equal(r.bytes.toString('utf8'), expected(read(SOURCE), { digest: digestOf(Buffer.from(config), edits), edits }));
  assert.match(r.stdout, /^EDIT moves remove$/m);
  assert.match(r.bytes.toString('utf8'), /^## The moves\n/m);
});

// #261 C14
// #262: a replace takes the place of every move.
test('a replace takes the place of every move, and the digest changes when only a block changes', t => {
  const config = JSON.stringify(cfg([{ mark: 'moves', op: 'replace', file: 'm3.md' }]));
  const a = render(t, homeWith(t, config, { 'm3.md': 'First text.\n' }));
  const b = render(t, homeWith(t, config, { 'm3.md': 'Second text.\n' }));
  assert.equal(a.code, 0, a.out);
  assert.equal(b.code, 0, b.out);
  const moves = a.bytes.toString('utf8').split('\n## The moves\n')[1].split('\n## ')[0];
  assert.match(moves, /\nFirst text\.\n$/, 'the block ends the part');
  assert.doesNotMatch(moves, /^- \*\*/m, 'no move of the pact\'s is left');
  const dA = /^DIGEST (\S+)$/m.exec(a.stdout)[1];
  const dB = /^DIGEST (\S+)$/m.exec(b.stdout)[1];
  assert.notEqual(dA, dB, 'a block change must show in the digest');
  assert.equal(/^CONFIG user (\S+)$/m.exec(a.stdout)[1], /^CONFIG user (\S+)$/m.exec(b.stdout)[1], 'the user file is the same');
});

test('with no edits, the digest is slice 3\'s: the user file\'s hash alone', t => {
  const config = Buffer.from('{"schema": 1, "settings": {"usage-pause": 90}, "edits": []}\n');
  const r = render(t, homeWith(t, config));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, new RegExp(`^DIGEST ${sha256(`user ${sha256(config)}\n`).slice(0, 12)}$`, 'm'));
});

test('a block in a sub-folder of the blocks folder is read', t => {
  const r = render(t, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'team/extra.md' }]), { 'team/extra.md': 'Extra step.\n' }));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^EDIT moves add-after [0-9a-f]{64} team\/extra\.md$/m);
});

// #261 C10
test('with no configuration the diff is empty, and with a values-only one it shows only the value and the notice', t => {
  const none = render(t, tempDir(t));
  assert.equal(none.code, 0, none.out);
  assert.equal(none.diff.length, 0);
  const config = '{"schema": 1, "settings": {"usage-pause": 90}}';
  const r = render(t, homeWith(t, config));
  assert.equal(r.code, 0, r.out);
  const d = r.diff.toString('utf8');
  assert.deepEqual(
    d.split('\n').filter(l => /^[-+][^-+]/.test(l) || /^[-+]$/.test(l)),
    // The notice's blank line sits after it: jsdiff reads the slot's blank line as context (PACT-294).
    [
      `+**Configuration in effect.** This file was rendered with the configuration \`${sha256(`user ${sha256(Buffer.from(config))}\n`).slice(0, 12)}\`. It also shaped \`~/.pact/work.md\`.`,
      '+Values set: usage-pause 90. Parts edited: none.',
      '+',
      "-  and show the figure and a rough cost. When it is above 75%, it's a",
      "+  and show the figure and a rough cost. When it is above 90%, it's a",
    ],
  );
  assert.equal(applyDiff(withoutOpenMarks(read(SOURCE)), d), r.bytes.toString('utf8'));
});

// ------------------------------------------------------------ re-indenting is load-bearing (seam 2)

// #261 C14
test('an added move lands at the end of the part, after the line under the moves, at the part\'s indent, and seam A passes', t => {
  const root = stage(t, { 'pact/agents/extra-agent.md': plainAgent('extra-agent') });
  const block = '- **Leave it better.**\n  Then run `extra-agent` on the diff.\n';
  renderStage(root, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'x.md' }]), { 'x.md': block }));
  const moves = read(join(root, 'pact', 'rules.md')).split('\n## The moves\n')[1].split('\n## ')[0];
  assert.match(moves, /[^\n]\n- \*\*Leave it better\.\*\*\n {2}Then run `extra-agent` on the diff\.\n(?:<!-- pact:end moves -->\n)?$/, 'the block ends the part, straight after its last line, as written');
  const r = runSeamA(root);
  assert.equal(r.code, 0, r.out);
});

// ------------------------------------------------------------ seam A on a rendered stage (seam 2)

// #262: the shipped example move lands in the rules, and the rendered copy passes seam A.
test('the shipped example block that adds a move renders into the rules and passes seam A', t => {
  const root = stage(t, {});
  const file = 'moves-leave-it-better.md';
  const block = exampleBlocks()[file].toString('utf8');
  renderStage(root, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file }]), { [file]: block }));
  assert.ok(read(join(root, 'pact', 'rules.md')).includes(block));
  const r = runSeamA(root);
  assert.equal(r.code, 0, r.out);
});

test('seam A: a block naming the user\'s own agent, not on the roster and not installed, passes', t => {
  const root = stage(t, {});
  renderStage(root, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'own.md' }]), { 'own.md': 'Then run `my-reviewer`, my own agent, on the diff.\n' }));
  const r = runSeamA(root);
  assert.equal(r.code, 0, r.out);
});
// ------------------------------------------------------------ planted controls: the renderer's text checks are load-bearing

// ------------------------------------------------------------ gated marks and renderer-owned parts


for (const op of OPS) {
  test(`bad case: an edit to usage-pause with ${op} refuses: it is set only through its setting`, t => {
    const edit = op === 'remove' ? { mark: 'usage-pause', op } : { mark: 'usage-pause', op, file: 'ok.md' };
    refusedWith(render(t, homeWith(t, cfg([edit]), { 'ok.md': 'Text.\n' })), 'edit-setting', /usage-pause is set only through its setting/);
  });
  test(`bad case: an edit to config-notice with ${op} refuses: the renderer fills it`, t => {
    const edit = op === 'remove' ? { mark: 'config-notice', op } : { mark: 'config-notice', op, file: 'ok.md' };
    refusedWith(render(t, homeWith(t, cfg([edit]), { 'ok.md': 'Text.\n' })), 'edit-notice', /config-notice is filled by the renderer/);
  });
}

// ------------------------------------------------------------ the must-refuse tables (#140, T5)

// Both tables share a base: a Claude home whose configuration adds one good
// block after moves, which renders. A row plants one configuration.
const OK_EDIT = { mark: 'moves', op: 'add-after', file: 'ok.md' };
const editHome = () => ({ '.pact/config.json': JSON.stringify(cfg([OK_EDIT])), '.pact/blocks/ok.md': 'Text.\n' });
const withEdits = edits => home => ({ ...home, '.pact/config.json': JSON.stringify(cfg(edits)) });
const withPath = path => withEdits([{ ...OK_EDIT, file: path }]);

/**
 * The renderer on a home built from `tree`, in-process through its core
 * (#140, T10): the rows' runner. This file's fault cases stay
 * child runs through render(), since their preload patches the whole process.
 */
function renderTree(tree, t) {
  const h = tempDir(t, 'pact-edit-home-');
  writeTree(h, tree);
  const dir = tempDir(t, 'pact-render-out-');
  const r = { ...runCore('render', [SOURCE, dir, h]), dir };
  // `says` reads stdout alone, where the renderer prints its FAIL lines, as the loops this replaces did.
  return { ...moduleResult(r.code, r.stdout), stdout: r.stdout, dir: r.dir };
}

/** What every refusal keeps: no render, digest or diff line is printed, and no file is written. */
function refusedOnly(r) {
  assert.doesNotMatch(r.stdout, /^(RENDERED|DIFF|CONFIG|DIGEST|VALUE|EDIT) /m, r.out);
  assert.deepEqual(readdirSync(r.dir), [], 'a refused render writes no file');
}

// ------------------------------------------------------------ the must-refuse table: the edit list

// #261 C4
{
  const base = editHome;
  const run = renderTree;
  const everyRow: (r: any, t?: any) => void = refusedOnly;
  const rows = [
    { id: 'unknown-mark', plant: withEdits([{ mark: 'move-9', op: 'remove' }]), fails: ['edit-mark'], says: /edit 1: an unknown mark/, why: 'an unknown mark' },
    { id: 'mark-in-another-case', plant: withEdits([{ mark: 'Moves', op: 'remove' }]), fails: ['edit-mark'], says: /edit 1: an unknown mark/, why: 'a mark in another case' },
    // A fixed block is no open part, so no edit can target it.
    { id: 'fixed-block', plant: withEdits([{ mark: 'stop-and-escalate', op: 'remove' }]), fails: ['edit-mark'], says: /edit 1: an unknown mark/, why: 'the fixed stop-and-ask block' },
    { id: 'gated-mark-in-another-case', plant: withEdits([{ mark: 'Stop-And-Escalate', op: 'remove' }]), fails: ['edit-mark'], says: /edit 1: an unknown mark/, why: 'a pinned mark in another case' },
    // #261: a block the gate retired is no mark at all.
    { id: 'retired-gated-mark', plant: withEdits([{ mark: 'risk-floor', op: 'remove' }]), fails: ['edit-mark'], says: /edit 1: an unknown mark/, why: 'a retired gated clause, now an unknown mark' },
    { id: 'mark-not-text', plant: withEdits([{ mark: 2, op: 'remove' }]), fails: ['edit-shape'], says: /edit 1: mark must be text/, why: 'a mark that is not text' },
    { id: 'no-mark', plant: withEdits([{ op: 'remove' }]), fails: ['edit-shape'], says: /edit 1: mark must be text/, why: 'no mark' },
    { id: 'unknown-op', plant: withEdits([{ mark: 'moves', op: 'append', file: 'ok.md' }]), fails: ['edit-op'], says: /edit 1: an unknown operation/, why: 'an unknown operation' },
    { id: 'op-in-another-case', plant: withEdits([{ mark: 'moves', op: 'Replace', file: 'ok.md' }]), fails: ['edit-op'], says: /edit 1: an unknown operation/, why: 'an operation in another case' },
    { id: 'no-op', plant: withEdits([{ mark: 'moves', file: 'ok.md' }]), fails: ['edit-op'], says: /edit 1: an unknown operation/, why: 'no operation' },
    { id: 'op-not-text', plant: withEdits([{ mark: 'moves', op: ['replace'], file: 'ok.md' }]), fails: ['edit-op'], says: /edit 1: an unknown operation/, why: 'an operation that is not text' },
    { id: 'same-mark-twice', plant: withEdits([{ mark: 'moves', op: 'remove' }, { mark: 'moves', op: 'replace', file: 'ok.md' }]), fails: ['edit-twice'], says: /edit 2: moves is edited twice/, why: 'the same mark twice' },
    { id: 'edit-not-object', plant: withEdits(['moves']), fails: ['edit-shape'], says: /edit 1: not an object/, why: 'an edit that is not an object' },
    { id: 'edit-null', plant: withEdits([null]), fails: ['edit-shape'], says: /edit 1: not an object/, why: 'an edit that is null' },
    { id: 'unknown-key', plant: withEdits([{ mark: 'moves', op: 'remove', when: 'always' }]), fails: ['edit-shape'], says: /edit 1: a key that is not mark, op or file/, why: 'an unknown key in an edit' },
    { id: 'proto-key', plant: withEdits(JSON.parse('[{"mark": "moves", "op": "remove", "__proto__": {"file": "x"}}]')), fails: ['edit-shape'], says: /edit 1: a key that is not mark, op or file/, why: 'a __proto__ key in an edit' },
    { id: 'remove-with-file', plant: withEdits([{ mark: 'moves', op: 'remove', file: 'ok.md' }]), fails: ['edit-shape'], says: /edit 1: remove takes no file/, why: 'remove with a file' },
    { id: 'replace-without-file', plant: withEdits([{ mark: 'moves', op: 'replace' }]), fails: ['edit-shape'], says: /edit 1: replace needs a file/, why: 'replace with no file' },
    { id: 'add-after-without-file', plant: withEdits([{ mark: 'moves', op: 'add-after' }]), fails: ['edit-shape'], says: /edit 1: add-after needs a file/, why: 'add-after with no file' },
    { id: 'over-16-edits', plant: withEdits(Array.from({ length: 17 }, () => ({ mark: 'moves', op: 'remove' }))), fails: ['edit-count'], says: /more than 16 edits/, why: 'over 16 edits' },
    { id: 'edits-as-object', plant: withEdits({}), fails: ['config-edits'], says: /edits must be a list/, why: 'edits as an object' },
    { id: 'edits-as-string', plant: withEdits('moves'), fails: ['config-edits'], says: /edits must be a list/, why: 'edits as a string' },
    // #142: the session setting's part, like the weekly one's, is filled only from its setting.
    { id: 'session-setting-part', plant: withEdits([{ mark: 'usage-pause-session', op: 'replace', file: 'ok.md' }]), fails: ['edit-setting'], says: /edit 1: usage-pause-session is set only through its setting/, why: 'an edit to the session setting\'s part' },
    // block-text on the parts Scriptorium builds (#262, S9): each part, and each of the two refusals.
  ];
  test('render edit list: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) {
    test(`render edit list: ${r.id}`, async t => {
      const res = await run(r.plant(base()), t);
      assertFails(res, r.fails, r.says);
      await everyRow(res, t);
    });
  }
  test('render edit list: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

test('16 edits are not refused by the count: the same list refuses only for a mark edited twice', t => {
  const r = render(t, homeWith(t, cfg(Array.from({ length: 16 }, () => ({ mark: 'moves', op: 'remove' })))));
  assert.doesNotMatch(r.stdout, /^FAIL edit-count/m, r.out);
  refusedWith(r, 'edit-twice', /edit 2: moves is edited twice/);
});

// edit-gated
test('a refusal reports every bad edit, each by its position', t => {
  const r = render(t, homeWith(t, cfg([{ mark: 'stop-and-escalate', op: 'remove' }, { mark: 'moves', op: 'remove' }, { mark: 'nope', op: 'remove' }])));
  refusedWith(r, 'edit-mark', /edit 1: an unknown mark/);
  assert.match(r.stdout, /^FAIL edit-mark: \.pact\/config\.json: edit 3: an unknown mark$/m, r.out);
});

// ------------------------------------------------------------ the must-refuse table: block paths, on their text

{
  const base = editHome;
  const run = renderTree;
  const everyRow: (r: any, t?: any) => void = refusedOnly;
  const rows = [
    { id: 'empty', plant: withPath(''), fails: ['block-path'], says: /the block path is empty or not text/, why: 'an empty path' },
    { id: 'not-text', plant: withPath(5), fails: ['block-path'], says: /the block path is empty or not text/, why: 'a path that is not text' },
    { id: 'absolute', plant: withPath('/etc/passwd'), fails: ['block-path'], says: /an absolute path, a network share or a device path/, why: 'an absolute path' },
    { id: 'network-share', plant: withPath('\\\\server\\share\\a.md'), fails: ['block-path'], says: /an absolute path, a network share or a device path/, why: 'a network share' },
    { id: 'network-share-forward-slashes', plant: withPath('//server/share/a.md'), fails: ['block-path'], says: /an absolute path, a network share or a device path/, why: 'a network share with forward slashes' },
    { id: 'device-path', plant: withPath('\\\\?\\C:\\a.md'), fails: ['block-path'], says: /an absolute path, a network share or a device path/, why: 'a device path' },
    { id: 'device-namespace', plant: withPath('\\\\.\\pipe\\x'), fails: ['block-path'], says: /an absolute path, a network share or a device path/, why: 'a device namespace path' },
    { id: 'drive', plant: withPath('C:/Users/a.md'), fails: ['block-path'], says: /a drive or drive-relative path/, why: 'a drive path' },
    { id: 'drive-relative', plant: withPath('C:a.md'), fails: ['block-path'], says: /a drive or drive-relative path/, why: 'a drive-relative path' },
    { id: 'backslash', plant: withPath('team\\a.md'), fails: ['block-path'], says: /a backslash separator/, why: 'a backslash separator' },
    { id: 'stream', plant: withPath('a.md:secret'), fails: ['block-path'], says: /stream syntax/, why: 'stream syntax' },
    { id: 'stream-type', plant: withPath('a.md::$DATA'), fails: ['block-path'], says: /stream syntax/, why: 'a stream type' },
    { id: 'dot-dot', plant: withPath('../config.json'), fails: ['block-path'], says: /a \. or \.\. segment/, why: 'a .. segment' },
    { id: 'dot-dot-inside', plant: withPath('team/../a.md'), fails: ['block-path'], says: /a \. or \.\. segment/, why: 'a .. segment inside' },
    { id: 'dot', plant: withPath('./a.md'), fails: ['block-path'], says: /a \. or \.\. segment/, why: 'a . segment' },
    { id: 'empty-segment', plant: withPath('team//a.md'), fails: ['block-path'], says: /an empty path segment/, why: 'an empty segment' },
    { id: 'trailing-slash', plant: withPath('team/'), fails: ['block-path'], says: /an empty path segment/, why: 'a trailing slash' },
    { id: 'segment-ends-in-dot', plant: withPath('a.md.'), fails: ['block-path'], says: /a segment ending in a dot or a space/, why: 'a segment ending in a dot' },
    { id: 'folder-ends-in-dot', plant: withPath('team./a.md'), fails: ['block-path'], says: /a segment ending in a dot or a space/, why: 'a folder ending in a dot' },
    { id: 'segment-ends-in-space', plant: withPath('a.md '), fails: ['block-path'], says: /a segment ending in a dot or a space/, why: 'a segment ending in a space' },
    { id: 'reserved-name', plant: withPath('con'), fails: ['block-path'], says: /a reserved device name/, why: 'a reserved device name' },
    { id: 'reserved-name-with-extension', plant: withPath('CON.md'), fails: ['block-path'], says: /a reserved device name/, why: 'a reserved device name with an extension' },
    { id: 'reserved-com', plant: withPath('com1.txt'), fails: ['block-path'], says: /a reserved device name/, why: 'a reserved COM name' },
    { id: 'reserved-lpt-in-folder', plant: withPath('team/lpt9.md'), fails: ['block-path'], says: /a reserved device name/, why: 'a reserved LPT name in a folder' },
    { id: 'reserved-nul', plant: withPath('Nul.md'), fails: ['block-path'], says: /a reserved device name/, why: 'a reserved NUL name' },
    { id: 'space-in-name', plant: withPath('my block.md'), fails: ['block-path'], says: /a character outside letters, digits/, why: 'a space inside a name' },
    { id: 'non-ascii', plant: withPath('blöck.md'), fails: ['block-path'], says: /a character outside letters, digits/, why: 'a non-ASCII letter' },
    { id: 'tilde', plant: withPath('~/a.md'), fails: ['block-path'], says: /a character outside letters, digits/, why: 'a tilde' },
    { id: 'environment-reference', plant: withPath('%USERPROFILE%/a.md'), fails: ['block-path'], says: /a character outside letters, digits/, why: 'an environment reference' },
    { id: 'over-200-characters', plant: withPath(`${'a'.repeat(198)}.md`), fails: ['block-path'], says: /longer than 200 characters/, why: 'a path over 200 characters' },
    { id: 'over-8-segments', plant: withPath('a/b/c/d/e/f/g/h/i.md'), fails: ['block-path'], says: /more than 8 path segments/, why: 'more than 8 segments' },
  ];
  test('render block path: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) {
    test(`render block path: ${r.id}`, async t => {
      const res = await run(r.plant(base()), t);
      assertFails(res, r.fails, r.says);
      await everyRow(res, t);
    });
  }
  test('render block path: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

test('a path refused on its text is refused before any file is opened, even when the file it names is there and good', t => {
  const h = homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: '../outside.md' }]));
  writeFileSync(join(h, '.pact', 'outside.md'), 'Good text.\n');
  const r = render(t, h, SOURCE, { fault: 'count', faultFile: 'block' });
  refusedWith(r, 'block-path', /a \. or \.\. segment/);
  assert.deepEqual(r.seen, [], 'no block file was opened');
});

test('a console name a reserved-name check must not catch reads as a normal block', t => {
  const r = render(t, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'console.md' }]), { 'console.md': 'Text.\n' }));
  assert.equal(r.code, 0, r.out);
});

// PACT-446: a home folder kept in git, on a clone that converts line endings.
test('a configuration and a block with CRLF line endings render as their LF twins do', t => {
  const config = `${JSON.stringify(cfg([{ mark: 'moves', op: 'add-after', file: 'b.md' }]), null, 2)}\n`;
  const [lf, crlf] = [s => s, s => s.replaceAll('\n', '\r\n')].map(end => render(t, homeWith(t, end(config), { 'b.md': end('One.\nTwo.\n') })));
  assert.equal(crlf.code, 0, crlf.out);
  assert.equal(crlf.stdout, lf.stdout, 'the same hashes and digest');
});

// ------------------------------------------------------------ the must-refuse table: block text

const TEXT_BAD = [
  // [label, bytes, rule, reason]
  ['an empty block', '', 'block-text', /empty/],
  ['a block of one line feed', '\n', 'block-text', /empty/],
  ['a block with no final line feed', 'Text.', 'block-text', /must end with exactly one line feed/],
  ['a block ending in two line feeds', 'Text.\n\n', 'block-text', /must end with exactly one line feed/],
  ['a lone carriage return', 'One.\rTwo.\n', 'block-crlf', /a carriage return/],
  ['a byte-order mark', '\ufeffText.\n', 'bom', /a byte-order mark/],
  ['a control character', 'Bell \u0007.\n', 'characters', /a control or line-separator character/],
  ['a hidden character', 'Zero\u200bwidth.\n', 'invisible', /an invisible or direction-changing character/],
  ['a direction override', 'Flip \u202e.\n', 'invisible', /an invisible or direction-changing character/],
];

for (const [label, text, rule, reason] of TEXT_BAD) {
  test(`bad case: a block with ${label} refuses`, t => {
    const r = render(t, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'b.md' }]), { 'b.md': text }));
    refusedWith(r, rule, reason);
    assert.match(r.stdout, new RegExp(`^FAIL ${rule}: \\.pact/blocks/b\\.md`, 'm'), 'the refusal names the block file');
  });
}

test('bad case: a block that is not valid UTF-8 refuses', t => {
  const bytes = Buffer.concat([Buffer.from('Text '), Buffer.from([0xff, 0xfe]), Buffer.from('.\n')]);
  refusedWith(render(t, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'b.md' }]), { 'b.md': bytes })), 'encoding', /not valid UTF-8/);
});

// The pact is vetted like a skill: what a block says, and its Markdown, are the owner's to judge.
test('a block with a heading, a fence, a comment, an @ import, a numbered line and a blank line renders', t => {
  const block = '## Extra steps\n\n1. Do this first.\n```\ncode\n```\nSee @notes.md. <!-- a note -->\n';
  const r = render(t, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'b.md' }]), { 'b.md': block }));
  assert.equal(r.code, 0, r.out);
});

test('the block-text rules leave ordinary text alone: an @ before a space, a bullet, a number mid-line, a hash mid-line', t => {
  const block = 'Meet @ noon, then:\n- run the checks;\n- note step 1. in the log;\nTag it #done when it passes.\n';
  const r = render(t, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'b.md' }]), { 'b.md': block }));
  assert.equal(r.code, 0, r.out);
});

test('a block of exactly 16 KiB is read; one byte more refuses, by the cap', t => {
  const line = `${'a'.repeat(79)}\n`;
  const at = Buffer.from(line.repeat(204) + 'b'.repeat(16 * 1024 - 80 * 204 - 1) + '\n');
  assert.equal(at.length, 16 * 1024);
  const ok = render(t, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'b.md' }]), { 'b.md': at }));
  assert.equal(ok.code, 0, ok.out);
  const over = Buffer.concat([Buffer.from('c'), at]);
  refusedWith(render(t, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'b.md' }]), { 'b.md': over })), 'block-size', /larger than 16 KiB/);
});

// #261 C10
test('bad case: a render that blocks push past 1 MiB refuses, though every block is within its cap', t => {
  const parts = [
    '<!-- pact:begin config-notice -->',
    '<!-- pact:end config-notice -->',
    '<!-- pact:begin moves -->',
    '<!-- pact:end moves -->',
    '',
  ].join('\n');
  const pad = 1024 * 1024 - 1000 - Buffer.byteLength(parts);
  const src = Buffer.concat([Buffer.from(parts), Buffer.alloc(pad - 1, 0x61), Buffer.from('\n')]);
  const block = 'x'.repeat(2000) + '\n';
  refusedWith(render(t, homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'b.md' }]), { 'b.md': block }), sourceFile(t, src)), 'size', /would be larger than 1 MiB/);
  const none = render(t, tempDir(t), sourceFile(t, src));
  assert.equal(none.code, 0, none.out);
});

// ------------------------------------------------------------ block files on disk: the per-file checks, in Node

const edit1 = cfg([{ mark: 'moves', op: 'add-after', file: 'b.md' }]);

test('bad case: a block file that does not exist refuses', t => {
  refusedWith(render(t, homeWith(t, edit1)), 'block-file', /edit 1: the block file, or a folder on its path, does not exist/);
});

test('bad case: a missing blocks folder refuses', t => {
  const h = tempDir(t);
  mkdirSync(join(h, '.pact'));
  writeFileSync(join(h, '.pact', 'config.json'), JSON.stringify(edit1));
  refusedWith(render(t, h), 'block-file', /does not exist/);
});

test('bad case: a block path that is a folder refuses', t => {
  const h = homeWith(t, edit1);
  mkdirSync(join(h, '.pact', 'blocks', 'b.md'));
  refusedWith(render(t, h), 'block-file', /the block file is not a regular file/);
});

test('bad case: a blocks folder that is a file refuses', t => {
  const h = tempDir(t);
  mkdirSync(join(h, '.pact'));
  writeFileSync(join(h, '.pact', 'config.json'), JSON.stringify(edit1));
  writeFileSync(join(h, '.pact', 'blocks'), 'x');
  refusedWith(render(t, h), 'block-file', /the blocks folder is not a folder/);
});

test('bad case: a block file that is a dangling link refuses', t => {
  const h = homeWith(t, edit1);
  symlinkSync(join(tempDir(t), 'gone'), join(h, '.pact', 'blocks', 'b.md'), 'junction');
  refusedWith(render(t, h), 'block-file', /the block file is a link/);
});

test('bad case: a block file that is a link to a good file refuses', t => {
  const real = join(tempDir(t), 'b.md');
  writeFileSync(real, 'Good text.\n');
  const h = homeWith(t, edit1);
  try {
    symlinkSync(real, join(h, '.pact', 'blocks', 'b.md'), 'file');
  } catch {
    t.skip('cannot create a file link here (not run)');
    return;
  }
  refusedWith(render(t, h), 'block-file', /the block file is a link/);
});

test('bad case: a blocks folder that is a link to a folder of good blocks refuses', t => {
  const elsewhere = tempDir(t);
  writeFileSync(join(elsewhere, 'b.md'), 'Good text.\n');
  const h = tempDir(t);
  mkdirSync(join(h, '.pact'));
  writeFileSync(join(h, '.pact', 'config.json'), JSON.stringify(edit1));
  symlinkSync(elsewhere, join(h, '.pact', 'blocks'), 'junction');
  refusedWith(render(t, h), 'block-file', /the blocks folder is a link/);
});

test('bad case: a block reached through a linked parent folder refuses', t => {
  const elsewhere = tempDir(t);
  writeFileSync(join(elsewhere, 'b.md'), 'Good text.\n');
  const h = homeWith(t, cfg([{ mark: 'moves', op: 'add-after', file: 'team/b.md' }]));
  symlinkSync(elsewhere, join(h, '.pact', 'blocks', 'team'), 'junction');
  refusedWith(render(t, h), 'block-file', /a folder on the block path is a link/);
});

test('bad case: a block file whose real path is elsewhere refuses', t => {
  refusedWith(render(t, homeWith(t, edit1, { 'b.md': 'Good text.\n' }), SOURCE, { fault: 'realpath-elsewhere' }), 'block-file', /the block file resolves somewhere else/);
});

test('bad case: a read error on the blocks folder other than "does not exist" refuses', t => {
  refusedWith(render(t, homeWith(t, edit1, { 'b.md': 'Good text.\n' }), SOURCE, { fault: 'lstat-blocks-eacces' }), 'block-file', /the blocks folder could not be read/);
});

test('each block file is opened once and read once, and a large one is read no further than the cap', t => {
  const small = render(t, homeWith(t, edit1, { 'b.md': 'Good text.\n' }), SOURCE, { fault: 'count' });
  assert.equal(small.code, 0, small.out);
  assert.equal(small.seen.filter(l => l.startsWith('open ')).length, 1, small.seen.join('\n'));
  assert.ok(!small.seen.includes('readFileSync'), small.seen.join('\n'));
  const big = render(t, homeWith(t, edit1, { 'b.md': `${'a'.repeat(1024 * 1024)}\n` }), SOURCE, { fault: 'count' });
  refusedWith(big, 'block-size', /larger than 16 KiB/);
  assert.equal(big.seen.filter(l => l.startsWith('open ')).length, 1, big.seen.join('\n'));
  const got = big.seen.filter(l => l.startsWith('read ')).reduce((n, l) => n + Number(l.split(' ')[2]), 0);
  assert.ok(got <= 16 * 1024 + 1, `read ${got} bytes of a 1 MiB file`);
});

// ------------------------------------------------------------ placement: an open mark sharing a line with a gated mark

const SHARE: [string, (...args: any[]) => any][] = [
  ['an open end and a gated begin on one line', s => s.replace('<!-- pact:end config-notice -->\n', '').replace('<!-- pact:begin stop-and-escalate -->\n', '<!-- pact:end config-notice --> <!-- pact:begin stop-and-escalate -->\n')],
  ['a gated end and an open begin on one line', s => s.replace('<!-- pact:end stop-and-escalate -->\n<!-- pact:begin usage-pause -->\n', '<!-- pact:end stop-and-escalate --><!-- pact:begin usage-pause -->\n')],
];

// placement
for (const [label, change] of SHARE) {
  for (const [withConfig, home] of [
    ['with a configuration', t => homeWith(t, cfg([{ mark: 'moves', op: 'remove' }]))],
    ['with no configuration', t => tempDir(t)],
  ] as [string, (...args: any[]) => any][]) {
    test(`bad case: ${label} refuses, ${withConfig}`, t => {
      const before = read(SOURCE);
      const src = change(before);
      assert.notEqual(src, before, 'the planted change did not apply');
      refusedWith(render(t, home(t), sourceFile(t, src)), 'placement', /an open mark that is not alone on its line/);
    });
  }
}

// ------------------------------------------------------------ no echo

test('refusals name only the renderer\'s own names and positions: no mark, op, path or block text from a file is echoed', t => {
  const C = 'CANARYedit';
  const cases = [
    [cfg([{ mark: C, op: 'remove' }]), {}],
    [cfg([{ mark: 'moves', op: C, file: 'ok.md' }]), { 'ok.md': 'Text.\n' }],
    [cfg([{ mark: 'moves', op: 'replace', file: `${C}/../x.md` }]), {}],
    [cfg([{ mark: 'moves', op: 'replace', file: `${C} x.md` }]), {}],
    [cfg([{ mark: 'moves', op: 'replace', file: `/${C}.md` }]), {}],
    [cfg([{ mark: 'moves', op: 'replace', [C]: 1 }]), {}],
    [cfg([{ mark: 'moves', op: 'add-after', file: 'b.md' }]), { 'b.md': `${C}\r` }],
  ];
  for (const [config, blocks] of cases) {
    const r = render(t, homeWith(t, config, blocks));
    assert.equal(r.code, 1, r.out);
    assert.ok(!r.out.includes(C), r.out);
  }
});

// #261 C14
test('a block\'s text never reaches the renderer\'s output lines on a pass', t => {
  const C = 'CANARYpass';
  const r = render(t, homeWith(t, edit1, { 'b.md': `${C} text.\n` }));
  assert.equal(r.code, 0, r.out);
  assert.ok(!r.out.includes(C), r.out);
  assert.ok(r.bytes.toString('utf8').includes(`\n${C} text.`));
});

// ------------------------------------------------------------ the sensitive-work list (PACT-155, PACT-374)

const SENSITIVE = { items: ['auth', 'payments', 'personal data'], tier: 'Thorough', plan: 'planning model, high', build: 'executor model, medium', stage: 'Test' };
const sensitiveHome = (t, over = {}, edits = [], blocks = {}, more = {}) => homeWith(t, { schema: 1, sensitive: { ...SENSITIVE, ...over }, edits, ...more }, blocks);
const SHIPPED = ['article', 'social-media-post', 'software-delivery', 'website'];
const shipped = id => read(join(REPO, 'pact', 'workflows', `${id}.md`));
const OWN_LIST = '**Sensitive work:** auth, crypto and data migrations, and any label under "Sensitive work" in the project\'s instructions. It means work directly on them, not work that only touches them. When the work matches, say which label and why in the tier proposal, and recommend the sensitive route, at the Thorough tier.';
const listed = (labels, tier = 'Thorough') => OWN_LIST.replace('auth, crypto and data migrations', labels).replace('at the Thorough', `at the ${tier}`);
const PROJECT_LABELS = 'Labels under "Sensitive work" in the project\'s instructions count as sensitive work.';
const workflowOut = (r, id) => readFileSync(join(r.dir, `workflow-${id}.md`), 'utf8');
const ROUTE_TABLE = '| Stage | Quick | Sensitive route |\n| --- | --- | --- |\n| Do | one | two |';

// PACT-374 C1, C2: the rules file says nothing of the list, and each shipped workflow file holds it straight above its stage table.
test('the rules source holds no sensitive work section, and the shipped workflow files hold the pact\'s own list above the stage table', () => {
  assert.doesNotMatch(read(SOURCE), /data migrations|pact:begin sensitive|Labels under "Sensitive work"/);
  assert.deepEqual(readdirSync(join(REPO, 'pact', 'workflows')).map(f => f.slice(0, -3)).sort(), SHIPPED);
  for (const id of SHIPPED) assert.equal(shipped(id).split(`\n\n${OWN_LIST}\n\n| Stage |`).length, 2, id);
  // PACT-382: each file sends a session to the work file, whose rules hold in every workflow.
  for (const id of SHIPPED) assert.match(shipped(id), /^> Read `~\/\.pact\/work\.md` first: its rules hold in every workflow\.$/m, id);
});

// PACT-374 C3, C6: the key alone reaches every shipped file, each reported with its two hashes, and config.diff shows the change.
test('the sensitive key fills its labels and tier into every shipped workflow file, reports each, and shows them in config.diff', t => {
  const r = render(t, sensitiveHome(t, { tier: 'Standard' }));
  assert.equal(r.code, 0, r.out);
  for (const id of SHIPPED) {
    const want = shipped(id).replace(OWN_LIST, () => listed('auth, payments and personal data', 'Standard'));
    assert.equal(workflowOut(r, id), want, id);
    assert.ok(r.stdout.split('\n').includes(`SHIPPED-WORKFLOW ${id} ${sha256(shipped(id))} ${sha256(want)}`), r.stdout);
    assert.ok(r.diff.toString('utf8').includes(`+++ configured/workflow: ${id}\n`), id);
  }
  assert.doesNotMatch(r.bytes.toString('utf8'), /payments/);
  const diff = r.diff.toString('utf8');
  assert.ok(diff.includes(`\n-${OWN_LIST}\n+${listed('auth, payments and personal data', 'Standard')}\n`), diff);
});

// No claim: the dry run must not name a file as changed when its bytes are the shipped ones.
test('a key that sets the pact\'s own list changes and reports no shipped file', t => {
  const r = render(t, sensitiveHome(t, { items: ['auth', 'crypto', 'data migrations'] }));
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.stdout, /^SHIPPED-WORKFLOW /m);
  assert.deepEqual(readdirSync(r.dir).sort(), ['CLAUDE.md', 'config.diff']);
});

// PACT-374 C5: a configuration saved before the change, one for each op; the project-labels rule outlives a replace and a remove.
for (const [op, want] of [
  ['replace', `By my own words.\nSay so.\n\n${PROJECT_LABELS}`],
  ['add-after', `${OWN_LIST}\n\nBy my own words.\nSay so.`],
  ['remove', PROJECT_LABELS],
]) test(`a saved ${op} edit of the sensitive part lands in the shipped workflow files`, t => {
  const block = op === 'remove' ? {} : { 's.md': 'By my own words.\nSay so.\n' };
  const r = render(t, homeWith(t, cfg([{ mark: 'sensitive', op, ...(op === 'remove' ? {} : { file: 's.md' }) }]), block));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, new RegExp(`^EDIT sensitive ${op}`, 'm'));
  for (const id of SHIPPED) assert.equal(workflowOut(r, id), shipped(id).replace(OWN_LIST, () => want), id);
});

// PACT-374 C5
test('the sensitive key takes an add-after edit beside it: the filled list, then the added text', t => {
  const r = render(t, sensitiveHome(t, {}, [{ mark: 'sensitive', op: 'add-after', file: 'more.md' }], { 'more.md': 'Payments also need a second look.\n' }));
  assert.equal(r.code, 0, r.out);
  assert.ok(workflowOut(r, 'website').includes(`${listed('auth, payments and personal data')}\n\nPayments also need a second look.\n\n| Stage |`));
});

// PACT-374 C4: a person's own workflow gets the list only for the route, and a filled one, saved back, stays as it is.
test('a person\'s workflow with a Sensitive route column gets the list once; one without the column is byte for byte its block', t => {
  const plain = '# Plain\n\n| Stage | Quick |\n| --- | --- |\n| Do | one |\n';
  const routed = `# Routed\n\nIntro.\n${ROUTE_TABLE}\n`;
  const workflows = [{ id: 'plain', file: 'plain.md' }, { id: 'routed', file: 'routed.md' }];
  const r = render(t, homeWith(t, { schema: 1, workflows }, { 'plain.md': plain, 'routed.md': routed }));
  assert.equal(r.code, 0, r.out);
  assert.equal(workflowOut(r, 'plain'), plain);
  const filled = `# Routed\n\nIntro.\n\n${OWN_LIST}\n\n${ROUTE_TABLE}\n`;
  assert.equal(workflowOut(r, 'routed'), filled);
  assert.match(r.stdout, new RegExp(`^WORKFLOW routed routed\\.md ${sha256(routed)} ${sha256(filled)}$`, 'm'));
  const again = render(t, homeWith(t, { schema: 1, workflows }, { 'plain.md': plain, 'routed.md': filled }));
  assert.equal(workflowOut(again, 'routed'), filled);
  // A table inside a code fence is an example, not the stage table.
  // Its own paragraph is one too, and no code above the real table hides it.
  const inCode = `**Sensitive work:** an example.\n\n${ROUTE_TABLE}`;
  for (const code of [`\`\`\`\n${inCode}\n\`\`\``, `\`\`\`\`md\n\`\`\`\n${inCode}\n\`\`\`\``, `~~~\n\`\`\`\n${inCode}\n~~~`, `\`\`\`\n\`\`\`js\n${inCode}\n\`\`\``, '```npm test``` runs it.', '```\nnever closed']) {
    assert.equal(fillSensitive(`${code}\n\n${ROUTE_TABLE}\n`).text, `${code}\n\n${OWN_LIST}\n\n${ROUTE_TABLE}\n`, code);
  }
  // A fence read wrongly, here one on a list marker's own line with another below the table, never costs a file its list, or adds a second.
  const after = '\n\n```sh\nrun\n```\n';
  for (const code of ['- ```sh\n  npm test\n  ```', '1. ```sh\n   npm test\n   ```', '```\nnever closed']) {
    const once = `${code}\n\n${OWN_LIST}\n\n${ROUTE_TABLE}${after}`;
    assert.equal(fillSensitive(`${code}\n\n${ROUTE_TABLE}${after}`).text, once, code);
    assert.equal(fillSensitive(once).text, once, `${code}, filled again`);
  }
});

// PACT-374 C4
test('an inline stage table in a workflow edit gets the list, with the key\'s labels', t => {
  const r = render(t, sensitiveHome(t, {}, [{ mark: 'workflow', op: 'replace', file: 'w.md' }], { 'w.md': `${ROUTE_TABLE}\n` }));
  assert.equal(r.code, 0, r.out);
  assert.ok(r.bytes.toString('utf8').includes(`\n\n${listed('auth, payments and personal data')}\n\n${ROUTE_TABLE}\n`), r.bytes.toString('utf8'));
});

// PACT-374 C6, the renderer's half: what the key can't reach is reported.
test('a list typed by hand stays, and is reported when a key or an edit would have changed it', t => {
  const typed = `# Mine\n\n**Sensitive work:** whatever I say.\n\n${ROUTE_TABLE}\n`;
  const more = { workflows: [{ id: 'mine', file: 'mine.md' }] };
  const r = render(t, sensitiveHome(t, {}, [{ mark: 'workflow', op: 'replace', file: 'mine.md' }], { 'mine.md': typed }, more));
  assert.equal(r.code, 0, r.out);
  assert.equal(workflowOut(r, 'mine'), typed);
  assert.match(r.stdout, /^SENSITIVE-KEPT inline$/m);
  assert.match(r.stdout, /^SENSITIVE-KEPT workflow mine$/m);
  for (const lead of ['**Sensitive work**: ', '- **Sensitive work:** ']) assert.equal(fillSensitive(typed.replace('**Sensitive work:** ', lead), SENSITIVE).kept, true, lead);
  const quiet = render(t, homeWith(t, { schema: 1, ...more }, { 'mine.md': typed }));
  assert.equal(quiet.code, 0, quiet.out);
  assert.doesNotMatch(quiet.stdout, /SENSITIVE-KEPT/);
});

// PACT-374 C6
test('a key whose route the stage table does not show is reported, unless the person has a stage table of their own', t => {
  const copy = { workflows: [{ id: 'software-delivery', file: 'sd.md' }] };
  for (const over of [{ plan: 'my-plan, low' }, { build: 'my-model, medium' }, { stage: 'Build' }]) {
    const r = render(t, sensitiveHome(t, over));
    assert.match(r.stdout, /^SENSITIVE-ROUTE unshown$/m, JSON.stringify(over));
    const own = render(t, sensitiveHome(t, over, [], { 'sd.md': `${ROUTE_TABLE}\n` }, copy));
    assert.equal(own.code, 0, own.out);
    assert.doesNotMatch(own.stdout, /SENSITIVE-ROUTE/);
  }
  // The pact's own route is quiet, with the stage left out too; so is an inline stage table, which is the person's.
  const quiet = render(t, sensitiveHome(t, { stage: undefined }));
  assert.equal(quiet.code, 0, quiet.out);
  assert.doesNotMatch(quiet.stdout, /SENSITIVE-ROUTE/);
  for (const table of [ROUTE_TABLE, ROUTE_TABLE.replace(/^\| | \|$/gm, '')]) {
    const inline = render(t, sensitiveHome(t, { plan: 'my-plan, low' }, [{ mark: 'workflow', op: 'replace', file: 'w.md' }], { 'w.md': `${table}\n` }));
    assert.equal(inline.code, 0, inline.out);
    assert.doesNotMatch(inline.stdout, /SENSITIVE-ROUTE/);
  }
});

// PACT-374 C3: the shipped files are read as strictly as any other input.
test('bad case: a shipped workflow file with a hidden character refuses a sensitive key', t => {
  const root = tempDir(t);
  mkdirSync(join(root, 'workflows'));
  writeFileSync(join(root, 'rules.md'), readFileSync(SOURCE));
  writeFileSync(join(root, 'workflows', 'website.md'), `# Web\u200bsite\n\n${ROUTE_TABLE}\n`);
  const r = render(t, sensitiveHome(t), join(root, 'rules.md'));
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /^FAIL invisible: pact\/workflows\/website\.md/m);
  assert.equal(r.bytes, null);
});

// PACT-155 C5, one bad case per family: the shape, a label, the route's words, and the key beside an edit that takes the part away.
for (const [what, over, reason] of [
  ['an unknown field', { extra: 1 }, /must be an object of items, tier, plan, build/],
  ['a label over 60 characters', { items: ['a'.repeat(61)] }, /sensitive items must list 1 to 20 labels/],
  ['a tier with a line break', { tier: 'Thorough\nand more' }, /sensitive tier must be a tier's name/],
  ['a route with no effort', { plan: 'planning model' }, /sensitive plan and build must each be a model and an effort/],
  ['a harness given two efforts', { build: 'executor model, medium (claude: low, claude: high)' }, /with any harness's own effort in brackets, each harness once/],
  ['a harness nobody described', { build: 'executor model, medium (gone: low)' }, /names a harness in brackets that is neither one the pact knows/],
  ['an empty stage', { stage: ' ' }, /sensitive stage must be a stage's name/],
]) test(`bad case: a sensitive key with ${what} refuses`, t => refusedWith(render(t, sensitiveHome(t, over)), 'config-sensitive', reason));

// PACT-376 C4: a known harness and an own one may each hold an effort of their own in the route's cells.
test('the sensitive key takes a known and an own harness\'s effort in brackets', t => {
  const own = [{ id: 'mine', name: 'Mine', detect: '~/.mine', rules: { path: '~/.mine/R.md' } }];
  const r = render(t, sensitiveHome(t, { build: 'executor model, medium (antigravity: high, mine: low)' }, [], {}, { harnesses: { own } }));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^SENSITIVE set$/m);
});

test('bad case: the sensitive key beside an edit that replaces the part refuses', t => {
  refusedWith(render(t, sensitiveHome(t, {}, [{ mark: 'sensitive', op: 'replace', file: 's.md' }], { 's.md': 'My own words.\n' })), 'config-sensitive', /cannot both be set; keep one/);
});
