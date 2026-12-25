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
import { buildPage, checkBuilder } from '../../builder/build.mts';
import { DEFAULT_DIR_REL, DEFAULT_PRESET_REL, defaultFiles, defaultUpToDate } from '../../builder/default-config.mts';
import { skillsProblems } from '../../builder/parts.mjs';
import { builderWith } from '../../builder/save-core.mts';
import { DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_NAME } from '../install-core.mts';
import { runCore } from './gate-run.mts';
import { SENSITIVE_OWN } from '../shared.mts';
import { gateCode } from './gate-files.mts';
import { type Row, REPO, assertFails, assertPasses, moduleResult } from './text.mts';
import { tempDir } from './tree.mts';

const PAGE = readFileSync(join(REPO, 'builder', 'scriptorium.html'), 'utf8');
const SCRIPT_RE = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
const PIN = 'a'.repeat(40);
const SKILLS = [{ repo: 'someone/skills', commit: PIN, paths: ['skills/one', 'skills/two'] }, { repo: 'other/more', commit: 'b'.repeat(40), paths: ['three'] }];
// PACT-96: the default names its skills on the stages only; no skill sources.
const STAGE_SKILLS = ['grill-with-docs', 'grimoire:eagle-eye', 'impeccable', 'diagnosing-bugs', 'arena', 'spec-driven-development', 'planning-and-task-breakdown', 'test-driven-development', 'incremental-implementation', 'browser-testing-with-devtools', 'pr', 'shipping-and-launch', 'documentation-and-adrs'];

/** A throwaway clone-shaped root holding what the builder and the generator read, with `mutate` applied. */
function root(t, mutate: any = () => {}) {
  const r = tempDir(t, 'pact-default-root-');
  for (const d of ['pact', 'examples', 'harnesses', join('docs', 'brand'), 'builder']) cpSync(join(REPO, d), join(r, d), { recursive: true });
  cpSync(join(REPO, 'gates'), join(r, 'gates'), { recursive: true, filter: gateCode });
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
function render(t, home, def?) {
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
  assert.equal(defaultUpToDate(REPO), true, 'run node builder/default-config.mts');
  assert.equal(DEFAULT_CONFIG_NAME, JSON.parse(readFileSync(join(REPO, DEFAULT_PRESET_REL), 'utf8')).title, "the dry run names the default by the preset's title");
});

// #183 T4a C3
test('bad case: a stale copy of the default fails the generator\'s --check, and the generator rebuilds it', t => {
  const r = root(t);
  const gen = args => spawnSync(process.execPath, [join(r, 'builder', 'default-config.mts'), ...args], { encoding: 'utf8' });
  assert.equal(gen(['--check']).status, 0, 'a copied root starts up to date');
  const block = join(r, DEFAULT_DIR_REL, 'blocks', 'workflow-software-delivery.md');
  writeFileSync(block, readFileSync(block, 'utf8').replace('| Plan |', '| Plan, edited |'));
  const stale = gen(['--check']);
  assert.equal(stale.status, 1, stale.stdout + stale.stderr);
  assert.match(stale.stdout, /^builder\/default-config is out of date: run node builder\/default-config\.mts$/m);
  assert.equal(defaultUpToDate(r), false);
  assert.equal(gen([]).status, 0);
  assert.equal(gen(['--check']).status, 0, 'the rebuild leaves it up to date');
  // A stray file is stale too: the kit would install any block beside the default's.
  writeFileSync(join(r, DEFAULT_DIR_REL, 'blocks', 'stray.md'), 'stray\n');
  assert.equal(gen(['--check']).status, 1, 'a stray block passes --check');
  assert.equal(gen([]).status, 0);
  assert.equal(gen(['--check']).status, 0, 'the rebuild removes the stray block');
});

// #183 T4a C4; PACT-169 C7: the page, set to the preset taken whole, is at the default configuration: it saves the default as its base
// and its skill sources, and nothing else, and the default it compares with is what the generator writes.
test('the page saves for the default preset the default as its base alone, and compares with the files the generator writes, with and without skills', t => {
  const withSkills = root(t, withPresetSkills(SKILLS));
  for (const r of [REPO, withSkills]) {
    const page = buildPage(r, PAGE);
    const saved = onPage(page, `(() => { const s = initialState(); const p = PACT.presets.find(p => p.id === 'level-3-full'); takePreset(s, p, presetPicks(p)); return buildFiles(s); })()`);
    const files = defaultFiles(r);
    const config = JSON.parse(files[0].text);
    assert.deepEqual(saved.map(f => ({ path: f.path, text: f.text })), [{ path: 'config.json', text: `${JSON.stringify({ schema: 1, base: 'default', ...(config.skills ? { skills: config.skills } : {}) }, null, 2)}
` }]);
    const d = onPage(page, 'PACT.defaultConfig');
    assert.deepEqual(Object.keys(d.blocks), config.edits.map(e => e.mark));
    for (const e of config.edits) assert.equal(`${d.blocks[e.mark]}
`, files.find(f => f.path === `blocks/${e.file}`).text);
    for (const w of config.workflows) assert.equal(d.workflows[w.id], files.find(f => f.path === `blocks/${w.file}`).text);
    assert.deepEqual(d.sensitive, config.sensitive ?? null);
  }
  assert.deepEqual(JSON.parse(defaultFiles(withSkills)[0].text).skills, SKILLS);
});

