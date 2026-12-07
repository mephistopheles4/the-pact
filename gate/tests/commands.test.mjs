// Pact commands in the gate (#203, T1): seam A's command kind and its
// --commands argument, and the renderer's commands key and COMMANDS line.
// Each bad case is a row that must fail with its exact rule ids. Every
// bad case plants its own command file; the shipped ones (#203, T2) are
// checked at the end. Nothing here installs; commands-install.test.mjs runs
// the install script.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BUILDER_KIT as INSTALL_KIT, BUILDER_KIT_PATTERNS as INSTALL_KIT_PATTERNS, DEFAULT_COMMANDS as INSTALL_DEFAULTS, PACT_COMMANDS as INSTALL_COMMANDS } from '../install-core.mjs';
import { BUILDER_KIT, BUILDER_KIT_PATTERNS, DEFAULT_COMMANDS, PACT_COMMANDS } from '../shared.mjs';
import { renderStage, runCore, runSeamA } from './gate-run.mjs';
import { stage } from './payload.mjs';
import { REPO, assertFails, assertPasses, moduleResult } from './text.mjs';
import { tempDir } from './tree.mjs';

const CMD = 'pact/commands/finis.md';
const GOOD = ['---', 'description: Wrap this session up.', 'disable-model-invocation: true', '---', '', 'Wrap the session up, step by step.', ''].join('\n');
/** A plant that replaces `from` with `to` in the command file. */
const rep = (from, to, key = CMD) => t => ({ ...t, [key]: t[key].replace(from, to) });
/** A plant that adds a body line to the command file. */
const line = text => t => ({ ...t, [CMD]: `${t[CMD]}${text}\n` });

// ------------------------------------------------------------ seam A: the command file (S3)
// Since #262 seam A checks only a command file's path and name; what it says is the owner's to judge.

