// The renderer with a user configuration file (#53, slice 3). Driven through
// its command line, as the install script runs it, and judged on what it
// prints and the file it writes. The expected render, the notice and the
// digest are built here, never taken from the renderer.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { renderStage, runCore } from './gate-run.mjs';
import { stage } from './payload.mjs';
import { RENDER, REPO, SEAM_A, applyDiff, assertFails, assertPasses, lastLine, moduleResult, withOffer, withoutOpenMarks } from './text.mjs';
import { read, tempDir, writeTree } from './tree.mjs';

const WIN = process.platform === 'win32';
const SOURCE = join(REPO, 'pact', 'rules.md');
const EXAMPLE = join(REPO, 'examples', 'pact-config', 'config.json');
const USAGE_75 = "When it is above 75%, it's a";

const sha256 = b => createHash('sha256').update(b).digest('hex');
const digestOf = bytes => sha256(`user ${sha256(bytes)}\n`).slice(0, 12);

/** A home folder whose .pact/config.json holds `content` (text or bytes). */
function homeWith(t, content) {
  const h = tempDir(t, 'pact-render-home-');
  mkdirSync(join(h, '.pact'));
  writeFileSync(join(h, '.pact', 'config.json'), content);
  return h;
}

/** Run the renderer on `src` against the home folder `home`. */
function render(t, home, src = SOURCE) {
  const dir = tempDir(t, 'pact-render-out-');
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [RENDER, src, dir, home], { encoding: 'utf8', env });
  let bytes = null;
  let diff = null;
  try {
    bytes = readFileSync(join(dir, 'CLAUDE.md'));
    diff = readFileSync(join(dir, 'config.diff'));
  } catch {}
  return { code: r.status, stdout: r.stdout, out: r.stdout + r.stderr, dir, bytes, diff };
}

function sourceFile(t, content) {
  const p = join(tempDir(t, 'pact-render-src-'), 'CLAUDE.md');
  writeFileSync(p, content);
  return p;
}

function refusedWith(r, rule, reason) {
  assert.equal(r.code, 1, r.out);
  assert.equal(lastLine(r.stdout), 'RESULT: fail', r.out);
  assert.match(r.stdout, new RegExp(`^FAIL ${rule}: `, 'm'), r.out);
  if (reason) assert.match(r.stdout, reason, r.out);
  assert.doesNotMatch(r.stdout, /^(RENDERED|CONFIG|DIGEST|VALUE) /m, r.out);
  assert.deepEqual(readdirSync(r.dir), [], 'a refused render writes no file');
}

/** The configured render the tests expect: the value in the usage line, the notice in its slot, open marks gone. */
function expected(srcText, digest, value) {
  assert.equal(srcText.split(USAGE_75).length, 2, 'the source no longer holds the usage line once');
  let s = value === undefined ? srcText : srcText.replace(USAGE_75, `When it is above ${value}%, it's a`);
  const slot = '<!-- pact:begin config-notice -->\n<!-- pact:end config-notice -->\n';
  assert.equal(s.split(slot).length, 2, 'the source no longer holds the empty notice slot once');
  const notice = [
    '',
    `**Configuration in effect.** This file was rendered with the configuration \`${digest}\`.`,
    `Values set: ${value === undefined ? 'none' : `usage-pause ${value}`}. Parts edited: none.`,
  ];
  s = s.replace(slot, `<!-- pact:begin config-notice -->\n${notice.join('\n')}\n<!-- pact:end config-notice -->\n`);
  return withoutOpenMarks(withOffer(s));
}

// ------------------------------------------------------------ a configuration that applies

// #261 C10
test('the shipped example sets the usage pause to 90: the rules read 90%, with the notice, its digest and the value', t => {
  const bytes = readFileSync(EXAMPLE);
  const r = render(t, homeWith(t, bytes));
  assert.equal(r.code, 0, r.out);
  const digest = digestOf(bytes);
  assert.equal(r.bytes.toString('utf8'), expected(read(SOURCE), digest, 90));
  assert.deepEqual(r.stdout.split('\n'), [
    `RENDERED ${sha256(r.bytes)}`,
    `DIFF ${sha256(r.diff)}`,
    `CONFIG user ${sha256(bytes)}`,
    `DIGEST ${digest}`,
    'VALUE usage-pause 90',
    'COMMANDS none',
    'COMMANDS_OFF none',
    'TOOLS none',
    'RESULT: pass',
    '',
  ]);
  const text = r.bytes.toString('utf8');
  assert.ok(text.includes('When it is above 90%'));
  assert.ok(!text.includes('When it is above 75%'));
});

for (const spelling of ['90', '90.0', '9e1', '900e-1']) {
  test(`${spelling} reads as 90`, t => {
    const bytes = Buffer.from(`{"schema": 1, "settings": {"usage-pause": ${spelling}}}\n`);
    const r = render(t, homeWith(t, bytes));
    assert.equal(r.code, 0, r.out);
    assert.match(r.stdout, /^VALUE usage-pause 90$/m, r.out);
    assert.equal(r.bytes.toString('utf8'), expected(read(SOURCE), digestOf(bytes), 90));
  });
}

for (const value of [0, 100]) {
  test(`the range ends, ${value}, are accepted`, t => {
    const bytes = Buffer.from(`{"schema": 1, "settings": {"usage-pause": ${value}}}`);
    const r = render(t, homeWith(t, bytes));
    assert.equal(r.code, 0, r.out);
    assert.equal(r.bytes.toString('utf8'), expected(read(SOURCE), digestOf(bytes), value));
  });
}

test('a configuration with no values still applies: the notice names it, and the usage line keeps 75%', t => {
  const bytes = Buffer.from('{"schema": 1, "settings": {}, "edits": []}\n');
  const r = render(t, homeWith(t, bytes));
  assert.equal(r.code, 0, r.out);
  assert.equal(r.bytes.toString('utf8'), expected(read(SOURCE), digestOf(bytes)));
  assert.deepEqual(r.stdout.split('\n').slice(2, 4), [`CONFIG user ${sha256(bytes)}`, `DIGEST ${digestOf(bytes)}`]);
  assert.doesNotMatch(r.stdout, /^VALUE /m);
});

