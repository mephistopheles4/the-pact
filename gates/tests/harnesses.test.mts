// The harness descriptions: which harnesses a person's machine
// has, which the install takes, and the checks on a person's own entries
// (PACT-105 C2, C4). Pure decisions, in-process; nothing here installs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as h from '../harnesses.mts';
import { Refusal } from '../install-core.mts';
import { REPO } from './text.mts';

const KNOWN_TEXT = readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8');
const HOME = '/home/user';
const resolve = (own = [], opts = {}) => h.resolveHarnesses({ known: h.parseKnown(KNOWN_TEXT), own, home: HOME, platform: 'linux', inWorkTree: () => false, ...opts });
const byId = (list, id) => list.find(x => x.id === id);
/** The rule id `fn` refuses with. */
function rule(fn) {
  try {
    fn();
  } catch (e) {
    if (e instanceof Refusal) return e.rule;
    throw e;
  }
  return null;
}
const OWN = Object.freeze({ id: 'mine', name: 'Mine', detect: '~/.mine', rules: { path: '~/.mine/RULES.md' }, agents: { dir: '~/.mine/agents', format: 'claude-md' } });

// PACT-376, ADR 0226: known harness descriptions set each role's model, and PACT-384, ADR 0227: Antigravity's display names.
test('known.json describes claude, codex and antigravity exactly as tabled here', () => {
  const list = resolve();
  assert.deepEqual(list.map(x => x.id), ['claude', 'codex', 'antigravity']);
  const claude = byId(list, 'claude');
  assert.equal(claude.detect, '.claude');
  assert.deepEqual(claude.rules, { path: '.claude/CLAUDE.md', cap: null, sharedCap: null });
  assert.deepEqual(claude.agents, { dir: '.claude/agents', format: 'claude-md' });
  assert.deepEqual(claude.commands, { dir: '.claude/commands' });
  assert.equal(claude.skills, null);
  assert.deepEqual(claude.hooks, { file: '.claude/settings.json', format: 'claude' });
  assert.deepEqual(claude.models, { planning: 'opus', executor: 'opus', light: 'haiku' });
  // #PACT-122 #PACT-119 C9
  assert.deepEqual(claude.capabilities, ['subagents', 'tool-limits', 'cleaner', 'archive', 'native-rules', 'settings-env']);
  assert.equal(claude.defaultInstall, true);
  const codex = byId(list, 'codex');
  assert.deepEqual([codex.detect, codex.rules, codex.agents, codex.skills, codex.hooks], ['.codex', { path: '.codex/AGENTS.md', cap: null, sharedCap: null }, { dir: '.codex/agents', format: 'codex-toml' }, { dir: '.agents/skills' }, { file: '.codex/hooks.json', format: 'codex' }]);
  assert.deepEqual(codex.models, { planning: 'gpt-6.3-astra', executor: 'gpt-6.3-astra', light: 'gpt-6.2-sol' });
  assert.deepEqual(codex.capabilities, ['subagents', 'cleaner', 'hook-trust', 'explicit-skills']);
  assert.equal(codex.commands, null);
  const anti = byId(list, 'antigravity');
  assert.deepEqual([anti.detect, anti.rules, anti.agents, anti.skills, anti.hooks], ['.gemini/config', { path: '.gemini/AGENTS.md', cap: 24000, sharedCap: null }, { dir: '.gemini/config/agents', format: 'antigravity-md' }, { dir: '.gemini/config/skills' }, { file: '.gemini/config/hooks.json', format: 'antigravity' }]);
  assert.deepEqual(anti.models, { planning: 'gemini-4-neon-<effort>', executor: 'gemini-helium-<effort>', light: 'gemini-helium-<effort>' });
  assert.deepEqual(list.map(x => x.agentModels), [null, null, null]);
  const names = (id, name, efforts) => efforts.map(e => [`${id}-${e.toLowerCase()}`, `${name} (${e})`]);
  const four = ['Low', 'Medium', 'High', 'XHigh'];
  assert.deepEqual(anti.agentModelNames, Object.fromEntries([...names('gemini-4-neon', 'Gemini Neon', four), ...names('gemini-helium', 'Gemini Helium', four), ...names('gemini-4-hydrogen', 'Gemini Hydrogen', four), ...names('gemini-4-carbon', 'Gemini Carbon', four.slice(0, 3))]));
  assert.deepEqual([claude.agentModelNames, codex.agentModelNames], [null, null]);
  assert.deepEqual(anti.capabilities, ['subagents', 'tool-limits', 'cleaner', 'hook-ask', 'explicit-skills', 'skill-copies-posix']);
});

