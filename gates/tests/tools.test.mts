// Pact tools in the gate (#280, T1): the renderer's tools key, its TOOLS line
// and the poster's rule part, and seam A's tool kind and its --tools argument.
// Each bad case is a row that must fail with its exact rule ids. Every
// seam A case plants its own tool file. Nothing here installs;
// the install-tier tools file runs the install script.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { CLEANER_ASK, CLEANER_DENY, PACT_MODULES as INSTALL_MODULES, PACT_TOOLS as INSTALL_TOOLS, SEARCH_FILES as INSTALL_SEARCH } from '../install-core.mts';
import { CLEANER_ASK as SHARED_ASK, CLEANER_DENY as SHARED_DENY, PACT_MODULES, PACT_TOOLS, SEARCH_FILES } from '../shared.mts';
import { TOOLS_WITHOUT_PART } from '../render-core.mjs';
import { pactData } from '../../builder/build.mts';
import { renderStage, runCore, runSeamA } from './gate-run.mts';
import { stage } from './payload.mts';
import { REPO, assertFails, assertPasses, moduleResult, withoutOpenMarks } from './text.mts';
import { tempDir } from './tree.mts';

const TOOL = 'pact/tools/poster.mjs';
const GOOD = "console.log('a tool');\n";

// ------------------------------------------------------------ the tools list (C3)

// #280 C3
test('the pact tool list is one list: the install keeps the same names in the same order', () => {
  assert.deepEqual([...INSTALL_TOOLS], [...PACT_TOOLS]);
  assert.deepEqual([...PACT_TOOLS], ['poster', 'cleaner', 'clef', 'signet', 'linear-app']);
  assert.ok(Object.isFrozen(PACT_TOOLS) && Object.isFrozen(INSTALL_TOOLS));
});

// ------------------------------------------------------------ seam A: the tool file (C3)

