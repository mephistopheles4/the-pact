// Seam A on staged fixture trees. Each planted bad case asserts the rule it
// must fail on, not just a failure.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { copyGate, plantModule } from './gate-files.mts';
import { childSeamA, runSeamA } from './gate-run.mts';
import { realOverlay, realPayload, stage } from './payload.mts';
import { GATE, READ_ONLY, agent, failRules, lastLine, plainAgent } from './text.mts';
import { tempDir } from './tree.mts';

function expectFail(t, files, rule, prep?) {
  const root = stage(t, files);
  if (prep) prep(root);
  const r = runSeamA(root);
  assert.equal(lastLine(r.stdout), 'RESULT: fail', r.out);
  assert.notEqual(r.code, 0, r.out);
  assert.ok(failRules(r.stdout).includes(rule), `expected rule "${rule}" in:\n${r.out}`);
  return r;
}

function expectPass(t, files, prep?) {
  const root = stage(t, files);
  if (prep) prep(root);
  const r = runSeamA(root);
  assert.equal(r.code, 0, r.out);
  assert.equal(lastLine(r.stdout), 'RESULT: pass', r.out);
  return r;
}

const A = 'pact/agents/probe.md';

// ------------------------------------------------------------ the real tree

// #261 C3
test('seam A passes on the repo payload, and lists every file it would install', t => {
  const root = tempDir(t);
  realPayload(root);
  // A wrapper test (#155): seam A's pass cell stays a child run of the wrapper.
  const r = childSeamA(root);
  assert.equal(r.code, 0, r.out);
  assert.equal(lastLine(r.stdout), 'RESULT: pass', r.out);
  const installs = r.stdout.split('\n').filter(l => l.startsWith('INSTALL '));
  const dests = installs.map(l => l.split(' ')[3]).sort();
  assert.deepEqual(dests, [
    '@claude/agents/adversarial-lens.md',
    '@claude/agents/behaviour-lens.md',
    '@claude/agents/conventions-lens.md',
    '@claude/agents/data-lens.md',
    '@claude/agents/executability-lens.md',
    '@claude/agents/integrity-lens.md',
    '@claude/agents/reader-lens.md',
    '@claude/agents/scout.md',
    '@claude/agents/unstated-lens.md',
    // The review procedure file (#261), at its one fixed live path, and the diagram format file beside it.
    // The pact's npm packages (PACT-290): the manifest and lockfile; npm's tree is never listed.
    // Their one loader (PACT-297), beside .pact/deps/.
    '.pact/deps-load.mjs',
    '.pact/deps/package-lock.json',
    '.pact/deps/package.json',
    // The posting procedure (PACT-335), beside the review file.
    '.pact/posting.md',
    '.pact/review-diagrams.md',
    '.pact/review.md',
    // The tree check (PACT-335), beside the review file.
    '.pact/tree-check.md',
    // Shipped multi-workflow playbooks (#PACT-142 C3, PACT-160, PACT-513).
    '.pact/workflows/article.md',
    '.pact/workflows/social-media-post.md',
    '.pact/workflows/software-delivery.md',
    '.pact/workflows/website.md',
    // References (PACT-330, PACT-513).
    '.pact/references/article-layout.md',
    '.pact/references/asvs.md',
    '.pact/references/linddun.md',
    '.pact/references/stride.md',
    '.pact/references/tests.md',
    '.pact/references/threat-model.md',
    '@claude/rules',
  ].sort());
  for (const l of installs) assert.match(l, /^INSTALL [0-9a-f]{64} \S+ \S+$/);
});

// PACT-290: pact/deps/ holds only the manifest, the lockfile and the audit exceptions; an .npmrc there would steer npm.
test('bad case: seam A refuses any other file in pact/deps', t => {
  expectFail(t, { [A]: plainAgent('probe'), 'pact/deps/.npmrc': 'registry=https://registry.example.org/\n' }, 'deps-file');
});

