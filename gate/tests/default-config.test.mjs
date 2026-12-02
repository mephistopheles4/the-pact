// The pact's default configuration and skill sources, outside the install
// (ADR 0094). The default is generated from one preset by the generator; the
// page saves the same files; the renderer, the builder and the page's shared
// checker refuse the same skills lists; and a person's own configuration
// renders as if no default existed. The install's side is in the install-tier
// configuration tests.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { buildPage, checkBuilder } from '../../builder/build.mjs';
import { DEFAULT_DIR_REL, DEFAULT_PRESET_REL, defaultFiles, defaultUpToDate } from '../../builder/default-config.mjs';
import { DEFAULT_PARTS, compileSensitive, skillsProblems } from '../../builder/parts.mjs';
import { DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_NAME } from '../install-core.mjs';
import { runCore } from './gate-run.mjs';
import { REPO, assertFails, assertPasses, moduleResult } from './text.mjs';
import { tempDir } from './tree.mjs';

const PAGE = readFileSync(join(REPO, 'builder', 'scriptorium.html'), 'utf8');
const SCRIPT_RE = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
const PIN = 'a'.repeat(40);
const SKILLS = [{ repo: 'someone/skills', commit: PIN, paths: ['skills/one', 'skills/two'] }, { repo: 'other/more', commit: 'b'.repeat(40), paths: ['three'] }];
// PACT-96: the default names its skills on the stages only; no skill sources.
const STAGE_SKILLS = ['grill-with-docs', 'grimoire:eagle-eye', 'impeccable:impeccable', 'diagnosing-bugs', 'pstack:arena', 'spec-driven-development', 'planning-and-task-breakdown', 'test-driven-development', 'incremental-implementation', 'browser-testing-with-devtools', 'pr', 'shipping-and-launch', 'documentation-and-adrs'];

/** A throwaway clone-shaped root holding what the builder and the generator read, with `mutate` applied. */
function root(t, mutate = () => {}) {
  const r = tempDir(t, 'pact-default-root-');
  for (const d of ['pact', 'examples', 'familiars', 'harnesses', join('docs', 'brand'), 'builder']) cpSync(join(REPO, d), join(r, d), { recursive: true });
  cpSync(join(REPO, 'gate'), join(r, 'gate'), { recursive: true, filter: s => !s.includes(join('gate', 'tests')) });
  mutate(r);
  return r;
}

/** Add `skills` to the default preset under `r`. */
const withPresetSkills = skills => r => {
  const p = join(r, DEFAULT_PRESET_REL);
  writeFileSync(p, `${JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')), skills }, null, 2)}\n`);
};

/** Run the page's script in a fresh context, then `expr`, and hand back its JSON. */
const onPage = (page, expr) => JSON.parse(vm.runInContext(`${[...page.matchAll(SCRIPT_RE)][2][1]}\n;JSON.stringify(${expr})`, vm.createContext({})));

/** Render the pact's source against `home`, with the default folder `def` when given. */
function render(t, home, def) {
  const out = tempDir(t, 'pact-default-out-');
  const r = runCore('render', [join(REPO, 'pact', 'rules.md'), out, home, ...(def ? [def] : [])]);
  let bytes = null;
  let workflows = new Map();
  try {
    bytes = readFileSync(join(out, 'CLAUDE.md'));
    for (const f of readdirSync(out).filter(n => n.startsWith('workflow-') && n.endsWith('.md'))) workflows.set(f, readFileSync(join(out, f), 'utf8'));
  } catch {}
  return { ...r, bytes, workflows };
}

/** A home folder whose .pact/config.json holds `doc`. */
function homeWith(t, doc) {
  const h = tempDir(t, 'pact-default-home-');
  mkdirSync(join(h, '.pact'));
  writeFileSync(join(h, '.pact', 'config.json'), JSON.stringify(doc));
  return h;
}

// #183 T4a C3
test('the committed default is what the generator builds from the preset, and the installer reads it where the generator writes it', () => {
  assert.equal(DEFAULT_CONFIG_DIR, DEFAULT_DIR_REL);
  assert.equal(defaultUpToDate(REPO), true, 'run node builder/default-config.mjs');
  assert.equal(DEFAULT_CONFIG_NAME, JSON.parse(readFileSync(join(REPO, DEFAULT_PRESET_REL), 'utf8')).title, "the dry run names the default by the preset's title");
});

