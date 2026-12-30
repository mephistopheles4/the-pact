// The install's smoke set (#140): its happy path, end to end, against a
// throwaway git repo built from this tree and a throwaway --home folder. These
// cases moved here, unchanged, from install.test.mts, so a payload change can
// run them without the whole install tier. Never touches ~/.claude.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyBoundInProcess, git, home, install, installInProcess, listTree, makeRepo, NPM_HOOK, refused, renderedHash, sharedRepo, total, WIN } from './install-harness.mts';
import { treeHash } from '../deps.mts';
import { parseKnown } from '../harnesses.mts';
import { forClaude, lowestRulesCap, REPO, underRulesCap } from './text.mts';

// #261 C7
test('dry run on a clean tree passes and shows Node, the check and the gate', t => {
  const repo = sharedRepo();
  // PACT-303: the harness's repos plant npm over; without it every install runs the real npm and the gate triples.
  assert.ok(!readFileSync(join(repo, 'gates', 'deps.mts'), 'utf8').includes(NPM_HOOK), 'the shared repo plants npm over');
  const h = home(t);
  const r = install(repo, h);
  assert.equal(r.code, 0, r.out);
  const commit = git(repo, 'rev-parse', 'HEAD').trim();
  assert.match(r.stdout, new RegExp(`^Install from commit ${commit} into `, 'm'));
  assert.match(r.stdout, /^Working tree: clean$/m);
  const line = r.stdout.split('\n').find(l => l.includes(' --apply --commit '));
  assert.ok(line.includes(`--home '${h}' --apply --commit ${commit}`), r.out);
  assert.ok(line.trim().startsWith(WIN ? '$env:NODE_OPTIONS = $null; node gates/install.mjs' : 'env -u NODE_OPTIONS node gates/install.mjs'), r.out);
  assert.deepEqual(listTree(h), ['.claude'], 'a dry run writes nothing');
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /^Node:.+ \(v\d+\.\d+\.\d+\)$/m);
  assert.doesNotMatch(r.stdout, /^Pinned check/m);
  assert.match(r.stdout, /^seam-a\| RESULT: pass$/m);
  assert.match(r.stdout, /^Check: passed on commit [0-9a-f]{40}$/m);
  assert.match(r.stdout, /^Gate: no gate recorded at the last install$/m);
  assert.doesNotMatch(r.stdout, /not content-checked until #33/);
  assert.match(
    r.stdout,
    /^Not checked: what the pact's files say\. The gate checks install mechanics only; vet the pact as you would any skill\.$/m,
  );
});