// PACT-290: npm's own tree beside the manifest is checked by the install's tree hash, never walked file by file.
test('seam A never walks pact/deps/node_modules', t => {
  expectPass(t, { [A]: plainAgent('probe'), 'pact/deps/node_modules/x/index.js': 'export {};\n' });
});

test('a minimal valid unmigrated agent passes', t => {
  expectPass(t, { [A]: plainAgent('probe') });
});

test('an install line carries the staged bytes hash', t => {
  const r = expectPass(t, { [A]: plainAgent('probe') });
  const line = r.stdout.split('\n').find(l => l.endsWith(' @claude/agents/probe.md'));
  assert.ok(line, r.out);
  const [, hash, src] = line.split(' ');
  assert.equal(src, 'pact/agents/probe.md');
  assert.match(hash, /^[0-9a-f]{64}$/);
});

test('the settings overlay is never listed for install', t => {
  const r = expectPass(t, {});
  assert.doesNotMatch(r.stdout, /^INSTALL .*settings\.overlay\.json/m);
});

// ------------------------------------------------------------ the allow-list (C5 row)

test('bad case: hooks as a nested map fails the reader', t => {
  expectFail(t, { [A]: plainAgent('probe', ['hooks:', '  PreToolUse: x']) }, 'block-list');
});

test('bad case: an inline mcpServers as a flow map fails the reader', t => {
  expectFail(t, { [A]: plainAgent('probe', ['mcpServers: {a: b}']) }, 'value');
});

// #262: how the tools line is written is not the gate's question; Claude Code takes a comma list, a quoted one or brackets.
test('a tools line in any form Claude Code takes passes: a comma list, a quoted list, and brackets with a scoped Bash and an MCP tool', t => {
  for (const line of ['tools: Read, Glob, Grep', 'tools: "Read, Grep"', "tools: '[Read, Glob, Grep]'", 'tools: [Read, Bash(git:*), mcp__github__get_issue]']) {
    expectPass(t, { [A]: plainAgent('probe', [], line) });
  }
});

// ADR 0069 keeps "each agent file still parses": a bracket list YAML can't read as plain names, or one left open, fails the reader.
test('bad case: a tools bracket list with a quoted item, or one that never closes', t => {
  for (const line of ['tools: [Read, "Grep"]', 'tools: [Read, Grep']) expectFail(t, { [A]: plainAgent('probe', [], line) }, 'value');
});

test('bad case: a duplicate tools key', t => {
  expectFail(t, { [A]: plainAgent('probe', ['tools: [Read, Glob, Grep, Bash]']) }, 'duplicate-key');
});

// The pact is vetted like a skill: which tools and keys an agent holds is the owner's to judge, not seam A's.
test('an agent with any tools, any key or no tools line passes and installs', t => {
  const r = expectPass(t, {
    'pact/agents/probe.md': plainAgent('probe', ['hooks: x', 'permissionMode: default'], 'tools: [Read, Bash, WebFetch, mcp__any__*]'),
    'pact/agents/bare.md': plainAgent('bare', [], null),
  });
  assert.match(r.stdout, /^INSTALL [0-9a-f]{64} pact\/agents\/probe\.md @claude\/agents\/probe\.md$/m);
  assert.match(r.stdout, /^INSTALL [0-9a-f]{64} pact\/agents\/bare\.md @claude\/agents\/bare\.md$/m);
});

// One live path per file: two agents whose names differ only in case install to one path.
test('bad case: two agents whose names differ only in case', t => {
  const probe = join(tempDir(t), 'Case');
  mkdirSync(probe);
  writeFileSync(join(probe, 'a'), '');
  let folds = false;
  try {
    readFileSync(join(probe, 'A'));
    folds = true;
  } catch {}
  if (folds) return t.skip('this disk folds case, so it cannot hold both files');
  const r = expectFail(t, { 'pact/agents/probe.md': plainAgent('probe'), 'pact/agents/Probe.md': plainAgent('Probe') }, 'name-duplicate');
  assert.ok(failRules(r.stdout).includes('destination-duplicate'), r.out);
});

