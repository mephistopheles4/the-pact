// The script that saves a setup the Scriptorium page sent (PACT-154): what it writes, what it refuses, and the agent files it
// leaves. The merge over the folder's files is also held through the page in builder-page, builder-harnesses and agents-panel.
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { PAGE_REL, saverPath } from '../../builder/build.mts';
import { NEXT_FOR, save } from '../../builder/save.mts';
import { childEnv } from './gate-run.mts';
import { listTree } from './install-harness.mts';
import { SHELLS, saveSetup } from './page-save.mts';
import { REPO } from './text.mts';
import { tempDir, writeTree } from './tree.mts';

const script = [...readFileSync(join(REPO, PAGE_REL), 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1];
const PAGE = vm.runInContext(`${script}\n;({ startState, setupText, addAgent, setHarnessIn });`, vm.createContext({ TextEncoder, crypto: webcrypto }));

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
  const text = await setupOf(s => { s.parts.moves[0].text = 'My way\u200b, <b> and all.'; });
  const home = homeOf(t);
  const before = listTree(home);
  const bad = saveSetup(home, text.replace('My way', 'My was'));
  assert.deepEqual([bad.code, bad.out.split('\n').slice(1)], [1, [NEXT_FOR.copy, 'RESULT: refused']]);
  assert.deepEqual(listTree(home).filter(f => f !== 'setup.json'), before);
  const escaped = text.replace(/\u200b/g, '\\u200b').replaceAll('<b', '\\u003cb');
  assert.notEqual(escaped, text);
  const good = saveSetup(home, escaped);
  assert.equal(good.code, 0, good.out);
  assert.match(at(home, '.pact/blocks/moves.md'), /My way\u200b, <b> and all\./);
  assert.match(good.out, /^\+.*My way\\u\{200b\}, /m, 'an invisible character is printed as its escape');
  assert.doesNotMatch(good.out, /no hash/);
  const bare = altered(text, () => {}, false).replace(/,"sha256":"[0-9a-f]+"/, '');
  assert.match(saveSetup(home, bare).out, /^NOTE: the setup carries no hash/m);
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
  assert.equal(listTree(join(home, '.claude')).length, 3);
  assert.equal(at(home, '.pact/config.json'), config);
  assert.match(saveSetup(home, text).out, /^AGENT my-reviewer: .* holds this text already$/m);
});

// P3: the folder names no app, one was switched on the page, and the page started from other apps than every known one.
test('a save over a folder with no install list writes the apps the page started from, with the one switched', async t => {
  const text = altered(await setupOf(s => PAGE.setHarnessIn(s, 'codex', false)), s => { s.changes.startingInstall = ['claude', 'codex']; });
  const home = homeOf(t, { '.pact/config.json': '{"schema":1}' });
  assert.equal(saveSetup(home, text).code, 0);
  assert.deepEqual(JSON.parse(at(home, '.pact/config.json')).harnesses, { install: ['claude'] });
});

// One bad case for each word the script refuses with that no other test drives.
const file = name => `---\nname: ${name}\ndescription: Reads.\n---\n\nBody.\n`;
for (const [rule, why, change, files, args] of [
  ['setup', 'no config.json', s => { s.files.shift(); }],
  ['setup', 'a path given twice', s => { s.files.push(s.files[0]); }],
  ['setup', 'a file whose text is no text', s => { s.files.push({ path: 'blocks/x.md', text: 1 }); }],
  ['setup', 'a part in no shape the page makes', s => { s.builder.parts.tiers = 'x'; }],
  ['agent-file', 'a hidden character in an agent file', s => { s.files.push({ path: 'agents/mine.md', text: `${file('mine')}\u202e` }); }],
  ['agent-file', 'an agent file of another name', s => { s.files.push({ path: 'agents/mine.md', text: file('scout') }); }],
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

// P9, for a clone under the home folder; the installed kit's is in builder-kit-install.test.mts.
test('the command in a setup runs as written in each shell, and --home sends the save elsewhere', async t => {
  const above = dirname(REPO);
  const path = saverPath(REPO, above);
  assert.match(path ?? '', /^\$HOME\/.*\/builder\/save\.mts$/);
  const about = `node "${path}" <that file>`;
  for (const [shell, args] of SHELLS) {
    const home = homeOf(t);
    writeTree(home, { 'a setup.json': await setupOf(move) });
    const command = `${about.replace('<that file>', `"${join(home, 'a setup.json')}"`)} --home "${home}"`;
    const r = spawnSync(shell, [...args, command], { encoding: 'utf8', cwd: home, env: { ...childEnv(), HOME: above, USERPROFILE: above } });
    assert.equal(r.status, 0, `${shell}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /^RESULT: pass$/m);
    assert.match(at(home, '.pact/blocks/moves.md'), /my own way/);
  }
});