// PACT-96 C1, C2, C3: the preset is accepted whole; it carries no skill sources, and the default edits tiers, workflow, sensitive and cost-limits and lists no skills.
// PACT-376 C1: its sensitive key differs from the rules text's own route only in the efforts it names per harness.
test('the preset passes the builder check, holds no skills key, and the default edits tiers, workflow, sensitive and cost-limits, and lists no skills', () => {
  const preset = JSON.parse(readFileSync(join(REPO, DEFAULT_PRESET_REL), 'utf8'));
  assert.equal(Object.hasOwn(preset, 'skills'), false, 'the preset names skill sources');
  assert.deepEqual(checkBuilder(REPO, join(REPO, DEFAULT_PRESET_REL)).refusals, []);
  const config = JSON.parse(readFileSync(join(REPO, DEFAULT_DIR_REL, 'config.json'), 'utf8'));
  assert.deepEqual(config.edits.map(e => e.mark), ['tiers', 'cost-limits']);
  assert.deepEqual(config.sensitive, { ...SENSITIVE_OWN, build: `${SENSITIVE_OWN.build} (claude: medium, codex: medium, antigravity: high)` });
  assert.deepEqual(config.workflows, [{ id: 'software-delivery', file: 'workflow-software-delivery.md' }]);
  assert.equal(Object.hasOwn(config, 'skills'), false);
});

// PACT-96 S1, C1: the owner's tiers.
test('the default config\'s tiers set each tier\'s plan and build', () => {
  const block = name => readFileSync(join(REPO, DEFAULT_DIR_REL, 'blocks', `${name}.md`), 'utf8');
  assert.match(block('tiers'), /\| \*\*Standard\*\* \| Needs a short spec \| planning model, medium \| executor model, medium \(claude: low, codex: medium, antigravity: high\) \|/);
  assert.match(block('tiers'), /\| \*\*Quick\*\* \| [^|]+ \| planning model, low \| executor model, medium \(claude: low, codex: medium, antigravity: high\) \|/);
  assert.match(block('tiers'), /\| \*\*Thorough\*\* \| [^|]+ \| planning model, high \| executor model, medium \(claude: medium, codex: medium, antigravity: high\) \|/);
  // #PACT-366 C2: a stage's own cell can override the tier's effort in the workflow.
  assert.match(block('workflow-software-delivery'), /^\| Build \|(?: executor model, medium \(claude: low, codex: medium, antigravity: high\) \|){2}(?: executor model, medium \(claude: medium, codex: medium, antigravity: high\) \|){2}/m);
});

// #183 T4a C1, PACT-96: the default's workflow carries each stage skill in its Skills column.
test('with no configuration of the person\'s, the default renders, and its workflow names each stage skill in the "Skills, and when" column', t => {
  const r = render(t, tempDir(t, 'pact-default-home-'), join(REPO, DEFAULT_CONFIG_DIR));
  assert.equal(r.failed, false, r.lines.join('\n'));
  assert.match(r.lines.join('\n'), /^CONFIG default [0-9a-f]{64}$/m);
  const playbook = r.workflows.get('workflow-software-delivery.md');
  assert.ok(playbook, 'the default render emits workflow-software-delivery.md');
  const header = playbook.split('\n').find(l => l.startsWith('| Stage |'));
  const col = header.split('|').map(c => c.trim()).indexOf('Skills, and when');
  assert.ok(col > 0, header);
  const cells = playbook.split('\n').filter(l => /^\| (Plan|Design|Build|Test|Deploy|Maintain) \|/.test(l)).map(l => l.split('|')[col]).join(' ');
  for (const s of STAGE_SKILLS) assert.ok(cells.includes(`\`${s}\``), `${s} is not in the Skills column`);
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
  const rows: Row[] = [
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
        for (const f of ['tiers.md', 'cost-limits.md']) cpSync(join(REPO, DEFAULT_CONFIG_DIR, 'blocks', f), join(dir, 'blocks', f));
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
    assert.deepEqual(renderer, page, "the renderer's words differ from the page's checker");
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
  // The builder calls the page's checker, so one bad case shows the call.
  test("bad case: the builder refuses a bad skills list in the page checker's words", t => {
    const bad = [entry({ commit: 'main' })];
    const page = skillsProblems(bad);
    assert.equal(page.length, 1);
    assert.deepEqual(checkBuilder(REPO, builderWith(t, bad)).refusals.filter(m => /^skills/.test(m)), page);
  });
}

// #183 T4a C7
test('the page loads a builder file\'s skills, and saves them unchanged in builder.json and config.json', t => {
  const dir = tempDir(t, 'pact-default-builder-');
  const file = join(dir, 'builder.json');
  writeFileSync(file, JSON.stringify({ schema: 1, skills: SKILLS }));
  assert.deepEqual(checkBuilder(REPO, file).refusals, []);
  const out = onPage(buildPage(REPO, PAGE, file), `(() => { const s = initialState(); return { half: builderHalf(s), files: buildFiles(s), config: JSON.parse(buildFiles(s).find(f => f.path === 'config.json').text).skills, problems: problems(s) }; })()`);
  assert.deepEqual(JSON.parse(builderWith(null, out.half, out.files).text).skills, SKILLS);
  assert.deepEqual(out.config, SKILLS);
  assert.deepEqual(out.problems, []);
});