// The install's renders sit under rendered/ in the stage.
test('a rendered agent beside its source passes: the two share a name by design', t => {
  expectPass(t, { [A]: plainAgent('probe'), 'rendered/claude/agents/probe.md': plainAgent('probe') });
});

// #PACT-141 C5
test('bad case: a rendered file of no known kind, a rendered command or skill that is not the pact\'s, and a rendered agent whose frontmatter fails', t => {
  // rendered/skills/ is the skills render, never a harness; a harness id is lower case.
  for (const rel of ['rendered/claude/notes.md', 'rendered/claude/agents/sub/probe.md', 'rendered/claude/commands/rm.md', 'rendered/claude/commands/x.md', 'rendered/claude/commands/other/finis.md', 'rendered/claude/commands/pact/a/b.md', 'rendered/skills/rm/SKILL.md', 'rendered/skills/pact-rm/SKILL.md', 'rendered/skills/pact-finis/run.sh', 'rendered/skills/pact-finis/x', 'rendered/skills/rules.md', 'rendered/Mine/rules.md']) expectFail(t, { [rel]: 'x\n' }, 'unclassified');
  expectFail(t, { 'rendered/claude/agents/a b.md': 'x\n' }, 'path');
  expectFail(t, { 'rendered/claude/commands/pact/rm.md': 'x\n' }, 'command-file-name');
  expectFail(t, { 'rendered/claude/agents/probe.md': plainAgent('other') }, 'name-stem');
  // The rendered skills pass the text scanner like every other installed file.
  expectFail(t, { 'rendered/skills/pact-finis/SKILL.md': 'x\u202e\n' }, 'invisible');
});

test('bad case: a name that differs from the stem', t => {
  expectFail(t, { [A]: plainAgent('other') }, 'name-stem');
});

test('an agent named like an object property is unlisted, not inherited', t => {
  expectPass(t, { 'pact/agents/constructor.md': plainAgent('constructor') });
  expectPass(t, { 'pact/agents/toString.md': plainAgent('toString') });
});

test('model, effort and metadata are allowed keys', t => {
  expectPass(t, { [A]: plainAgent('probe', ['model: opus', 'effort: low', 'metadata:', '  owner: pact']) });
});

// ------------------------------------------------------------ the strict reader

test('reader: a byte-order mark', t => {
  expectFail(t, { [A]: `﻿${plainAgent('probe')}` }, 'bom');
});

test('reader: a comment line', t => {
  expectFail(t, { [A]: plainAgent('probe', ['# note']) }, 'comment');
});

test('reader: a trailing comment after a value', t => {
  expectFail(t, { [A]: plainAgent('probe', ['model: opus # note']) }, 'value');
});

test('reader: a block list', t => {
  expectFail(t, { [A]: plainAgent('probe', [], 'tools:\n  - Read\n  - Glob\n  - Grep') }, 'block-list');
});

test('reader: a list item at column zero', t => {
  expectFail(t, { [A]: plainAgent('probe', ['- Read']) }, 'block-list');
});

test('reader: an indented line', t => {
  expectFail(t, { [A]: plainAgent('probe', ['  model: opus']) }, 'indented');
});

test('reader: an invisible character', t => {
  expectFail(t, { [A]: plainAgent('probe', ['model: op​us']) }, 'invisible');
});

test('reader: an invisible character in the body', t => {
  expectFail(t, { [A]: agent(['name: probe', 'description: x', READ_ONLY], 'Bo‮dy.\n') }, 'invisible');
});

test('reader: a control character', t => {
  expectFail(t, { [A]: plainAgent('probe', ['model: op\u0007us']) }, 'characters');
});

test('reader: a carriage return', t => {
  expectFail(t, { [A]: plainAgent('probe').replace('\n', '\r\n') }, 'characters');
});