// #183 T4a C3
test('bad case: a stale copy of the default fails the generator\'s --check, and the generator rebuilds it', t => {
  const r = root(t);
  const gen = args => spawnSync(process.execPath, [join(r, 'builder', 'default-config.mjs'), ...args], { encoding: 'utf8' });
  assert.equal(gen(['--check']).status, 0, 'a copied root starts up to date');
  const block = join(r, DEFAULT_DIR_REL, 'blocks', 'workflow-software-delivery.md');
  writeFileSync(block, readFileSync(block, 'utf8').replace('| Plan |', '| Plan, edited |'));
  const stale = gen(['--check']);
  assert.equal(stale.status, 1, stale.stdout + stale.stderr);
  assert.match(stale.stdout, /^builder\/default-config is out of date: run node builder\/default-config\.mjs$/m);
  assert.equal(defaultUpToDate(r), false);
  assert.equal(gen([]).status, 0);
  assert.equal(gen(['--check']).status, 0, 'the rebuild leaves it up to date');
  // A stray file is stale too: the kit would install any block beside the default's.
  writeFileSync(join(r, DEFAULT_DIR_REL, 'blocks', 'stray.md'), 'stray\n');
  assert.equal(gen(['--check']).status, 1, 'a stray block passes --check');
  assert.equal(gen([]).status, 0);
  assert.equal(gen(['--check']).status, 0, 'the rebuild removes the stray block');
});

// #183 T4a C4: the page, set to the preset taken whole, saves what the generator writes, skills included.
test('the page saves for the default preset exactly the files the generator writes, with and without skills', t => {
  for (const r of [REPO, root(t, withPresetSkills(SKILLS))]) {
    const page = buildPage(r, PAGE);
    const saved = onPage(page, `(() => { const s = initialState(); const p = PACT.presets.find(p => p.id === 'level-3-full'); takePreset(s, p, presetPicks(p)); return buildFiles(s); })()`);
    const want = defaultFiles(r).map(f => ({ path: f.path, text: f.text }));
    assert.deepEqual(saved.map(f => ({ path: f.path, text: f.text })), want);
  }
  assert.deepEqual(JSON.parse(defaultFiles(root(t, withPresetSkills(SKILLS)))[0].text).skills, SKILLS);
});

// PACT-96 C1, C2, C3: the preset is accepted whole; it carries no skill sources, and the default edits four parts and lists no skills.
test('the preset passes the builder check, holds no skills key, and the default edits tiers, sensitive, workflow and cost-limits and lists no skills', () => {
  const preset = JSON.parse(readFileSync(join(REPO, DEFAULT_PRESET_REL), 'utf8'));
  assert.equal(Object.hasOwn(preset, 'skills'), false, 'the preset names skill sources');
  assert.deepEqual(checkBuilder(REPO, join(REPO, DEFAULT_PRESET_REL)).refusals, []);
  const config = JSON.parse(readFileSync(join(REPO, DEFAULT_DIR_REL, 'config.json'), 'utf8'));
  assert.deepEqual(config.edits.map(e => e.mark), ['tiers', 'sensitive', 'cost-limits']);
  assert.deepEqual(config.workflows, [{ id: 'software-delivery', file: 'workflow-software-delivery.md' }]);
  assert.equal(Object.hasOwn(config, 'skills'), false);
});

