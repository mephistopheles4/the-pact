// The base key (PACT-169): a person's configuration with "base": "default"
// takes each section it leaves alone from the pact's default configuration,
// read beside it on a home install, and a block that copies the default's is
// named. Driven through the renderer as the install runs it; the install's
// side (record, staleness, dry run) is in install-core.test.mts.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_CONFIG_DIR } from '../install-core.mts';
import { runCore } from './gate-run.mts';
import { REPO, assertFails, assertPasses, moduleResult } from './text.mts';
import { tempDir } from './tree.mts';

const DEF = join(REPO, DEFAULT_CONFIG_DIR);
const defBlock = name => readFileSync(join(DEF, 'blocks', name));

/** Render the pact's source against `home`, with the default folder `def` when given. */
function render(t, home, def?) {
  const out = tempDir(t, 'pact-base-out-');
  const r = runCore('render', [join(REPO, 'pact', 'rules.md'), out, home, ...(def ? [def] : [])]);
  let text = null;
  const workflows = new Map();
  try {
    text = readFileSync(join(out, 'CLAUDE.md'), 'utf8');
    for (const f of readdirSync(out).filter(n => n.startsWith('workflow-'))) workflows.set(f, readFileSync(join(out, f), 'utf8'));
  } catch {}
  return { ...r, text, workflows, all: r.lines.join('\n') };
}

/** A home folder with .pact/config.json holding `doc` and .pact/blocks/<name> holding each block. */
function homeWith(t, doc, blocks = {}) {
  const h = tempDir(t, 'pact-base-home-');
  mkdirSync(join(h, '.pact', 'blocks'), { recursive: true });
  writeFileSync(join(h, '.pact', 'config.json'), typeof doc === 'string' ? doc : JSON.stringify(doc));
  for (const [name, bytes] of Object.entries<any>(blocks)) writeFileSync(join(h, '.pact', 'blocks', name), bytes);
  return h;
}

/** A copy of the pact's default folder, with `mutate` applied to it. */
function defaultCopy(t, mutate: (...args: any[]) => any = () => {}) {
  const d = tempDir(t, 'pact-base-def-');
  cpSync(DEF, d, { recursive: true });
  mutate(d);
  return d;
}

const digestOf = r => /^DIGEST ([0-9a-f]{12})$/m.exec(r.all)?.[1];
const BASE = { schema: 1, base: 'default' };