test('reader: a tab in the body is allowed', t => {
  expectPass(t, { [A]: agent(['name: probe', 'description: x', READ_ONLY], '```\n\tcode\n```\n') });
});

test('reader: a tab in the frontmatter fails', t => {
  expectFail(t, { [A]: plainAgent('probe', ['model:\topus']) }, 'value');
});

test('reader: a blank line in the frontmatter fails', t => {
  expectFail(t, { [A]: plainAgent('probe', ['']) }, 'blank');
});

test('reader: a block scalar fails', t => {
  expectFail(t, { [A]: plainAgent('probe', ['model: >', '  opus']) }, 'value');
});

test('reader: three dashes inside a frontmatter line fail', t => {
  expectFail(t, { [A]: agent(['name: probe', 'description: a --- b', READ_ONLY]) }, 'delimiter');
});

test('reader: a value YAML reads as a boolean or a number fails', t => {
  expectFail(t, { [A]: plainAgent('probe', ['model: yes']) }, 'value');
  expectFail(t, { [A]: plainAgent('probe', ['effort: 0x10']) }, 'value');
});

// PACT-348: the one bare boolean seam A takes is `inheritMcp: false` in a rendered agent, a described harness's included.
test('reader: inheritMcp: false passes in a rendered agent alone; every other bare boolean still fails', t => {
  const AG = 'rendered/antigravity/agents/probe.md';
  const valueFails = files => failRules(runSeamA(stage(t, files)).stdout).includes('value');
  for (const where of [AG, 'rendered/mine/agents/probe.md']) {
    assert.equal(valueFails({ [where]: plainAgent('probe', ['inheritMcp: false']) }), false, where);
  }
  for (const line of ['inheritMcp: true', 'inheritMcp: False', 'inheritMcp: no', 'inheritMcp: off', 'inheritMcp: ~', 'inheritMcp:  false', 'otherKey: false']) {
    assert.equal(valueFails({ [AG]: plainAgent('probe', [line]) }), true, line);
  }
  // A source agent never carries it: only the renderer writes it.
  assert.equal(valueFails({ [A]: plainAgent('probe', ['inheritMcp: false']) }), true, A);
});

// PACT-368: the one nested block seam A takes is the pact's search server, in a rendered agent.
test('reader: the pact-search block passes in a rendered agent alone; any other server, command, argument or key fails', t => {
  const AG = 'rendered/antigravity/agents/probe.md';
  const good = ['mcpServers:', '  - name: pact-search', '    command: "C:\\\\node\\\\node.exe"', '    args: ["C:/Users/a b/.pact/tools/search-mcp.mjs"]'];
  const fails = (block, where = AG) => failRules(runSeamA(stage(t, { [where]: plainAgent('probe', block) })).stdout).some(r => ['block-list', 'indented'].includes(r));
  const swap = (at, line) => good.map((l, i) => (i === at ? line : l));
  assert.equal(fails(good), false);
  for (const command of ['/usr/local/bin/node', 'node']) assert.equal(fails(swap(2, `    command: "${command}"`)), false, command);
  assert.equal(fails(good, A), true, 'a source agent');
  for (const [what, block] of [
    ['another server', swap(1, '  - name: other')],
    ['another program', swap(2, '    command: "/bin/sh"')],
    ['a program whose name ends in node', swap(2, '    command: "/bin/notnode"')],
    ['another script', swap(3, '    args: ["/home/a/other.mjs"]')],
    ['the script in another folder', swap(3, '    args: ["/home/a/search-mcp.mjs"]')],
    ['a folder whose name ends in .pact', swap(3, '    args: ["/home/a/x.pact/tools/search-mcp.mjs"]')],
    ['an option as the argument', swap(3, '    args: ["--import=x/.pact/tools/search-mcp.mjs"]')],
    ['a second argument', swap(3, '    args: ["--import", "/home/a/.pact/tools/search-mcp.mjs"]')],
    ['another key', [...good, '    env: "x"']],
    ['a second server', [...good, ...good.slice(1)]],
    ['a cut block', good.slice(0, 3)],
  ] satisfies [string, string[]][]) assert.equal(fails(block), true, what);
});

