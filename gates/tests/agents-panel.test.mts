// PACT-429, Scriptorium's Agents panel and Settings, on the page's own functions: a saved configuration
// loads with every value kept, an effort changed in one app stays there, and a tier's edits reach every playbook.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import vm from 'node:vm';
import { PAGE_REL } from '../../builder/build.mts';
import { agentOf, savedOver } from '../../builder/save-core.mts';
import { savedBuilder, savedConfig } from './page-save.mts';
import { REPO } from './text.mts';
import { tempDir, writeTree } from './tree.mts';

const PAGE = readFileSync(join(REPO, PAGE_REL), 'utf8');
const plain = (v: any) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** The page's own functions, run with no document. A state stays the page's own object; anything else is copied out. */
function logic(page = PAGE): any {
  const names = ['PACT', 'startState', 'buildFiles', 'pactKnown', 'builderHalf', 'changesOf', 'touchedAgents', 'touchedSettings', 'problems', 'receives', 'harnessList', 'addHarness', 'removeHarness', 'setEfforts', 'editTiers', 'addTier', 'removeTier', 'moveTier', 'useColumnModel', 'routeFollows', 'followTier', 'copyEfforts', 'withUndo', 'undoOffer', 'takeBack', 'modelMenu', 'clearAgentModel', 'savedAgentModels', 'effortFixed', 'takePreset', 'presetPicks', 'atStart', 'setHarnessIn', 'setHarnessModel'];
  const script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1];
  const got = vm.runInContext(`${script}\n;({ ${names.join(', ')} });`, vm.createContext({ TextEncoder }));
  return Object.fromEntries(Object.entries(got).map(([k, v]: [string, any]) => [k, typeof v !== 'function' ? plain(v) : k === 'startState' ? v : (...a: any[]) => plain(v(...a))]));
}
const L = logic();
const APPS = ['claude', 'codex', 'antigravity'];
const OWN = { id: 'mine', name: 'Mine', detect: '~/.mine', rules: { path: '~/.mine/R.md' }, agents: { dir: '~/.mine/agents', format: 'codex-toml' }, models: { planning: 'big', executor: 'mid' }, efforts: ['medium', 'high'] };

// ------------------------------------------------------------ a saved configuration loads with every value kept

/** Each app's effort in a cell, read here: { id: effort }, and its model under `model`. */
function read(cell: string): Record<string, string> {
  const m = /^(.+), (\w+)(?: \((.+)\))?$/.exec(cell)!;
  const own = Object.fromEntries((m[3] ?? '').split(', ').filter(Boolean).map(x => x.split(': ')));
  return { model: m[1], ...Object.fromEntries(APPS.map(a => [a, own[a] ?? m[2]])), ...own };
}

/** What a send of `state`, saved, leaves in a pact folder; `last` is the note of the same page's last save there. */
function save(lib: any, state: any, folder: Record<string, string>, last: any = {}): Record<string, string> {
  const over = savedOver(folder['config.json'] ?? null, last);
  const kept = savedConfig(lib, lib.buildFiles(state), over, lib.changesOf(state), lib.touchedAgents(state), lib.touchedSettings(state));
  assert.equal(kept.refuse, undefined);
  Object.assign(last, { config: kept.files[0].text, over });
  const builder = savedBuilder(lib, folder['builder.json'] ?? null, state);
  return { ...folder, ...Object.fromEntries(kept.files.filter((f: any) => agentOf(f.path) === null).map((f: any) => [f.path, f.text])), ...(builder.text ? { 'builder.json': builder.text } : {}) };
}

