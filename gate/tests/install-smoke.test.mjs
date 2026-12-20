// The install's smoke set (#140): its happy path, end to end, against a
// throwaway git repo built from this tree and a throwaway --home folder. These
// cases moved here, unchanged, from install.test.mjs, so a payload change can
// run them without the whole install tier. Never touches ~/.claude.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyBound, home, install, listTree, makeRepo, NPM_HOOK, refused, sharedRepo, total } from './install-harness.mjs';
import { parseKnown } from '../harnesses.mjs';
import { contractText, forClaude, lowestRulesCap, REPO, underRulesCap } from './text.mjs';

// #261 C7
test('dry run on a clean tree passes and shows Node, the check and the gate', t => {
  const repo = sharedRepo();
  // PACT-303: the harness's repos plant npm over; without it every install runs the real npm and the gate triples.
  assert.ok(!readFileSync(join(repo, 'gate', 'deps.mjs'), 'utf8').includes(NPM_HOOK), 'the shared repo plants npm over');
  const r = install(repo, home(t));
  assert.equal(r.code, 0, r.out);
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
test('--apply installs today\'s agents byte for byte, records the gate, and the next dry run sees no gate change', t => {
  const repo = makeRepo(t, root => writeFileSync(join(root, 'familiars', 'scout.contract.md'), contractText()), { npm: 'real' });
  // The hook check makes the packages check below evidence of npm ci: the stand-in would copy the same files.
  assert.ok(readFileSync(join(repo, 'gate', 'deps.mjs'), 'utf8').includes(NPM_HOOK), 'this repo runs the real npm');
  const h = home(t);
  const r = applyBound(repo, h);
  assert.equal(r.code, 0, r.out);
  assert.ok(existsSync(join(h, '.pact', 'deps', 'node_modules', 'yaml', 'package.json')), 'npm ci installed the packages');
  for (const f of readdirSync(join(repo, 'pact', 'agents'))) {
    assert.equal(readFileSync(join(h, '.claude', 'agents', f), 'utf8'), forClaude(readFileSync(join(repo, 'pact', 'agents', f), 'utf8')), f);
  }
  const manifest = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  const gatePaths = manifest.gate.map(g => g.path).sort();
  // Written out, so a stray gate file fails it; the four cores came with #155.
  // The Node install's gate is the gate folder alone (#153, S9). The tracker
  // author checker (#183, T2) and the owner's release command are staged with it and never run by the install.
  assert.deepEqual(gatePaths, [
    'gate/audit.mjs',
    'gate/contained.mjs',
    'gate/deps.mjs',
    'gate/harness-render.mjs',
    'gate/harnesses.mjs',
    'gate/install-core.mjs',
    'gate/install-identity.mjs',
    'gate/install-io.mjs',
    'gate/install-run.mjs',
    'gate/install.mjs',
    'gate/paths.mjs',
    'gate/project-core.mjs',
    'gate/project.mjs',
    'gate/release-promote.mjs',
    'gate/render-core.mjs',
    'gate/render.mjs',
    'gate/review-core.mjs',
    'gate/review.mjs',
    'gate/seam-a-core.mjs',
    'gate/seam-a.mjs',
    'gate/settings-allowlist.json',
    'gate/shared.mjs',
    'gate/strict-json.mjs',
    'gate/tracker-authors-core.mjs',
    'gate/tracker-authors.mjs',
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
  assert.deepEqual(readFileSync(join(h, '.pact', 'references', 'threat-model.md')), readFileSync(join(repo, 'pact', 'references', 'threat-model.md')));
  // #280 C2: the poster is off by default, so neither its install path nor any other copy of it is in the home folder.
  assert.ok(existsSync(join(repo, 'pact', 'tools', 'poster.mjs')), 'the control: the repo holds the poster');
  assert.ok(!existsSync(join(h, '.pact', 'tools', 'poster.mjs')) && !listTree(h).some(f => /poster/.test(f)), listTree(h).join('\n'));
  // scout installs as .claude/agents/scout.md from pact/agents/ (#262 S18); no contract ever reaches the home folder (#210, at Test).
  assert.equal(readFileSync(join(h, '.claude', 'agents', 'scout.md'), 'utf8'), forClaude(readFileSync(join(repo, 'pact', 'agents', 'scout.md'), 'utf8')));
  assert.ok(existsSync(join(repo, 'familiars', 'scout.contract.md')), 'the control: the repo holds a planted contract that could have installed');
  assert.ok(!listTree(h).some(f => /contract/i.test(f)), listTree(h).join('\n'));
  const again = install(repo, h);
  assert.equal(again.code, 0, again.out);
  assert.match(again.stdout, /^Gate: unchanged since the last install$/m);
  assert.match(again.stdout, /^Nothing to do\.$/m);
});

// #264: the cut drift cases, retargeted to a live file that still installs. A refused apply changes nothing (the repo's rule on cutting install cases).
test('bad case: a tampered live review file is drift, and --apply refuses and changes nothing', t => {
  const repo = sharedRepo();
  const h = home(t);
  assert.equal(applyBound(repo, h).code, 0);
  const live = join(h, '.pact', 'review.md');
  writeFileSync(live, `${readFileSync(live, 'utf8')}\n// tampered\n`);
  const dry = install(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.equal(total(dry, 'Drift'), 1, dry.out);
  assert.match(dry.stdout, /^ {2}\.pact\/review\.md \(changed since the install\)\r?$/m, dry.out);
  refused(applyBound(repo, h));
  assert.match(readFileSync(live, 'utf8'), /tampered/, 'a refused apply changes nothing');
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('bad case: a deleted live review file is drift, and --apply refuses and changes nothing', t => {
  const repo = sharedRepo();
  const h = home(t);
  assert.equal(applyBound(repo, h).code, 0);
  rmSync(join(h, '.pact', 'review.md'));
  const dry = install(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.equal(total(dry, 'Drift'), 1, dry.out);
  assert.match(dry.stdout, /^ {2}\.pact\/review\.md \(deleted since the install\)\r?$/m, dry.out);
  refused(applyBound(repo, h));
  assert.ok(!existsSync(join(h, '.pact', 'review.md')), 'a refused apply changes nothing');
});

// #PACT-142 C1, C3, and PACT-160 (Website installs by default): fresh home install renders rules well below caps and writes full default-config software-delivery alongside shipped playbooks while keeping kit sources unedited.
test('C1, C3: fresh default-config home install writes workflows/software-delivery.md, social-media-post.md and website.md, keeps builder kit unedited, and holds rules below caps', t => {
  const repo = sharedRepo();
  const h = home(t);
  assert.equal(applyBound(repo, h).code, 0);
  const rulesText = readFileSync(join(h, '.claude', 'CLAUDE.md'), 'utf8');
  const limit = lowestRulesCap(parseKnown(readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8')));
  assert.ok(underRulesCap(rulesText, limit), `rules too large: ${Buffer.byteLength(rulesText, 'utf8')} of ${limit}`);
  assert.match(rulesText, /\| Software Delivery \(default\) \|/);
  assert.match(rulesText, /`~\/\.pact\/workflows\/software-delivery\.md`/);
  assert.match(rulesText, /`~\/\.pact\/workflows\/social-media-post\.md`/);

  const liveSw = readFileSync(join(h, '.pact', 'workflows', 'software-delivery.md'), 'utf8');
  assert.ok(liveSw.includes('test-driven-development'), 'installed software-delivery carries level-3-full skills');
  assert.match(rulesText, /`~\/\.pact\/workflows\/website\.md`/);
  for (const f of ['social-media-post.md', 'website.md']) assert.equal(readFileSync(join(h, '.pact', 'workflows', f), 'utf8'), readFileSync(join(repo, 'pact', 'workflows', f), 'utf8'));
  assert.equal(readFileSync(join(h, '.pact', 'builder', 'pact', 'workflows', 'software-delivery.md'), 'utf8'), readFileSync(join(repo, 'pact', 'workflows', 'software-delivery.md'), 'utf8'), 'kit copy remains unedited default source');
});