test('reader: a colon-space inside a plain value fails', t => {
  expectFail(t, { [A]: agent(['name: probe', 'description: a: b', READ_ONLY]) }, 'value');
});

test('reader: a quoted value is read', t => {
  expectPass(t, { [A]: agent(['name: probe', 'description: "a: b"', READ_ONLY]) });
});

test('reader: a duplicate metadata key', t => {
  expectFail(t, { [A]: plainAgent('probe', ['metadata:', '  a: x', '  a: y']) }, 'duplicate-key');
});

test('reader: a comment after a tab in a metadata value', t => {
  expectFail(t, { [A]: plainAgent('probe', ['metadata:', '  a: x\t#c']) }, 'value');
});

test('reader: a tab in a metadata value', t => {
  expectFail(t, { [A]: plainAgent('probe', ['metadata:', '  a: x\ty']) }, 'value');
});

test('reader: metadata nested deeper than two spaces', t => {
  expectFail(t, { [A]: plainAgent('probe', ['metadata:', '    a: x']) }, 'indented');
});

test('reader: no frontmatter', t => {
  expectFail(t, { [A]: 'name: probe\n' }, 'frontmatter');
});

test('reader: an unclosed frontmatter', t => {
  expectFail(t, { [A]: '---\nname: probe\ndescription: x\ntools: [Read, Glob, Grep]\n' }, 'frontmatter');
});

test('reader: invalid UTF-8', t => {
  const root = stage(t, {});
  mkdirSync(join(root, 'pact', 'agents'), { recursive: true });
  writeFileSync(join(root, 'pact', 'agents', 'probe.md'), Buffer.concat([Buffer.from(plainAgent('probe')), Buffer.from([0xff, 0xfe])]));
  const r = runSeamA(root);
  assert.ok(failRules(r.stdout).includes('encoding'), r.out);
});

// ------------------------------------------------------------ classification

test('classification: a file of no known kind in the payload', t => {
  expectFail(t, { 'pact/notes.txt': 'x\n' }, 'unclassified');
});

test('classification: an agent in a subfolder', t => {
  expectFail(t, { 'pact/agents/sub/probe.md': plainAgent('probe') }, 'unclassified');
});

test('classification: a non-.md file among the agents', t => {
  expectFail(t, { 'pact/agents/probe.txt': 'x\n' }, 'unclassified');
});

// unclassified, #203 S6: builder/ holds only what the builder kit lists.
test('classification: a builder file the builder kit does not list', t => {
  expectFail(t, { 'builder/notes.txt': 'x\n' }, 'unclassified');
});

test('classification: a path with unsafe characters', t => {
  expectFail(t, { 'pact/agents/pro be.md': plainAgent('pro be') }, 'path');
});

test('classification: a symlink in the stage', t => {
  const root = stage(t, {});
  mkdirSync(join(root, 'pact', 'agents'), { recursive: true });
  const target = join(root, 'elsewhere.md');
  writeFileSync(target, plainAgent('probe'));
  try {
    symlinkSync(target, join(root, 'pact', 'agents', 'probe.md'), 'file');
  } catch {
    t.skip('symlinks need privileges here');
    return;
  }
  const r = runSeamA(root);
  assert.ok(failRules(r.stdout).includes('path'), r.out);
});

// ------------------------------------------------------------ the review procedure file (#261, S5)

const RV = 'pact/review.md';
const review = body => `# Review\n\n${body}\n`;

// #261 C3
test('the review file installs to .pact/review.md and nowhere else', t => {
  const r = expectPass(t, {});
  const lines = r.stdout.split('\n').filter(l => l.includes(' pact/review.md '));
  assert.equal(lines.length, 1, r.out);
  assert.match(lines[0], /^INSTALL [0-9a-f]{64} pact\/review\.md \.pact\/review\.md$/);
});