// PACT-96 S1, C1: the owner's tiers and sensitive list, input validation off the default config's list, and the commands in the workflow's words.
test('the default config\'s text sets the tiers, takes input validation off the sensitive list and names impeccable\'s commands', () => {
  const block = name => readFileSync(join(REPO, DEFAULT_DIR_REL, 'blocks', `${name}.md`), 'utf8');
  assert.match(block('tiers'), /\| \*\*Standard\*\* \| Needs a short spec \| planning model, medium \| executor model, low \|/);
  assert.match(block('tiers'), /\| \*\*Quick\*\* \| [^|]+ \| planning model, low \| executor model, low \|/);
  assert.match(block('tiers'), /\| \*\*Thorough\*\* \| [^|]+ \| planning model, high \| executor model, medium \|/);
  assert.match(block('sensitive').replace(/\s+/g, ' '), /sensitive work is auth, crypto and data migrations: thorough, planned on the planning model at high and built on the executor model at medium/);
  assert.doesNotMatch(block('sensitive'), /input validation/);
  const workflow = block('workflow-software-delivery');
  for (const c of ['shape', 'audit', 'critique', 'document']) assert.ok(workflow.includes(`\`impeccable:impeccable\`'s \`${c}\` command: `), c);
  // #PACT-148 C1: unconfigured rules use the same three-label sensitive list as the default configuration.
  const rulesText = readFileSync(join(REPO, 'pact', 'rules.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(rulesText, /sensitive work is auth, crypto and data migrations:/);
  assert.doesNotMatch(rulesText, /input validation/);
});

// #183 T4a C1, PACT-96: the default's workflow carries each stage skill in its Skills column.
test('with no configuration of the person\'s, the default renders, and its workflow names each stage skill in the "Skills, and when" column', t => {
  const r = render(t, tempDir(t, 'pact-default-home-'), join(REPO, DEFAULT_CONFIG_DIR));
  assert.equal(r.failed, false, r.lines.join('\n'));
  assert.match(r.lines.join('\n'), /^CONFIG default [0-9a-f]{64}$/m);
  const text = r.bytes.toString('utf8');
  const playbook = r.workflows.get('workflow-software-delivery.md');
  assert.ok(playbook, 'the default render emits workflow-software-delivery.md');
  const header = playbook.split('\n').find(l => l.startsWith('| Stage |'));
  const col = header.split('|').map(c => c.trim()).indexOf('Skills, and when');
  assert.ok(col > 0, header);
  const cells = playbook.split('\n').filter(l => /^\| (Plan|Design|Build|Test|Deploy|Maintain) \|/.test(l)).map(l => l.split('|')[col]).join(' ');
  for (const s of STAGE_SKILLS) assert.ok(cells.includes(`\`${s}\``), `${s} is not in the Skills column`);
  // PACT-96 C15: the rendered rules file tells the agent to read and follow a skill it can't invoke, with no wait, and the preset keeps no per-skill workaround.
  assert.match(text.replace(/\s+/g, ' '), /\*\*A skill I can't invoke\.\*\* .*?find its SKILL\.md, first in my skills folder, then in the installed plugins' `skills\/`\. .*?no wait, no checkpoint and no hand-over line/);
  assert.doesNotMatch(text, /read its SKILL\.md from the pstack plugin/);
});

// #183 T4a C2: a person's configuration wins whole; the default is never merged in.
test('with a person\'s configuration, the render is the same whether or not the default is there to read', t => {
  const h = homeWith(t, { schema: 1, settings: { 'usage-pause': 90 } });
  const without = render(t, h);
  const withDefault = render(t, h, join(REPO, DEFAULT_CONFIG_DIR));
  assert.equal(without.failed, false, without.lines.join('\n'));
  assert.deepEqual(withDefault.lines, without.lines);
  assert.deepEqual(withDefault.bytes, without.bytes);
  assert.match(without.lines.join('\n'), /^CONFIG user [0-9a-f]{64}$/m);
});

// #183 C1: the default folder the installer stages is read under the renderer's read rules; a default that can't be read refuses, and never falls back to the pact's plain text.
{
  const base = () => ({ def: join(REPO, DEFAULT_CONFIG_DIR) });
  const run = (d, t) => {
    const r = render(t, tempDir(t, 'pact-default-home-'), d.def);
    if (r.failed) assert.equal(r.bytes, null, 'a refused render writes no rules file');
    return moduleResult(r.code, r.stdout);
  };
  const emptyDir = t => tempDir(t, 'pact-default-empty-');
  const rows = [
    { id: 'missing', plant: () => ({ def: null }), fails: ['default-config'], says: /the pact's default configuration is missing/, why: 'no config.json in the default folder' },
    { id: 'block-missing', plant: () => ({ def: 'block' }), fails: ['block-file'], says: /builder\/default-config\/blocks\/tiers\.md/, why: 'the default names a block its folder does not hold, read under the default folder' },
    { id: 'workflow-missing', plant: () => ({ def: 'workflow' }), fails: ['block-file'], says: /builder\/default-config\/blocks\/workflow-software-delivery\.md/, why: 'the default names a workflow block its folder does not hold, read under the default folder' },
  ];
  const resolve = (d, t) => {
    if (d.def === null) return { def: emptyDir(t) };
    if (d.def === 'block' || d.def === 'workflow') {
      const dir = emptyDir(t);
      cpSync(join(REPO, DEFAULT_CONFIG_DIR, 'config.json'), join(dir, 'config.json'));
      if (d.def === 'workflow') {
        mkdirSync(join(dir, 'blocks'), { recursive: true });
        for (const f of ['tiers.md', 'sensitive.md', 'cost-limits.md']) cpSync(join(REPO, DEFAULT_CONFIG_DIR, 'blocks', f), join(dir, 'blocks', f));
      }
      return { def: dir };
    }
    return d;
  };
  test('default folder: base passes', t => assertPasses(run(resolve(base(), t), t)));
  for (const r of rows) test(`default folder: ${r.id}`, t => assertFails(run(resolve(r.plant(base()), t), t), r.fails, r.says));
  test('default folder: base passes after the rows', t => assertPasses(run(resolve(base(), t), t)));
}

// #183 C5: D4's bad cases, each refused by the renderer (config-skills), and alike, in the same words, by the page's checker and the builder.
{
  const entry = (over = {}) => ({ repo: 'someone/skills', commit: PIN, paths: ['skills/one'], ...over });
  const withSkills = skills => doc => ({ ...doc, skills });
  // The base names exactly 100 paths, the most D4 allows.
  const base = () => ({ schema: 1, skills: [entry({ paths: Array.from({ length: 98 }, (_, i) => `skills/k${i}`) }), entry({ repo: 'other/more', commit: 'b'.repeat(40), paths: ['three', 'four'] })] });
  const builderWith = (t, skills) => {
    const dir = tempDir(t, 'pact-default-builder-');
    writeFileSync(join(dir, 'builder.json'), JSON.stringify({ schema: 1, skills }));
    return join(dir, 'builder.json');
  };
  const run = (doc, t) => {
    const r = render(t, homeWith(t, doc));
    const page = skillsProblems(doc.skills);
    const renderer = r.lines.filter(l => l.startsWith('FAIL config-skills: ')).map(l => l.replace(/^FAIL config-skills: \.pact\/config\.json: /, ''));
    const builder = checkBuilder(REPO, builderWith(t, doc.skills)).refusals.filter(m => /^skills/.test(m));
    assert.deepEqual(renderer, page, "the renderer's words differ from the page's checker");
    assert.deepEqual(builder, page, "the builder's words differ from the page's checker");
    return moduleResult(r.code, r.stdout);
  };
  const rows = [
    { id: 'not-a-list', plant: withSkills({ repo: 'a/b' }), fails: ['config-skills'], why: 'skills is a list' },
    { id: 'extra-key', plant: withSkills([entry({ ref: 'main' })]), fails: ['config-skills'], why: 'an entry holds repo, commit and paths only' },
    { id: 'no-commit', plant: withSkills([{ repo: 'a/b', paths: ['x'] }]), fails: ['config-skills'], why: 'every key is needed' },
    { id: 'repo-no-owner', plant: withSkills([entry({ repo: 'skills' })]), fails: ['config-skills'], why: 'repo is owner/name' },
    { id: 'repo-url', plant: withSkills([entry({ repo: 'github.com/a/b' })]), fails: ['config-skills'], why: 'a host is not owner/name' },
    { id: 'repo-owner-dash', plant: withSkills([entry({ repo: '-someone/skills' })]), fails: ['config-skills'], why: 'an owner a git command could read as an option' },
    { id: 'repo-only-dots', plant: withSkills([entry({ repo: 'someone/..' })]), fails: ['config-skills'], why: 'a name of only dots is no repo' },
    { id: 'repo-dot-git', plant: withSkills([entry({ repo: 'someone/skills.GIT' })]), fails: ['config-skills'], why: 'a .git ending would let one repo pass as two' },
    { id: 'repo-twice-any-case', plant: withSkills([entry(), entry({ repo: 'Someone/Skills', paths: ['other'] })]), fails: ['config-skills'], why: 'one entry per repo, compared without case' },
    { id: 'short-commit', plant: withSkills([entry({ commit: PIN.slice(1) })]), fails: ['config-skills'], why: 'a full 40-hex commit' },
    { id: 'upper-commit', plant: withSkills([entry({ commit: PIN.toUpperCase() })]), fails: ['config-skills'], why: 'lowercase hex only' },
    { id: 'branch-commit', plant: withSkills([entry({ commit: 'main' })]), fails: ['config-skills'], why: 'a branch is no pin' },
    { id: 'no-paths', plant: withSkills([entry({ paths: [] })]), fails: ['config-skills'], why: 'an entry names at least one path' },
    { id: 'dot-dot', plant: withSkills([entry({ paths: ['skills/../x'] })]), fails: ['config-skills'], why: 'no .. segment' },
    { id: 'dot', plant: withSkills([entry({ paths: ['./x'] })]), fails: ['config-skills'], why: 'no . segment' },
    { id: 'absolute', plant: withSkills([entry({ paths: ['/x'] })]), fails: ['config-skills'], why: 'an empty first segment is an absolute path' },
    { id: 'backslash', plant: withSkills([entry({ paths: ['skills\\x'] })]), fails: ['config-skills'], why: 'a backslash is no segment character' },
    { id: 'inner-dash', plant: withSkills([entry({ paths: ['-skills/x'] })]), fails: ['config-skills'], why: 'no segment a git command could read as an option' },
    { id: 'hidden-name', plant: withSkills([entry({ paths: ['skills/.x'] })]), fails: ['config-skills'], why: 'the name does not start with a dot' },
    { id: 'dash-name', plant: withSkills([entry({ paths: ['skills/-x'] })]), fails: ['config-skills'], why: 'the name does not start with a dash' },
    { id: 'name-twice-any-case', plant: withSkills([entry({ paths: ['a/x', 'b/X'] })]), fails: ['config-skills'], why: 'two paths that would install under one name' },
    { id: 'too-many', plant: doc => ({ ...doc, skills: [...doc.skills, entry({ repo: 'third/one', paths: ['one-more'] })] }), fails: ['config-skills'], says: /skills names more than 100 paths in all/, why: 'at most 100 paths, across entries' },
  ];
  test('skills checks: base passes', t => assertPasses(run(base(), t)));
  for (const r of rows) test(`skills checks: ${r.id}`, t => assertFails(run(r.plant(base()), t), r.fails, r.says));
  test('skills checks: base passes after the rows', t => assertPasses(run(base(), t)));
}

// #183 T4a C7
test('the page loads a builder file\'s skills, and saves them unchanged in builder.json and config.json', t => {
  const dir = tempDir(t, 'pact-default-builder-');
  const file = join(dir, 'builder.json');
  writeFileSync(file, JSON.stringify({ schema: 1, skills: SKILLS }));
  assert.deepEqual(checkBuilder(REPO, file).refusals, []);
  const out = onPage(buildPage(REPO, PAGE, file), `(() => { const s = initialState(); return { kept: JSON.parse(builderWith(null, s).text).skills, config: JSON.parse(buildFiles(s).find(f => f.path === 'config.json').text).skills, problems: problems(s) }; })()`);
  assert.deepEqual(out.kept, SKILLS);
  assert.deepEqual(out.config, SKILLS);
  assert.deepEqual(out.problems, []);
});

// #PACT-148 C1: generic narrow-reading guidance with no hardcoded label definitions and reopen offer across all presets.
test('sensitive block compiles generic narrow-reading guidance without hardcoded label meanings and presets use reopen offer', () => {
  const def = compileSensitive(DEFAULT_PARTS).replace(/\s+/g, ' ');
  assert.match(def, /That is the sensitive route\. Read each label on that list narrowly and literally — direct work on that surface, not tangential local logic\./);
  assert.doesNotMatch(def, /think it sensitive otherwise|A flag|input validation|auth means|crypto means|data migrations means/);
  assert.match(def, /Only when the work matches a label on that list, say which label it matches and why/);

  const custom = compileSensitive({ ...DEFAULT_PARTS, sensitive: { ...DEFAULT_PARTS.sensitive, items: ['payments', 'constructor'] } }).replace(/\s+/g, ' ');
  assert.match(custom, /sensitive work is payments and constructor: thorough/);
  assert.match(custom, /Read each label on that list narrowly and literally — direct work on that surface, not tangential local logic\./);
  assert.doesNotMatch(custom, /\[native code\]|Object/);

  const presetFiles = readdirSync(join(REPO, 'builder', 'presets')).filter(f => f.endsWith('.json')).sort();
  assert.equal(presetFiles.length, 6);
  for (const f of presetFiles) {
    const preset = JSON.parse(readFileSync(join(REPO, 'builder', 'presets', f), 'utf8'));
    const row = preset.costLimits.find(r => r.cost === 'Review rounds');
    assert.match(row?.atLimit ?? '', /a high security finding is an offer to me to reopen the stage$/, f);
  }
});
