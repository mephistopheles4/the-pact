// PACT-429, the light effort: a tier's optional `light` cell and a stage on the light model, from the
// builder's parts through the renderer that installs them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_PARTS, acrossRows, compileParts, compilePlaybook, copyParts, dropFromCells, partsProblems, unknownInCells } from '../../builder/parts.mjs';
import { renderHarnesses, tierRows } from '../harness-render.mjs';
import { parseKnown, resolveHarnesses } from '../harnesses.mjs';
import { REPO } from './text.mts';

const KNOWN = parseKnown(readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8'));
const HARNESSES: any[] = resolveHarnesses({ known: KNOWN, own: [], home: '/home/me', platform: 'linux', inWorkTree: null });
const RULES = readFileSync(join(REPO, 'pact', 'rules.md'), 'utf8');

/** The default parts with `change` made to a copy. */
function partsWith(change: (p: any) => void): any {
  const p = copyParts(DEFAULT_PARTS);
  // The page and the build keep the default playbook's graph and workflowGraph one object.
  p.playbooks.find((pb: any) => pb.default).graph = p.workflowGraph;
  change(p);
  return p;
}
const errors = (p: any): string[] => partsProblems(p).filter((f: any) => f.level === 'error').map((f: any) => f.text);
const lightStage = (p: any) => { p.workflowGraph.stages.find((s: any) => s.id === 'maintain').model = 'light'; };
const software = (p: any): string => compilePlaybook(p.playbooks.find((pb: any) => pb.default), p);
/** The pact's rules with the tiers table `p` compiles to in place of their own. */
const tiersIn = (p: any): string => RULES.replace(compileParts(DEFAULT_PARTS).tiers, () => compileParts(p).tiers);

test('claim 5: with no light effort changed and no light stage, the tier table is byte for byte today\'s', () => {
  const today = compileParts(DEFAULT_PARTS).tiers;
  assert.ok(RULES.includes(today));
  assert.equal(today.split('\n')[0], '| Tier | Fits | Plan | Build |');
  for (const plain of ['light model, low', 'light model, low (claude: low, codex: low, antigravity: low)']) {
    const p = partsWith(x => { x.tiers[1].light = plain; });
    assert.deepEqual(errors(p), []);
    assert.equal(compileParts(p).tiers, today, plain);
  }
});

test('a light effort that is not plain low, or a stage on the light model, adds a Light column after Build', () => {
  const p = partsWith(x => { x.tiers[1].light = 'light model, low (codex: medium)'; });
  assert.deepEqual(errors(p), []);
  const [head, , quick, standard] = compileParts(p).tiers.split('\n');
  assert.equal(head, '| Tier | Fits | Plan | Build | Light |');
  assert.match(quick, /\| light model, low \|$/);
  assert.match(standard, /\| light model, low \(codex: medium\) \|$/);
  assert.match(compileParts(partsWith(lightStage)).tiers, /^\| Tier \| Fits \| Plan \| Build \| Light \|\n/);
  const other = partsWith(x => { x.playbooks.find((pb: any) => pb.id === 'website').graph.stages[0].model = 'light'; });
  assert.match(compileParts(other).tiers, /^\| Tier \| Fits \| Plan \| Build \| Light \|\n/, 'a stage of any playbook counts');
});

test('claim 6: a stage on the light model writes each tier\'s light effort into the playbook, and at the sensitive route its tier\'s', () => {
  const p = partsWith(x => {
    lightStage(x);
    x.tiers[1].light = 'light model, medium';
    x.tiers[2].light = 'light model, low (antigravity: high)';
  });
  assert.deepEqual(errors(p), []);
  const row = software(p).split('\n').find(l => l.startsWith('| Maintain |')) ?? '';
  assert.deepEqual(row.split('|').slice(2, 6).map(c => c.trim()), ['light model, low', 'light model, medium', 'light model, low (antigravity: high)', 'light model, low (antigravity: high)']);
});

test('claim 6: a light cell\'s own effort reaches the rules of the app it names, in each of the three apps', () => {
  for (const h of HARNESSES) {
    const p = partsWith(x => {
      for (const t of x.tiers) Object.assign(t, { plan: 'planning model, low', build: 'executor model, low' });
      x.sensitive.plan = 'planning model, low';
      x.sensitive.build = 'executor model, low';
      lightStage(x);
      x.tiers[0].light = `light model, low (${h.id}: high)`;
    });
    const { files } = renderHarnesses({ rules: RULES, agents: new Map(), commands: new Map(), harnesses: HARNESSES, workflows: [software(p)], ids: HARNESSES.map(x => x.id) });
    for (const x of HARNESSES) assert.equal(files.get(`rendered/${x.id}/rules.md`)?.includes(`Where a table cell names \`${x.id}\``), x.id === h.id, `${h.id} named, read in ${x.id}`);
    // The rules' own table is enough, with no playbook that has a light stage.
    const table = partsWith(x => {
      for (const t of x.tiers) Object.assign(t, { plan: 'planning model, low', build: 'executor model, low' });
      x.tiers[0].light = `light model, low (${h.id}: high)`;
    });
    const alone = renderHarnesses({ rules: tiersIn(table), agents: new Map(), commands: new Map(), harnesses: HARNESSES, workflows: [], ids: HARNESSES.map(x => x.id) });
    for (const x of HARNESSES) assert.equal(alone.files.get(`rendered/${x.id}/rules.md`)?.includes(`Where a table cell names \`${x.id}\``), x.id === h.id, `${h.id} named in the rules alone, read in ${x.id}`);
  }
});

const BAD_LIGHT: [string, unknown][] = [['an effort nobody takes', 'light model, ultra'], ['none', 'none'], ['a number', 3], ['an app named twice', 'light model, low (codex: low, codex: high)']];
for (const [name, light] of BAD_LIGHT) {
  test(`claim 6, bad light: ${name} is refused`, () => {
    assert.ok(errors(partsWith(x => { x.tiers[0].light = light; })).some(t => /^tier quick: light must be /.test(t)));
  });
}

test('bad stage: a model column the tiers do not have is refused, and the message names light', () => {
  assert.ok(errors(partsWith(x => { x.workflowGraph.stages[0].model = 'heavy'; })).some(t => /model must be .*light/.test(t)));
});

test('an app\'s own light effort is found when no app has that id, and leaves with the app', () => {
  const p = partsWith(x => { x.tiers[0].light = 'light model, low (gone: high)'; });
  assert.deepEqual(unknownInCells(p, ['claude']).filter(([, id]) => id === 'gone'), [['tiers', 'gone']]);
  dropFromCells(p, 'gone');
  assert.equal(p.tiers[0].light, 'light model, low');
});

test('the renderer reads the Light column when it is there, and warns on an effort an app does not take', () => {
  const p = partsWith(x => { x.tiers[0].light = 'light model, low (antigravity: max)'; });
  assert.deepEqual(tierRows(tiersIn(p)).map((r: any) => r.light), ['light model, low (antigravity: max)', 'light model, low', 'light model, low']);
  assert.ok(tierRows(RULES).every((r: any) => !Object.hasOwn(r, 'light')));
  const { warnings } = renderHarnesses({ rules: tiersIn(p), agents: new Map(), commands: new Map(), harnesses: HARNESSES });
  assert.deepEqual(warnings.filter((l: string) => l.includes('Light')), ['antigravity: its tables give Quick Light the effort max, which it does not take']);
});

test('the overview shows a Light row for each tier only when a table holds the column', () => {
  const column = (tier: object) => ({ id: 'claude', refusal: null, modelsLine: null, tiers: [tier], agents: null });
  const labels = (rows: { label: string }[]) => rows.map(r => r.label);
  assert.deepEqual(labels(acrossRows([column({ name: 'Quick', plan: 'a', build: 'b' })], [])), ['Models line', 'Quick, Plan', 'Quick, Build']);
  assert.deepEqual(acrossRows([column({ name: 'Quick', plan: 'a', build: 'b', light: 'light model, high' })], []).at(-1), { label: 'Quick, Light', cells: ['light model, high'] });
});