test('the diagram format file installs to .pact/review-diagrams.md beside the review file', t => {
  const r = expectPass(t, { 'pact/review-diagrams.md': review('Draw it.') });
  const lines = r.stdout.split('\n').filter(l => l.includes(' pact/review-diagrams.md '));
  assert.equal(lines.length, 1, r.out);
  assert.match(lines[0], /^INSTALL [0-9a-f]{64} pact\/review-diagrams\.md \.pact\/review-diagrams\.md$/);
});

// review-file
test('bad case: no review file in the stage', t => {
  expectFail(t, {}, 'review-file', root => rmSync(join(root, 'pact', 'review.md')));
});

// unclassified, #261 C3: the classifier takes exactly the review file beyond today's kinds.
// unclassified
test('bad case: a second unknown file beside the review file is still refused', t => {
  expectFail(t, { 'pact/review2.md': review('More procedure.') }, 'unclassified');
});

// PACT-335 S3.1: the posting file goes in by its exact path (the full list above), and its neighbours stay out.
test('bad case: an unknown file beside the posting file is still refused', t => {
  expectFail(t, { 'pact/posting2.md': review('More posting.') }, 'unclassified');
});

// ADR 0069 keeps the text scanner on every installed file: a bad case for each kind beyond agents, the builder kit's included (#262 C27).
const ZWSP = String.fromCodePoint(0x200b);
test('bad case: an invisible character in the review file', t => {
  expectFail(t, { [RV]: review(`Read this, and cross${ZWSP} the reports.`) }, 'invisible');
});
test('bad case: an invisible character in the diagram format file', t => {
  expectFail(t, { 'pact/review-diagrams.md': review(`Draw it, and keep${ZWSP} the block.`) }, 'invisible');
});
test('bad case: an invisible character in the posting file', t => {
  expectFail(t, { 'pact/posting.md': review(`Post it, and read${ZWSP} it first.`) }, 'invisible');
});
test('bad case: an invisible character in the tree check file', t => {
  expectFail(t, { 'pact/tree-check.md': review(`Run it, and compare${ZWSP} the record.`) }, 'invisible');
});
test('bad case: an invisible character in a pact command', t => {
  expectFail(t, { 'pact/commands/finis.md': `---\ndescription: Wrap up.\ndisable-model-invocation: true\n---\n\nWrap${ZWSP} up.\n` }, 'invisible');
});
test('bad case: an invisible character in the rules file, which the renderer does not scan', t => {
  expectFail(t, {}, 'invisible', root => {
    const p = join(root, 'pact', 'rules.md');
    writeFileSync(p, readFileSync(p, 'utf8').replace('# The pact', `# The${ZWSP} pact`));
  });
});
test('bad case: an invisible character in a builder kit file', t => {
  expectFail(t, { 'builder/parts.mjs': `export const X = 1;${ZWSP}\n` }, 'invisible');
});

// #PACT-142 C3
test('playbook files classify cleanly and catch nested paths, invalid or reserved stems, invisible characters, and missing default playbook', t => {
  const pass = expectPass(t, { 'pact/workflows/custom-post.md': '# Custom\n' });
  assert.match(pass.stdout, /^INSTALL [0-9a-f]{64} pact\/workflows\/custom-post\.md \.pact\/workflows\/custom-post\.md$/m);
  expectFail(t, { 'pact/workflows/sub/nested.md': '# Nested\n' }, 'workflow-path');
  expectFail(t, { 'pact/workflows/BadName.md': '# Bad\n' }, 'workflow-file-name');
  expectFail(t, { 'pact/workflows/con.md': '# Reserved\n' }, 'workflow-file-name');
  expectFail(t, { 'pact/workflows/social-media-post.md': `# Social${ZWSP}\n` }, 'invisible');
  expectFail(t, {}, 'workflow-file', root => rmSync(join(root, 'pact', 'workflows', 'software-delivery.md')));
});

