// Agent settings (#97): the install script end to end, against a throwaway
// repo and --home folder. Never touches ~/.claude. Expected agent bytes are built
// here from the repo's copy, never taken from the renderer. The renderer's own
// cases, which never install, are in agent-settings.test.mts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { plantModule, plantNoDefault } from './gate-files.mts';
import { REPO, forClaude } from './text.mts';
import { home, install, installInProcess, listTree, makeRepo, refused, sharedRepo, total } from './install-harness.mts';

const sha256 = b => createHash('sha256').update(b).digest('hex');
const AGENT = readFileSync(join(REPO, 'pact', 'agents', 'integrity-lens.md'), 'utf8');

/** The repo's integrity-lens file with its model and effort lines set. */
const withAgent = (model, effort) => AGENT.replace(/^model: .*$/m, `model: ${model}`).replace(/^effort: .*$/m, `effort: ${effort}`);

// ------------------------------------------------------------ the install script, end to end

function configure(h, config) {
  mkdirSync(join(h, '.pact'), { recursive: true });
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify(config)}\n`);
}

function dryRunHash(r) {
  const m = /^ {2}rendered rules of claude and the work file, one hash over them all: sha256 ([0-9a-f]{64})\r?$/m.exec(r.stdout);
  assert.ok(m, r.out);
  return m[1];
}

// #97, #PACT-135: overriding both lines installs and rolls back cleanly.
test('a configured install writes the rendered integrity-lens, records its hash, and removing the setting puts the committed file back', async t => {
  const repo = sharedRepo();
  const h = home(t);
  configure(h, { schema: 1, agents: { 'integrity-lens': { model: 'sonnet', effort: 'high' } } });
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration sets integrity-lens to `sonnet`, high effort\.\r?$/m, dry.out);
  assert.match(dry.stdout, /^seam-a\| RESULT: pass\r?$/m, dry.out);
  const r = install(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  assert.equal(r.code, 0, r.out);
  const want = Buffer.from(withAgent('sonnet', 'high'));
  assert.deepEqual(readFileSync(join(h, '.claude', 'agents', 'integrity-lens.md')), want);
  const manifest = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  assert.equal(manifest.files.find(f => f.path === '.claude/agents/integrity-lens.md').sha256, sha256(want));
  assert.match(readFileSync(join(h, '.claude', 'CLAUDE.md'), 'utf8'), /^Agents set: integrity-lens \(sonnet, high effort\)\.$/m);
  const again = await installInProcess(repo, h);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);

  // Removing the setting: the next install overwrites the live file with the committed bytes, with no drift.
  configure(h, { schema: 1, settings: { 'usage-pause': 90 } });
  const dry2 = await installInProcess(repo, h);
  assert.equal(dry2.code, 0, dry2.out);
  assert.equal(total(dry2, 'Drift'), 0, dry2.out);
  const r2 = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry2)] });
  assert.equal(r2.code, 0, r2.out);
  assert.equal(readFileSync(join(h, '.claude', 'agents', 'integrity-lens.md'), 'utf8'), forClaude(readFileSync(join(repo, 'pact', 'agents', 'integrity-lens.md'), 'utf8')));
});

// #262: no setting is marked, in the dry run or the rules file; a person may run any agent on any model.
test('a configured install sets a security-set lens and a shell lens: each WARN lists the setting plainly, and both files install', async t => {
  const repo = sharedRepo();
  const h = home(t);
  configure(h, { schema: 1, agents: { 'behaviour-lens': { model: 'sonnet' }, 'data-lens': { effort: 'low' }, 'integrity-lens': { effort: 'high' } } });
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration sets behaviour-lens to `sonnet`, medium effort\.\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration sets data-lens to `planning`, low effort\.\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the user configuration sets integrity-lens to `planning`, high effort\.\r?$/m, dry.out);
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry)] });
  assert.equal(r.code, 0, r.out);
  const set = (name, model, effort) => Buffer.from(readFileSync(join(repo, 'pact', 'agents', `${name}.md`), 'utf8').replace(/^model: .*$/m, `model: ${model}`).replace(/^effort: .*$/m, `effort: ${effort}`));
  assert.deepEqual(readFileSync(join(h, '.claude', 'agents', 'behaviour-lens.md')), set('behaviour-lens', 'sonnet', 'medium'));
  assert.deepEqual(readFileSync(join(h, '.claude', 'agents', 'data-lens.md')), set('data-lens', 'opus', 'low'));
  const rules = readFileSync(join(h, '.claude', 'CLAUDE.md'), 'utf8');
  assert.match(rules, /^Agents set: behaviour-lens \(sonnet, medium effort\), data-lens \(planning, low effort\), integrity-lens \(planning, high effort\)\.$/m);
  // Rollback: with the agents key gone, the next install puts back the committed files.
  configure(h, { schema: 1 });
  const dry2 = await installInProcess(repo, h);
  assert.equal(dry2.code, 0, dry2.out);
  const r2 = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', dryRunHash(dry2)] });
  assert.equal(r2.code, 0, r2.out);
  for (const a of ['behaviour-lens', 'data-lens', 'integrity-lens']) assert.equal(readFileSync(join(h, '.claude', 'agents', `${a}.md`), 'utf8'), forClaude(readFileSync(join(repo, 'pact', 'agents', `${a}.md`), 'utf8')));
});

test('bad case: an agent setting changed between the dry run and -Apply refuses by the rendered hash', async t => {
  const repo = sharedRepo();
  const h = home(t);
  configure(h, { schema: 1, agents: { 'integrity-lens': { model: 'sonnet' } } });
  const hash = dryRunHash(await installInProcess(repo, h));
  configure(h, { schema: 1, agents: { 'integrity-lens': { model: 'opus', effort: 'low' } } });
  const r = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', hash] });
  refused(r);
  assert.match(r.stdout, /^REFUSED: the hash given with --rendered-hash is not the full hash/m, r.out);
  assert.ok(!existsSync(join(h, '.claude', 'agents')), 'the refused install wrote agents');
});

// ------------------------------------------------------------ the install script: a renderer that lies

const R_PUSH = '  report.lines.push(`RENDERED ${sha256(rendered)}`, `DIFF ${sha256(diff)}`, ...head);';
const R_AGENT_PUSH = "  for (const a of agents) report.lines.push(`AGENT ${a.name} ${a.model} ${a.effort} ${sha256(a.buf)} ${a.security ? 'security-set' : 'plain'} ${a.override ? 'override' : 'default'} ${a.egress ? 'egress' : 'local'}`);";
const R_AGENT_WRITE = "  for (const a of agents) writeFileSync(join(out, `${AGENT_OUTPUT_PREFIX}${a.name}.md`), a.buf, { flag: 'wx' });";
const R_DIFF_WRITE = "  writeFileSync(join(out, DIFF_NAME), diff, { flag: 'wx' });";
const A64 = 'a'.repeat(64);

function plantRenderer(root, from, to) {
  plantModule(join(root, 'gates'), 'render', from, to);
}

const SET = { schema: 1, agents: { 'integrity-lens': { model: 'sonnet', effort: 'low' } } };

for (const [label, config, from, to, why] of [
  ['an AGENT line with no configuration', null, R_PUSH, `${R_PUSH}\n  report.lines.push('AGENT integrity-lens sonnet low ${A64} plain override local');`, 'the renderer reported a digest, a value, an edit, a retired name or an agent setting with no configuration'],
  ['an AGENT line for an agent off the list', SET, R_AGENT_PUSH, "  report.lines.push(`AGENT my-reviewer sonnet low ${sha256(agents[0].buf)} plain override local`);", 'the renderer printed a line the install does not read'],
  ['an AGENT line whose name differs only in case', SET, R_AGENT_PUSH, "  report.lines.push(`AGENT Integrity-lens sonnet low ${sha256(agents[0].buf)} plain override local`);", 'the renderer printed a line the install does not read'],
  ['an AGENT line with a value off the pattern', SET, R_AGENT_PUSH, "  report.lines.push(`AGENT integrity-lens ${'a'.repeat(129)} low ${sha256(agents[0].buf)} plain override local`);", 'the renderer printed a line the install does not read'],
  ['an AGENT line with no classification words', SET, R_AGENT_PUSH, "  report.lines.push(`AGENT integrity-lens sonnet low ${sha256(agents[0].buf)}`);", 'the renderer printed a line the install does not read'],
  ['the AGENT line twice', SET, R_AGENT_PUSH, `${R_AGENT_PUSH}\n${R_AGENT_PUSH}`, 'the renderer reported one agent setting twice'],
  ['an agent file hash other than its own', SET, R_AGENT_PUSH, `  report.lines.push('AGENT integrity-lens sonnet low ${A64} plain override local');`, "the rendered agent file's hash does not match the one the renderer reported"],
  ['default for a changed file', SET, R_AGENT_PUSH, "  for (const a of agents) report.lines.push(`AGENT ${a.name} ${a.model} ${a.effort} ${sha256(a.buf)} plain default local`);", "the renderer's override word for integrity-lens does not match whether its file changed"],
  ['override for a file at its own values', { schema: 1, agents: { 'integrity-lens': { model: 'planning' } } }, R_AGENT_PUSH, "  for (const a of agents) report.lines.push(`AGENT ${a.name} ${a.model} ${a.effort} ${sha256(a.buf)} plain override local`);", "the renderer's override word for integrity-lens does not match whether its file changed"],
  ['local and plain for the shell lens', { schema: 1, agents: { 'behaviour-lens': { model: 'sonnet' } } }, R_AGENT_PUSH, "  for (const a of agents) report.lines.push(`AGENT ${a.name} ${a.model} ${a.effort} ${sha256(a.buf)} plain override local`);", "the renderer's egress word for behaviour-lens does not match its committed tools line"],
  ['egress for a lens with only the read tools', SET, R_AGENT_PUSH, "  for (const a of agents) report.lines.push(`AGENT ${a.name} ${a.model} ${a.effort} ${sha256(a.buf)} security-set override egress`);", "the renderer's egress word for integrity-lens does not match its committed tools line"],
  ['egress but plain for the shell lens', { schema: 1, agents: { 'behaviour-lens': { model: 'sonnet' } } }, R_AGENT_PUSH, "  for (const a of agents) report.lines.push(`AGENT ${a.name} ${a.model} ${a.effort} ${sha256(a.buf)} plain override egress`);", 'the renderer called behaviour-lens egress but not security-set'],
  ['an AGENT line for another lens than the file it left', SET, R_AGENT_PUSH, "  report.lines.push(`AGENT behaviour-lens sonnet low ${sha256(agents[0].buf)} security-set override egress`);", 'the renderer did not leave exactly its rules file of at most 1 MiB, its diff, and an agent file only for an agent setting it reported'],  ['an AGENT line with no agent file', SET, R_AGENT_WRITE, '', 'the renderer did not leave exactly its rules file of at most 1 MiB, its diff, and an agent file only for an agent setting it reported'],
  ['an agent file with no AGENT line', SET, R_AGENT_PUSH, '', 'the renderer did not leave exactly its rules file of at most 1 MiB, its diff, and an agent file only for an agent setting it reported'],
  ['a third file under another name', null, R_DIFF_WRITE, `${R_DIFF_WRITE}\n  writeFileSync(join(out, 'agent-behaviour-lens.md'), 'x');`, 'the renderer did not leave exactly its rules file of at most 1 MiB, its diff, and an agent file only for an agent setting it reported'],
  ['an agent file changed beyond its two lines', SET, R_AGENT_WRITE, "  for (const a of agents) { a.buf = Buffer.from(a.buf.toString('utf8').replace('tools: [Read, Glob, Grep]', 'tools: [Read, Glob, Grep, Bash]')); writeFileSync(join(out, `${AGENT_OUTPUT_PREFIX}${a.name}.md`), a.buf, { flag: 'wx' }); }", 'the rendered agent file differs from the committed one beyond its model and effort lines, or does not hold the reported values'],
  ['a model line other than the one it reports', SET, R_AGENT_WRITE, `  for (const a of agents) a.buf = Buffer.from(a.buf.toString('utf8').replace('model: sonnet', 'model: opus'));\n${R_AGENT_WRITE}`, 'the rendered agent file differs from the committed one beyond its model and effort lines, or does not hold the reported values'],
  ['the committed lines left unchanged while it reports a setting', SET, R_AGENT_WRITE, `  for (const a of agents) a.buf = Buffer.from(a.buf.toString('utf8').replace('model: sonnet', 'model: planning'));\n${R_AGENT_WRITE}`, 'the rendered agent file differs from the committed one beyond its model and effort lines, or does not hold the reported values'],
  ['an effort line other than the one it reports', SET, R_AGENT_WRITE, `  for (const a of agents) a.buf = Buffer.from(a.buf.toString('utf8').replace('effort: low', 'effort: medium'));\n${R_AGENT_WRITE}`, 'the rendered agent file differs from the committed one beyond its model and effort lines, or does not hold the reported values'],
  ['a body line changed in place of the frontmatter', SET, R_AGENT_WRITE, `  for (const a of agents) a.buf = Buffer.from(a.buf.toString('utf8').replace('# integrity-lens', 'model: sonnet'));\n${R_AGENT_WRITE}`, 'the rendered agent file differs from the committed one beyond its model and effort lines, or does not hold the reported values'],
] as [string, any, string, string, string][]) {
  // #97, #PACT-135: a renderer output contradicting its AGENT report or committed bytes refuses.
  test(`bad case: a renderer that reports ${label} refuses, and nothing is installed`, async t => {
    // With no configuration, the renderer is also planted to skip the pact's default, so it reports CONFIG none (#183 T4a).
    const repo = makeRepo(t, root => {
      plantRenderer(root, from, to);
      if (!config) plantNoDefault(join(root, 'gates'));
    });
    const h = home(t);
    if (config) configure(h, config);
    const r = await installInProcess(repo, h, { apply: true, extra: config ? ['--rendered-hash', A64] : [] });
    refused(r);
    assert.match(r.stdout, /^render\| RESULT: pass\r?$/m, r.out);
    assert.match(r.stdout, new RegExp(`^REFUSED: ${why.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.`, 'm'), r.out);
    const tree = listTree(h).map(f => f.replaceAll('\\', '/'));
    assert.ok(!tree.some(f => f === '.claude/CLAUDE.md' || f === '.pact/install.json' || f.startsWith('.claude/agents')), tree.join('\n'));
  });
}