// #142: the session limit's line, from its fixed template, right after the weekly one.
test('a session value renders the session line after the weekly one, and the notice names it', t => {
  const bytes = Buffer.from('{"schema": 1, "settings": {"usage-pause-session": 80}}\n');
  const r = render(t, homeWith(t, bytes));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^VALUE usage-pause-session 80$/m, r.out);
  const session = [
    '- **Session usage.** Before anything expensive, also give my 5-hour session',
    "  figure. When it is above 80%, it's a checkpoint. If you can't see the",
    '  figure, say so in one line and carry on under the weekly rule.',
    '',
  ].join('\n');
  const text = r.bytes.toString('utf8');
  assert.equal(text.split(session).length, 2, 'the session line appears once');
  assert.ok(text.indexOf(session) > text.indexOf('When it is above 75%'), 'after the weekly line');
  const without = text.replace(session, '').replace('Values set: usage-pause-session 80.', 'Values set: none.');
  assert.equal(without, expected(read(SOURCE), digestOf(bytes)));
});

{
  const base = () => ({ '.pact/config.json': '{"schema": 1, "settings": {"usage-pause-session": 80}}\n' });
  const run = (tree, t) => {
    const h = tempDir(t, 'pact-render-home-');
    writeTree(h, tree);
    const r = runCore('render', [SOURCE, tempDir(t, 'pact-render-out-'), h]);
    return moduleResult(r.code, r.stdout);
  };
  const rows = [
    // #142: the same range and checks as the weekly value, refused naming only constants.
    { id: 'over-the-range', plant: () => ({ '.pact/config.json': '{"schema": 1, "settings": {"usage-pause-session": 101}}\n' }), fails: ['config-value'], says: /usage-pause-session must be a whole number from 0 to 100/, why: 'a value out of range' },
    { id: 'a-fraction', plant: () => ({ '.pact/config.json': '{"schema": 1, "settings": {"usage-pause-session": 80.5}}\n' }), fails: ['config-value'], says: /usage-pause-session must be a whole number/, why: 'a non-integer' },
    { id: 'a-string', plant: () => ({ '.pact/config.json': '{"schema": 1, "settings": {"usage-pause-session": "80"}}\n' }), fails: ['config-value'], says: /usage-pause-session must be a whole number/, why: 'a string' },
  ];
  test('render session setting: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`render session setting: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('render session setting: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #280 C3: seam A takes --tools beside --commands.
test('a configured render of the real source passes seam A', t => {
  const root = stage(t, {});
  renderStage(root, homeWith(t, readFileSync(EXAMPLE)));
  assert.ok(read(join(root, 'pact', 'rules.md')).includes('When it is above 90%'));
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [SEAM_A, root, '--commands', 'none', '--tools', 'none', '--compact', 'off', '--usage', 'off', '--harness', 'claude:rules+agents+commands'], { encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(lastLine(r.stdout), 'RESULT: pass');
});

// ------------------------------------------------------------ no configuration

// #280 C1: the TOOLS line is printed with no configuration.
test('no pact folder, an empty pact folder and a missing Claude home folder all mean no configuration', t => {
  const noPact = tempDir(t);
  const emptyPact = tempDir(t);
  mkdirSync(join(emptyPact, '.pact'));
  const missing = join(tempDir(t), 'none');
  for (const h of [noPact, emptyPact, missing]) {
    const r = render(t, h);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(r.stdout.split('\n'), [`RENDERED ${sha256(r.bytes)}`, `DIFF ${sha256(Buffer.alloc(0))}`, 'CONFIG none', 'COMMANDS none', 'COMMANDS_OFF none', 'TOOLS none', 'RESULT: pass', '']);
    assert.equal(r.bytes.toString('utf8'), withoutOpenMarks(read(SOURCE)));
  }
});

// ------------------------------------------------------------ fail-closed reads

test('bad case: a configuration path that is a folder refuses', t => {
  const h = tempDir(t);
  mkdirSync(join(h, '.pact', 'config.json'), { recursive: true });
  refusedWith(render(t, h), 'config-file', /not a regular file/);
});

// "Not a folder" is not "does not exist": only ENOENT means no configuration.
// Unix reports a path through a file as ENOTDIR. Windows reports it as not
// found, which is then the truth: no file can be there. So these run on Unix
// only, and on Windows the ENOENT-only rule before the open has no plantable
// case (a denied read-attributes right still lets lstat through).
const NOT_ON_WINDOWS = WIN && 'Windows reports a path through a file as not found (not run)';

test('bad case: a Claude home folder that is a file refuses, never read as no configuration', { skip: NOT_ON_WINDOWS }, t => {
  const f = join(tempDir(t), 'home');
  writeFileSync(f, 'x');
  refusedWith(render(t, f), 'config-file', /the \.pact folder could not be read/);
});

test('bad case: a Claude home path through a file refuses, never read as no configuration', { skip: NOT_ON_WINDOWS }, t => {
  const f = join(tempDir(t), 'file');
  writeFileSync(f, 'x');
  refusedWith(render(t, join(f, 'home')), 'config-file', /the home folder could not be read/);
});

test('bad case: a pact folder that is a file refuses', t => {
  const h = tempDir(t);
  writeFileSync(join(h, '.pact'), 'x');
  refusedWith(render(t, h), 'config-file', /the \.pact folder is not a folder/);
});

test('bad case: a configuration path that is a dangling link refuses', t => {
  const h = tempDir(t);
  mkdirSync(join(h, '.pact'));
  symlinkSync(join(tempDir(t), 'gone'), join(h, '.pact', 'config.json'), 'junction');
  refusedWith(render(t, h), 'config-file', /is a link/);
});

test('bad case: a configuration file that is a link to a good file refuses', t => {
  const real = join(tempDir(t), 'config.json');
  writeFileSync(real, readFileSync(EXAMPLE));
  const h = tempDir(t);
  mkdirSync(join(h, '.pact'));
  try {
    symlinkSync(real, join(h, '.pact', 'config.json'), 'file');
  } catch {
    t.skip('cannot create a file link here (not run)');
    return;
  }
  refusedWith(render(t, h), 'config-file', /is a link/);
});

test('bad case: a pact folder that is a link to a folder holding a good file refuses', t => {
  const elsewhere = tempDir(t);
  writeFileSync(join(elsewhere, 'config.json'), readFileSync(EXAMPLE));
  const h = tempDir(t);
  symlinkSync(elsewhere, join(h, '.pact'), 'junction');
  refusedWith(render(t, h), 'config-file', /the \.pact folder is a link/);
});

test('bad case: an unreadable configuration file refuses', t => {
  const h = homeWith(t, readFileSync(EXAMPLE));
  const p = join(h, '.pact', 'config.json');
  let undo;
  if (WIN) {
    if (spawnSync('icacls', [p, '/deny', '*S-1-1-0:(R)']).status !== 0) {
      t.skip('cannot deny reading here (not run)');
      return;
    }
    undo = () => spawnSync('icacls', [p, '/remove:d', '*S-1-1-0']);
  } else {
    spawnSync('chmod', ['000', p]);
    undo = () => spawnSync('chmod', ['600', p]);
  }
  let r;
  try {
    try {
      readFileSync(p);
      t.skip('the file is still readable here, as root (not run)');
      return;
    } catch {}
    r = render(t, h);
  } finally {
    undo();
  }
  refusedWith(r, 'config-file');
});

test('a file of exactly 64 KiB is read; one byte more refuses, by the cap', t => {
  const body = '{"schema": 1}';
  const at = Buffer.from(body.padEnd(64 * 1024, ' '));
  const r = render(t, homeWith(t, at));
  assert.equal(r.code, 0, r.out);
  const over = Buffer.from(body.padEnd(64 * 1024 + 1, ' '));
  refusedWith(render(t, homeWith(t, over)), 'config-size', /larger than 64 KiB/);
});

// ------------------------------------------------------------ the file's text and shape

const BAD = [
  // [label, bytes, rule, message]
  ['malformed JSON', '{"schema": 1,}', 'config-json', /not valid JSON/],
  ['an empty file', '', 'config-json', /not valid JSON/],
  ['a bare NaN', '{"schema": 1, "settings": {"usage-pause": NaN}}', 'config-json', /not valid JSON/],
  ['a root that is a list', '[{"schema": 1}]', 'config-json', /not a JSON object/],
  ['a root that is a number', '1', 'config-json', /not a JSON object/],
  ['a key given twice', '{"schema": 1, "schema": 1}', 'config-json', /a key seen twice/],
  ['a key given twice in another case', '{"schema": 1, "Schema": 1}', 'config-json', /a key seen twice/],
  ['a key given twice through an escape', '{"schema": 1, "sch\\u0065ma": 1}', 'config-json', /a key seen twice/],
  ['a setting given twice in another case', '{"schema": 1, "settings": {"usage-pause": 90, "Usage-Pause": 80}}', 'config-json', /a key seen twice/],
  ['schema 2', '{"schema": 2}', 'config-schema', /schema must be 1/],
  ['schema as a string', '{"schema": "1"}', 'config-schema', /schema must be 1/],
  ['schema 1.5', '{"schema": 1.5}', 'config-schema', /schema must be 1/],
  ['no schema', '{"settings": {"usage-pause": 90}}', 'config-schema', /schema must be 1/],
  ['an unknown key', '{"schema": 1, "extra": 1}', 'config-key', /not schema, settings, edits, agents, commands, commandsOff, tools, decision-model, skills, workflows, sensitive, harnesses or base/],
  ['a key in another case, alone', '{"schema": 1, "Settings": {}}', 'config-key', /not schema, settings, edits, agents, commands, commandsOff, tools, decision-model, skills, workflows, sensitive, harnesses or base/],
  ['a __proto__ key', '{"schema": 1, "__proto__": {"usage-pause": 1}}', 'config-key', /not schema, settings, edits, agents, commands, commandsOff, tools, decision-model, skills, workflows, sensitive, harnesses or base/],
  ['an unknown setting', '{"schema": 1, "settings": {"usage-paws": 90}}', 'config-settings', /not a setting/],
  ['a setting in another case, alone', '{"schema": 1, "settings": {"Usage-Pause": 90}}', 'config-settings', /not a setting/],
  ['a __proto__ setting', '{"schema": 1, "settings": {"__proto__": 90}}', 'config-settings', /not a setting/],
  ['a constructor setting', '{"schema": 1, "settings": {"constructor": 90}}', 'config-settings', /not a setting/],
  ['settings as a list', '{"schema": 1, "settings": [90]}', 'config-settings', /settings must be an object/],
  ['settings as null', '{"schema": 1, "settings": null}', 'config-settings', /settings must be an object/],
  ['a value as a string', '{"schema": 1, "settings": {"usage-pause": "90"}}', 'config-value', /usage-pause must be false, or a whole number from 0 to 100/],
  ['a value as the string NaN', '{"schema": 1, "settings": {"usage-pause": "NaN"}}', 'config-value', /usage-pause must be false, or a whole number from 0 to 100/],
  ['a value as true', '{"schema": 1, "settings": {"usage-pause": true}}', 'config-value', /usage-pause must be false, or a whole number from 0 to 100/],
  ['a value as null', '{"schema": 1, "settings": {"usage-pause": null}}', 'config-value', /usage-pause must be false, or a whole number from 0 to 100/],
  ['a value as a list', '{"schema": 1, "settings": {"usage-pause": [90]}}', 'config-value', /usage-pause must be false, or a whole number from 0 to 100/],
  ['a value of -0', '{"schema": 1, "settings": {"usage-pause": -0}}', 'config-value', /usage-pause must be false, or a whole number from 0 to 100/],
  ['a value of -0.0', '{"schema": 1, "settings": {"usage-pause": -0.0}}', 'config-value', /usage-pause must be false, or a whole number from 0 to 100/],
  ['a fraction', '{"schema": 1, "settings": {"usage-pause": 90.5}}', 'config-value', /usage-pause must be false, or a whole number from 0 to 100/],
  ['a value over the range', '{"schema": 1, "settings": {"usage-pause": 101}}', 'config-value', /from 0 to 100/],
  ['a value under the range', '{"schema": 1, "settings": {"usage-pause": -1}}', 'config-value', /from 0 to 100/],
  ['a value that overflows', '{"schema": 1, "settings": {"usage-pause": 1e400}}', 'config-value', /from 0 to 100/],
  // Spec 0034 S2.1, S8.7: a third password manager, and one in another case, refuse with the two values named.
  ['a password manager that is not a choice', '{"schema": 1, "settings": {"password-manager": "bitwarden"}}', 'config-value', /password-manager must be proton-pass or 1password/],
  ['a password manager in another case', '{"schema": 1, "settings": {"password-manager": "1Password"}}', 'config-value', /password-manager must be proton-pass or 1password/],
  ['harnesses as a list', '{"schema": 1, "harnesses": []}', 'config-harnesses', /harnesses must be an object/],
  ['an unknown harnesses key', '{"schema": 1, "harnesses": {"extra": 1}}', 'config-harnesses', /harnesses must be an object/],
  ['an install id given twice', '{"schema": 1, "harnesses": {"install": ["claude", "claude"]}}', 'config-harnesses', /harnesses must be an object/],
  ['an own harness that is not an object', '{"schema": 1, "harnesses": {"own": ["mine"]}}', 'config-harnesses', /harnesses must be an object/],
  ['edits as an object', '{"schema": 1, "edits": {}}', 'config-edits', /edits must be a list/],
  ['a byte-order mark', '﻿{"schema": 1}', 'bom', /a byte-order mark/],
  ['a carriage return', '{"schema": 1}\r\n', 'characters', /a carriage return/],
  ['a control character', '{"schema": 1, "x\u0007": 1}', 'characters', /a control or line-separator character/],
  ['a hidden character', '{"schema": 1​}', 'invisible', /an invisible or direction-changing character/],
  ['a direction override', '{"schema": 1, "settings": {"usage-pause‮": 90}}', 'invisible', /an invisible or direction-changing character/],
];

for (const [label, text, rule, reason] of BAD) {
  test(`bad case: ${label} refuses`, t => {
    refusedWith(render(t, homeWith(t, text)), rule, reason);
  });
}

test('bad case: invalid UTF-8 refuses', t => {
  const bytes = Buffer.concat([Buffer.from('{"schema": 1, "x": "'), Buffer.from([0xff, 0xfe]), Buffer.from('"}')]);
  refusedWith(render(t, homeWith(t, bytes)), 'encoding', /not valid UTF-8/);
});

test('refusals name only the renderer\'s own names: no key, value or path from the file is echoed', t => {
  const C = 'CANARYcfg';
  for (const text of [
    `{"schema": 1, "${C}": 1}`,
    `{"schema": 1, "settings": {"${C}": 90}}`,
    `{"schema": 1, "settings": {"usage-pause": "${C}"}}`,
    `{"schema": "${C}"}`,
    `{"schema": 1, "edits": [{"mark": "${C}", "op": "${C}"}]}`,
    `{"schema": 1, "${C}": 1, "${C}": 2}`,
    `{"${C}`,
  ]) {
    const r = render(t, homeWith(t, text));
    assert.equal(r.code, 1, r.out);
    assert.ok(!r.out.includes(C), r.out);
  }
  // Nor the Claude home folder's path, on a refusal about it.
  const h = join(tempDir(t), C);
  mkdirSync(join(h, '.pact', 'config.json'), { recursive: true });
  const r = render(t, h);
  assert.equal(r.code, 1, r.out);
  assert.ok(!r.out.includes(C), r.out);
});

// ------------------------------------------------------------ the open marks, checked before any part is filled

const GOOD = '{"schema": 1, "settings": {"usage-pause": 90}}';

test('bad case: a source with no usage-pause part refuses a configuration that sets it', t => {
  const src = read(SOURCE).replace('<!-- pact:begin usage-pause -->\n', '').replace('<!-- pact:end usage-pause -->\n', '');
  refusedWith(render(t, homeWith(t, GOOD), sourceFile(t, src)), 'render', /usage-pause: the part is not in the source/);
});

// #261 C10
test('bad case: a usage-pause part that no longer matches its template at the default refuses', t => {
  const src = read(SOURCE).replace('over usage is mine.', 'over usage is yours.');
  refusedWith(render(t, homeWith(t, GOOD), sourceFile(t, src)), 'render', /usage-pause: the template at its default no longer matches the source/);
});

// #261 C10
test('bad case: a usage-pause part with a line more than its template refuses', t => {
  const src = read(SOURCE).replace('  checkpoint. The call to cut or stop work over usage is mine.\n', '  checkpoint. The call to cut or stop work over usage is mine.\n  Extra.\n');
  refusedWith(render(t, homeWith(t, GOOD), sourceFile(t, src)), 'render', /usage-pause: the template at its default no longer matches the source/);
});

test('bad case: a notice slot that is not empty refuses a configuration', t => {
  const src = read(SOURCE).replace('<!-- pact:begin config-notice -->\n', '<!-- pact:begin config-notice -->\nText.\n');
  refusedWith(render(t, homeWith(t, GOOD), sourceFile(t, src)), 'render', /config-notice: the slot is not empty in the source/);
});

test('bad case: a source with no notice slot refuses a configuration', t => {
  const src = read(SOURCE).replace('<!-- pact:begin config-notice -->\n<!-- pact:end config-notice -->\n', '');
  refusedWith(render(t, homeWith(t, GOOD), sourceFile(t, src)), 'render', /config-notice: the slot is not in the source/);
});

// Each refuses with or without a configuration: the check runs on every render.
const UP_BEGIN = '<!-- pact:begin usage-pause -->\n';
const UP_END = '<!-- pact:end usage-pause -->\n';
/** The source with usage-pause's own two mark lines taken out, so a test can place them elsewhere. */
const noUsageMarks = s => s.replace(UP_BEGIN, '').replace(UP_END, '');

const PLACEMENT = [
  ['an open mark that opens twice', s => s.replace(UP_END, `${UP_END}${UP_BEGIN}${UP_END}`), /usage-pause opens twice/],
  ['an open mark that never closes', s => s.replace(UP_END, ''), /usage-pause never closes/],
  ['an end with no begin', s => s.replace(UP_BEGIN, ''), /an end of usage-pause with no open begin of the same name/],
  [
    'an open mark inside another',
    s => noUsageMarks(s).replace('<!-- pact:end config-notice -->\n', `${UP_BEGIN}${UP_END}<!-- pact:end config-notice -->\n`),
    /usage-pause opens inside config-notice/,
  ],
];

// placement
for (const [label, change, reason] of PLACEMENT) {
  for (const [withConfig, home] of [
    ['with a configuration', t => homeWith(t, GOOD)],
    ['with no configuration', t => tempDir(t)],
  ]) {
    test(`bad case: ${label} refuses, ${withConfig}`, t => {
      const before = read(SOURCE);
      const src = change(before);
      assert.notEqual(src, before, 'the planted change did not apply');
      refusedWith(render(t, home(t), sourceFile(t, src)), 'placement', reason);
    });
  }
}

// #261 C10
test('bad case: a render larger than 1 MiB refuses, though its source is within the cap', t => {
  // A source of exactly 1 MiB with only the three parts a configuration fills:
  // the notice, the offer and the wider value outgrow the six mark lines stripped.
  const parts = [
    '<!-- pact:begin config-notice -->',
    '<!-- pact:end config-notice -->',
    '<!-- pact:begin setup-offer -->',
    '<!-- pact:end setup-offer -->',
    '<!-- pact:begin usage-pause -->',
    '- **Usage.** Before anything expensive, check my weekly usage if you can,',
    "  and tell me the figure and a rough cost. When it is above 75%, it's a",
    '  checkpoint. The call to cut or stop work over usage is mine.',
    '<!-- pact:end usage-pause -->',
    '',
  ].join('\n');
  const pad = 1024 * 1024 - Buffer.byteLength(parts);
  const src = Buffer.concat([Buffer.from(parts), Buffer.alloc(pad - 1, 0x61), Buffer.from('\n')]);
  assert.equal(src.length, 1024 * 1024);
  refusedWith(render(t, homeWith(t, GOOD), sourceFile(t, src)), 'size', /would be larger than 1 MiB/);
  // With no configuration, the same source renders: the marks only shrink it.
  const none = render(t, tempDir(t), sourceFile(t, src));
  assert.equal(none.code, 0, none.out);
});

test('a configured render leaves its inputs unchanged, and writes only into its output folder', t => {
  const root = stage(t, {});
  const h = homeWith(t, GOOD);
  const snap = dir =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .map(e => {
        const p = join(e.parentPath ?? e.path, e.name);
        return `${p.slice(dir.length)} ${e.isFile() ? sha256(readFileSync(p)) : 'dir'}`;
      })
      .sort()
      .join('\n');
  const before = [snap(root), snap(h)];
  const r = render(t, h, join(root, 'pact', 'rules.md'));
  assert.equal(r.code, 0, r.out);
  assert.deepEqual([snap(root), snap(h)], before);
  assert.deepEqual(readdirSync(r.dir).sort(), ['CLAUDE.md', 'config.diff']);
});


// ------------------------------------------------------------ checks no plain input can reach, by test-only fault injection

const FAULTS = pathToFileURL(join(REPO, 'gate', 'tests', 'fixtures', 'render-faults.mjs')).href;

/** The renderer run with the test-only fault preload; `log` collects what it observed. */
function renderFault(t, home, fault) {
  const dir = tempDir(t, 'pact-render-out-');
  const log = join(tempDir(t), 'faults.log');
  const env = { ...process.env, PACT_FAULT: fault, PACT_FAULT_LOG: log };
  delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, ['--import', FAULTS, RENDER, SOURCE, dir, home], { encoding: 'utf8', env });
  let seen = [];
  try {
    seen = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  } catch {}
  return { code: r.status, stdout: r.stdout, out: r.stdout + r.stderr, dir, seen };
}

for (const [fault, reason] of [
  ['lstat-eacces', /the \.pact folder could not be read/],
  ['lstat-config-eacces', /the user configuration file could not be read/],
  ['realpath-home-eacces', /the home folder could not be read/],
]) {
  test(`bad case: a read error other than "does not exist" refuses, never read as no configuration (${fault})`, t => {
    refusedWith(renderFault(t, homeWith(t, GOOD), fault), 'config-file', reason);
  });
}

test('bad case: a configuration file whose real path is elsewhere refuses', t => {
  refusedWith(renderFault(t, homeWith(t, GOOD), 'realpath-elsewhere'), 'config-file', /resolves somewhere else/);
});

test('the configuration file is opened once and read once, and a large file is read no further than the cap', t => {
  const small = renderFault(t, homeWith(t, GOOD), 'count');
  assert.equal(small.code, 0, small.out);
  assert.equal(small.seen.filter(l => l.startsWith('open ')).length, 1, small.seen.join('\n'));
  assert.ok(!small.seen.includes('readFileSync'), small.seen.join('\n'));
  const big = renderFault(t, homeWith(t, Buffer.from('{"schema": 1}'.padEnd(1024 * 1024, ' '))), 'count');
  refusedWith(big, 'config-size', /larger than 64 KiB/);
  assert.equal(big.seen.filter(l => l.startsWith('open ')).length, 1, big.seen.join('\n'));
  const got = big.seen.filter(l => l.startsWith('read ')).reduce((n, l) => n + Number(l.split(' ')[2]), 0);
  assert.ok(got <= 64 * 1024 + 1, `read ${got} bytes of a 1 MiB file`);
});
const USAGE_LINES = "- **Usage.** Before anything expensive, check my weekly usage if you can,\n  and tell me the figure and a rough cost. When it is above 75%, it's a\n  checkpoint. The call to cut or stop work over usage is mine.\n";

// #501 C1: the weekly limit takes an explicit false as off; the usage part renders empty.
test('"usage-pause": false renders the usage part empty, and the notice says off', t => {
  const bytes = Buffer.from('{"schema": 1, "settings": {"usage-pause": false}}\n');
  const r = render(t, homeWith(t, bytes));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^VALUE usage-pause off$/m, r.out);
  const src = read(SOURCE);
  assert.ok(src.includes(USAGE_LINES), 'the source no longer holds the usage lines');
  const want = expected(src, digestOf(bytes), 75).replace(USAGE_LINES, '').replace('usage-pause 75', 'usage-pause off');
  assert.equal(r.bytes.toString('utf8'), want);
  const text = r.bytes.toString('utf8');
  assert.ok(text.includes('Values set: usage-pause off.'));
  assert.ok(!text.includes('Before anything expensive, check my weekly usage'));
});

// #501 C2
test('an auto-compact window of 0 still prints as a number, and the rules keep their bytes', t => {
  const bytes = Buffer.from('{"schema": 1, "settings": {"auto-compact-window": 0}}\n');
  const r = render(t, homeWith(t, bytes));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^VALUE auto-compact-window 0$/m, r.out);
  assert.equal(r.bytes.toString('utf8'), expected(read(SOURCE), digestOf(bytes), 75).replace('usage-pause 75', 'auto-compact-window 0'));
});