// #280 C3
{
  const base = () => ({ [TOOL]: GOOD });
  const run = (tree, t) => {
    const r = runSeamA(stage(t, tree), undefined, { tools: 'poster' });
    return moduleResult(r.code, r.stdout, r.stderr);
  };
  const rows = [
    { id: 'subfolder', plant: t => ({ ...t, 'pact/tools/more/poster.mjs': GOOD }), fails: ['tool-path'], why: 'a tool is exactly pact/tools/<name>.mjs' },
    { id: 'unlisted-name', plant: t => ({ ...t, 'pact/tools/sender.mjs': GOOD }), fails: ['tool-file-name'], why: 'a second tool needs a gate change' },
    { id: 'not-a-module', plant: t => ({ ...t, 'pact/tools/poster.md': GOOD }), fails: ['tool-file-name'], why: 'only a .mjs file is a tool' },
    { id: 'name-in-capitals', plant: () => ({ 'pact/tools/Poster.mjs': GOOD }), fails: ['tool-file-name', 'tools-not-in-pact'], why: 'names are matched exactly, so poster is not in the stage' },
    { id: 'hidden-character', plant: t => ({ ...t, [TOOL]: "console.log('a\u200btool');\n" }), fails: ['invisible'], why: 'the text scanner reads a tool file' },
  ];
  test('tool file: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`tool file: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('tool file: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #280 C2
test('seam A lists a tool for install only when --tools names it, at .pact/tools/<name>.mjs', t => {
  const root = stage(t, { [TOOL]: GOOD });
  const on = runSeamA(root, undefined, { tools: 'poster' });
  assert.equal(on.code, 0, on.out);
  assert.match(on.stdout, /^INSTALL [0-9a-f]{64} pact\/tools\/poster\.mjs \.pact\/tools\/poster\.mjs$/m, on.out);
  const off = runSeamA(root, undefined, { tools: 'none' });
  assert.equal(off.code, 0, off.out);
  assert.doesNotMatch(off.stdout, /tools\//, off.out);
});

// PACT-368 C4: seam A lists the search server and the module it imports exactly when a harness takes the search part,
// refuses a stage that lacks one, and never takes the server as a --tools name.
test('seam A lists the search server for install exactly when a harness takes it', t => {
  assert.deepEqual([...INSTALL_SEARCH], [...SEARCH_FILES]);
  const files = Object.fromEntries(SEARCH_FILES.map(n => [`pact/tools/${n}.mjs`, GOOD]));
  const installed = r => [...r.stdout.matchAll(/^INSTALL [0-9a-f]{64} \S+ \.pact\/tools\/(\S+)\.mjs$/gm)].map(m => m[1]).sort();
  const run = (tree, harness, tools = 'none') => runSeamA(stage(t, tree), undefined, { tools, harness });
  const on = run(files, 'antigravity:rules+agents+search');
  assert.equal(on.code, 0, on.out);
  assert.deepEqual(installed(on), [...SEARCH_FILES].sort());
  const off = run(files, 'codex:rules+agents');
  assert.equal(off.code, 0, off.out);
  assert.deepEqual(installed(off), []);
  assert.match(run({ 'pact/tools/program.mjs': GOOD }, 'antigravity:rules+search').stdout, /^FAIL search-not-in-pact/m);
  assert.match(run(files, 'codex:rules', 'search-mcp').stdout, /^FAIL tools-name/m);
});

// PACT-166 C3: the key store is a module, not a tool: seam A takes its file, lists it for install exactly when a tool
// that imports it is listed, and refuses it as a --tools name.
test('seam A lists the key store for install exactly when a tool that imports it is listed, and never as a tool', t => {
  const root = stage(t, { [TOOL]: GOOD, 'pact/tools/signet.mjs': GOOD, 'pact/tools/keystore.mjs': GOOD });
  const KS = /^INSTALL [0-9a-f]{64} pact\/tools\/keystore\.mjs \.pact\/tools\/keystore\.mjs$/m;
  const on = runSeamA(root, undefined, { tools: 'signet' });
  assert.equal(on.code, 0, on.out);
  assert.match(on.stdout, KS, on.out);
  for (const tools of ['poster', 'none']) {
    const off = runSeamA(root, undefined, { tools });
    assert.equal(off.code, 0, off.out);
    assert.doesNotMatch(off.stdout, /keystore/, off.out);
  }
  const named = runSeamA(root, undefined, { tools: 'keystore' });
  assert.equal(named.code, 1, named.out);
  assert.match(named.stdout, /^FAIL tools-name/m, named.out);
});

test('the module list is one list: the install keeps the same modules for the same tools', () => {
  assert.deepEqual(INSTALL_MODULES, PACT_MODULES);
  assert.ok(Object.isFrozen(PACT_MODULES) && Object.isFrozen(INSTALL_MODULES) && Object.isFrozen(PACT_MODULES.keystore));
});

// #280 C3: a tool file that is off is still scanned, as a command is.
test('seam A scans a tool file that is off', t => {
  const r = runSeamA(stage(t, { [TOOL]: "console.log('a\u200btool');\n" }), undefined, { tools: 'none' });
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /^FAIL invisible: pact\/tools\/poster\.mjs line 1: /m, r.out);
});

// ------------------------------------------------------------ seam A: --tools (C3)

/** Seam A's core on a staged tree, with `argv` after the stage root: rendered, as the install runs it. */
function seamWith(t, tree, argv) {
  const root = stage(t, tree);
  renderStage(root);
  const r = runCore('seam-a', [root, ...argv]);
  return moduleResult(r.code, r.stdout, r.stderr);
}
const args = (...a) => JSON.stringify(['--commands', 'none', ...a]);
const HARNESS = ['--harness', 'claude:rules+agents+commands'];
// #280 C3
{
  const base = () => ({ [TOOL]: GOOD, argv: args('--tools', 'poster') });
  const run = ({ argv, ...tree }, t) => seamWith(t, tree, ['--compact', 'off', '--usage', 'off', ...HARNESS, ...JSON.parse(argv)]);
  const rows = [
    { id: 'missing', plant: t => ({ ...t, argv: args() }), fails: ['tools-arg'], why: 'the list never defaults' },
    { id: 'given-twice', plant: t => ({ ...t, argv: args('--tools', 'poster', '--tools', 'poster') }), fails: ['tools-arg'], why: 'given twice, even the same' },
    { id: 'no-value', plant: t => ({ ...t, argv: args('--tools') }), fails: ['tools-arg'], why: 'a flag with nothing after it' },
    { id: 'unknown-name', plant: t => ({ ...t, argv: args('--tools', 'sender') }), fails: ['tools-name'], why: 'a name that is not a pact tool' },
    { id: 'name-in-capitals', plant: t => ({ ...t, argv: args('--tools', 'Poster') }), fails: ['tools-name'], why: 'matched exactly' },
    { id: 'none-and-a-name', plant: t => ({ ...t, argv: args('--tools', 'none,poster') }), fails: ['tools-name'], why: 'none stands alone' },
    { id: 'empty-value', plant: t => ({ ...t, argv: args('--tools', '') }), fails: ['tools-name'], why: 'an empty list is written none' },
    { id: 'repeat', plant: t => ({ ...t, argv: args('--tools', 'poster,poster') }), fails: ['tools-repeat'], why: 'one name twice' },
    { id: 'not-in-this-pact', plant: t => ({ argv: t.argv }), fails: ['tools-not-in-pact'], says: /--tools names poster, but the stage holds no pact\/tools\/poster\.mjs: it is not in this pact/, why: 'a listed name whose file is not in the stage' },
    { id: 'both-missing', plant: t => ({ ...t, argv: '[]' }), fails: ['commands-arg', 'tools-arg'], why: 'each list is required on its own' },
  ];
  test('seam a tools argument: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`seam a tools argument: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('seam a tools argument: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// PACT-61 C2: seam A takes clef's file and lists it for install only when --tools names it.
test('seam A passes over the clef file: scanned and kept off, or listed when --tools names it', t => {
  const file = 'pact/tools/clef.mjs';
  const root = stage(t, { [file]: GOOD });
  const off = runSeamA(root, undefined, { tools: 'none' });
  assert.equal(off.code, 0, off.out);
  assert.doesNotMatch(off.stdout, /tools\//, off.out);
  const on = runSeamA(root, undefined, { tools: 'clef' });
  assert.equal(on.code, 0, on.out);
  assert.match(on.stdout, /^INSTALL [0-9a-f]{64} pact\/tools\/clef\.mjs \.pact\/tools\/clef\.mjs$/m, on.out);
  const bad = runSeamA(stage(t, { [file]: "console.log('a​tool');\n" }), undefined, { tools: 'none' });
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.stdout, /^FAIL invisible: pact\/tools\/clef\.mjs line 1: /m, bad.out);
});

// #280 C3
test('seam A takes --tools before or after --commands', t => {
  const r = seamWith(t, { [TOOL]: GOOD }, ['--tools', 'poster', '--commands', 'none', '--compact', 'off', '--usage', 'off', ...HARNESS]);
  assert.equal(r.code, 0, r.out);
});

// ------------------------------------------------------------ the renderer: the tools key (C1)

const SOURCE = join(REPO, 'pact', 'rules.md');
/** The renderer's core on `source`, against a home folder holding `config` (none when null); `out` gets the output. */
function renderWith(t, config, { source = SOURCE, out = tempDir(t, 'pact-render-out-') } = {}) {
  const h = tempDir(t, 'pact-render-home-');
  if (config !== null) {
    mkdirSync(join(h, '.pact'));
    writeFileSync(join(h, '.pact', 'config.json'), config);
  }
  return { ...runCore('render', [source, out, h]), out };
}
// #280 C1
{
  const base = () => ({ config: '{"schema": 1, "tools": ["poster"]}' });
  const run = ({ config }, t) => {
    const r = renderWith(t, config);
    return moduleResult(r.code, r.stdout, r.stderr);
  };
  const rows = [
    { id: 'not-a-list', plant: () => ({ config: '{"schema": 1, "tools": "poster"}' }), fails: ['config-tools'], why: 'a list, not one name' },
    { id: 'an-object', plant: () => ({ config: '{"schema": 1, "tools": {"poster": true}}' }), fails: ['config-tools'], why: 'a list, not a map' },
    { id: 'unknown-name', plant: () => ({ config: '{"schema": 1, "tools": ["sender"]}' }), fails: ['config-tools'], why: 'a name that is not a pact tool' },
    { id: 'name-in-capitals', plant: () => ({ config: '{"schema": 1, "tools": ["Poster"]}' }), fails: ['config-tools'], why: 'matched exactly' },
    { id: 'not-text', plant: () => ({ config: '{"schema": 1, "tools": [1]}' }), fails: ['config-tools'], why: 'a name is text' },
    { id: 'repeat', plant: () => ({ config: '{"schema": 1, "tools": ["poster", "poster"]}' }), fails: ['config-tools'], why: 'one name twice' },
    // PACT-287 S3.D12: gh-app is no pact tool, beside a valid name or alone.
    { id: 'gh-app', plant: () => ({ config: '{"schema": 1, "tools": ["poster", "gh-app"]}' }), fails: ['config-tools'], says: /tools names a tool this pact does not have/, why: 'a retired name is an unknown one' },
    // PACT-287 S3.D13: the agent-identity switch's part, by its name or its older one, is no edit's.
    { id: 'edit-identity-part', plant: () => ({ config: '{"schema": 1, "edits": [{"mark": "tool-gh-app", "op": "remove"}]}' }), fails: ['edit-mark'], says: /tool-agent-identity is filled while its switch is on; no edit may target it/, why: 'no edit may target the part' },
    // PACT-166 C3: the key store is a module tools import, never a tools-list name.
    { id: 'keystore', plant: () => ({ config: '{"schema": 1, "tools": ["keystore"]}' }), fails: ['config-tools'], why: 'a module installs with the tool that imports it' },
    { id: 'none-as-a-name', plant: () => ({ config: '{"schema": 1, "tools": ["none"]}' }), fails: ['config-tools'], why: "none is the line's word, not a name" },
    { id: 'key-in-capitals', plant: () => ({ config: '{"schema": 1, "Tools": ["poster"]}' }), fails: ['config-key'], why: 'keys are matched exactly' },
    // #280 C6: the poster's part is filled only by the tools list.
    { id: 'edit-tool-part', plant: () => ({ config: '{"schema": 1, "edits": [{"mark": "tool-poster", "op": "remove"}]}' }), fails: ['edit-mark'], says: /tool-poster is filled while its tool is on; no edit may target it/, why: 'no edit may target the part' },
  ];
  test('render tools key: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`render tools key: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('render tools key: base passes after the rows', async t => assertPasses(await run(base(), t)));
  // The tools list turns linear-app on.
  test('render tools key: linear-app beside signet passes', async t => assertPasses(await run({ ...base(), config: '{"schema": 1, "tools": ["signet", "linear-app"]}' }, t)));
}

// #280 C1
test('the renderer always prints one TOOLS line, straight after COMMANDS and COMMANDS_OFF: none, or the tools on', t => {
  const at = r => r.lines.filter(l => /^(?:COMMANDS|COMMANDS_OFF|TOOLS)\b/.test(l));
  assert.deepEqual(at(renderWith(t, null)), ['COMMANDS none', 'COMMANDS_OFF none', 'TOOLS none']);
  assert.deepEqual(at(renderWith(t, '{"schema": 1}')), ['COMMANDS none', 'COMMANDS_OFF none', 'TOOLS none']);
  assert.deepEqual(at(renderWith(t, '{"schema": 1, "tools": []}')), ['COMMANDS none', 'COMMANDS_OFF none', 'TOOLS none']);
  const on = renderWith(t, '{"schema": 1, "commands": ["finis"], "tools": ["poster"]}');
  assert.equal(on.code, 0, on.out);
  assert.deepEqual(on.lines.slice(-4), ['COMMANDS finis', 'COMMANDS_OFF none', 'TOOLS poster', 'RESULT: pass']);
});

// PACT-61 C1, C2: clef is a tool on the list, off by default, and adds no text to the rules file.
test('clef on: the TOOLS line names it, in PACT_TOOLS order, and the rules file gains no text', t => {
  const noNotice = s => s.replace(/\n\*\*Configuration in effect\.\*\*[^\n]*\n[^\n]*\n/, '');
  const off = renderWith(t, '{"schema": 1, "tools": []}');
  const on = renderWith(t, '{"schema": 1, "tools": ["clef", "poster"]}');
  assert.equal(on.code, 0, on.out);
  assert.deepEqual(on.lines.slice(-2), ['TOOLS poster,clef', 'RESULT: pass']);
  const onlyClef = renderWith(t, '{"schema": 1, "tools": ["clef"]}');
  assert.equal(noNotice(readFileSync(join(onlyClef.out, 'CLAUDE.md'), 'utf8')), noNotice(readFileSync(join(off.out, 'CLAUDE.md'), 'utf8')), 'clef alone changes no byte but the notice');
  assert.deepEqual(renderWith(t, null).lines.filter(l => l.startsWith('TOOLS')), ['TOOLS none'], 'off by default');
});

// #PACT-122 #PACT-119 C9: clef and linear-app are the tools with no rules part; the agent-identity switch fills its part when on, signet when it is listed.
// The Scriptorium page shows each part as the render writes it, line for line (PACT-168 Test round 1).
test('the tools that name nothing in the rules file are exactly clef and linear-app, and every other pact tool has a part that fills when it is on, shown whole on the Scriptorium page', t => {
  assert.deepEqual([...TOOLS_WITHOUT_PART], ['clef', 'linear-app']);
  const withPart = PACT_TOOLS.filter(n => !TOOLS_WITHOUT_PART.includes(n));
  assert.deepEqual(withPart, ['poster', 'cleaner', 'signet']);
  const off = readFileSync(join(renderWith(t, '{"schema": 1, "tools": []}').out, 'CLAUDE.md'), 'utf8');
  const parts = [...withPart.map(n => [n, `tool-${n}`, `{"schema": 1, "tools": ["${n}"]}`]), ['agent-identity', 'tool-agent-identity', '{"schema": 1, "settings": {"agent-identity": true}}']];
  for (const [name, mark, cfg] of parts) {
    const on = readFileSync(join(renderWith(t, cfg).out, 'CLAUDE.md'), 'utf8');
    assert.ok(on.length > off.length, `${name} adds its part to the rules file`);
    const shown = pactData(REPO).harness.templates[mark];
    assert.ok(shown.length > 0, `the page holds ${name}'s part`);
    for (const line of shown) assert.ok(on.split('\n').includes(line) && !off.split('\n').includes(line), `the page shows ${name}'s line as the render writes it: ${line}`);
  }
});

// #280 C1: the digest. The part's own effect on the hash is held by the byte-for-byte test below (C6).
test('the tools list changes the digest and the rendered hash', t => {
  const line = (r, k) => r.lines.find(l => l.startsWith(`${k} `));
  const off = renderWith(t, '{"schema": 1, "tools": []}');
  const on = renderWith(t, '{"schema": 1, "tools": ["poster"]}');
  assert.notEqual(line(off, 'DIGEST'), line(on, 'DIGEST'));
  assert.notEqual(line(off, 'RENDERED'), line(on, 'RENDERED'));
});

// #280 C1
test('a project configuration may not hold tools', t => {
  const proj = tempDir(t, 'pact-project-');
  mkdirSync(join(proj, '.claude'));
  writeFileSync(join(proj, '.claude', 'pact-config.json'), '{"schema": 1, "settings": {"usage-pause": 50}, "tools": ["poster"]}');
  const r = runCore('render', ['project', tempDir(t, 'pact-render-out-'), tempDir(t, 'pact-render-home-'), proj]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /^FAIL project-key: /m, r.out);
});

// ------------------------------------------------------------ the renderer: the decision-model key

// PACT-128 C13
{
  const base = () => ({ config: '{"schema": 1, "tools": ["clef"], "decision-model": "clef-full"}' });
  const run = ({ config }, t) => {
    const r = renderWith(t, config);
    return moduleResult(r.code, r.stdout, r.stderr);
  };
  const rows = [{ id: 'unknown-model', plant: () => ({ config: '{"schema": 1, "decision-model": "clef"}' }), fails: ['config-decision-model'], says: /decision-model must be clef-flash or clef-full/, why: 'two names and no other' }];
  test('render decision-model key: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`render decision-model key: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('render decision-model key: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// PACT-128 C13
test('the renderer reports a named decision model after the TOOLS line, and prints no line when none is named', t => {
  for (const model of ['clef-flash', 'clef-full']) {
    const r = renderWith(t, `{"schema": 1, "tools": ["clef"], "decision-model": "${model}"}`);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(r.lines.slice(-3), ['TOOLS clef', `DECISION-MODEL ${model}`, 'RESULT: pass']);
  }
  assert.ok(!renderWith(t, '{"schema": 1, "tools": ["clef"]}').lines.some(l => l.startsWith('DECISION-MODEL')));
});

// PACT-392: a configuration that still names the removed coverage hint renders, with nothing on for it.
test('the renderer takes the removed hint\'s two names, turns nothing on and reports each; a name that was never a tool is still refused beside them', t => {
  const tail = config => {
    const r = renderWith(t, config);
    assert.equal(r.code, 0, r.out);
    return r.lines.slice(r.lines.findIndex(l => l.startsWith('TOOLS ')));
  };
  assert.deepEqual(tail('{"schema": 1, "tools": ["poster", "coverage", "clef"], "decision-model": "clef-full"}'), ['TOOLS poster,clef', 'DECISION-MODEL clef-full', 'HINT-GONE coverage', 'RESULT: pass']);
  assert.deepEqual(tail('{"schema": 1, "tools": ["coverage"], "decision-model": "jev"}'), ['TOOLS none', 'HINT-GONE coverage', 'HINT-GONE jev', 'RESULT: pass']);
  assert.deepEqual(tail('{"schema": 1, "decision-model": "jev"}'), ['TOOLS none', 'HINT-GONE jev', 'RESULT: pass']);
  const never = renderWith(t, '{"schema": 1, "tools": ["coverage", "sender"], "decision-model": "jev"}');
  assert.equal(never.code, 1, never.out);
  assert.match(never.stdout, /^FAIL config-tools: /m);
});

// PACT-128 C13
test('a project configuration may not hold decision-model', t => {
  const proj = tempDir(t, 'pact-project-');
  mkdirSync(join(proj, '.claude'));
  writeFileSync(join(proj, '.claude', 'pact-config.json'), '{"schema": 1, "settings": {"usage-pause": 50}, "decision-model": "clef-full"}');
  const r = runCore('render', ['project', tempDir(t, 'pact-render-out-'), tempDir(t, 'pact-render-home-'), proj]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /^FAIL project-key: /m, r.out);
});

// ------------------------------------------------------------ the rules file: the poster's part (C6)

// #464 T4, PACT-335: the how-to is in posting.md's Posting section; the part is its one-line pointer.
const T2 = '- **Post through the poster,** as `~/.pact/posting.md` says.';
const KEEP_RECORD = "- **Keep the record** in the work's record";
const rendered = r => readFileSync(join(r.out, 'CLAUDE.md'), 'utf8');

// #280 C6, C7
test('with the poster off, the rules file is the no-configuration render, byte for byte; on, it gains T2 text after the record bullet', t => {
  const none = withoutOpenMarks(readFileSync(SOURCE, 'utf8'));
  const off = rendered(renderWith(t, '{"schema": 1, "tools": []}'));
  const on = renderWith(t, '{"schema": 1, "tools": ["poster"]}');
  assert.equal(on.code, 0, on.out);
  const onText = rendered(on);
  // The notice names the digest, which differs; everything else in the off render is that text.
  const noNotice = s => s.replace(/\n\*\*Configuration in effect\.\*\*[^\n]*\n[^\n]*\n/, '');
  assert.equal(noNotice(off), none);
  assert.ok(!none.includes('Post through the poster'), 'off, no rule names the poster');
  assert.equal(noNotice(onText).replace(`${T2}\n`, ''), none, 'on, the render differs only by the part');
  assert.equal(onText.split(T2).length, 2, 'the part holds T2 text once, byte for byte');
  const after = onText.slice(onText.indexOf(KEEP_RECORD));
  assert.match(after, /^- \*\*Keep the record\*\*[^\n]*\n(?:  [^\n]*\n)*- \*\*Post through the poster,\*\*/, 'straight after the record bullet');
});

// render, #280 C6: the renderer fills the part only where the source holds it, and holds it empty.
{
  const base = () => ({ source: readFileSync(SOURCE, 'utf8').replace(/\r\n/g, '\n') });
  const run = ({ source }, t) => {
    const dir = tempDir(t, 'pact-render-source-');
    writeFileSync(join(dir, 'CLAUDE.md'), source);
    const r = renderWith(t, '{"schema": 1, "tools": ["poster"]}', { source: join(dir, 'CLAUDE.md') });
    return moduleResult(r.code, r.stdout, r.stderr);
  };
  const rows = [
    { id: 'part-missing', plant: t => ({ source: t.source.replace('<!-- pact:begin tool-poster -->\n<!-- pact:end tool-poster -->\n', '') }), fails: ['render'], says: /tool-poster: the part is not in the source/, why: 'a source with no part has nowhere to put the rule' },
    { id: 'part-not-empty', plant: t => ({ source: t.source.replace('<!-- pact:begin tool-poster -->\n', '<!-- pact:begin tool-poster -->\n- A rule already here.\n') }), fails: ['render'], says: /tool-poster: the part is not empty in the source/, why: 'the rule replaces nothing' },
  ];
  test('render tool part: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`render tool part: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('render tool part: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// ------------------------------------------------------------ the cleaner's part and deny rules (#438)

// #464 T4: the how-to moved into the cleaner's own printed output.
const CLEANER_PART = '- **Remove worktrees only through the cleaner,** `node ~/.pact/tools/cleaner.mjs show` (PowerShell: `node "$HOME/.pact/tools/cleaner.mjs" show`), then `remove` with its tags; it stops a finished session first. Each removal is a checkpoint.';

// #438 C14
test('with the cleaner on, the rules file holds its part after the poster\'s; off, it is the no-configuration render', t => {
  const none = withoutOpenMarks(readFileSync(SOURCE, 'utf8'));
  const noNotice = s => s.replace(/\n\*\*Configuration in effect\.\*\*[^\n]*\n[^\n]*\n/, '');
  const on = renderWith(t, '{"schema": 1, "tools": ["poster", "cleaner"]}');
  assert.equal(on.code, 0, on.out);
  assert.ok(rendered(on).includes(`${T2}\n<!-- pact:if cleaner -->\n${CLEANER_PART}\n`), 'the cleaner\'s part comes second, in its capability block');
  assert.equal(noNotice(rendered(on)).replace(`${T2}\n`, '').replace(`${CLEANER_PART}\n`, ''), none, 'on, the render differs only by the two parts');
  assert.equal(noNotice(rendered(renderWith(t, '{"schema": 1, "tools": []}'))), none);
  assert.ok(!none.includes('through the cleaner'), 'off, no part names the cleaner');
  assert.equal(none.replace('<!-- pact:if cleaner -->\n', '').split('cleaner').length - 1, 0, 'off, the rules file names the cleaner nowhere but its capability mark');
});

// #438 C13: the fixed list, pinned.
test('the cleaner\'s deny rules are the sixteen fixed rules', () => {
  // PACT-177: the sixteen git rules; `claude rm *` left them (ADR 0188).
  const p = ['worktree remove *', '* worktree remove *', 'branch -d *', '* branch -d *', 'branch -D *', '* branch -D *', 'branch --delete *', '* branch --delete *'].map(x => `git ${x}`);
  assert.deepEqual([...CLEANER_DENY], [...p.map(x => `Bash(${x})`), ...p.map(x => `PowerShell(${x})`)]);
  assert.ok(Object.isFrozen(CLEANER_DENY));
  assert.equal(CLEANER_DENY.length, 16);
  // #464 T8: the copy the page shows is this one.
  assert.deepEqual([...SHARED_DENY], [...CLEANER_DENY]);
  assert.ok(Object.isFrozen(SHARED_DENY));
});

// #523 C19: the cleaner's ask rules, one for each ending the tool can have, pinned, held equal in both files, and matching the spellings the docs give.
test('the cleaner\'s ask rules are the fixed rules for either ending, equal in both files, and match the override\'s spellings under a glob where * is any run of characters', () => {
  assert.deepEqual([...CLEANER_ASK], ['Bash(*cleaner.mjs*remove*--override*)', 'Bash(*cleaner.mts*remove*--override*)', 'PowerShell(*cleaner.mjs*remove*--override*)', 'PowerShell(*cleaner.mts*remove*--override*)']);
  assert.ok(Object.isFrozen(CLEANER_ASK));
  assert.deepEqual([...SHARED_ASK], [...CLEANER_ASK]);
  assert.ok(Object.isFrozen(SHARED_ASK));
  const glob = rule => {
    const inner = /^(?:Bash|PowerShell)\((.*)\)$/.exec(rule)[1];
    return new RegExp(`^${inner.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's');
  };
  const pair = 'a=0123456789abcdef';
  const hit = [
    `node "$HOME/.pact/tools/cleaner.mjs" remove --override ${pair}`,
    `node "C:/x/.pact/tools/cleaner.mjs" remove --override ${pair}`,
    `env -u NODE_OPTIONS node ~/.pact/tools/cleaner.mjs remove --yes 0123456789 --override ${pair}`,
    `node.exe C:\\x\\cleaner.mjs remove --override ${pair}`,
    `& node "C:/x/cleaner.mjs" remove --override ${pair}`,
    `$env:NODE_OPTIONS = $null; node "C:/x/cleaner.mjs" remove --override ${pair}`,
  ];
  const miss = ['node "$HOME/.pact/tools/cleaner.mjs" show', 'node "$HOME/.pact/tools/cleaner.mjs" remove --yes 0123456789'];
  for (const rule of CLEANER_ASK) {
    const named = c => (rule.includes('cleaner.mts') ? c.replace('cleaner.mjs', 'cleaner.mts') : c);
    for (const c of hit) assert.ok(glob(rule).test(named(c)), `${rule} should match ${named(c)}`);
    for (const c of miss) assert.ok(!glob(rule).test(named(c)), `${rule} should not match ${named(c)}`);
  }
});