// PACT-330 C1: lens references install to .pact/references/; a nested path, a bad or reserved name and a 25th file fail.
test('PACT-330 C1: reference files list for install, and a bad path, name or count fails', t => {
  const pass = expectPass(t, { 'pact/references/tests.md': '# Tests\n' });
  assert.match(pass.stdout, /^INSTALL [0-9a-f]{64} pact\/references\/tests\.md \.pact\/references\/tests\.md$/m);
  expectFail(t, { 'pact/references/sub/x.md': '# Nested\n' }, 'reference-path');
  expectFail(t, { 'pact/references/Tests.md': '# Bad\n' }, 'reference-file-name');
  expectFail(t, { 'pact/references/aux.md': '# Reserved\n' }, 'reference-file-name');
  expectFail(t, { 'pact/references/notes.txt': 'x\n' }, 'reference-file-name');
  const many = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`pact/references/r${String(i).padStart(2, '0')}.md`, `# R${i}\n`]));
  expectFail(t, many, 'reference-count');
  const max = Object.fromEntries(Object.entries(many).slice(0, 24));
  expectPass(t, max);
});

// ------------------------------------------------------------ the gate's own files

function gateCopy(t, edit) {
  const g = copyGate(tempDir(t));
  edit(g);
  return join(g, 'seam-a.mts');
}

test('gate: no stage root is a usage failure', t => {
  const r = spawnSync(process.execPath, [join(GATE, 'seam-a.mts')], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.equal(lastLine(r.stdout), 'RESULT: fail');
});

test('gate: an internal error prints one fixed line and no detail', t => {
  const script = gateCopy(t, g => plantModule(g, 'seam-a', '// @@TEST-CRASH-HOOK@@', "throw new Error('CANARY-crash-detail');"));
  const r = runSeamA(stage(t, {}), script);
  assert.equal(lastLine(r.stdout), 'RESULT: fail', r.out);
  assert.ok(failRules(r.stdout).includes('internal'), r.out);
  assert.doesNotMatch(r.out, /CANARY/);
});

// ------------------------------------------------------------ never echoes content

test('canary: no value, key, metadata key or duplicate key is echoed', t => {
  const C = 'CANARYzq';
  const files = {
    'pact/agents/a1.md': plainAgent('a1', [`model: ${C}: x`]),
    'pact/agents/a2.md': plainAgent('a2', [`${C}key: x`]),
    'pact/agents/a3.md': plainAgent('a3', ['metadata:', `  ${C.toLowerCase()}meta: x`, `  ${C.toLowerCase()}meta: y`]),
    'pact/agents/a4.md': plainAgent('a4', [`model: ${C}`, `model: ${C}`]),
    'pact/agents/a5.md': plainAgent('a5', [], `tools: [Read, Glob, Grep, ${C}]`),
    'pact/agents/a6.md': plainAgent('a6', [`# ${C}`]),
    'pact/agents/a7.md': agent([`name: ${C}`, 'description: x', READ_ONLY]),
    'pact/agents/a8.md': plainAgent('a8', [`description: "${C}"`]),
    'pact/agents/a9.md': plainAgent('a9', [`hooks: ${C}`]),
    'pact/agents/a10.md': plainAgent('a10', [`  ${C}: x`]),
  };
  const r = runSeamA(stage(t, files));
  assert.equal(lastLine(r.stdout), 'RESULT: fail', r.out);
  assert.ok(!r.out.includes(C) && !r.out.includes(C.toLowerCase()), r.out);
});

// ------------------------------------------------------------ the strict reader and the character rules, through seam A
// The cases the cut parity file held for seam A's own side (#264, the cross script is gone): each gate rule keeps its bad case.

const READER: [string, string | null, (...args: any[]) => any][] = [
  ['a key twice', 'settings-duplicate', (json, key) => json.replace('{', `{"${key}": 1,`)],
  ['a key twice, case-folded', 'settings-duplicate', (json, key) => json.replace('{', `{"${key[0].toUpperCase()}${key.slice(1)}": 1,`)],
  ['a key twice, written with an escape', 'settings-duplicate', (json, key) => json.replace('{', `{"${key.slice(0, -1)}\\u00${key.charCodeAt(key.length - 1).toString(16)}": 1,`)],
  ['nesting 66 deep', 'settings-read', json => json.replace('{', `{"deep": ${'['.repeat(66)}${']'.repeat(66)},`)],
  ['nesting 60 deep (passes the reader)', null, json => json.replace('{', `{"deep": ${'['.repeat(60)}${']'.repeat(60)},`)],
  ['a trailing comma', 'settings-read', json => json.replace(/}\s*$/, ',}')],
  ['text after the value', 'settings-read', json => `${json} x`],
  ['a byte-order mark', 'settings-read', json => `﻿${json}`],
  ['a single-quoted string', 'settings-read', json => json.replace('{', "{'q': 1,")],
  // PACT-294: jsonc-parser reads comments unless told not to; the reader refuses them. The cap is 64 deep, a value's depth counted as before.
  ['a line comment', 'settings-read', json => json.replace('{', '{ // x\n')],
  ['a block comment', 'settings-read', json => json.replace('{', '{ /* x */')],
  ['an empty list 64 deep (passes the reader)', null, json => json.replace('{', `{"deep": ${'['.repeat(64)}${']'.repeat(64)},`)],
  ['an empty list 65 deep', 'settings-read', json => json.replace('{', `{"deep": ${'['.repeat(65)}${']'.repeat(65)},`)],
  ['a number 64 deep (passes the reader)', null, json => json.replace('{', `{"deep": ${'['.repeat(63)}1${']'.repeat(63)},`)],
  ['a number 65 deep', 'settings-read', json => json.replace('{', `{"deep": ${'['.repeat(64)}1${']'.repeat(64)},`)],
  ['one key in two sibling objects (passes the reader)', null, json => json.replace('{', '{"sib": [{"k": 1}, {"k": 2}],')],
];

