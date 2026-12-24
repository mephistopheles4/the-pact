// PACT-105 C24 and C25, Scriptorium's harness section: the rows the page shows,
// what it saves into config.json's harnesses key, what it says each harness
// receives, held to the installer's own renderer, and the page the builder
// writes before any install. The page is not gate code; the installer stays the
// authority. PACT-111 C9 and C10 are named above their tests.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { EXAMPLE_BUILDER_REL, PAGE_REL, machineData } from '../../builder/build.mjs';
import { renderHarnesses } from '../harness-render.mjs';
import { chooseHarnesses, configHarnesses, parseKnown, resolveHarnesses } from '../harnesses.mjs';
import { RENDER, REPO } from './text.mjs';
import { tempDir, writeTree } from './tree.mjs';

const PAGE = readFileSync(join(REPO, PAGE_REL), 'utf8');
const KNOWN = parseKnown(readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8'));
const scriptOf = page => [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
const plain = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** The page's own functions, run with no document; what they return is cloned into this realm. */
function logic(page = PAGE) {
  const names = ['PACT', 'shownPlaybooks', 'initialState', 'buildFiles', 'keepFolderKeys', 'harnessList', 'setHarnessIn', 'setHarnessModel', 'addHarness', 'removeHarness', 'receives', 'problems', 'touchedAgents', 'startState', 'changesOf', 'builderWith', 'setAgentModel', 'agentTable', 'across', 'acrossTable', 'knownModels', 'unnamedAgents'];
  const got = vm.runInContext(`${scriptOf(page)}\n;({ ${names.join(', ')} });`, vm.createContext({ TextEncoder }));
  // A state stays the page realm's object, so each setter changes it in place.
  return Object.fromEntries(Object.entries(got).map(([k, v]) => [k, typeof v !== 'function' ? plain(v) : k === 'initialState' || k === 'startState' ? v : (...a) => plain(v(...a))]));
}
const L = logic();
// The default's Standard build, as its table writes it for every harness (PACT-376).
const BUILD = 'executor model, medium (claude: low, codex: medium, antigravity: high)';
const configOf = state => JSON.parse(L.buildFiles(state)[0].text);

/** Resolve the harnesses a config.json's text describes, as the installer does, every one of them installed. */
function installed(configText, home) {
  const { own } = configHarnesses(configText);
  return resolveHarnesses({ known: KNOWN, own, home, platform: process.platform, inWorkTree: null });
}

const OWN = { id: 'mine', name: 'My harness', detect: '~/.mine', rules: { path: '~/.mine/RULES.md', cap: 100000 }, agents: { dir: '~/.mine/agents', format: 'codex-toml' }, skills: { dir: '~/.mine/skills' }, models: { planning: 'big', executor: 'mid' }, capabilities: ['subagents'] };

// ------------------------------------------------------------ C24: the rows

test('C24: with no look at the machine, the page lists each known harness with its own three models, the default ones in the install list', () => {
  const rows = L.harnessList(L.initialState());
  assert.deepEqual(rows.map(r => [r.id, r.in, r.detected]), KNOWN.map(h => [h.id, h.defaultInstall !== false, null]));
  for (const h of KNOWN) assert.deepEqual(rows.find(r => r.id === h.id).models, { planning: h.models.planning, executor: h.models.executor, light: h.models.light ?? '' }, h.id);
});

test('C24: taking a harness out writes the install list, and putting it back writes the whole list', () => {
  const s = L.initialState();
  L.setHarnessIn(s, 'codex', false);
  assert.deepEqual(configOf(s).harnesses, { install: ['claude', 'antigravity'] });
  L.setHarnessIn(s, 'codex', true);
  assert.deepEqual(configOf(s).harnesses, { install: ['claude', 'codex', 'antigravity'] });
});

test('C24: each of a harness\'s three models saves as an own entry holding only models, which the installer takes as an override', t => {
  const s = L.initialState();
  L.setHarnessModel(s, 'codex', 'planning', 'plan-x');
  L.setHarnessModel(s, 'codex', 'executor', 'exec-x');
  L.setHarnessModel(s, 'codex', 'light', 'light-x');
  const text = L.buildFiles(s)[0].text;
  assert.deepEqual(JSON.parse(text).harnesses, { own: [{ id: 'codex', models: { planning: 'plan-x', executor: 'exec-x', light: 'light-x' } }] });
  const codex = installed(text, tempDir(t)).find(h => h.id === 'codex');
  assert.deepEqual([codex.models, codex.overrides], [{ planning: 'plan-x', executor: 'exec-x', light: 'light-x' }, ['models']]);
  L.setHarnessModel(s, 'codex', 'light', '');
  assert.deepEqual(configOf(s).harnesses.own[0].models, { planning: 'plan-x', executor: 'exec-x' }, 'an empty light model is left out');
});

test('C24: a model set back to the harness\'s own leaves nothing to save', () => {
  const s = L.initialState();
  L.setHarnessModel(s, 'claude', 'planning', 'fable');
  L.setHarnessModel(s, 'claude', 'planning', 'opus');
  assert.equal(Object.hasOwn(configOf(s), 'harnesses'), false);
});

for (const [name, role, value] of [['an empty planning model', 'planning', ''], ['a model of two words', 'executor', 'two words']]) {
  test(`bad harness model: ${name} is a problem that stops a save`, () => {
    const s = L.initialState();
    L.setHarnessModel(s, 'codex', role, value);
    assert.ok(L.problems(s).some(p => p.level === 'error' && p.where === 'codex'));
  });
}

test('C24: an own harness added on the page is listed, saves as the installer reads it, and removes again', t => {
  const s = L.initialState();
  assert.equal(L.addHarness(s, OWN), null);
  const row = L.harnessList(s).find(r => r.id === 'mine');
  assert.deepEqual([row.name, row.own, row.in], ['My harness', true, true]);
  const text = L.buildFiles(s)[0].text;
  assert.deepEqual(JSON.parse(text).harnesses, { install: ['claude', 'codex', 'antigravity', 'mine'], own: [OWN] });
  assert.equal(installed(text, tempDir(t)).find(h => h.id === 'mine').rules.path, '.mine/RULES.md');
  L.removeHarness(s, 'mine');
  assert.equal(Object.hasOwn(configOf(s), 'harnesses'), false, 'an added harness removed again leaves nothing to save');
});

// PACT-376 C4: a cell may name an own harness while it is described; removing it takes its id out of every cell.
test('PACT-376: an own harness named in cells passes, and once removed the cells drop it and the save renders', t => {
  const s = L.initialState();
  assert.equal(L.addHarness(s, OWN), null);
  s.parts.tiers[0].build = 'executor model, medium (claude: low, mine: high)';
  s.parts.sensitive.build = 'executor model, medium (mine: high)';
  const stage = s.parts.workflowGraph.stages.find(x => x.id === 'plan');
  stage.cells = { ...stage.cells, quick: 'planning model, low (mine: high)' };
  stage.sensitiveText = 'planning model, high (mine: low)';
  assert.deepEqual(L.problems(s).filter(p => p.level === 'error'), []);
  installerRenders(t, s);
  L.removeHarness(s, 'mine');
  assert.equal(s.parts.tiers[0].build, 'executor model, medium (claude: low)');
  assert.equal(s.parts.sensitive.build, 'executor model, medium');
  assert.equal(stage.cells.quick, 'planning model, low');
  assert.equal(stage.sensitiveText, 'planning model, high');
  assert.deepEqual(L.problems(s).filter(p => ['tiers', 'sensitive', 'workflow'].includes(p.where)), []);
  installerRenders(t, s);
});

// PACT-376 C4: the page knows this machine's own harnesses only when the builder wrote it here.
test('PACT-376 bad case: a cell naming a harness nobody described stops a save on a page that read this machine, and warns on one that did not', t => {
  const m = machine(t, MACHINE_FILES);
  assert.equal(m.cli(['--builder', EXAMPLE]).status, 0);
  const said = lib => {
    const s = lib.initialState();
    s.parts.tiers[0].build = 'executor model, medium (mine: low, gone: high)';
    return lib.problems(s).filter(p => p.where === 'tiers').map(p => [p.level, p.text]);
  };
  const text = id => `a cell gives ${id} its own effort, and no harness has that id. NEXT: fix the name, or add that harness under Harnesses, then save again.`;
  assert.deepEqual(said(logic(readFileSync(join(m.home, '.pact', 'scriptorium.html'), 'utf8'))), [['error', text('gone')]]);
  assert.deepEqual(said(L), [['warn', text('mine')], ['warn', text('gone')]]);
});

for (const [name, change, says] of [
  ['a known id', { id: 'codex' }, /already/],
  ['a reserved id', { id: 'pact' }, /id/],
  ['an id with a capital', { id: 'Mine' }, /id/],
  ['a path inside ~/.pact', { rules: { path: '~/.pact/RULES.md' } }, /\.pact/],
]) {
  test(`bad own harness: ${name} is refused by the page`, () => {
    const s = L.initialState();
    assert.match(L.addHarness(s, { ...OWN, ...change }) ?? '', says);
    assert.equal(Object.hasOwn(configOf(s), 'harnesses'), false);
  });
}

const EXISTING = JSON.stringify({ schema: 1, harnesses: { install: ['claude', 'codex', 'old'], own: [{ id: 'old', name: 'Old', detect: '~/.old', rules: { path: '~/.old/R.md' } }, { id: 'codex', rules: { path: '~/.codex/OTHER.md' }, models: { planning: 'P0', executor: 'E0' } }] } });

test('C24: a save keeps the folder\'s harnesses when the page changed none', () => {
  const s = L.initialState();
  const kept = L.keepFolderKeys(L.buildFiles(s), EXISTING, s.harnesses);
  assert.deepEqual(JSON.parse(kept.files[0].text).harnesses, JSON.parse(EXISTING).harnesses);
});

test('C24: a save keeps the folder’s agent settings the page did not change, field by field', () => {
  const existing = JSON.stringify({ schema: 1, agents: { scout: { model: 'my-model', effort: 'high' }, 'data-lens': { effort: 'low' } } });
  const s = L.initialState();
  const untouched = L.keepFolderKeys(L.buildFiles(s), existing, s.harnesses);
  assert.deepEqual(JSON.parse(untouched.files[0].text).agents, JSON.parse(existing).agents);
  s.agents.scout.effort = 'medium';
  const changed = L.keepFolderKeys(L.buildFiles(s), existing, s.harnesses, L.touchedAgents(s));
  assert.deepEqual(JSON.parse(changed.files[0].text).agents, { scout: { model: 'my-model', effort: 'medium' }, 'data-lens': { effort: 'low' } });
});

test('C24: a save applies only what the page changed over the folder\'s harnesses', () => {
  const s = L.initialState();
  L.setHarnessIn(s, 'codex', false);
  L.setHarnessModel(s, 'codex', 'planning', 'plan-x');
  const kept = L.keepFolderKeys(L.buildFiles(s), EXISTING, s.harnesses);
  const got = JSON.parse(kept.files[0].text).harnesses;
  // The folder's list keeps what the page never showed and gains nothing untouched; its own model stays.
  assert.deepEqual(got.install, ['claude', 'old']);
  assert.deepEqual(got.own, [JSON.parse(EXISTING).harnesses.own[0], { id: 'codex', rules: { path: '~/.codex/OTHER.md' }, models: { planning: 'plan-x', executor: 'E0' } }]);
});

// ------------------------------------------------------------ C24: what each harness receives

/** The renderer's own output for the page's saved files: the configured rules and agents, then the harness renderer. */
function installerRenders(t, state) {
  const home = tempDir(t, 'pact-harness-home-');
  const out = tempDir(t, 'pact-harness-out-');
  const files = L.buildFiles(state);
  writeTree(join(home, '.pact'), Object.fromEntries(files.filter(f => !f.agent).map(f => [f.path, f.text])));
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [RENDER, join(REPO, 'pact', 'rules.md'), out, home, join(REPO, 'builder', 'default-config')], { encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const texts = dir => new Map(readdirSync(join(REPO, 'pact', dir)).filter(f => f.endsWith('.md')).sort().map(f => [f.slice(0, -3), readFileSync(join(REPO, 'pact', dir, f), 'utf8')]));
  const agents = texts('agents');
  for (const name of agents.keys()) {
    const made = join(out, `agent-${name}.md`);
    try {
      agents.set(name, readFileSync(made, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  const harnesses = installed(files[0].text, home);
  // An untouched workflow file has no output: the install copies the shipped one.
  const workflows = id => readFileSync([join(out, `workflow-${id}.md`), join(REPO, 'pact', 'workflows', `${id}.md`)].find(p => existsSync(p)), 'utf8');
  const { files: rendered } = renderHarnesses({ rules: readFileSync(join(out, 'CLAUDE.md'), 'utf8'), agents, commands: texts('commands'), harnesses, workflows: [...texts('workflows').keys()].map(workflows) });
  const cfg = JSON.parse(files[0].text);
  const off = new Set(cfg.commandsOff ?? []);
  const on = ['help', 'scriptorium', 'scry', 'finis', 'decipher', 'trace', 'banish', 'chronicle', 'inscribe', 'winnow', 'augur'].filter(c => !off.has(c));
  return { harnesses, rendered, workflows, listed: new Set([...on, ...(cfg.commands ?? []), 'scriptorium']) };
}

/** The installer's renders for one harness, keyed by where the page says each file goes. */
function expected({ harnesses, rendered, listed }, id) {
  const h = harnesses.find(x => x.id === id);
  const want = {};
  for (const [rel, text] of rendered) {
    let m;
    if (rel === 'rendered/work.md') want['~/.pact/work.md'] = text;
    else if (rel === `rendered/${id}/rules.md`) want[`~/${h.rules.path}`] = text.replace(/^\*\*Configuration in effect\.\*\*[^\n]*\nValues set:[^\n]*(\nSensitive work:[^\n]*)?(\nAgents set:[^\n]*)?$/m, '**Configuration in effect.** [The install names your configuration here.]');
    else if ((m = new RegExp(`^rendered/${id}/agents/(.+)$`).exec(rel))) want[`~/${h.agents.dir}/${m[1]}`] = text;
    else if ((m = new RegExp(`^rendered/${id}/commands/pact/(.+)\\.md$`).exec(rel))) {
      if (listed.has(m[1])) want[`~/${h.commands.dir}/pact/${m[1]}.md`] = text;
    } else if (h.skills && (m = /^rendered\/skills\/pact-([^/]+)\/(.+)$/.exec(rel))) {
      if (listed.has(m[1])) want[`~/.pact/skills/pact-${m[1]}/${m[2]}`] = text;
    }
  }
  return want;
}

const shownFiles = (state, id) => {
  const got = L.receives(state, id);
  assert.equal(got.refusal, null);
  return Object.fromEntries(got.files.map(f => [f.path, f.text]));
};

// PACT-287 C22: a page whose rules still name the old tool-gh-app mark fills the agent-identity bullet there, as the
// page with the new mark does, and the installer's renderer writes the same rules file from that fill.
test('PACT-287 C22: a Scriptorium fill of rules that name the old tool-gh-app mark renders the agent-identity bullet', () => {
  const pair = mark => `pact:begin ${mark} -->`;
  assert.equal(PAGE.split(pair('tool-agent-identity')).length, 2, 'the page\'s rules hold the new mark once');
  const oldPage = PAGE.replace(pair('tool-agent-identity'), pair('tool-gh-app')).replace('pact:end tool-agent-identity -->', 'pact:end tool-gh-app -->');
  const O = logic(oldPage);
  const rulesWith = (lib, identity) => {
    const s = lib.initialState();
    s.identity = identity;
    return lib.receives(s, 'claude').files[0].text;
  };
  const bullet = /^- \*\*Use your pinned GitHub App:\*\* GitHub reads and PR work run as `gh app-auth exec --repo github\.com\/<owner>\/<repo> "--" gh <args>`/m;
  assert.match(rulesWith(O, true), bullet);
  assert.equal(rulesWith(O, true), rulesWith(L, true));
  assert.doesNotMatch(rulesWith(O, false), /Use your pinned GitHub App|tool-gh-app/);
});

const SHOWN_STATES = [
  ['a page with nothing changed', () => {}],
  ['edited parts, limits, tools, commands, an agent, an override and an own harness', s => {
    s.parts.moves[0].text = 'I sense the work my own way.';
    s.parts.tiers[0].build = 'Opus, low (claude: medium, mine: high)';
    s.parts.sensitive.items = ['auth', 'payments'];
    s.usage = 80;
    s.session = 60;
    s.tools = ['poster', 'cleaner'];
    s.commands = ['help', 'scry', 'finis', 'make-it-so'];
    s.agents.scout.model = 'planning';
    s.agents['data-lens'].effort = 'max';
    L.setHarnessModel(s, 'codex', 'planning', 'plan-x');
    assert.equal(L.addHarness(s, OWN), null);
  }],
  ['both usage limits off or unset, and one tool', s => {
    s.usage = false;
    s.tools = ['cleaner'];
  }],
  // #PACT-122 #PACT-119 C9
  ['agent-identity on across known and own harnesses', s => {
    s.identity = true;
    assert.equal(L.addHarness(s, OWN), null);
  }],
];

// #PACT-141 C8
for (const [name, edit] of SHOWN_STATES) {
  // #PACT-141 C8
  test(`C24: what the page shows each harness receiving is what the installer's renderer writes: ${name}`, t => {
    const s = L.initialState();
    edit(s);
    const real = installerRenders(t, s);
    for (const h of real.harnesses) {
      const want = expected(real, h.id);
      assert.ok(want[`~/${h.rules.path}`], `${h.id} has rules`);
      assert.deepEqual(shownFiles(s, h.id), want, h.id);
    }
    // PACT-374 C8: the workflow files too, the sensitive-work list in them.
    assert.deepEqual(L.shownPlaybooks(s).map(b => b.id), ['software-delivery', 'social-media-post', 'website']);
    for (const b of L.shownPlaybooks(s)) assert.equal(b.text, real.workflows(b.id), b.id);
  });
}

test('C24: rules over a harness\'s cap show the installer\'s refusal in place of the files', () => {
  const s = L.initialState();
  assert.equal(L.addHarness(s, { ...OWN, rules: { path: '~/.mine/RULES.md', cap: 100 } }), null);
  const got = L.receives(s, 'mine');
  assert.match(got.refusal, /over its cap of 100/);
  assert.deepEqual(got.files, []);
});

test('C24: an agent the page gives its own file shows as left to that file in Claude Code, and as the pact\'s elsewhere', () => {
  const s = L.initialState();
  s.own.scout = '---\nname: scout\ndescription: Mine.\ntools: Read\nmodel: opus\neffort: low\n---\n\nMy own scout.\n';
  const claude = L.receives(s, 'claude').files.find(f => f.path === '~/.claude/agents/scout.md');
  assert.deepEqual([claude.yours, /My own scout\./.test(claude.text)], [true, true]);
  const codex = L.receives(s, 'codex').files.find(f => f.path === '~/.codex/agents/scout.toml');
  assert.deepEqual([codex.yours, /My own scout\./.test(codex.text)], [false, false]);
});

// ------------------------------------------------------------ C24 and C25: the page the builder writes on a machine

/** A home holding `files`, and a run of the clone's builder with it as the home folder. */
function machine(t, files) {
  const home = join(tempDir(t, 'pact-machine-'), 'user-home');
  mkdirSync(home, { recursive: true });
  writeTree(home, files);
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.CLAUDE_CONFIG_DIR;
  Object.assign(env, { HOME: home, USERPROFILE: home });
  const cli = args => spawnSync(process.execPath, [join(REPO, 'builder', 'build.mjs'), ...args], { encoding: 'utf8', env, cwd: dirname(home) });
  return { home, cli };
}

/** Every path under `dir`, files with their text. */
function tree(dir, base = dir, out = {}) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) {
      out[`${relative(base, p).replaceAll('\\', '/')}/`] = null;
      tree(p, base, out);
    } else out[relative(base, p).replaceAll('\\', '/')] = readFileSync(p, 'utf8');
  }
  return out;
}

const CONFIG = JSON.stringify({ schema: 1, commands: ['make-it-so'], commandsOff: ['banish'], tools: ['cleaner'], harnesses: { own: [OWN, { id: 'codex', models: { planning: 'plan-x', executor: 'exec-x' } }] } });
const MACHINE_FILES = {
  '.claude/keep': '',
  '.codex/keep': '',
  '.mine/keep': '',
  '.pact/config.json': CONFIG,
};
const EXAMPLE = join(REPO, EXAMPLE_BUILDER_REL);

test('C25: with no install, the builder writes the page to ~/.pact/scriptorium.html and changes nothing else', t => {
  const m = machine(t, { '.claude/keep': '', '.codex/AGENTS.md': 'mine\n' });
  const before = tree(m.home);
  const r = m.cli(['--builder', EXAMPLE]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const after = tree(m.home);
  assert.deepEqual(Object.keys(after).filter(k => !Object.hasOwn(before, k)).sort(), ['.pact/', '.pact/scriptorium.html']);
  assert.deepEqual(Object.fromEntries(Object.keys(before).map(k => [k, after[k]])), before);
  assert.ok(r.stdout.includes(`WROTE ${join(m.home, '.pact', 'scriptorium.html')}`), r.stdout);
});

// #PACT-141 C8
test('C24: the page at its fixed path lists the harnesses the dry run would see, with the config\'s models, commands and tools', t => {
  const m = machine(t, MACHINE_FILES);
  const r = m.cli(['--builder', EXAMPLE]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const P = logic(readFileSync(join(m.home, '.pact', 'scriptorium.html'), 'utf8'));
  const rows = P.harnessList(P.initialState());
  const want = chooseHarnesses({ harnesses: installed(CONFIG, m.home), install: null, detected: new Set(['claude', 'codex', 'mine']), recorded: [] }).rows;
  assert.deepEqual(rows.map(x => [x.id, x.in, x.detected]), want.map(x => [x.id, x.in, x.detected]));
  assert.equal(rows.find(x => x.id === 'codex').models.planning, 'plan-x');
  const s = P.initialState();
  const claude = P.receives(s, 'claude').files.map(f => f.path);
  assert.deepEqual(
    claude.filter(p => p.includes('/commands/')).sort(),
    ['augur', 'chronicle', 'decipher', 'finis', 'help', 'inscribe', 'make-it-so', 'scriptorium', 'scry', 'trace', 'winnow'].map(n => `~/.claude/commands/pact/${n}.md`),
  );
  assert.match(P.receives(s, 'claude').files[0].text, /Remove worktrees only through the cleaner/);
  assert.match(P.receives(s, 'codex').files[0].text, /Remove worktrees only through the cleaner/);
  assert.match(P.receives(s, 'antigravity').files[0].text, /Remove worktrees only through the cleaner/);
});

test('C24: the page at its fixed path starts each agent at the folder’s setting, and one set back to the pact’s own leaves the save', t => {
  const config = JSON.stringify({ schema: 1, agents: { scout: { model: 'my-model', effort: 'high' }, 'data-lens': { effort: 'low' } } });
  const m = machine(t, { '.claude/keep': '', '.pact/config.json': config });
  const r = m.cli(['--builder', EXAMPLE]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const P = logic(readFileSync(join(m.home, '.pact', 'scriptorium.html'), 'utf8'));
  const s = P.initialState();
  assert.deepEqual(plain(s.agents.scout), { model: 'my-model', effort: 'high' });
  const saved = () => P.keepFolderKeys(P.buildFiles(s), config, s.harnesses, P.touchedAgents(s));
  const agents = () => JSON.parse(saved().files[0].text).agents;
  assert.deepEqual(agents(), JSON.parse(config).agents);
  const { model, effort } = P.PACT.agents.find(a => a.name === 'scout');
  Object.assign(s.agents.scout, { model, effort });
  assert.deepEqual(agents(), { 'data-lens': { effort: 'low' } });
  // What the page shows each harness receives follows the same save.
  assert.match(P.receives(s, 'claude').files.find(f => f.path.endsWith('/scout.md')).text, /^model: haiku$/m);
});

// PACT-135 add-on: the Tools boxes start ticked from the config's list, the clef row's model with them.
test('the page at its fixed path starts the tools at the config\'s list and the decision model to match; with no list, both stay unset', t => {
  const page = config => {
    const m = machine(t, { '.claude/keep': '', '.pact/config.json': JSON.stringify(config) });
    const r = m.cli(['--builder', EXAMPLE]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return logic(readFileSync(join(m.home, '.pact', 'scriptorium.html'), 'utf8')).initialState();
  };
  const listed = page({ schema: 1, tools: ['poster', 'cleaner', 'clef', 'signet'], 'decision-model': 'clef-full' });
  assert.deepEqual([plain(listed.tools), listed.decisionModel], [['poster', 'cleaner', 'clef', 'signet'], 'clef-full']);
  // clef listed with no model takes the default; the menu would show it, and a save writes it.
  const clef = page({ schema: 1, tools: ['clef'] });
  assert.deepEqual([plain(clef.tools), clef.decisionModel], [['clef'], 'clef-flash']);
  // PACT-392: the removed hint's names, coverage and jev, open cleanly and tick nothing; unknown and out-of-order tools filter too.
  const clefAndJev = page({ schema: 1, tools: ['clef'], 'decision-model': 'jev' });
  assert.deepEqual([plain(clefAndJev.tools), clefAndJev.decisionModel], [['clef'], 'clef-flash']);
  const hintOnly = page({ schema: 1, tools: ['coverage'], 'decision-model': 'jev' });
  assert.deepEqual([plain(hintOnly.tools), hintOnly.decisionModel], [[], null]);
  const filtered = page({ schema: 1, tools: ['cleaner', 'gh-app', 'poster'], 'decision-model': 'clef-full' });
  assert.deepEqual([plain(filtered.tools), filtered.decisionModel], [['poster', 'cleaner'], null]);
  const unknownModel = page({ schema: 1, tools: ['clef'], 'decision-model': 'unknown' });
  assert.deepEqual([plain(unknownModel.tools), unknownModel.decisionModel], [['clef'], 'clef-flash']);
  const none = page({ schema: 1 });
  assert.deepEqual([none.tools, none.decisionModel], [null, null]);
});

test('C24: a harness the record lists stays in the page\'s rows after its folder is gone', t => {
  // The record is read as the installer reads it: keys in any case, and no harnesses key for none.
  const record = key => JSON.stringify({ commit: 'abc', files: [], ...(key ? { [key]: [{ id: 'codex' }] } : {}) });
  const m = machine(t, { '.claude/keep': '', '.pact/install.json': record('Harnesses') });
  assert.deepEqual(machineData(m.home).data.rows, [{ id: 'claude', in: true, detected: true }, { id: 'codex', in: true, detected: false }]);
  assert.deepEqual(machineData(machine(t, { '.claude/keep': '', '.pact/install.json': record(null) }).home).findings, []);
});

for (const [name, files, says] of [
  ['a config.json that is not JSON', { '.pact/config.json': '{' }, /config\.json/],
  ['an own harness the installer refuses', { '.pact/config.json': JSON.stringify({ schema: 1, harnesses: { own: [{ ...OWN, rules: { path: '/etc/x.md' } }] } }) }, /harness-path/],
  ['a record that is not JSON', { '.pact/install.json': 'x' }, /install\.json/],
]) {
  test(`bad machine file: ${name} is a finding, and the page is still written with the known harnesses`, t => {
    const m = machine(t, { '.claude/keep': '', ...files });
    const r = m.cli(['--builder', EXAMPLE]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(r.stdout.split('\n').some(l => l.startsWith('FINDING harnesses') && says.test(l)), r.stdout);
    assert.ok(!r.stdout.includes('/etc/x.md'), 'no path from the file is printed');
    const P = logic(readFileSync(join(m.home, '.pact', 'scriptorium.html'), 'utf8'));
    assert.deepEqual(P.harnessList(P.initialState()).map(x => x.id), ['claude']);
  });
}

test('a page written with --out, and the committed page, read nothing from the machine', t => {
  const m = machine(t, MACHINE_FILES);
  const out = join(tempDir(t, 'pact-out-'), 'page.html');
  const r = m.cli(['--builder', EXAMPLE, '--out', out]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const text = readFileSync(out, 'utf8');
  assert.equal(logic(text).PACT.machine, null);
  assert.ok(!text.includes('My harness'));
  assert.equal(L.PACT.machine, null);
});

// ------------------------------------------------------------ PACT-111 C9: one harness's agent models

/** The lines of `after` that differ from `before`, per file: { path: [new lines] }. */
function changedLines(before, after) {
  assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort());
  return Object.fromEntries([...after].filter(([p, text]) => text !== before.get(p)).map(([p, text]) => {
    const was = before.get(p).split('\n');
    const now = text.split('\n');
    assert.equal(now.length, was.length, p);
    return [p, now.filter((l, i) => l !== was[i])];
  }));
}
const cellOf = (state, agent, id) => L.agentTable(state).rows.find(r => r.agent === agent).cells.find(c => c.id === id);
const own = state => configOf(state).harnesses?.own;

// PACT-111 C9.
test('PACT-111 C9: one agent’s model for one harness writes only that harness’s own entry, and nothing else renders differently', t => {
  const s = L.initialState();
  // The rules' configuration notice holds the configuration's fingerprint, which any change moves.
  const renders = () => new Map([...installerRenders(t, s).rendered].map(([path, text]) => [path, text.replace(/^\*\*Configuration in effect\.\*\*.*$/m, '')]));
  const before = renders();
  assert.equal(L.setAgentModel(s, 'codex', 'data-lens', 'big-model'), null);
  assert.deepEqual(configOf(s).harnesses, { own: [{ id: 'codex', agentModels: { 'data-lens': 'big-model' } }] });
  const changed = changedLines(before, renders());
  assert.deepEqual(Object.keys(changed), ['rendered/codex/agents/data-lens.toml']);
  assert.deepEqual(changed['rendered/codex/agents/data-lens.toml'], ['model = "big-model"']);
});

// PACT-111 C9.
test('PACT-111 C9: the cells show what the install would write, and choosing the default removes only that key', () => {
  const s = L.startState();
  const lens = () => cellOf(s, 'data-lens', 'antigravity');
  assert.deepEqual([lens().model, lens().dropped, lens().fallback, lens().own], ['Gemini Neon (High)', false, 'Gemini Neon (High)', null]);
  assert.deepEqual([cellOf(s, 'scout', 'claude').model, cellOf(s, 'scout', 'claude').effort], ['haiku', 'low']);
  assert.equal(L.addHarness(s, { ...OWN, agentModels: { '*': 'every' } }), null);
  L.setAgentModel(s, 'mine', 'scout', 'one');
  assert.deepEqual([cellOf(s, 'scout', 'mine').model, cellOf(s, 'scout', 'mine').fallback], ['one', 'every']);
  L.removeHarness(s, 'mine');
  L.setAgentModel(s, 'antigravity', 'data-lens', 'flash');
  L.setAgentModel(s, 'antigravity', 'scout', 'pro');
  assert.deepEqual([lens().model, lens().dropped, lens().own, lens().fallback], ['flash', true, 'flash', 'Gemini Neon (High)']);
  L.setAgentModel(s, 'antigravity', 'data-lens', null);
  assert.deepEqual(own(s), [{ id: 'antigravity', agentModels: { scout: 'pro' } }]);
});

// PACT-111 C9.
test('PACT-111 C9: over a folder’s own entry, a change writes its one key and “as the default says” removes only that key', () => {
  const existing = JSON.stringify({ schema: 1, harnesses: { own: [{ id: 'codex', agentModels: { scout: 'a', 'data-lens': 'b' } }] } });
  const s = L.initialState();
  L.setAgentModel(s, 'codex', 'reader-lens', 'c');
  L.setAgentModel(s, 'codex', 'scout', null);
  const kept = JSON.parse(L.keepFolderKeys(L.buildFiles(s), existing, L.changesOf(s)).files[0].text);
  assert.deepEqual(kept.harnesses.own[0].agentModels, { 'data-lens': 'b', 'reader-lens': 'c' });
});

// PACT-111 C9.
test('PACT-111 C9: an agent the configuration gives a model shows it, locked, in every harness; a role does not lock', () => {
  const s = L.initialState();
  s.agents.scout.model = 'my-model';
  s.agents['data-lens'].model = 'planning';
  const row = name => L.agentTable(s).rows.find(r => r.agent === name).cells;
  assert.deepEqual(row('scout').map(c => [c.id, c.model, c.locked]), KNOWN.map(h => [h.id, 'my-model', 'set by the configuration']));
  assert.deepEqual(row('data-lens').map(c => c.locked), [null, null, null]);
});

// PACT-111 C9; PACT-135.
test('PACT-111 C9: each harness’s model dropdowns offer its known models, and Antigravity’s also its four aliases', () => {
  const s = L.initialState();
  assert.deepEqual(L.knownModels(s, 'claude'), ['opus', 'haiku']);
  assert.deepEqual(L.knownModels(s, 'antigravity'), ['inherit', 'pro', 'flash', 'flash_lite']);
  // PACT-384: its agent files refuse the id a role would write.
  assert.deepEqual(cellOf(s, 'data-lens', 'antigravity').roles, []);
  // Below-minimum effort clamps up to the lowest effort the harness supports.
  assert.equal(L.addHarness(s, { ...OWN, models: { planning: 'mine-<effort>', executor: 'mine-<effort>' }, efforts: ['medium', 'high'] }), null);
  assert.deepEqual(cellOf(s, 'data-lens', 'mine').roles.map(o => o.model), ['mine-high', 'mine-high', 'mine-high']);
  s.agents['data-lens'].effort = 'max';
  assert.deepEqual(cellOf(s, 'data-lens', 'mine').roles.map(o => o.model), ['mine-high', 'mine-high', 'mine-high']);
  s.agents['data-lens'].effort = 'low';
  assert.deepEqual(cellOf(s, 'data-lens', 'mine').roles.map(o => o.model), ['mine-medium', 'mine-medium', 'mine-medium']);
});

// PACT-111 C9.
for (const [name, model] of [['two words', 'two words'], ['a model holding <effort>', 'x-<effort>'], ['nothing', '']]) {
  test(`bad agent model: ${name} is refused and nothing is written`, () => {
    const s = L.initialState();
    assert.match(L.setAgentModel(s, 'codex', 'scout', model) ?? '', /one word/);
    assert.equal(Object.hasOwn(configOf(s), 'harnesses'), false);
  });
}

/** A home whose pact folder holds the page's saved files, the way a save leaves it. */
function savedMachine(t, state) {
  const files = L.buildFiles(state);
  const builder = L.builderWith(null, state);
  return machine(t, {
    '.claude/keep': '',
    '.codex/keep': '',
    ...Object.fromEntries(files.filter(f => !f.agent).map(f => [`.pact/${f.path}`, f.text])),
    ...(builder.text ? { '.pact/builder.json': builder.text } : {}),
  });
}

// PACT-111 C9.
test('PACT-111 C9: a page rebuilt from the saved configuration shows it, and saves it unchanged', t => {
  const s = L.initialState();
  L.setAgentModel(s, 'codex', 'data-lens', 'big-model');
  // A renamed tier gives the save a builder file to rebuild from.
  s.parts.tiers[1].name = 'Deep';
  const m = savedMachine(t, s);
  const r = m.cli(['--builder', join(m.home, '.pact', 'builder.json')]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const P = logic(readFileSync(join(m.home, '.pact', 'scriptorium.html'), 'utf8'));
  const again = P.startState();
  assert.equal(P.agentTable(again).rows.find(x => x.agent === 'data-lens').cells.find(c => c.id === 'codex').own, 'big-model');
  const config = readFileSync(join(m.home, '.pact', 'config.json'), 'utf8');
  const kept = P.keepFolderKeys(P.buildFiles(again), config, P.changesOf(again), P.touchedAgents(again));
  assert.deepEqual(JSON.parse(kept.files[0].text).harnesses, JSON.parse(config).harnesses);
});

// ------------------------------------------------------------ PACT-111 C10: across harnesses, and the overview page

/** What one harness's rendered files say, read here: the models line, each tier's cells and each agent's model and effort. */
function readColumn(rendered, id) {
  // PACT-382: the tier table is in the work file.
  const lines = `${rendered.get(`rendered/${id}/rules.md`)}${rendered.get('rendered/work.md')}`.split('\n');
  const table = lines.slice(lines.findIndex(l => /^\| Tier \|/.test(l)) + 2);
  const tiers = table.slice(0, table.findIndex(l => !l.startsWith('|'))).map(l => l.split('|').map(c => c.trim())).map(c => [c[1].replaceAll('*', ''), c.at(-3), c.at(-2)]);
  const agents = {};
  // PACT-384 C8: Antigravity's rules name its agents' models; `rest` is the group its line ends with.
  const named = /^When you start an agent, set its Model: (.*)\.$/.exec(lines.find(l => l.startsWith('When you start an agent, ')) ?? '')?.[1] ?? '';
  const groups = named.split(/, (?:and )?(?=`[^`]+` for )/).map(g => g.split(' for ')).filter(g => g.length === 2);
  const byAgent = new Map(groups.flatMap(([model, who]) => [...who.matchAll(/`([^`]+)`/g)].map(w => [w[1], model.replaceAll('`', '')])));
  const rest = /`([^`]+)` for any other pact agent$/.exec(named)?.[1];
  for (const [rel, text] of rendered) {
    const m = new RegExp(`^rendered/${id}/agents/(.+)\\.(md|toml)$`).exec(rel);
    if (!m) continue;
    const head = m[2] === 'toml' ? text.split('developer_instructions')[0] : text.split('\n---\n')[0];
    const model = (m[2] === 'toml' ? /^model = "(.*)"$/m : /^model: (.*)$/m).exec(head)?.[1] ?? 'no model';
    const effort = (m[2] === 'toml' ? /^model_reasoning_effort = "(.*)"$/m : /^effort: (.*)$/m).exec(head)?.[1];
    if (id === 'antigravity') {
      assert.deepEqual([model, effort], ['no model', undefined], `${rel} writes no model and no effort`);
      agents[m[1]] = byAgent.get(m[1]) ?? rest;
    } else agents[m[1]] = `${model}, ${effort ?? 'no effort'}`;
  }
  return { line: lines.find(l => l.startsWith('Here the planning model is ')), tiers, agents };
}

/** The across table's rows as { label: { harness id: cell } }. */
const byLabel = ({ heads, rows }) => Object.fromEntries(rows.map(r => [r.label, Object.fromEntries(heads.map((h, i) => [h.id, r.cells[i]]))]));

function holdsColumns(table, rendered) {
  const rows = byLabel(table);
  for (const { id } of KNOWN) {
    const want = readColumn(rendered, id);
    assert.ok(want.tiers.length && Object.keys(want.agents).length, `${id} has something to compare`);
    assert.equal(rows['Models line'][id], want.line, id);
    for (const [tier, plan, build] of want.tiers) assert.deepEqual([rows[`${tier}, Plan`][id], rows[`${tier}, Build`][id]], [plan, build], `${id} ${tier}`);
    for (const [agent, text] of Object.entries(want.agents)) assert.equal(rows[agent][id], text, `${id} ${agent}`);
  }
}

// PACT-111 C10.
test('PACT-111 C10: the Across-harnesses section shows for each harness what the renderer writes for the same configuration', t => {
  const s = L.initialState();
  L.setAgentModel(s, 'codex', 'data-lens', 'big-model');
  const table = L.acrossTable(L.across(s));
  assert.deepEqual(table.heads.map(h => h.id), KNOWN.map(h => h.id));
  holdsColumns(table, installerRenders(t, s).rendered);
  assert.deepEqual(byLabel(table)['Standard, Build'], { claude: 'executor model, medium', codex: 'executor model, medium', antigravity: 'executor model, medium' });
  assert.equal(byLabel(table)['data-lens'].antigravity, 'Gemini Neon (High)');
});

// PACT-384 C8.
test('PACT-384 C8: an Antigravity agent its rules cannot name shows its own model or the session’s, and the page says which', () => {
  const s = L.initialState();
  assert.deepEqual(L.unnamedAgents(s, 'antigravity'), []);
  L.setAgentModel(s, 'antigravity', 'scout', 'flash');
  L.setHarnessModel(s, 'antigravity', 'planning', 'other-model');
  const rows = byLabel(L.acrossTable(L.across(s)));
  assert.equal(rows.scout.antigravity, 'flash, effort dropped');
  assert.equal(rows['data-lens'].antigravity, 'the session’s model');
  const lens = cellOf(s, 'data-lens', 'antigravity');
  assert.deepEqual([lens.model, lens.fallback, lens.dropped], ['the session’s model', 'the session’s model', false]);
  assert.deepEqual(L.unnamedAgents(s, 'antigravity'), L.PACT.agents.map(a => a.name).filter(n => n !== 'scout'));
  assert.deepEqual(L.unnamedAgents(s, 'claude'), []);
});

const unescaped = s => s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');
/** The overview page's one table, as the across table's shape, a known harness's heading read back to its id. */
function overviewTable(html) {
  const rows = [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(r => [...r[1].matchAll(/<t[hd](?: [^>]*)?>([\s\S]*?)<\/t[hd]>/g)].map(c => unescaped(c[1])));
  const [head, ...body] = rows;
  return { heads: head.slice(1).map(text => ({ id: KNOWN.find(k => k.name === text)?.id ?? text })), rows: body.map(([label, ...cells]) => ({ label, cells })) };
}

/** A home whose configuration's tiers differ from the default, with an own harness and a home path in its install record. */
function overviewMachine(t) {
  const s = L.initialState();
  s.parts.tiers[0].name = 'Tiny';
  s.parts.tiers[0].build = 'planning model, max';
  assert.equal(L.addHarness(s, OWN), null);
  assert.equal(L.setAgentModel(s, 'codex', 'reader-lens', 'a<b>&c'), null);
  const m = savedMachine(t, s);
  writeTree(m.home, { '.pact/install.json': JSON.stringify({ commit: 'abc', files: [{ path: join(m.home, '.claude', 'CLAUDE.md'), sha256: 'x' }] }) });
  return { ...m, state: s };
}

// PACT-111 C10.
test('PACT-111 C10: --overview writes the home configuration’s across table alone, with no path, and installs nothing', t => {
  const m = overviewMachine(t);
  const out = join(tempDir(t, 'pact-overview-'), 'overview.html');
  const before = tree(m.home);
  const r = m.cli(['--overview', out]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(tree(m.home), before);
  const html = readFileSync(out, 'utf8');
  const table = overviewTable(html);
  assert.deepEqual(table.heads.map(h => h.id), ['claude', 'codex', 'antigravity', 'mine']);
  const rows = byLabel(table);
  assert.equal(rows['Tiny, Build'].claude, 'planning model, max');
  assert.equal(rows['Standard, Build'].codex, 'executor model, medium');
  assert.equal(rows['data-lens'].antigravity, 'Gemini Neon (High)');
  assert.deepEqual(table.rows, L.acrossTable(L.across(m.state)).rows);
  holdsColumns(table, installerRenders(t, m.state).rendered);
  for (const piece of [m.home, m.home.replaceAll('\\', '/'), 'user-home', '~/', '.mine', 'RULES.md', 'My harness']) assert.ok(!html.includes(piece), piece);
  assert.ok(!/<script|<link|:\/\//i.test(html), 'the page loads nothing');
  assert.ok(html.includes('a&lt;b&gt;&amp;c') && !html.includes('a<b>&c'), 'a model name is text, never markup');
});

// PACT-111 C10.
test('PACT-111 C10: with no config.json, --overview shows the pact’s default configuration', t => {
  const m = machine(t, { '.claude/keep': '' });
  const out = join(tempDir(t, 'pact-overview-'), 'overview.html');
  const r = m.cli(['--overview', out]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(byLabel(overviewTable(readFileSync(out, 'utf8')))['Standard, Build'], { claude: BUILD, codex: BUILD, antigravity: BUILD });
});

// PACT-111 C10.
for (const [name, place, says] of [
  ['a git work tree', t => { const d = tempDir(t, 'pact-overview-repo-'); mkdirSync(join(d, '.git')); return join(d, 'o.html'); }, /git work tree/],
  ['an existing file', t => { const d = tempDir(t, 'pact-overview-'); writeTree(d, { 'o.html': 'kept' }); return join(d, 'o.html'); }, /new file/],
]) {
  test(`bad --overview: ${name} is refused and nothing is written`, t => {
    const m = machine(t, { '.claude/keep': '' });
    const out = place(t);
    const was = existsSync(out) ? readFileSync(out, 'utf8') : null;
    const r = m.cli(['--overview', out]);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, says);
    assert.equal(existsSync(out) ? readFileSync(out, 'utf8') : null, was);
  });
}

// PACT-111 C10.
test('bad --overview: it takes no other flag', t => {
  const m = machine(t, { '.claude/keep': '' });
  const out = join(tempDir(t, 'pact-overview-'), 'o.html');
  for (const more of [['--builder', EXAMPLE], ['--check'], ['--texts'], ['--out', `${out}2`]]) assert.equal(m.cli(['--overview', out, ...more]).status, 2, more[0]);
  assert.ok(!existsSync(out));
});
