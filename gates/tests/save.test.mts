// The script that saves a setup the Scriptorium page sent (PACT-154): what it writes, what it refuses, and the agent files it
// leaves. The merge over the folder's files is also held through the page in builder-page, builder-harnesses and agents-panel.
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { EXAMPLE_BUILDER_REL, PAGE_REL, machineData, saverPath } from '../../builder/build.mts';
import { NEXT_FOR, save } from '../../builder/save.mts';
import { childEnv } from './gate-run.mts';
import { listTree } from './install-harness.mts';
import { SHELLS, runAbout, saveSetup } from './page-save.mts';
import { REPO } from './text.mts';
import { tempDir, writeTree } from './tree.mts';

const pageOf = (html: string) => vm.runInContext(`${[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1]}\n;({ startState, setupText, addAgent, setHarnessIn });`, vm.createContext({ TextEncoder, crypto: webcrypto }));
const PAGE = pageOf(readFileSync(join(REPO, PAGE_REL), 'utf8'));

/** The setup the page sends after `change`, as text. */
const setupOf = (change: (s: any) => void = () => {}): Promise<string> => {
  const s = PAGE.startState();
  change(s);
  return PAGE.setupText(s, 'page-1');
};
/** `text` with `change` made to the setup in it, and its hash made again unless `hash` is false. */
function altered(text: string, change: (setup: any) => void, hash = true): string {
  const { sha256, ...setup } = JSON.parse(text);
  change(setup);
  return JSON.stringify(hash ? { ...setup, sha256: createHash('sha256').update(JSON.stringify(setup)).digest('hex') } : { ...setup, sha256 });
}
/** A made-up home holding `files`. */
function homeOf(t, files: Record<string, string> = {}): string {
  const home = tempDir(t, 'pact-save-');
  writeTree(home, { '.pact/keep': '', ...files });
  return home;
}
const move = s => { s.parts.moves[0].text = 'I sense the work my own way.'; };
const at = (home, rel) => readFileSync(join(home, ...rel.split('/')), 'utf8');

// P5: the chat may write a character as its escape; the setup it stands for is the same.
test('a setup with one character changed is refused, and one whose characters the chat escaped is saved whole', async t => {
  const text = await setupOf(s => { s.parts.moves[0].text = 'My way\u00e9, <b> and all.'; });
  const home = homeOf(t);
  const before = listTree(home);
  const bad = saveSetup(home, text.replace('My way', 'My was'));
  assert.deepEqual([bad.code, bad.out.split('\n').slice(1)], [1, [NEXT_FOR.copy, 'RESULT: refused']]);
  assert.deepEqual(listTree(home).filter(f => f !== 'setup.json'), before);
  const escaped = text.replace(/\u00e9/g, '\\u00e9').replaceAll('<b', '\\u003cb');
  assert.notEqual(escaped, text);
  const good = saveSetup(home, escaped);
  assert.equal(good.code, 0, good.out);
  assert.match(at(home, '.pact/blocks/moves.md'), /My way\u00e9, <b> and all\./);
  assert.doesNotMatch(good.out, /no hash/);
  const bare = altered(text, () => {}, false).replace(/,"sha256":"[0-9a-f]+"/, '');
  assert.match(saveSetup(home, bare).out, /^NOTE: the setup carries no hash/m);
});

// PACT-511: the line a save takes out comes from the person's own folder, which may hold any character.
test('a save prints an invisible character of the text it replaces as its escape', async t => {
  const home = homeOf(t, { '.pact/blocks/moves.md': 'old\u200b\n' });
  const { code, out } = saveSetup(home, await setupOf(move));
  assert.equal(code, 0, out);
  assert.match(out, /^-old\\u\{200b\}$/m);
});

// P6
test('a setup that names a file outside its three places is refused whole', async t => {
  const text = await setupOf(move);
  const home = homeOf(t);
  const before = listTree(home);
  for (const path of ['../x.md', 'blocks/../../x.md', 'blocks/..\\x.md', 'blocks\\x.md', 'blocks/a/b.md', '/x.md', 'C:/x.md', 'blocks/A.md', 'blocks/x.md\n', 'builder.json', 'install.json', 'agents/../x.md', './config.json', `blocks/${'a'.repeat(65)}.md`]) {
    const { code, out } = saveSetup(home, altered(text, s => s.files.push({ path, text: 'x' })));
    assert.equal(code, 1, path);
    assert.match(out, /^REFUSED: .*\[path\]$/m, path);
  }
  assert.deepEqual(listTree(home).filter(f => f !== 'setup.json'), before);
});