// PACT-116 C3: the closed list of settings, so the unknown-setting refusals cover every other name.
test('the renderer declares exactly six settings', () => {
  const table = /const SETTINGS = new Map\(.*\[\n([\s\S]*?)\n\]\)\);/.exec(readFileSync(join(REPO, 'gate', 'render-core.mjs'), 'utf8'));
  assert.ok(table, 'the renderer declares its settings in the expected form');
  assert.deepEqual([...table[1].matchAll(/^  \['([a-z-]+)', /gm)].map(m => m[1]), ['usage-pause', 'usage-pause-session', 'auto-compact-window', 'agent-identity', 'setup-offer', 'password-manager']);
});

// #603 C8, #PACT-122 #PACT-119 C9: agent-identity fills the conditional gh-app guidance in the raw render when on, and empties it when off (harness rendering strips settings-env later).
const GH_APP_LINE = '- **Use your pinned GitHub App:** set `GIT_CONFIG_GLOBAL` to `"$env:USERPROFILE/.pact/gh-app-__PACT_PROVIDER__.gitconfig"` (POSIX: `"$HOME/.pact/gh-app-__PACT_PROVIDER__.gitconfig"`) and `GIT_TERMINAL_PROMPT=0` on git writes, and run GitHub writes through `"$HOME/.pact/tools/poster.mjs"` (when on) or `node "$HOME/.pact/tools/gh-app.mjs" gh --provider __PACT_PROVIDER__`.';
test('"agent-identity": true prints VALUE agent-identity on and TOOLS gh-app; false prints off and TOOLS none', t => {
  for (const [v, word, tools] of [[true, 'on', 'gh-app'], [false, 'off', 'none']]) {
    const bytes = Buffer.from(`{"schema": 1, "settings": {"agent-identity": ${v}}}\n`);
    const r = render(t, homeWith(t, bytes));
    assert.equal(r.code, 0, r.out);
    assert.match(r.stdout, new RegExp(`^VALUE agent-identity ${word}$`, 'm'), r.out);
    assert.match(r.stdout, new RegExp(`^TOOLS ${tools}$`, 'm'), r.out);
    let want = expected(read(SOURCE), digestOf(bytes), 75).replace('usage-pause 75', `agent-identity ${word}`);
    if (v) want = want.replace('<!-- pact:unless settings-env -->\n<!-- pact:end -->', `<!-- pact:unless settings-env -->\n${GH_APP_LINE}\n<!-- pact:end -->`);
    assert.equal(r.bytes.toString('utf8'), want);
  }
});
// #603 C8: with the switch on, gh-app joins the listed tools in PACT_TOOLS order and fills no part of the rules file.
test('"agent-identity": true adds gh-app after the listed tools, and the tools list still refuses it', t => {
  const on = render(t, homeWith(t, Buffer.from('{"schema": 1, "tools": ["cleaner", "poster"], "settings": {"agent-identity": true}}\n')));
  assert.equal(on.code, 0, on.out);
  assert.match(on.stdout, /^TOOLS poster,cleaner,gh-app$/m, on.out);
  const refused = render(t, homeWith(t, Buffer.from('{"schema": 1, "tools": ["gh-app"], "settings": {"agent-identity": true}}\n')));
  refusedWith(refused, 'config-tools', /gh-app cannot be turned on by the tools list/);
  assert.doesNotMatch(refused.stdout, /^FAIL internal/m, 'an ordinary refusal is not an internal failure');
});
// #603 S7 (no numbered claim; the config-value rule's bad case for the identity switch): the switch takes only true or false.
test('bad case: agent-identity takes no value but true or false', t => {
  for (const bad of ['1', '0', '"on"', '"true"', 'null', '[]']) {
    refusedWith(render(t, homeWith(t, Buffer.from(`{"schema": 1, "settings": {"agent-identity": ${bad}}}\n`))), 'config-value', /agent-identity must be true or false/);
  }
});