// C1: an untouched section comes from the default, its block read from the default folder, and a change to the default reaches the render and the digest.
test('with base and no edits, each section is the default\'s, read from the default folder, and a changed default block changes the render and the digest', t => {
  const home = homeWith(t, BASE);
  const r = render(t, home, DEF);
  assert.equal(r.failed, false, r.all);
  assert.match(r.all, /^CONFIG user [0-9a-f]{64}$/m);
  assert.match(r.all, /^BASE default [0-9a-f]{64}$/m);
  assert.match(r.all, /^EDIT tiers replace [0-9a-f]{64} tiers\.md default$/m);
  assert.match(r.all, /^SENSITIVE set default$/m);
  assert.match(r.all, /^WORKFLOW software-delivery workflow-software-delivery\.md [0-9a-f]{64} [0-9a-f]{64} default$/m);
  assert.ok(r.text.includes(defBlock('tiers.md').toString('utf8').split('\n')[2]), 'the default\'s first tiers row is in the render');
  assert.match(r.text, /Parts edited: tiers \(default\)\./);
  assert.match(r.text, /with the pact's default as its base/);
  // The default's own copy never holds the sensitive-work list; the render adds it (PACT-374).
  const block = defBlock('workflow-software-delivery.md').toString('utf8');
  assert.doesNotMatch(block, /\*\*Sensitive work:/);
  const [before, list] = r.workflows.get('workflow-software-delivery.md').split(/^(\*\*Sensitive work:.*\n\n)/m);
  assert.match(list, /auth, crypto and data migrations,/);
  assert.equal(r.workflows.get('workflow-software-delivery.md').replace(list, ''), block);
  assert.ok(block.startsWith(`${before}| Stage |`), 'straight above the stage table');
  // The same render as the default alone, but for the notice.
  const alone = render(t, tempDir(t, 'pact-base-none-'), DEF);
  const body = s => s.replace(/\*\*Configuration in effect\.\*\*[^\n]*\n[^\n]*\n/, '');
  assert.equal(body(r.text), body(alone.text));
  const changed = defaultCopy(t, d => writeFileSync(join(d, 'blocks', 'tiers.md'), defBlock('tiers.md').toString('utf8').replace('Needs a short spec', 'Needs a short spec (changed)')));
  const after = render(t, home, changed);
  assert.equal(after.failed, false, after.all);
  assert.match(after.text, /\| Needs a short spec \(changed\) \|/);
  assert.notEqual(digestOf(after), digestOf(r));
  // A default that sets a sensitive key passes it on.
  const withKey = defaultCopy(t, d => {
    const c = JSON.parse(readFileSync(join(d, 'config.json'), 'utf8'));
    writeFileSync(join(d, 'config.json'), JSON.stringify({ ...c, sensitive: { items: ['auth', 'payments'], tier: 'Thorough', plan: 'planning model, high', build: 'executor model, medium' } }));
  });
  const keyed = render(t, home, withKey);
  assert.equal(keyed.failed, false, keyed.all);
  assert.match(keyed.all, /^SENSITIVE set default$/m);
  assert.match(keyed.workflows.get('workflow-software-delivery.md'), /^\*\*Sensitive work:\*\* auth and payments, and any label/m);
});

// C2: the person's edits for a mark replace all the default's for it, whatever their op; sensitive and a workflow id do the same.
test('with base, the person\'s own edit, sensitive key and workflow win over the default\'s, and the rest stay the default\'s', t => {
  const mine = Buffer.from('# Mine\n\nMy own playbook.\n');
  const sensitive = { items: ['auth'], tier: 'Thorough', plan: 'planning model, high', build: 'planning model, high' };
  const home = homeWith(t, { ...BASE, edits: [{ mark: 'tiers', op: 'remove' }], sensitive, workflows: [{ id: 'software-delivery', file: 'mine.md' }] }, { 'mine.md': mine });
  // A default that edits a second part, so one part is the person's and one stays the default's.
  const two = defaultCopy(t, d => {
    const c = JSON.parse(readFileSync(join(d, 'config.json'), 'utf8'));
    writeFileSync(join(d, 'config.json'), JSON.stringify({ ...c, edits: [...c.edits, { mark: 'cost-limits', op: 'replace', file: 'cost-limits.md' }] }));
    writeFileSync(join(d, 'blocks', 'cost-limits.md'), '| Cost | Counted as | Limit | At the limit |\n| --- | --- | --- | --- |\n| Hardening | Guards | 0 | A note |\n');
  });
  const r = render(t, home, two);
  assert.equal(r.failed, false, r.all);
  assert.match(r.all, /^EDIT tiers remove$/m);
  assert.match(r.all, /^EDIT cost-limits replace [0-9a-f]{64} cost-limits\.md default$/m);
  assert.match(r.all, /^SENSITIVE set$/m);
  // The person's list renders, not the pact's own.
  assert.match(r.workflows.get('workflow-website.md'), /^\*\*Sensitive work:\*\* auth, and any label/m);
  assert.match(r.all, /^WORKFLOW software-delivery mine\.md [0-9a-f]{64} [0-9a-f]{64}$/m);
  assert.equal(r.workflows.get('workflow-software-delivery.md'), mine.toString('utf8'));
  assert.match(r.text, /Parts edited: tiers \(remove\), cost-limits \(default\)\./);
  assert.doesNotMatch(r.text, /\| \*\*Standard\*\* \|/, 'the tiers table is removed, not the default\'s');
});

// C3: without base, a person's file still wins whole, with or without the default folder.
test('without base, the render is the same whether or not the default is there to read', t => {
  const home = homeWith(t, { schema: 1, edits: [{ mark: 'moves', op: 'remove' }] });
  const without = render(t, home);
  const withDefault = render(t, home, DEF);
  assert.equal(without.failed, false, without.all);
  assert.deepEqual(withDefault.lines, without.lines);
  assert.equal(withDefault.text, without.text);
  assert.doesNotMatch(without.all, /^BASE /m);
});

// C6, the renderer's half: a person's replace block that is byte for byte the default's is named, with or without base.
test('a replace block equal to the default\'s is named SAME-AS-DEFAULT, with or without base; a different one is not', t => {
  const edits = [{ mark: 'tiers', op: 'replace', file: 'tiers.md' }];
  for (const doc of [{ schema: 1, edits }, { ...BASE, edits }]) {
    const same = render(t, homeWith(t, doc, { 'tiers.md': defBlock('tiers.md') }), DEF);
    assert.equal(same.failed, false, same.all);
    assert.match(same.all, /^SAME-AS-DEFAULT tiers$/m);
    const other = render(t, homeWith(t, doc, { 'tiers.md': Buffer.from('| Tier | Fits | Plan | Build |\n| --- | --- | --- | --- |\n') }), DEF);
    assert.equal(other.failed, false, other.all);
    assert.doesNotMatch(other.all, /^SAME-AS-DEFAULT /m);
  }
  // No default folder, no note.
  const none = render(t, homeWith(t, { schema: 1, edits }, { 'tiers.md': defBlock('tiers.md') }));
  assert.doesNotMatch(none.all, /^SAME-AS-DEFAULT /m);
});

// C4: one bad case per new check.
{
  const run = (c, t) => {
    const r = render(t, homeWith(t, c.doc), c.def === undefined ? DEF : c.def(t));
    if (r.failed) assert.equal(r.text, null, 'a refused render writes no rules file');
    return moduleResult(r.code, r.stdout);
  };
  const base = () => ({ doc: BASE });
  const rows = [
    { id: 'base-value', plant: () => ({ doc: { schema: 1, base: 'pact' } }), fails: ['config-base'], says: /base must be "default"/, why: 'the one base there is' },
    { id: 'base-no-default-folder', plant: () => ({ doc: BASE, def: () => null }), fails: ['config-base'], says: /no default folder to read/, why: 'a render that reads no default cannot honour base' },
    { id: 'default-extra-key', plant: () => ({ doc: BASE, def: t => defaultCopy(t, d => writeFileSync(join(d, 'config.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(DEF, 'config.json'), 'utf8')), commands: [] }))) }), fails: ['default-config'], says: /not schema, sensitive, edits or workflows/, why: 'a default key the merge does not know' },
    { id: 'default-missing', plant: () => ({ doc: BASE, def: t => tempDir(t, 'pact-base-empty-') }), fails: ['default-config'], says: /the pact's default configuration is missing/, why: 'base with no default to read' },
  ];
  test('base checks: base passes', t => assertPasses(run(base(), t)));
  for (const r of rows) test(`base checks: ${r.id}`, t => assertFails(run(r.plant(), t), r.fails, r.says));
  test('base checks: base passes after the rows', t => assertPasses(run(base(), t)));
}

// Build pick on S1/C4 (spec r3): a project install reads only the home file's values, so base is taken and changes nothing there:
// no default is read, no section is named as the default's, and the project file renders as it does without base.
test('a project install takes a home file with base and reads no default', t => {
  const proj = tempDir(t, 'pact-base-proj-');
  mkdirSync(join(proj, '.claude'));
  writeFileSync(join(proj, '.claude', 'pact-config.json'), '{"schema": 1, "settings": {"usage-pause": 50}}\n');
  const run = doc => {
    const out = tempDir(t, 'pact-base-proj-out-');
    const r = runCore('render', ['project', out, homeWith(t, doc), proj]);
    return { ...r, all: r.lines.join('\n'), bytes: readFileSync(join(out, 'pact-project.md')) };
  };
  const base = run(BASE);
  assert.equal(base.failed, false, base.all);
  assert.doesNotMatch(base.all, /^BASE |\bdefault$/m);
  assert.deepEqual(base.bytes, run({ schema: 1 }).bytes, 'the same project file as without base');
});