test('an own harness is described from the pact\'s formats, its paths turned home-relative', () => {
  const mine = byId(resolve([{ ...OWN, rules: { path: '/home/user/.mine/RULES.md', cap: 100, sharedCap: 200 } }]), 'mine');
  assert.equal(mine.own, true);
  assert.deepEqual(mine.rules, { path: '.mine/RULES.md', cap: 100, sharedCap: 200 });
  assert.deepEqual(mine.agents, { dir: '.mine/agents', format: 'claude-md' });
  assert.equal(mine.hooks, null);
});

// C2, C4, PACT-384 C8.
test('an own entry’s agentModels and agentModelNames go over the known ones name by name; a bad entry refuses', () => {
  const anti = entry => byId(resolve([{ id: 'antigravity', ...entry }]), 'antigravity');
  const withModels = h.parseKnown(KNOWN_TEXT).map(e => ({ ...e, agentModels: { '*': 'a', scout: 'b' } }));
  assert.deepEqual(byId(resolve([{ id: 'antigravity', agentModels: { scout: 's', 'data-lens': 'd' } }], { known: withModels }), 'antigravity').agentModels, { '*': 'a', scout: 's', 'data-lens': 'd' });
  const known = anti({}).agentModelNames;
  assert.deepEqual(anti({ agentModelNames: { 'my-model': 'My Model', 'gemini-helium-low': 'Helium' } }).agentModelNames, { ...known, 'my-model': 'My Model', 'gemini-helium-low': 'Helium' });
  for (const bad of [{ scout: 'two words' }, { 'no such name!': 'a' }, ['a']]) assert.throws(() => anti({ agentModels: bad }), (e: any) => e.rule === 'harness-shape');
});

// PACT-111 C1.
test('known.json gives Antigravity the four efforts it takes', () => {
  assert.deepEqual(resolve().map(x => [x.id, x.efforts]), [
    ['claude', null],
    ['codex', null],
    ['antigravity', ['low', 'medium', 'high', 'xhigh']],
  ]);
});

// PACT-111 C1.
test('an own entry’s efforts replace the known list', () => {
  assert.deepEqual(byId(resolve([{ id: 'antigravity', efforts: ['low', 'max'] }]), 'antigravity').efforts, ['low', 'max']);
});

// PACT-111 C1.
test('bad case: an efforts or <effort> model outside its shape refuses', () => {
  const bad = [
    { agentModels: { scout: 'neon-<effort>' } },
    { efforts: [] },
    { efforts: ['low', 'low'] },
    { efforts: ['high', 'low'] },
    { efforts: ['ultra'] },
    { efforts: 'low' },
    { models: { planning: 'a-<effort>-<effort>', executor: 'e' } },
  ];
  for (const fields of bad) assert.equal(rule(() => resolve([{ ...OWN, ...fields }])), 'harness-shape', JSON.stringify(fields));
});

// PACT-384 C8.
{
  const base = () => ({ 'my-model': 'x'.repeat(128) });
  const run = agentModelNames => rule(() => resolve([{ ...OWN, agentModelNames }]));
  const rows = [
    { id: 'names-a-list', plant: () => ['a'], fails: ['harness-shape'], why: 'the field maps a model to a name' },
    { id: 'model-two-words', plant: n => ({ ...n, 'two words': 'A' }), fails: ['harness-shape'], why: 'no model id holds a space' },
    { id: 'model-effort-slot', plant: n => ({ ...n, 'a-<effort>': 'A' }), fails: ['harness-shape'], why: 'the key is a finished id, its effort filled in' },
    { id: 'name-not-text', plant: n => ({ ...n, a: 1 }), fails: ['harness-shape'], why: 'a number is no name' },
    { id: 'name-blank', plant: n => ({ ...n, a: ' ' }), fails: ['harness-shape'], why: 'the rules would name nothing' },
    { id: 'name-new-line', plant: n => ({ ...n, a: 'A\nB' }), fails: ['harness-shape'], why: 'a second line would be a rule of its own' },
    { id: 'name-line-separator', plant: n => ({ ...n, a: 'A\u2028B' }), fails: ['harness-shape'], why: 'hidden characters are refused, not only a new line' },
    { id: 'name-backtick', plant: n => ({ ...n, a: 'A `B`' }), fails: ['harness-shape'], why: 'the rules put the name between backticks' },
    { id: 'name-too-long', plant: n => ({ ...n, a: 'x'.repeat(129) }), fails: ['harness-shape'], why: 'the cap is 128 characters' },
  ];
  test('agentModelNames: base passes', () => assert.equal(run(base()), null));
  for (const r of rows) test(`agentModelNames: ${r.id}`, () => assert.deepEqual([run(r.plant(base()))], r.fails));
  test('agentModelNames: base passes after the rows', () => assert.equal(run(base()), null));
}