// #PACT-162 C4: the offer's switch takes only true or false.
test('bad case: setup-offer takes no value but true or false', t => {
  refusedWith(render(t, homeWith(t, Buffer.from('{"schema": 1, "settings": {"setup-offer": "off"}}\n'))), 'config-value', /setup-offer must be true or false/);
});

// config-value
test('bad case: the session limit takes no false', t => {
  refusedWith(render(t, homeWith(t, Buffer.from('{"schema": 1, "settings": {"usage-pause-session": false}}\n'))), 'config-value', /usage-pause-session must be a whole number from 0 to 100/);
});

// ------------------------------------------------------------ checkpoint-stops: a retired setting (#564)

const stopsBytes = v => Buffer.from(`{"schema": 1, "settings": {"usage-pause": 90, "checkpoint-stops": ${v}}}\n`);
const WITHOUT = Buffer.from('{"schema": 1, "settings": {"usage-pause": 90}}\n');
const maskDigest = (text, bytes) => text.replaceAll(digestOf(bytes), 'DIGEST');

// #564 C3, S7.2a: true and false are ignored; the file the render writes is the render of the same configuration without the key.
for (const v of ['true', 'false']) {
  test(`"checkpoint-stops": ${v} is ignored: a RETIRED-SETTING line, no VALUE line, and the rules file of the configuration without the key`, t => {
    const bytes = stopsBytes(v);
    const r = render(t, homeWith(t, bytes));
    assert.equal(r.code, 0, r.out);
    const lines = r.stdout.split('\n');
    assert.deepEqual(lines.filter(l => /checkpoint-stops/.test(l)), [`RETIRED-SETTING checkpoint-stops ${v}`]);
    assert.equal(lines.indexOf(`RETIRED-SETTING checkpoint-stops ${v}`), lines.indexOf('VALUE usage-pause 90') + 1, 'the line follows the VALUE lines');
    assert.doesNotMatch(r.stdout, /^VALUE checkpoint-stops/m, r.out);
    const text = r.bytes.toString('utf8');
    assert.ok(!text.includes('Checkpoints wait') && !text.includes('checkpoint-stops'), 'the rules file never names the key');
    const plain = render(t, homeWith(t, WITHOUT));
    assert.equal(maskDigest(text, bytes), maskDigest(plain.bytes.toString('utf8'), WITHOUT));
    assert.equal(maskDigest(r.diff.toString('utf8'), bytes), maskDigest(plain.diff.toString('utf8'), WITHOUT));
  });
}