{
  const base = () => ({ [CMD]: GOOD });
  const run = (tree, t) => {
    const r = runSeamA(stage(t, tree), undefined, { commands: 'finis' });
    return moduleResult(r.code, r.stdout, r.stderr);
  };
  const rows = [
    { id: 'unlisted-name', plant: t => ({ ...t, 'pact/commands/ship-it.md': GOOD }), fails: ['command-file-name'], why: 'a fifth command needs a gate change' },
    { id: 'name-in-capitals', plant: () => ({ 'pact/commands/Finis.md': GOOD }), fails: ['command-file-name', 'commands-not-in-pact'], why: 'names are matched exactly, so finis is not in the stage' },
    { id: 'subfolder', plant: t => ({ ...t, 'pact/commands/more/finis.md': GOOD }), fails: ['command-path'], why: 'a command is exactly pact/commands/<name>.md' },
    { id: 'not-markdown', plant: t => ({ ...t, 'pact/commands/finis.txt': GOOD }), fails: ['command-file-name'], why: 'only a .md file is a command' },
  ];
  test('command file: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`command file: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('command file: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #PACT-141 C2
test('seam A lists a command for install only when --commands names it', t => {
  const root = stage(t, { [CMD]: GOOD });
  const on = runSeamA(root, undefined, { commands: 'finis' });
  assert.equal(on.code, 0, on.out);
  assert.match(on.stdout, /^INSTALL [0-9a-f]{64} pact\/commands\/finis\.md @claude\/commands\/pact\/finis\.md$/m, on.out);
  const off = runSeamA(root, undefined, { commands: 'none' });
  assert.equal(off.code, 0, off.out);
  assert.doesNotMatch(off.stdout, /^INSTALL .*commands\//m, off.out);
});

// #PACT-141 C2: a command's keys and body are the owner's to judge.
test('a command with a shell line, an argument, an include and any key passes and installs', t => {
  const body = '---\ndescription: x\nallowed-tools: Bash\n---\n\nRun !`git status` with $ARGUMENTS and read @notes.md.\n';
  const r = runSeamA(stage(t, { [CMD]: body }), undefined, { commands: 'finis' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^INSTALL [0-9a-f]{64} pact\/commands\/finis\.md @claude\/commands\/pact\/finis\.md$/m, r.out);
});

// ------------------------------------------------------------ seam A: --commands (S8)

/** Seam A's core on a staged tree, with `argv` after the stage root: rendered, as the install runs it. */
function seamWith(t, tree, argv) {
  const root = stage(t, tree);
  renderStage(root);
  const r = runCore('seam-a', [root, ...argv]);
  return moduleResult(r.code, r.stdout, r.stderr);
}
{
  const base = () => ({ [CMD]: GOOD, argv: JSON.stringify(['--commands', 'finis', '--tools', 'none']) });
  const run = ({ argv, ...tree }, t) => seamWith(t, tree, ['--compact', 'off', '--usage', 'off', '--harness', 'claude:rules+agents+commands', ...JSON.parse(argv)]);
  const rows = [
    { id: 'missing', plant: t => ({ ...t, argv: JSON.stringify(['--tools', 'none']) }), fails: ['commands-arg'], why: 'the list never defaults' },
    { id: 'given-twice', plant: t => ({ ...t, argv: JSON.stringify(['--commands', 'finis', '--commands', 'finis', '--tools', 'none']) }), fails: ['commands-arg'], why: 'given twice, even the same' },
    { id: 'no-value', plant: t => ({ ...t, argv: JSON.stringify(['--tools', 'none', '--commands']) }), fails: ['commands-arg'], why: 'a flag with nothing after it' },
    { id: 'unknown-option', plant: t => ({ ...t, argv: JSON.stringify(['--commands', 'finis', '--tools', 'none', '--kit', 'x']) }), fails: ['usage'], why: 'no other option' },
    { id: 'unknown-name', plant: t => ({ ...t, argv: JSON.stringify(['--commands', 'ship-it', '--tools', 'none']) }), fails: ['commands-name'], why: 'a name that is not a pact command' },
    { id: 'name-in-capitals', plant: t => ({ ...t, argv: JSON.stringify(['--commands', 'Finis', '--tools', 'none']) }), fails: ['commands-name'], why: 'matched exactly' },
    { id: 'none-and-a-name', plant: t => ({ ...t, argv: JSON.stringify(['--commands', 'none,finis', '--tools', 'none']) }), fails: ['commands-name'], why: 'none stands alone' },
    { id: 'empty-value', plant: t => ({ ...t, argv: JSON.stringify(['--commands', '', '--tools', 'none']) }), fails: ['commands-name'], why: 'an empty list is written none' },
    { id: 'spaces', plant: t => ({ ...t, argv: JSON.stringify(['--commands', 'finis, make-it-so', '--tools', 'none']) }), fails: ['commands-name'], why: 'names joined by commas alone' },
    { id: 'repeat', plant: t => ({ ...t, argv: JSON.stringify(['--commands', 'finis,finis', '--tools', 'none']) }), fails: ['commands-repeat'], why: 'one name twice' },
    { id: 'not-in-this-pact', plant: t => ({ ...t, argv: JSON.stringify(['--commands', 'finis,make-it-so', '--tools', 'none']) }), fails: ['commands-not-in-pact'], says: /make-it-so, but the stage holds no pact\/commands\/make-it-so\.md: it is not in this pact/, why: 'a listed name whose file is not in the stage' },
  ];
  test('seam a commands argument: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`seam a commands argument: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('seam a commands argument: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #PACT-141 C1
test('C1: the pact command and default lists are frozen and equal in shared.mjs and install-core.mjs', () => {
  const wantDefaults = ['help', 'scriptorium', 'scry', 'finis', 'decipher', 'trace', 'banish', 'chronicle', 'inscribe', 'winnow'];
  const wantAll = [...wantDefaults, 'make-it-so'];
  assert.deepEqual([...INSTALL_DEFAULTS], [...DEFAULT_COMMANDS]);
  assert.deepEqual([...DEFAULT_COMMANDS], wantDefaults);
  assert.deepEqual([...INSTALL_COMMANDS], [...PACT_COMMANDS]);
  assert.deepEqual([...PACT_COMMANDS], wantAll);
  assert.ok([DEFAULT_COMMANDS, INSTALL_DEFAULTS, PACT_COMMANDS, INSTALL_COMMANDS].every(Object.isFrozen));
});

// #203 S8: seam A and the install each keep the builder kit's list; the two copies agree.
test('the builder kit is one list: the install keeps the same files and patterns', () => {
  assert.deepEqual([...INSTALL_KIT], [...BUILDER_KIT]);
  assert.deepEqual(INSTALL_KIT_PATTERNS.map(String), BUILDER_KIT_PATTERNS.map(String));
  assert.ok([BUILDER_KIT, INSTALL_KIT, BUILDER_KIT_PATTERNS, INSTALL_KIT_PATTERNS].every(Object.isFrozen));
});

// ------------------------------------------------------------ the renderer: the commands key (S7)

const SOURCE = join(REPO, 'pact', 'rules.md');
/** The renderer's core on the real source, against a home folder holding `config` (none when null). */
function renderWith(t, config) {
  const h = tempDir(t, 'pact-render-home-');
  if (config !== null) {
    mkdirSync(join(h, '.pact'));
    writeFileSync(join(h, '.pact', 'config.json'), config);
  }
  const out = tempDir(t, 'pact-render-out-');
  return runCore('render', [SOURCE, out, h]);
}
{
  const base = () => ({ config: '{"schema": 1, "commands": ["finis"]}' });
  const run = ({ config }, t) => {
    const r = renderWith(t, config);
    return moduleResult(r.code, r.stdout, r.stderr);
  };
  const rows = [
    { id: 'not-a-list', plant: () => ({ config: '{"schema": 1, "commands": "finis"}' }), fails: ['config-commands'], why: 'a list, not one name' },
    { id: 'an-object', plant: () => ({ config: '{"schema": 1, "commands": {"finis": true}}' }), fails: ['config-commands'], why: 'a list, not a map' },
    { id: 'unknown-name', plant: () => ({ config: '{"schema": 1, "commands": ["ship-it"]}' }), fails: ['config-commands'], why: 'a name that is not a pact command' },
    { id: 'name-in-capitals', plant: () => ({ config: '{"schema": 1, "commands": ["Finis"]}' }), fails: ['config-commands'], why: 'matched exactly' },
    { id: 'not-text', plant: () => ({ config: '{"schema": 1, "commands": [1]}' }), fails: ['config-commands'], why: 'a name is text' },
    { id: 'repeat', plant: () => ({ config: '{"schema": 1, "commands": ["finis", "finis"]}' }), fails: ['config-commands'], why: 'one name twice' },
    { id: 'none-as-a-name', plant: () => ({ config: '{"schema": 1, "commands": ["none"]}' }), fails: ['config-commands'], why: 'none is the line\'s word, not a name' },
    { id: 'key-in-capitals', plant: () => ({ config: '{"schema": 1, "Commands": ["finis"]}' }), fails: ['config-key'], why: 'keys are matched exactly' },
  ];
  test('render commands key: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`render commands key: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('render commands key: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #PACT-141 C3: commandsOff validation (including scriptorium, make-it-so, overlap, non-echo) and project refusal.
{
  const base = () => ({ config: '{"schema": 1, "commandsOff": ["banish"]}' });
  const run = ({ config }, t) => {
    const r = renderWith(t, config);
    return moduleResult(r.code, r.stdout, r.stderr);
  };
  const SECRET = 'SECRET_CMD_TOKEN_DO_NOT_ECHO';
  const rows = [
    { id: 'not-a-list', plant: () => ({ config: '{"schema": 1, "commandsOff": "banish"}' }), fails: ['config-commands-off'], why: 'a list, not one name' },
    { id: 'an-object', plant: () => ({ config: '{"schema": 1, "commandsOff": {"banish": true}}' }), fails: ['config-commands-off'], why: 'a list, not a map' },
    { id: 'unknown-name', plant: () => ({ config: `{"schema": 1, "commandsOff": ["${SECRET}"]}` }), fails: ['config-commands-off'], why: 'unknown name refused without echo' },
    { id: 'not-text', plant: () => ({ config: '{"schema": 1, "commandsOff": [1]}' }), fails: ['config-commands-off'], why: 'a name is text' },
    { id: 'repeat', plant: () => ({ config: '{"schema": 1, "commandsOff": ["banish", "banish"]}' }), fails: ['config-commands-off'], why: 'one name twice' },
    { id: 'scriptorium-forbidden', plant: () => ({ config: '{"schema": 1, "commandsOff": ["scriptorium"]}' }), fails: ['config-commands-off'], says: /scriptorium/, why: 'scriptorium stays on with the builder kit' },
    { id: 'make-it-so-forbidden', plant: () => ({ config: '{"schema": 1, "commandsOff": ["make-it-so"]}' }), fails: ['config-commands-off'], says: /make-it-so/, why: 'make-it-so is opt-in and already off by default' },
    { id: 'overlap', plant: () => ({ config: '{"schema": 1, "commands": ["banish"], "commandsOff": ["banish"]}' }), fails: ['config-commands-overlap'], why: 'a command cannot be in both commands and commandsOff' },
  ];
  // #PACT-141 C3
  test('render commandsOff key: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) {
    // #PACT-141 C3
    test(`render commandsOff key: ${r.id}`, async t => {
      const res = await run(r.plant(base()), t);
      assertFails(res, r.fails, r.says);
      assert.ok(!res.out.includes(SECRET), 'renderer failure lines never echo user config strings');
    });
  }
  // #PACT-141 C3
  test('render commandsOff key: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #280 C1, #PACT-141 C3: COMMANDS and COMMANDS_OFF distinguish omitted (none) from empty ([]), right before TOOLS.
test('the renderer prints COMMANDS and COMMANDS_OFF straight before TOOLS in PACT_COMMANDS order', t => {
  const cmdLines = r => r.lines.filter(l => /^COMMANDS(?:_OFF)? /.test(l));
  assert.deepEqual(cmdLines(renderWith(t, null)), ['COMMANDS none', 'COMMANDS_OFF none']);
  assert.deepEqual(cmdLines(renderWith(t, '{"schema": 1}')), ['COMMANDS none', 'COMMANDS_OFF none']);
  assert.deepEqual(cmdLines(renderWith(t, '{"schema": 1, "commands": []}')), ['COMMANDS empty', 'COMMANDS_OFF none']);
  assert.deepEqual(cmdLines(renderWith(t, '{"schema": 1, "commandsOff": []}')), ['COMMANDS none', 'COMMANDS_OFF empty']);
  const both = renderWith(t, '{"schema": 1, "commands": ["make-it-so", "scriptorium"], "commandsOff": ["chronicle", "banish"]}');
  assert.equal(both.code, 0, both.out);
  assert.deepEqual(cmdLines(both), ['COMMANDS scriptorium,make-it-so', 'COMMANDS_OFF banish,chronicle']);
  assert.deepEqual(both.lines.slice(-4), ['COMMANDS scriptorium,make-it-so', 'COMMANDS_OFF banish,chronicle', 'TOOLS none', 'RESULT: pass']);
});

test('the commands list changes the digest, so a list changed after the dry run changes the rendered hash', t => {
  const digest = r => r.lines.find(l => l.startsWith('DIGEST '));
  const rendered = r => r.lines.find(l => l.startsWith('RENDERED '));
  const a = renderWith(t, '{"schema": 1, "commands": ["finis"]}');
  const b = renderWith(t, '{"schema": 1, "commands": ["finis", "make-it-so"]}');
  assert.notEqual(digest(a), digest(b));
  assert.notEqual(rendered(a), rendered(b));
});

// #PACT-141 C3
test('a project configuration may not hold commands or commandsOff', t => {
  for (const key of ['commands', 'commandsOff']) {
    const proj = tempDir(t, 'pact-project-');
    mkdirSync(join(proj, '.claude'));
    writeFileSync(join(proj, '.claude', 'pact-config.json'), `{"schema": 1, "settings": {"usage-pause": 50}, "${key}": ["finis"]}`);
    const r = runCore('render', ['project', tempDir(t, 'pact-render-out-'), tempDir(t, 'pact-render-home-'), proj]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.stdout, /^FAIL project-key: /m, r.out);
  }
});

// ------------------------------------------------------------ the shipped commands (C6, #203, T2)

const SHIPPED = [...PACT_COMMANDS];
const shipped = name => readFileSync(join(REPO, 'pact', 'commands', `${name}.md`), 'utf8').replace(/\r\n/g, '\n');

// #PACT-141 C6
test('C6: all shipped commands pass seam A, set disable-model-invocation, and drop stale bare names', t => {
  const root = stage(t, Object.fromEntries(SHIPPED.map(n => [`pact/commands/${n}.md`, shipped(n)])));
  const r = runSeamA(root, undefined, { commands: SHIPPED.join(',') });
  assert.equal(r.code, 0, r.out);
  for (const n of SHIPPED) {
    assert.match(r.stdout, new RegExp(`^INSTALL [0-9a-f]{64} pact/commands/${n}\\.md @claude/commands/pact/${n}\\.md$`, 'm'), r.out);
    const body = shipped(n);
    assert.match(body, /^disable-model-invocation:\s*true\s*$/m, `${n}: disable-model-invocation: true`);
    assert.doesNotMatch(body, /(?<![a-z/])\/(?:scriptorium|scry|finis|make-it-so)\b/, `${n}: no stale bare pact command references`);
  }
  const help = shipped('help');
  assert.match(help, /ask me in chat to create a new workflow or edit an\s+existing one/i);
  assert.ok(help.includes('~/.pact/blocks/workflow.md') && help.includes('~/.pact/blocks/workflow-<id>.md') && help.includes('~/.pact/workflows/') && help.includes('~/.pact/builder.json'));
  assert.ok(help.includes('Optional skill packs') && help.includes('builder/default-config/'));
  assert.ok(help.includes('adversarial-lens') && help.includes('data-lens') && help.includes('existence only'));
  assert.ok(help.includes('~/.pact/scriptorium.html') && help.includes('~/.pact/backups/'));
  // PACT-162: the command list in help holds every command.
  for (const c of SHIPPED) assert.ok(help.includes(`/pact:${c}`), `help lists ${c}`);
  for (const ro of ['decipher', 'trace', 'chronicle']) {
    const text = shipped(ro);
    assert.match(text, /read-only|change no files|touch no files|no files are changed|do not modify/i, `${ro}: read-only constraint`);
  }
  // #PACT-162 C10: typing /setup or /audit finds the command by this word, which must stand alone; YAML would misread a colon and a space.
  assert.match(shipped('inscribe'), /^description: (?!.*: ).*\bsetup\b/m);
  assert.match(shipped('winnow'), /^description: (?!.*: ).*\baudit\b/m);
  const banish = shipped('banish');
  assert.match(banish, /uncommitted diff|explicitly named/i);
  assert.match(banish, /auth|crypto|input validation|boundary/i);
  assert.match(banish, /revert|restore|fail/i);
  const scriptorium = shipped('scriptorium');
  const step2Start = scriptorium.indexOf('2. **List my material**');
  const step2End = scriptorium.indexOf('3. **Carry my edited parts.**');
  assert.ok(step2Start >= 0 && step2End > step2Start, 'scriptorium has step 2');
  const step2 = scriptorium.slice(step2Start, step2End);
  for (const c of SHIPPED) {
    assert.ok(step2.includes(c), `scriptorium step 2 excludes ${c}`);
  }
  assert.ok(step2.includes('pact-') && step2.includes('pact/') && step2.includes('pact:'));
  assert.ok(scriptorium.includes('/pact:help') && scriptorium.includes('pact-help'));
  assert.ok(scriptorium.includes('config.json') && scriptorium.includes('workflows') && scriptorium.includes('--texts'));
});