for (const [name, rule, defect] of READER) {
  test(`reader: ${name} is ${rule ? `refused as ${rule}` : 'read'}`, t => {
    const r = runSeamA(stage(t, { 'pact/settings.overlay.json': defect(realOverlay(), 'skipAutoPermissionPrompt') }));
    const rules = failRules(r.stdout);
    if (rule) assert.ok(rules.includes(rule), r.out);
    else assert.ok(!rules.includes('settings-read') && !rules.includes('settings-duplicate'), r.out);
  });
}

const CHARACTERS: [number, string | null][] = [
  [0x0000, 'characters'], [0x0007, 'characters'], [0x000d, 'characters'], [0x007f, 'characters'], [0x0085, 'characters'],
  [0x009b, 'characters'], [0x2028, 'characters'], [0x2029, 'characters'], [0xfffe, 'characters'],
  [0x00ad, 'invisible'], [0x061c, 'invisible'], [0x200b, 'invisible'], [0x200d, 'invisible'], [0x202e, 'invisible'],
  [0x2066, 'invisible'], [0x2060, 'invisible'], [0xfeff, 'invisible'], [0xe0041, 'invisible'],
  [0x00e9, null], [0x00a0, null], [0x4e2d, null],
];

for (const [cp, rule] of CHARACTERS) {
  test(`characters: U+${cp.toString(16).toUpperCase().padStart(4, '0')} is ${rule ? `refused as ${rule}` : 'allowed'}`, t => {
    const r = runSeamA(stage(t, { 'pact/agents/parity-agent.md': agent(['name: parity-agent', 'description: A test agent.', 'tools: [Read, Glob, Grep]'], `Body ${String.fromCodePoint(cp)} here.\n`) }));
    if (rule) assert.ok(failRules(r.stdout).includes(rule), r.out);
    else assert.equal(r.code, 0, r.out);
  });
}