// #564 C5, S7.2c: only a boolean passes, and a refused value is never echoed.
test('bad case: checkpoint-stops takes no value but true or false, and the value is not printed', t => {
  for (const bad of ['1', '0', '"offbeat"', '"true"', 'null', '[]', '{}']) {
    const r = render(t, homeWith(t, stopsBytes(bad)));
    refusedWith(r, 'config-value', /checkpoint-stops must be true or false/);
    assert.doesNotMatch(r.stdout, /RETIRED-SETTING|offbeat/);
  }
});

// #564 C1: no render of the source holds the wait line or the mark.
test('no render of the source holds "Checkpoints wait" or the checkpoint-stops mark', t => {
  const none = render(t, tempDir(t, 'pact-render-nohome-'));
  const text = none.bytes.toString('utf8');
  assert.ok(!text.includes('Checkpoints wait') && !text.includes('checkpoint-stops'));
  assert.ok(!read(SOURCE).includes('Checkpoints wait') && !read(SOURCE).includes('checkpoint-stops'));
});

// PACT-71 C1: a render names the two easy asks once, the check run first, no one holding them, and every exclusion.
test('a render holds one Easy asks bullet: its two asks, the check run first, no one holding it, and every exclusion', t => {
  const flat = render(t, tempDir(t, 'pact-render-nohome-')).bytes.toString('utf8').replace(/\s+/g, ' ');
  assert.equal(flat.split('- **Easy asks.**').length - 1, 1, 'one Easy asks bullet');
  const bullet = flat.slice(flat.indexOf('- **Easy asks.**')).split(' - **')[0];
  for (const s of [
    'Two asks are easy',
    'an edit that only adds an opt-in pact tool to my pact configuration\'s tools list, for a tool that sends, fetches and posts nothing off the machine and holds no identity',
    'rebuilding my Scriptorium page from my own saved file as it stands, with the installed Scriptorium kit',
    'Run its dry run or check yourself, never through `npx`',
    'put its verdict and counts in the record, never its raw output',
    'where you can\'t run it, the ask isn\'t easy',
    'a checkpoint as above that no one holds, a lead in Auto mode included',
    'Never easy: an install\'s apply, `mise trust`,',
    'changes a security default',
    'turns a control off or loosens it',
    'writes a secret',
    'changes who a session acts as',
  ]) assert.ok(bullet.includes(s), `the bullet holds "${s}"`);
  // The list ends on its last exclusion: nothing is added after it.
  assert.ok(bullet.trimEnd().endsWith('starts anything that sends, fetches or posts off the machine, now or later.'), 'the bullet ends on its last exclusion');
});