// #261 C3
// PACT-303: the one end-to-end install whose npm is the real one; every other repo the harness builds plants npm over.
// #PACT-142 C1, C3, and PACT-160 (Website installs by default): the rules stay well below the caps, every shipped playbook installs, and the kit keeps its unedited sources.
test('--apply installs today\'s agents and workflows byte for byte, records the gate, keeps the rules below the caps, and the next dry run has nothing to do', async t => {
  const repo = makeRepo(t, undefined, { npm: 'real' });
  // The hook check makes the packages check below evidence of npm ci: the stand-in would copy the same files.
  assert.ok(readFileSync(join(repo, 'gates', 'deps.mts'), 'utf8').includes(NPM_HOOK), 'this repo runs the real npm');
  const h = home(t);
  // The planted repo's dry run gives the hash, so the real npm runs for the apply and the last dry run alone (PACT-371).
  const hash = renderedHash(await installInProcess(sharedRepo(), h));
  const r = install(repo, h, { apply: true, extra: ['--rendered-hash', hash] });
  assert.equal(r.code, 0, r.out);
  assert.ok(existsSync(join(h, '.pact', 'deps', 'node_modules', 'yaml', 'package.json')), 'npm ci installed the packages');
  for (const f of readdirSync(join(repo, 'pact', 'agents'))) {
    assert.equal(readFileSync(join(h, '.claude', 'agents', f), 'utf8'), forClaude(readFileSync(join(repo, 'pact', 'agents', f), 'utf8')), f);
  }
  const manifest = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest), ['commit', 'digest', 'harnesses', 'config', 'files', 'entries', 'gate', 'deps']);
  assert.equal(manifest.commit, git(repo, 'rev-parse', 'HEAD').trim());
  // PACT-290: the packages' record names the lockfile they came from and the tree on disk.
  assert.deepEqual(manifest.deps, { lockfile: createHash('sha256').update(readFileSync(join(repo, 'pact', 'deps', 'package-lock.json'))).digest('hex'), tree: treeHash(join(h, '.pact', 'deps', 'node_modules')).hash });
  // #482: the default install records the window it set (C1).
  assert.deepEqual(manifest.entries.filter(e => e.key === 'autoCompactWindow').map(e => e.value), [400000]);
  assert.equal(JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).permissions.defaultMode, 'auto');
  const gatePaths = manifest.gate.map(g => g.path).sort();
  // Written out, so a stray gate file fails it; the four cores came with #155.
  // The Node install's gate is the gate folder alone (#153, S9). The tracker
  // author checker (#183, T2) is staged with it and never run by the install.
  assert.deepEqual(gatePaths, [
    'gates/audit.mts',
    'gates/contained.mts',
    'gates/deps.mts',
    'gates/harness-render.mts',
    'gates/harnesses.mts',
    'gates/install-antigravity.mts',
    'gates/install-backup.mts',
    'gates/install-codex.mts',
    'gates/install-core.mts',
    'gates/install-files.mts',
    'gates/install-guard.mts',
    'gates/install-hooks.mts',
    'gates/install-identity-core.mts',
    'gates/install-identity.mts',
    'gates/install-io.mts',
    'gates/install-json.mts',
    'gates/install-list.mts',
    'gates/install-renders.mts',
    'gates/install-request.mts',
    'gates/install-run.mts',
    'gates/install-settings.mts',
    'gates/install.mjs',
    'gates/launch-builder.mjs',
    'gates/paths.mts',
    'gates/plain-copy.mts',
    'gates/project-core.mts',
    'gates/project.mts',
    'gates/render-core.mjs',
    'gates/render.mts',
    'gates/review-core.mts',
    'gates/review.mts',
    'gates/seam-a-core.mts',
    'gates/seam-a.mts',
    'gates/settings-allowlist.json',
    'gates/shared.mts',
    'gates/strict-json.mts',
    'gates/tracker-authors-core.mts',
    'gates/tracker-authors.mts',
  ]);
  assert.ok(!listTree(h).some(f => /AGENTS/.test(f)), listTree(h).join('\n'));
  // #261 S5: the review file installs byte for byte, and the manifest lists it.
  assert.deepEqual(readFileSync(join(h, '.pact', 'review.md')), readFileSync(join(repo, 'pact', 'review.md')));
  assert.ok(manifest.files.some(f => f.path === '.pact/review.md'), JSON.stringify(manifest.files));
  assert.ok(!existsSync(join(h, '.claude', 'review.md')), 'the review file is never at the top of the Claude folder');
  // PACT-335 C3: the posting file installs beside it, byte for byte, and the manifest lists it.
  assert.deepEqual(readFileSync(join(h, '.pact', 'posting.md')), readFileSync(join(repo, 'pact', 'posting.md')));
  assert.ok(manifest.files.some(f => f.path === '.pact/posting.md'), JSON.stringify(manifest.files));
  assert.deepEqual(readFileSync(join(h, '.pact', 'tree-check.md')), readFileSync(join(repo, 'pact', 'tree-check.md')));
  for (const f of ['threat-model.md', 'article-layout.md']) assert.deepEqual(readFileSync(join(h, '.pact', 'references', f)), readFileSync(join(repo, 'pact', 'references', f)), f);
  // #280 C2: the poster is off by default, so neither its install path nor any other copy of it is in the home folder.
  assert.ok(existsSync(join(repo, 'pact', 'tools', 'poster.mts')), 'the control: the repo holds the poster');
  assert.ok(!existsSync(join(h, '.pact', 'tools', 'poster.mjs')) && !listTree(h).some(f => /poster/.test(f)), listTree(h).join('\n'));
  // scout installs as .claude/agents/scout.md from pact/agents/ (#262 S18).
  assert.equal(readFileSync(join(h, '.claude', 'agents', 'scout.md'), 'utf8'), forClaude(readFileSync(join(repo, 'pact', 'agents', 'scout.md'), 'utf8')));
  const rulesText = readFileSync(join(h, '.claude', 'CLAUDE.md'), 'utf8');
  const limit = lowestRulesCap(parseKnown(readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8')));
  assert.ok(underRulesCap(rulesText, limit), `rules too large: ${Buffer.byteLength(rulesText, 'utf8')} of ${limit}`);
  assert.match(rulesText, /\| Software Delivery \(default\) \|/);
  for (const w of ['software-delivery', 'social-media-post', 'website', 'article']) assert.ok(rulesText.includes(`\`~/.pact/workflows/${w}.md\``), w);
  assert.ok(readFileSync(join(h, '.pact', 'workflows', 'software-delivery.md'), 'utf8').includes('test-driven-development'), 'installed software-delivery carries level-3-full skills');
  for (const f of ['social-media-post.md', 'website.md', 'article.md']) assert.equal(readFileSync(join(h, '.pact', 'workflows', f), 'utf8'), readFileSync(join(repo, 'pact', 'workflows', f), 'utf8'));
  assert.equal(readFileSync(join(h, '.pact', 'builder', 'pact', 'workflows', 'software-delivery.md'), 'utf8'), readFileSync(join(repo, 'pact', 'workflows', 'software-delivery.md'), 'utf8'), 'kit copy remains unedited default source');
  const again = await installInProcess(repo, h);
  assert.equal(again.code, 0, again.out);
  assert.match(again.stdout, /^Gate: unchanged since the last install$/m);
  assert.match(again.stdout, /^Nothing to do\.$/m);
});

// #264: the cut drift cases, retargeted to a live file that still installs. A refused apply changes nothing (the repo's rule on cutting install cases).
test('bad case: a tampered or deleted live review file is drift, and --apply refuses and changes nothing', async t => {
  const repo = sharedRepo();
  const h = home(t);
  assert.equal((await applyBoundInProcess(repo, h)).code, 0);
  const live = join(h, '.pact', 'review.md');
  const tampered = `${readFileSync(live, 'utf8')}\n// tampered\n`;
  for (const [how, plant, held] of [
    ['changed', () => writeFileSync(live, tampered), () => readFileSync(live, 'utf8') === tampered],
    ['deleted', () => rmSync(live), () => !existsSync(live)],
  ] as [string, (...args: any[]) => any, (...args: any[]) => any][]) {
    plant();
    const dry = await installInProcess(repo, h);
    assert.equal(dry.code, 0, dry.out);
    assert.equal(total(dry, 'Drift'), 1, dry.out);
    assert.match(dry.stdout, new RegExp(`^ {2}\\.pact/review\\.md \\(${how} since the install\\)\\r?$`, 'm'), dry.out);
    refused(await applyBoundInProcess(repo, h), /installed files or settings entries changed since the last install/);
    assert.ok(held(), `${how}: a refused apply changes nothing`);
  }
});