/** Build the page on a machine whose pact folder holds `folder`, and return its functions. */
function reopened(t: TestContext, folder: Record<string, string>): any {
  const home = join(tempDir(t, 'pact-panel-'), 'user-home');
  mkdirSync(home, { recursive: true });
  writeTree(home, { '.claude/keep': '', '.codex/keep': '', '.gemini/keep': '', ...Object.fromEntries(Object.entries(folder).map(([k, v]) => [`.pact/${k}`, v])) });
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.NODE_OPTIONS;
  delete env.CLAUDE_CONFIG_DIR;
  const r = spawnSync(process.execPath, [join(REPO, 'builder', 'build.mts'), '--builder', join(home, '.pact', 'builder.json')], { encoding: 'utf8', env, cwd: dirname(home) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return logic(readFileSync(join(home, '.pact', 'scriptorium.html'), 'utf8'));
}

const parsed = (folder: Record<string, string>) => Object.fromEntries(Object.entries(folder).map(([k, v]) => [k, k.endsWith('.json') ? JSON.parse(v) : v]));
const shown = (lib: any, state: any, ids = APPS) => Object.fromEntries(ids.map(id => [id, lib.receives(state, id)]));

/** Open `folder`'s page, save it untouched, and check that nothing in the folder and nothing any app receives has changed. */
function keepsAll(t: TestContext, folder: Record<string, string>, before: any = null, ids = APPS) {
  const lib = reopened(t, folder);
  const s = lib.startState();
  assert.deepEqual(lib.problems(s).filter((p: any) => p.level === 'error'), []);
  assert.deepEqual(parsed(save(lib, s, folder)), parsed(folder));
  const now = shown(lib, s, ids);
  for (const id of ids) assert.equal(now[id].refusal, null, id);
  if (before) assert.deepEqual(now, before);
  return { lib, s };
}

for (const preset of L.PACT.presets) {
  test(`claim 3: the preset ${preset.id} saves, loads and saves again with nothing changed, in all three apps`, t => {
    const s = L.startState();
    L.takePreset(s, preset, L.presetPicks(preset));
    const folder = save(L, s, {});
    // A preset that is the default saves no part, so its builder file is the one that names the default.
    folder['builder.json'] ??= JSON.stringify({ schema: 1, base: 'default' });
    keepsAll(t, folder, shown(L, s));
  });
}

const SETTINGS = { 'usage-pause': 90, 'usage-pause-session': 65, 'auto-compact-window': 0, 'agent-identity': true, 'password-manager': '1password' };

/** A folder holding every odd value a person can have saved. */
function oddFolder(): Record<string, string> {
  const s = L.startState();
  Object.assign(s.parts.tiers[0], { plan: 'none', build: 'fable, xhigh', light: 'light model, low (codex: medium)' });
  s.parts.tiers[1].build = 'executor model, medium (claude: low, codex: medium, mine: high)';
  Object.assign(s.parts.sensitive, { plan: 'planning model, max', build: 'claude-opus-5-5, high (antigravity: low)' });
  s.models.push('claude-opus-5-5');
  assert.equal(L.addHarness(s, OWN), null);
  const folder = save(L, s, {});
  const config = JSON.parse(folder['config.json']);
  config.settings = SETTINGS;
  config.agents = { scout: { model: 'my-model', effort: 'high' }, 'data-lens': { effort: 'low' } };
  config.tools = ['cleaner', 'signet'];
  config.harnesses.own = [
    { ...OWN, agentModels: { '*': 'every' } },
    { id: 'codex', models: { planning: 'plan-x', executor: 'exec-x' }, agentModels: { 'reader-lens': 'big-model' } },
    { id: 'antigravity', agentModels: { '*': 'flash' } },
  ];
  return { ...folder, 'config.json': `${JSON.stringify(config, null, 2)}\n` };
}

test('claim 3: a configuration with a tier with no plan, models of its own, agent models, its own sensitive route, brackets and every setting is kept whole', t => {
  const folder = oddFolder();
  const { lib, s } = keepsAll(t, folder, null, [...APPS, 'mine']);
  assert.deepEqual([s.usage, s.session, s.compact, s.identity, s.manager], [90, 65, 0, true, '1password']);
  assert.ok(lib.modelMenu(s, lib.harnessList(s).find((r: any) => r.id === 'antigravity')).some(([v]: any) => v === 'claude-opus-5-5'), 'the models list is offered in every app');
  assert.deepEqual(lib.savedAgentModels(s).map((x: any) => [x.id, x.agent, x.model]), [['mine', '*', 'every'], ['codex', 'reader-lens', 'big-model'], ['antigravity', '*', 'flash']]);
  // What an app reads holds its own saved models.
  const reads = (id: string) => lib.receives(s, id).files.map((f: any) => f.text).join('\n');
  assert.match(reads('codex'), /plan-x/);
  assert.match(reads('antigravity'), /\bflash\b/i);
});

test('claim 3: one saved agent model is cleared by itself, and the rest of the configuration stays', t => {
  const folder = oddFolder();
  const lib = reopened(t, folder);
  const s = lib.startState();
  lib.clearAgentModel(s, 'codex', 'reader-lens');
  lib.clearAgentModel(s, 'antigravity', '*');
  const want = JSON.parse(folder['config.json']);
  want.harnesses.own = [want.harnesses.own[0], { id: 'codex', models: want.harnesses.own[1].models }];
  assert.deepEqual(JSON.parse(save(lib, s, folder)['config.json']), want);
  assert.deepEqual(lib.savedAgentModels(s).map((x: any) => x.id), ['mine']);
});

test('claim 7: a save keeps each setting the person did not change, and writes a changed one even at its default', t => {
  const folder = oddFolder();
  const lib = reopened(t, folder);
  const s = lib.startState();
  s.usage = lib.PACT.setting.def;
  s.parts.tiers[1].name = 'Usual';
  const { settings } = JSON.parse(save(lib, s, folder)['config.json']);
  const { 'usage-pause': gone, ...rest } = SETTINGS;
  assert.deepEqual(settings, rest);
  assert.match(lib.receives(s, 'codex').files[0].text, /Use your pinned GitHub App/);
  // A page that never read the machine keeps the folder's settings too.
  const blind = L.startState();
  assert.deepEqual(JSON.parse(save(L, blind, folder)['config.json']).settings, SETTINGS);
  blind.compact = 600000;
  assert.deepEqual(JSON.parse(save(L, blind, folder)['config.json']).settings, { ...SETTINGS, 'auto-compact-window': 600000 });
});

test('claim 7: whatever is changed, saved, changed back and saved again on one page leaves the folder as it was', t => {
  // One folder with every key, and one with none, where a value put back must not become a choice of the person's own.
  const bare = { 'config.json': '{"schema":1,"base":"default"}', 'builder.json': '{"schema":1,"base":"default"}' };
  for (const folder of [oddFolder(), bare]) {
    const lib = reopened(t, folder);
    const s = lib.startState();
    Object.assign(s, { usage: 70, identity: !s.identity, commands: ['help'], tools: ['poster'] });
    Object.assign(s.agents.scout, { model: 'opus', effort: 'low' });
    for (const id of APPS) lib.setHarnessModel(s, id, 'planning', 'other');
    lib.setHarnessIn(s, 'claude', false);
    if (folder !== bare) {
      lib.clearAgentModel(s, 'codex', 'reader-lens');
      lib.removeHarness(s, 'mine');
    }
    assert.equal(lib.addHarness(s, { ...OWN, id: 'second', name: 'Second' }), null);
    const last = {};
    const first = save(lib, s, folder, last);
    assert.notDeepEqual(parsed(first), parsed(folder));
    s.usage = 60;
    const second = save(lib, s, first, last);
    assert.deepEqual(parsed(save(lib, lib.startState(), second, last)), parsed(folder));
    // A file changed by something else since is gone over as it stands.
    const edited = { ...second, 'config.json': second['config.json'].replace('"usage-pause": 60', '"usage-pause": 55') };
    assert.equal(JSON.parse(save(lib, lib.startState(), edited, last)['config.json']).settings['usage-pause'], 55);
  }
});

test('an app taken out of the install list and put back leaves no list, so an app installed later is still found', t => {
  const lib = reopened(t, { 'config.json': '{"schema":1,"base":"default"}', 'builder.json': '{"schema":1,"base":"default"}' });
  const s = lib.startState();
  lib.setHarnessIn(s, 'codex', false);
  assert.deepEqual(lib.changesOf(s).take, { codex: false });
  lib.setHarnessIn(s, 'codex', true);
  assert.deepEqual(lib.changesOf(s).take, {});
});

test('bad saved settings: a value the installer would not take starts the page at the default, and is not written over', t => {
  const folder = { ...oddFolder() };
  const config = JSON.parse(folder['config.json']);
  config.settings = { 'usage-pause': 700, 'password-manager': 'post-it', 'agent-identity': 'yes' };
  folder['config.json'] = JSON.stringify(config);
  const lib = reopened(t, folder);
  const s = lib.startState();
  assert.deepEqual([s.usage, s.manager, s.identity], [lib.PACT.setting.def, 'proton-pass', false]);
  assert.deepEqual(JSON.parse(save(lib, s, folder)['config.json']).settings, config.settings);
});

// ------------------------------------------------------------ claim 4: one app's effort

test('claim 4: an effort set in one app changes only that app\'s, for every tier and column, and names every app in the cell', () => {
  for (const app of [...APPS, 'mine']) for (const [i, key] of [0, 1, 2].flatMap(i => ['plan', 'build', 'light'].map(k => [i, k] as const))) {
    const s = L.startState();
    assert.equal(L.addHarness(s, OWN), null);
    const was = plain(s.parts);
    const old = read(was.tiers[i][key] ?? 'light model, low');
    L.editTiers(s, () => L.setEfforts(s, s.parts.tiers[i], key, { [app]: 'xhigh' }));
    const now = read(s.parts.tiers[i][key]);
    const everyone = [...APPS, 'mine'];
    const wanted = Object.fromEntries(everyone.map(a => [a, a === app ? 'xhigh' : old[a] ?? /, (\w+)/.exec(was.tiers[i][key] ?? 'light model, low')![1]]));
    assert.deepEqual(Object.fromEntries(everyone.map(a => [a, now[a]])), wanted, `${app} ${i} ${key}`);
    assert.equal(now.model, old.model);
    for (const a of everyone) assert.match(s.parts.tiers[i][key], new RegExp(`[( ]${a}: `));
    // Every other cell of the tiers is left as it was.
    s.parts.tiers[i][key] = was.tiers[i][key];
    if (was.tiers[i][key] === undefined) delete s.parts.tiers[i][key];
    assert.deepEqual(plain(s.parts.tiers), was.tiers);
  }
});

test('the effort before the brackets is the most common one; a tie keeps the saved one, else takes the first app\'s', () => {
  const set = (cell: string, efforts: Record<string, string>) => {
    const s = L.startState();
    s.parts.tiers[0].build = cell;
    L.setEfforts(s, s.parts.tiers[0], 'build', efforts);
    return s.parts.tiers[0].build;
  };
  assert.equal(set('executor model, low', { codex: 'high', claude: 'high' }), 'executor model, high (claude: high, codex: high, antigravity: low)');
  assert.equal(set('executor model, medium (claude: low, codex: medium, antigravity: medium)', { codex: 'high' }), 'executor model, medium (claude: low, codex: high, antigravity: medium)');
  assert.equal(set('executor model, medium', { claude: 'low', codex: 'high', antigravity: 'xhigh' }), 'executor model, low (claude: low, codex: high, antigravity: xhigh)');
});

test('an effort set and set back leaves the cell in the words it was loaded with, so nothing is saved', () => {
  const s = L.startState();
  const { tiers } = s.parts;
  for (const key of ['build', 'light']) {
    const was = read(tiers[1][key] ?? 'light model, low').codex;
    L.editTiers(s, () => L.setEfforts(s, tiers[1], key, { codex: 'xhigh' }));
    assert.equal(L.atStart(s), false);
    L.editTiers(s, () => L.setEfforts(s, tiers[1], key, { codex: was }));
    assert.equal(L.atStart(s), true, key);
  }
});

test('claim 9: a tier added here whose light efforts all go back to low holds no light effort, which an older pact refuses', () => {
  const s = L.startState();
  L.editTiers(s, () => L.setEfforts(s, s.parts.tiers[2], 'light', { claude: 'medium' }));
  L.addTier(s);
  const added = s.parts.tiers[3];
  assert.equal(read(added.light).claude, 'medium');
  L.editTiers(s, () => L.setEfforts(s, added, 'light', { claude: 'low' }));
  assert.ok(!Object.hasOwn(added, 'light'), added.light);
});

test('an effort picked for a tier with no plan gives it one in every app, each at the nearest effort it takes', () => {
  const s = L.startState();
  assert.equal(L.addHarness(s, OWN), null);
  s.parts.tiers[0].plan = 'none';
  L.editTiers(s, () => L.setEfforts(s, s.parts.tiers[0], 'plan', { claude: 'low' }));
  assert.equal(s.parts.tiers[0].plan, 'planning model, low (claude: low, codex: low, antigravity: low, mine: medium)');
});

test('copying one app\'s efforts gives them to every other app, at the nearest it takes, and Undo puts each back', () => {
  const s = L.startState();
  assert.equal(L.addHarness(s, OWN), null);
  L.editTiers(s, () => L.setEfforts(s, s.parts.tiers[0], 'build', { claude: 'max' }));
  const was = plain(s.parts);
  const from = was.tiers.map((t: any) => ['plan', 'build', 'light'].map(k => read(t[k] ?? 'light model, low').claude));
  L.withUndo(s, 'efforts', 'Copied.', () => L.copyEfforts(s, 'claude'));
  s.parts.tiers.forEach((t: any, i: number) => ['plan', 'build', 'light'].forEach((k, j) => {
    const now = read(t[k] ?? 'light model, low');
    assert.deepEqual([now.claude, now.codex, now.antigravity], [from[i][j], from[i][j], from[i][j] === 'max' ? 'xhigh' : from[i][j]], `${i} ${k}`);
    if (now.mine) assert.equal(now.mine, ({ low: 'medium', medium: 'medium', high: 'high', max: 'high' } as any)[from[i][j]]);
  }));
  assert.equal(L.undoOffer(s, 'efforts').text, 'Copied.');
  assert.equal(L.undoOffer(s, 'tiers'), null, 'offered only where it was made');
  L.takeBack(s);
  assert.deepEqual(plain(s.parts), was);
});

test('claim 4: once an app named in a tier is removed, a save rebuilds and names it nowhere', t => {
  const s = L.startState();
  assert.equal(L.addHarness(s, OWN), null);
  L.withUndo(s, 'efforts', 'Set.', () => L.setEfforts(s, s.parts.tiers[2], 'light', { mine: 'high' }));
  L.removeHarness(s, 'mine');
  assert.equal(L.undoOffer(s, 'efforts'), null, 'nothing brings its id back');
  const folder = save(L, s, {});
  assert.ok(!Object.values(folder).some(text => /\bmine: /.test(text)));
  folder['builder.json'] ??= JSON.stringify({ schema: 1, base: 'default' });
  reopened(t, folder);
});

test('PACT-387: a removed app leaves every playbook\'s stages, not only the canvas\'s', () => {
  const s = L.startState();
  assert.equal(L.addHarness(s, OWN), null);
  const stage = (id: string) => s.parts.playbooks.find((pb: any) => pb.id === id).graph.stages[0];
  for (const id of ['website', 'social-media-post']) stage(id).cells = { standard: 'planning model, low (mine: high)' };
  L.removeHarness(s, 'mine');
  for (const id of ['website', 'social-media-post']) assert.equal(stage(id).cells.standard, 'planning model, low', id);
});

// ------------------------------------------------------------ claim 2: the tiers

/** What names a tier in every playbook, and the route. */
const naming = (p: any) => [p.sensitive.tier, ...p.playbooks.flatMap((pb: any) => [...pb.graph.stages.flatMap((st: any) => [...st.skipAt, ...Object.keys(st.cells ?? {})]), ...[...pb.graph.offers, ...(pb.graph.skills ?? [])].filter((o: any) => o.when === 'tiers').flatMap((o: any) => o.tiers)])];

test('claim 2: a tier removed is named nowhere, the route moves to the heaviest left, and Undo restores every playbook', () => {
  const s = L.startState();
  // Every kind of place a tier can be named, in a playbook that is not on the canvas.
  const { graph } = s.parts.playbooks.find((pb: any) => pb.id === 'website');
  graph.stages[1].skipAt = ['thorough'];
  Object.assign(graph.offers[0], { when: 'tiers', tiers: ['thorough'] });
  const was = plain(s.parts);
  L.withUndo(s, 'tiers', 'Removed.', () => L.removeTier(s, 2));
  assert.ok(!naming(s.parts).includes('thorough'));
  assert.equal(s.parts.sensitive.tier, 'standard');
  assert.equal(L.routeFollows(s), true, 'a route that followed its tier follows the new one');
  L.takeBack(s);
  assert.deepEqual(plain(s.parts), was);
});

test('claim 2: a tier added takes the last one\'s efforts on each column\'s own model, and a new order is the one saved', () => {
  const s = L.startState();
  Object.assign(s.parts.tiers[2], { build: 'fable, high (codex: low)', light: 'light model, medium' });
  L.addTier(s);
  const { id, name, plan, build, light } = s.parts.tiers[3];
  assert.deepEqual([id, name, plan, build, light], ['tier-4', 'Tier 4', s.parts.tiers[2].plan, 'executor model, high (codex: low)', 'light model, medium']);
  L.moveTier(s, 3, -1);
  const saved = JSON.parse(save(L, s, {})['builder.json']).tiers.map((t: any) => t.id);
  assert.deepEqual(saved, ['quick', 'standard', 'tier-4', 'thorough']);
});

// ------------------------------------------------------------ the sensitive route

test('a route with its tier\'s efforts follows a change to them; one with its own keeps them until it is told to follow', () => {
  const s = L.startState();
  const tier = () => s.parts.tiers.find((t: any) => t.id === s.parts.sensitive.tier);
  if (!L.routeFollows(s)) L.followTier(s);
  L.editTiers(s, () => L.setEfforts(s, tier(), 'plan', { codex: 'xhigh' }));
  assert.equal(read(s.parts.sensitive.plan).codex, 'xhigh');
  s.parts.sensitive.build = 'executor model, max';
  L.editTiers(s, () => L.setEfforts(s, tier(), 'build', { codex: 'xhigh' }));
  assert.deepEqual([L.routeFollows(s), s.parts.sensitive.build], [false, 'executor model, max']);
  L.followTier(s);
  assert.deepEqual([L.routeFollows(s), s.parts.sensitive.build], [true, tier().build]);
});

test('a tier on another model keeps it when its effort changes, and goes to the column\'s own when told', () => {
  const s = L.startState();
  s.parts.tiers[0].build = 'fable, high';
  L.editTiers(s, () => L.setEfforts(s, s.parts.tiers[0], 'build', { codex: 'low' }));
  assert.equal(s.parts.tiers[0].build, 'fable, high (claude: high, codex: low, antigravity: high)');
  L.useColumnModel(s, s.parts.tiers[0], 'build');
  assert.equal(s.parts.tiers[0].build, 'executor model, high (claude: high, codex: low, antigravity: high)');
});

test('an effort is fixed by the model\'s name only in an app whose models take the effort there', () => {
  const s = L.startState();
  const fixed = (id: string, cell: string) => L.effortFixed(s, L.harnessList(s).find((r: any) => r.id === id), cell);
  assert.deepEqual(APPS.map(id => fixed(id, 'gemini-3-high, low')), [false, false, true]);
  assert.deepEqual(APPS.map(id => fixed(id, 'planning model, low')), [false, false, false]);
});

// ------------------------------------------------------------ claim 8: the keyboard focus

test('claim 8: a redraw keeps the focus on the same control, and moves it to a neighbour when that control is gone', () => {
  const context: any = vm.createContext({ TextEncoder });
  const keepFocus = vm.runInContext(`${[...PAGE.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1]}\n;keepFocus;`, context);
  const page: any = (context.document = { activeElement: null });
  const control = (name: string) => ({ name, getAttribute: (k: string) => (k === 'data-focus' ? name : null), focus() { page.activeElement = this; } });
  /** Draw `before`, focus `on`, redraw as `after`, and say where the focus is. */
  const lands = (before: string[], on: string, after: string[], next?: string) => {
    let drawn = before.map(control);
    const box = { scrollTop: 0, contains: (n: any) => drawn.includes(n), querySelectorAll: () => drawn, querySelector: () => null };
    page.activeElement = drawn.find(n => n.name === on);
    keepFocus(box, () => { drawn = after.map(control); page.activeElement = null; }, next);
    return page.activeElement?.name;
  };
  assert.equal(lands(['a', 'b', 'c'], 'b', ['x', 'a', 'b', 'c']), 'b');
  assert.equal(lands(['a', 'b', 'c'], 'b', ['a', 'c']), 'c');
  assert.equal(lands(['a', 'b'], 'b', ['a']), 'a');
  assert.equal(lands(['a', 'b'], 'a', ['a', 'b'], 'b'), 'b', 'a control named by the caller comes first');
});

test('the model menus: each app\'s own models, then what is saved for it', () => {
  const s = L.startState();
  const menu = (id: string) => L.modelMenu(s, L.harnessList(s).find((r: any) => r.id === id)).map(([v]: any) => v);
  for (const id of APPS) assert.ok(menu(id).length, `${id} offers a model`);
  assert.equal(L.addHarness(s, OWN), null);
  assert.deepEqual(menu('mine'), ['big', 'mid']);
});