// #564 S3.5: an edit may not target the retired mark.
test('bad case: an edit that targets checkpoint-stops is refused as an unknown mark', t => {
  const bytes = Buffer.from('{"schema": 1, "edits": [{"mark": "checkpoint-stops", "op": "remove"}]}\n');
  refusedWith(render(t, homeWith(t, bytes)), 'edit-mark', /an unknown mark/);
});

// #PACT-142 C3: config.json workflows validates block files strictly, writes workflow-<id>.md, hashes DIGEST, and rejects bad/reserved/symlink/oversized entries.
test('C3: user workflows render into workflow-<id>.md with WORKFLOW stdout lines, and reject bad ids, duplicates, symlinks, invisible chars, oversize, and extra keys', t => {
  const h = tempDir(t, 'pact-render-wf-');
  mkdirSync(join(h, '.pact', 'blocks'), { recursive: true });
  const cfg = { schema: 1, workflows: [{ id: 'newsletter', file: 'workflow-newsletter.md' }] };
  const body = '# Newsletter\n\nWhen to use: Weekly digest.\n';
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify(cfg)}\n`);
  writeFileSync(join(h, '.pact', 'blocks', 'workflow-newsletter.md'), body);
  const ok = render(t, h);
  assert.equal(ok.code, 0, ok.out);
  const cfgHash = sha256(Buffer.from(`${JSON.stringify(cfg)}\n`));
  const blkHash = sha256(Buffer.from(body));
  const expectedDigest = sha256(Buffer.from(`user ${cfgHash}\nworkflow newsletter workflow-newsletter.md ${blkHash}\n`)).slice(0, 12);
  assert.ok(ok.stdout.includes(`DIGEST ${expectedDigest}\n`), ok.stdout);
  assert.ok(ok.stdout.includes(`WORKFLOW newsletter workflow-newsletter.md ${blkHash} ${blkHash}\n`), ok.stdout);
  assert.equal(readFileSync(join(ok.dir, 'workflow-newsletter.md'), 'utf8'), body);
  const patched = applyDiff(withoutOpenMarks(readFileSync(SOURCE, 'utf8')), ok.diff.toString('utf8'));
  assert.equal(patched, readFileSync(join(ok.dir, 'CLAUDE.md'), 'utf8'));
  assert.ok(ok.diff.toString('utf8').endsWith('--- default/workflow: newsletter (blocks/workflow-newsletter.md)\n+++ configured/workflow: newsletter\n@@ -0,0 +1,3 @@\n+# Newsletter\n+\n+When to use: Weekly digest.\n'));

  const badCfg = (c, fn) => {
    const dir = tempDir(t, 'pact-render-wf-bad-');
    mkdirSync(join(dir, '.pact', 'blocks'), { recursive: true });
    writeFileSync(join(dir, '.pact', 'config.json'), `${JSON.stringify(c)}\n`);
    if (fn) fn(dir);
    return render(t, dir);
  };
  refusedWith(badCfg({ schema: 1, workflows: [{ id: 'con', file: 'workflow-con.md' }] }), 'config-workflows');
  refusedWith(badCfg({ schema: 1, workflows: [{ id: 'news', file: 'con.md' }] }), 'config-workflows');
  refusedWith(badCfg({ schema: 1, workflows: [{ id: 'news', file: '../a.md' }] }), 'config-workflows');
  refusedWith(badCfg({ schema: 1, workflows: Array.from({ length: 13 }, (_, i) => ({ id: `w-${i}`, file: `w-${i}.md` })) }), 'config-workflows');
  refusedWith(badCfg({ schema: 1, workflows: [{ id: 'news', file: 'Bad.md' }] }), 'config-workflows');
  refusedWith(badCfg({ schema: 1, workflows: [{ id: 'news', file: 'a.md' }, { id: 'news', file: 'b.md' }] }), 'config-workflows');
  refusedWith(badCfg({ schema: 1, workflows: [{ id: 'news', file: 'a.md', extra: 1 }] }), 'config-workflows');
  refusedWith(badCfg({ schema: 1, workflows: [{ id: 'news', file: 'missing.md' }] }), 'block-file');
  refusedWith(badCfg({ schema: 1, workflows: [{ id: 'news', file: 'sym.md' }] }, d => symlinkSync(join(tempDir(t), 'gone'), join(d, '.pact', 'blocks', 'sym.md'), 'junction')), 'block-file', /the workflow playbook file is a link/);
  const realWf = join(tempDir(t), 'real-wf.md');
  writeFileSync(realWf, body);
  let linkedWf = false;
  const linkDir = tempDir(t, 'pact-render-wf-link-');
  mkdirSync(join(linkDir, '.pact', 'blocks'), { recursive: true });
  writeFileSync(join(linkDir, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, workflows: [{ id: 'news', file: 'link.md' }] })}\n`);
  try {
    symlinkSync(realWf, join(linkDir, '.pact', 'blocks', 'link.md'), 'file');
    linkedWf = true;
  } catch {}
  if (linkedWf) refusedWith(render(t, linkDir), 'block-file', /the workflow playbook file is a link/);
  refusedWith(badCfg({ schema: 1, workflows: [{ id: 'news', file: 'inv.md' }] }, d => writeFileSync(join(d, '.pact', 'blocks', 'inv.md'), `# Bad\u200b\n`)), 'invisible');
  refusedWith(badCfg({ schema: 1, workflows: [{ id: 'news', file: 'big.md' }] }, d => writeFileSync(join(d, '.pact', 'blocks', 'big.md'), 'x'.repeat(16385))), 'block-size');
});