test('an own entry with a known id overrides it field by field and names each field', () => {
  const claude = byId(resolve([{ id: 'claude', rules: { path: '~/dot/CLAUDE.md' } }]), 'claude');
  assert.deepEqual(claude.overrides, ['rules']);
  assert.equal(claude.rules.path, 'dot/CLAUDE.md');
  assert.deepEqual(claude.agents, { dir: '.claude/agents', format: 'claude-md' });
});

test('bad case: each wrong own entry refuses under its rule', () => {
  const cases: [string, any[]][] = [
    ['harness-id', [{ ...OWN, id: 'Mine' }]],
    ['harness-id', [{ ...OWN, id: `a${'b'.repeat(32)}` }]],
    ['harness-id', [{ ...OWN, id: 'pact' }]],
    // rendered/skills/ is the shared skills render.
    ['harness-id', [{ ...OWN, id: 'skills' }]],
    ['harness-id', [OWN, OWN]],
    ['harness-format', [{ ...OWN, agents: { dir: '~/.mine/agents', format: 'yaml' } }]],
    ['harness-format', [{ ...OWN, hooks: { file: '~/.mine/hooks.json', format: 'other' } }]],
    ['harness-format', [{ ...OWN, capabilities: ['flies'] }]],
    ['harness-field', [{ ...OWN, shell: 'sh' }]],
    ['harness-field', [{ ...OWN, rules: { path: '~/.mine/RULES.md', mode: 1 } }]],
    ['harness-shape', ['mine']],
    ['harness-shape', [{ id: 'mine', name: 'Mine', detect: '~/.mine' }]],
    ['harness-shape', [{ ...OWN, rules: '~/.mine/RULES.md' }]],
    ['harness-shape', [{ ...OWN, name: 'two\nlines' }]],
    ['harness-shape', [{ ...OWN, rules: { path: '~/.mine/RULES.md', cap: -1 } }]],
    ['harness-shape', [{ ...OWN, models: { planning: 'two words', executor: 'x' } }]],
    ['harness-path', [{ ...OWN, rules: { path: '.mine/RULES.md' } }]],
    ['harness-path', [{ ...OWN, rules: { path: '/etc/RULES.md' } }]],
    // A neighbour whose name only starts with the home folder's, built so no tracked line holds a home path.
    ['harness-path', [{ ...OWN, rules: { path: `${HOME}name/RULES.md` } }]],
    ['harness-path', [{ ...OWN, rules: { path: '~/.mine/../../other/RULES.md' } }]],
    ['harness-path', [{ ...OWN, rules: { path: '~' } }]],
    ['harness-path', [{ ...OWN, detect: '/home/user' }]],
    ['harness-path', [{ ...OWN, rules: { path: '~/.pact/RULES.md' } }]],
    ['harness-path', [{ ...OWN, agents: { dir: '~/.PACT', format: 'claude-md' } }]],
    ['harness-path', [{ ...OWN, rules: { path: '~/.mine/RU LES.md' } }]],
    ['harness-path', [{ ...OWN, rules: { path: '~/.mine./RULES.md' } }]],
    ['harness-path', [{ ...OWN, rules: { path: '~/.mine/profile' } }]],
    ['harness-path', [{ ...OWN, hooks: { file: '~/.mine/hooks.yml', format: 'claude' } }]],
    ['harness-path', [{ ...OWN, agents: { dir: '~/.ssh', format: 'claude-md' } }]],
    ['harness-path', [{ id: 'claude', hooks: { file: '~/.gemini/oauth_creds.json', format: 'claude' } }]],
    ['harness-path', [{ ...OWN, hooks: { file: '~/.claude.json', format: 'claude' } }]],
    ['harness-path', [{ ...OWN, hooks: { file: '~/.claude/.Credentials.json', format: 'claude' } }]],
  ];
  for (const [want, own] of cases) assert.equal(rule(() => resolve(own)), want, JSON.stringify(own));
});

test('bad case: a known.json that is not a list of descriptions refuses', () => {
  for (const bad of ['nope', '{}', '[1]', '[{"id": "Bad"}]']) assert.equal(rule(() => h.parseKnown(bad)), 'harness-known', bad);
});

test('PACT-387: a wrong field in the pact\'s own known.json refuses as harness-known, and the same field in an own entry under its own rule', () => {
  const bad = { agentModelNames: { 'a b': 'x' } };
  const known = h.parseKnown(KNOWN_TEXT).map(e => (e.id === 'antigravity' ? { ...e, ...bad } : e));
  assert.equal(rule(() => resolve([], { known })), 'harness-known');
  assert.equal(rule(() => resolve([{ id: 'antigravity', ...bad }])), 'harness-shape');
});