// P7
test('a plain save writes no agent file and names each; --agent writes that one alone and keeps the one it replaces', async t => {
  const text = await setupOf(s => {
    assert.equal(PAGE.addAgent(s, 'my-reviewer'), null);
    assert.equal(PAGE.addAgent(s, 'other'), null);
  });
  const home = homeOf(t, { '.claude/agents/my-reviewer.md': 'old\n' });
  const plain = saveSetup(home, text);
  assert.equal(plain.code, 0, plain.out);
  assert.match(plain.out, /^AGENT my-reviewer: not written, .* replace the file there, .*--agent my-reviewer --home /m);
  assert.match(plain.out, /^AGENT other: not written, .* be a new file, /m);
  assert.deepEqual(listTree(join(home, '.claude')), ['agents', join('agents', 'my-reviewer.md')]);
  assert.equal(at(home, '.claude/agents/my-reviewer.md'), 'old\n');
  const config = at(home, '.pact/config.json');
  const one = saveSetup(home, text, '--agent', 'my-reviewer');
  assert.equal(one.code, 0, one.out);
  assert.equal(at(home, '.claude/agents/my-reviewer.md'), JSON.parse(text).files.find(f => f.path === 'agents/my-reviewer.md').text);
  assert.equal(at(home, '.claude/agents/my-reviewer.md.bak'), 'old\n');
  assert.match(one.out, /^-old$/m);
  for (const { out } of [plain, one]) assert.match(out, /^NEXT: .*delete the setup file, then run the install's dry run, .*gates\/install\.mjs --home "/m);
  assert.equal(listTree(join(home, '.claude')).length, 3);
  assert.equal(at(home, '.pact/config.json'), config);
  assert.match(plain.out, /^NEXT: settle each AGENT line/m);
  assert.match(saveSetup(home, text).out, /^AGENT my-reviewer: .* holds this text already$/m);
  saveSetup(home, text, '--agent', 'other');
  assert.match(saveSetup(home, text).out, /^NEXT: delete the setup file, then run/m, 'nothing is left to settle');
});

// P3: the folder names no app, one was switched on the page, and the page started from other apps than every known one.
test('a save over a folder with no install list writes the apps the page started from, with the one switched', async t => {
  const sent = await setupOf(s => PAGE.setHarnessIn(s, 'codex', false));
  assert.deepEqual(JSON.parse(sent).changes.startingInstall, ['claude', 'codex', 'antigravity'], 'what the page started from');
  const text = altered(sent, s => { s.changes.startingInstall = ['claude', 'codex']; });
  const home = homeOf(t, { '.pact/config.json': '{"schema":1}' });
  assert.equal(saveSetup(home, text).code, 0);
  assert.deepEqual(JSON.parse(at(home, '.pact/config.json')).harnesses, { install: ['claude'] });
});

// One bad case for each word the script refuses with that no other test drives.
const file = name => `---\nname: ${name}\ndescription: Reads.\n---\n\nBody.\n`;
for (const [rule, why, change, files, args] of [
  ['setup', 'no config.json', s => { s.files.shift(); }],
  ['setup', 'a hash under a misspelled key', s => { s.shx256 = 'x'; }],
  ['setup', 'a path given twice', s => { s.files.push(s.files[0]); }],
  ['setup', 'a file whose text is no text', s => { s.files.push({ path: 'blocks/x.md', text: 1 }); }],
  ['setup', 'a part in no shape the page makes', s => { s.builder.parts.tiers = 'x'; }],
  ['agent-file', 'a hidden character in an agent file', s => { s.files.push({ path: 'agents/mine.md', text: `${file('mine')}\u202e` }); }],
  ['agent-file', 'an agent file of another name', s => { s.files.push({ path: 'agents/mine.md', text: file('scout') }); }],
  // PACT-511: each part of a setup, in the text as it is saved.
  ['hidden', 'a direction override written as its escape in config.json', s => { s.files[0].text = '{"schema":1,"sensitive":{"items":["auth\\u202e"]}}'; }],
  ['hidden', 'an invisible character in a block', s => { s.files.push({ path: 'blocks/x.md', text: 'a\u200bb' }); }],
  ['hidden', 'a tag character in a part of the builder file', s => { s.builder.models.push('Op\u{e0041}us'); }],
  ['agent-none', 'an agent the setup does not hold', () => {}, {}, ['--agent', 'nobody']],
  ['config', 'a config.json that is not JSON', () => {}, { '.pact/config.json': '{' }],
  ['builder', 'a builder.json that is not JSON', () => {}, { '.pact/builder.json': '{' }],
  ['read', 'a folder where config.json goes', () => {}, { '.pact/config.json/x': '' }],
] as [string, string, (s: any) => void, Record<string, string>?, string[]?][]) {
  test(`refused as ${rule}, with nothing written: ${why}`, async t => {
    const home = homeOf(t, files);
    const before = listTree(home);
    const { code, out } = saveSetup(home, altered(await setupOf(move), change), ...(args ?? []));
    assert.equal(code, 1, out);
    assert.match(out, new RegExp(`^REFUSED: .*\\[${rule}\\]$`, 'm'));
    assert.deepEqual(listTree(home).filter(f => f !== 'setup.json'), before);
  });
}

test('text that is no setup, a file that is not there and a home that is not one are refused', t => {
  const home = homeOf(t);
  for (const text of ['', 'null', '[]', '{"scriptorium":1}', 'Here is the setup: {}']) assert.match(saveSetup(home, text).out, /\[setup\]/, text);
  assert.match(save([join(home, 'none.json')], { home }).lines[0], /\[file\]$/);
  assert.match(save([join(home, 'setup.json'), '--home', 'relative']).lines[0], /\[usage\]$/);
});

// P9, for a clone; the installed kit's is in builder-kit-install.test.mts.
test('a page built with --home sends a command that saves into that home, run from a shell with another', async t => {
  assert.match(saverPath(REPO, dirname(REPO)) ?? '', /^\$HOME\/.*\/builder\/save\.mts$/);
  for (const bad of ['a"b', 'a$b', 'a`b', 'a\u201db']) assert.equal(saverPath(join(REPO, bad), null), null, bad);
  assert.equal(machineData(homeOf(t), REPO, join(REPO, 'a$b')).data.saverHome, '<the home folder the launcher was given>');
  const home = homeOf(t, { '.claude/keep': '' });
  const other = homeOf(t);
  const built = spawnSync(process.execPath, [join(REPO, 'builder', 'build.mts'), '--builder', join(REPO, EXAMPLE_BUILDER_REL), '--home', home], { encoding: 'utf8', cwd: other, timeout: 120_000, env: { ...childEnv(), HOME: other, USERPROFILE: other } });
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const page = pageOf(at(home, '.pact/scriptorium.html'));
  const s = page.startState();
  for (const shell of SHELLS) {
    s.parts.moves[0].text = `My way in ${shell[1][0]}.`;
    const text = await page.setupText(s, 'page-1');
    assert.deepEqual(JSON.parse(text).changes.startingInstall, ['claude'], 'only the app this home has');
    writeTree(other, { 'a setup.json': text });
    const r = runAbout(shell, text, join(other, 'a setup.json'), other);
    assert.equal(r.status, 0, `${shell[0]}: ${r.stdout}${r.stderr}`);
    assert.match(at(home, '.pact/blocks/moves.md'), new RegExp(`My way in ${shell[1][0]}`));
  }
  // Only the pact's own folders: PowerShell makes an AppData folder in a new home.
  assert.deepEqual(listTree(other).filter(f => /^\.(pact|claude)/.test(f)).sort(), ['.pact', join('.pact', 'keep')]);
});

test('the launcher gives its --home to the page it builds and to the command it prints', t => {
  const root = tempDir(t, 'pact-launch-');
  const home = homeOf(t);
  writeTree(root, {
    'gates/launch-builder.mjs': readFileSync(join(REPO, 'gates', 'launch-builder.mjs'), 'utf8'),
    'gates/install-core.mts': 'export const nextForBuilder = () => "";\n',
    'gates/install-io.mts': 'export const installPackages = () => ({});\n',
    'builder/build.mts': 'process.stdout.write(`${JSON.stringify(process.argv.slice(4))}\\n`);\n',
  });
  const run = (...args: string[]) => spawnSync(process.execPath, [join(root, 'gates', 'launch-builder.mjs'), ...args], { encoding: 'utf8', timeout: 60_000, env: { ...childEnv(), HOME: home, USERPROFILE: home } }).stdout.trim().split(/\r?\n/);
  const given = run('--home', home);
  assert.deepEqual(JSON.parse(given[0]), ['--home', home]);
  assert.equal(given.at(-1)!.trim(), `node "${join(realpathSync(root), 'builder', 'save.mts')}" <setup file> --home "${home}"`);
  const plain = run();
  assert.deepEqual(JSON.parse(plain[0]), []);
  assert.match(plain.at(-1)!, /<setup file>$/);
});