// Spec 0034 C1, S8.7: password-manager prints its VALUE line; spec 0035 S6.1, S7.8: the rules are the same whatever it says.
test('"password-manager" prints its VALUE line, and signet\'s part names no manager whatever the setting', t => {
  const texts = [];
  for (const v of ['1password', 'proton-pass']) {
    const bytes = Buffer.from(`{"schema": 1, "tools": ["signet"], "settings": {"password-manager": "${v}"}}\n`);
    const r = render(t, homeWith(t, bytes));
    assert.equal(r.code, 0, r.out);
    assert.match(r.stdout, new RegExp(`^VALUE password-manager ${v}$`, 'm'), r.out);
    const text = r.bytes.toString('utf8');
    assert.ok(text.includes('ask me to save it in the password manager `signet.mjs status --provider <p>` names, in the vault kept for agents only, and reach it by its reference the same way.'), v);
    texts.push(text);
  }
  // Unset: no VALUE line, and the same rules file.
  const r = render(t, homeWith(t, Buffer.from('{"schema": 1, "tools": ["signet"]}\n')));
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.stdout, /^VALUE password-manager/m, r.out);
  // The notice names the values set, so the part's own line is what must match.
  const part = text => text.split('\n').find(l => l.startsWith('- **Secrets through signet.**'));
  for (const text of texts) assert.equal(part(text), part(r.bytes.toString('utf8')));
});