test('bad case: an own path inside a git work tree refuses, and so does an overridden known path', () => {
  const inWorkTree = p => p.startsWith('/home/user/repo');
  assert.equal(rule(() => resolve([{ ...OWN, rules: { path: '~/repo/RULES.md' } }], { inWorkTree })), 'harness-path');
  assert.equal(rule(() => resolve([{ id: 'claude', agents: { dir: '~/repo/agents', format: 'claude-md' } }], { inWorkTree })), 'harness-path');
  // The pact's own descriptions are not held to it: a person's ~/.claude may be a dotfiles repo.
  assert.equal(rule(() => resolve([], { inWorkTree: () => true })), null);
});

test('on Windows an own path is matched to the home folder without regard to case or slash', () => {
  const list = resolve([{ ...OWN, detect: 'c:\\users\\USER\\.mine', rules: { path: 'C:/Users/user/.mine/RULES.md' }, agents: undefined }], { home: 'C:\\Users\\user', platform: 'win32' });
  assert.equal(byId(list, 'mine').detect, '.mine');
});

test('the configuration\'s harnesses key gives the install list and the own entries; none is no list', () => {
  assert.deepEqual(h.configHarnesses(null), { install: null, own: [] });
  assert.deepEqual(h.configHarnesses('{"schema": 1}'), { install: null, own: [] });
  assert.deepEqual(h.configHarnesses(JSON.stringify({ harnesses: { own: [OWN] } })), { install: null, own: [{ ...OWN }] });
  assert.deepEqual(h.configHarnesses('{"harnesses": {"install": []}}'), { install: [], own: [] });
});

test('bad case: a harnesses key of the wrong shape refuses', () => {
  for (const bad of ['nope', '{"harnesses": []}', '{"harnesses": {"extra": 1}}', '{"harnesses": {"install": "claude"}}', '{"harnesses": {"install": ["claude", "claude"]}}', '{"harnesses": {"install": ["NO"]}}', '{"harnesses": {"own": {}}}']) {
    assert.equal(rule(() => h.configHarnesses(bad)), 'harness-shape', bad);
  }
});

// ------------------------------------------------------------ which harnesses the install takes

const choose = ({ own = [], install = null, detected = [], recorded = [] } = {}) => h.chooseHarnesses({ harnesses: resolve(own), install, detected: new Set(detected), recorded });
const state = r => Object.fromEntries(r.rows.map(x => [x.id, x.in]));

test('with no install list, every detected known harness is in, and a harness that is not detected is not listed', () => {
  const r = choose({ detected: ['claude', 'codex'] });
  assert.deepEqual(state(r), { claude: true, codex: true });
  assert.deepEqual(r.warnings, []);
});

test('a detected harness with defaultInstall false is listed and out, until the list names it', () => {
  const own = [{ id: 'antigravity', defaultInstall: false }];
  assert.deepEqual(state(choose({ own, detected: ['antigravity'] })), { antigravity: false });
  assert.deepEqual(state(choose({ own, detected: ['antigravity'], install: ['antigravity'] })), { antigravity: true });
});

test('with a list, only the listed ids are in; an own harness is always listed and in only when named', () => {
  assert.deepEqual(state(choose({ own: [OWN], detected: ['claude', 'codex'] })), { claude: true, codex: true, mine: false });
  assert.deepEqual(state(choose({ own: [OWN], detected: ['claude', 'codex'], install: ['mine'] })), { claude: false, codex: false, mine: true });
});

test('a listed harness that is not detected is in, with a warning', () => {
  const r = choose({ detected: [], install: ['claude'] });
  assert.deepEqual(state(r), { claude: true });
  assert.match(r.warnings.join('\n'), /claude.*not found/);
});

test('a recorded harness whose detect folder is gone stays in with a warning, and a list that leaves it out takes it out', () => {
  const stays = choose({ recorded: ['codex'], detected: ['claude'] });
  assert.deepEqual(state(stays), { claude: true, codex: true });
  assert.match(stays.warnings.join('\n'), /codex.*gone/);
  const out = choose({ recorded: ['codex'], detected: ['claude'], install: ['claude'] });
  assert.deepEqual(state(out), { claude: true, codex: false });
});

test('an empty install list takes every harness out', () => {
  assert.deepEqual(state(choose({ detected: ['claude'], recorded: ['claude'], install: [] })), { claude: false });
});

test('bad case: a listed id nothing describes refuses; a recorded one nothing describes refuses unless a list leaves it out', () => {
  assert.equal(rule(() => choose({ install: ['nope'] })), 'harness-unknown');
  assert.equal(rule(() => choose({ recorded: ['gone'], detected: ['claude'] })), 'harness-gone');
  const out = choose({ recorded: ['gone'], detected: ['claude'], install: ['claude'] });
  assert.deepEqual(state(out), { claude: true, gone: false });
});
