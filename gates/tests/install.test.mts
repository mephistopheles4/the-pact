// The install script end to end, against a throwaway git repo built from this
// tree and a throwaway --home folder. Never touches ~/.claude.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { applyBound, applyBoundInProcess, basePath, commitAll, git, home, install, installInProcess, listTree, makeRepo, passed, refused, sharedRepo, starts, total, WIN, wrapCheck } from './install-harness.mts';
import { plantModule } from './gate-files.mts';
import { runCore } from './gate-run.mts';
import { NODE_FLOOR } from '../shared.mts';
import { READ_ONLY, agent, claudeCut, forClaude, plainAgent, withoutOpenMarks } from './text.mts';
import { tempDir, writeTree } from './tree.mts';

// The throwaway-repo builder, install runner and the small helpers are the harness's.
//
// These cases run the Node install (#153, S13). A decision the install makes
// in a pure function is a row in install-core.test.mts; a case stays here when
// only a whole run can show it, or when it checks that a refused install wrote
// nothing (#210).

/** A file in `root` with its one `from` replaced by `to`. */
function edit(root, rel, from, to) {
  const p = join(root, ...rel.split('/'));
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(from).length, 2, `${rel} holds the plant's target once`);
  writeFileSync(p, s.replace(from, () => to));
}

// ------------------------------------------------------------ happy path

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test("a file of the gate's tests or of CI's checks is not staged, checked or recorded as part of the gate", t => {
  // The harness leaves them out of every throwaway repo, so plant one in each.
  const repo = makeRepo(t, root => {
    for (const f of ['tests/planted.test.mjs', 'mdlint/check.mjs', 'testlint/check.mjs', 'typecheck/check.mjs', 'package.json', 'package-lock.json']) {
      mkdirSync(dirname(join(root, 'gates', f)), { recursive: true });
      writeFileSync(join(root, 'gates', f), f.endsWith('.json') ? '{}\n' : "throw new Error('the install must not read this');\n");
    }
  });
  const h = home(t);
  const r = applyBound(repo, h);
  assert.equal(r.code, 0, r.out);
  const manifest = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8'));
  const inGate = manifest.gate.map(g => g.path).filter(p => !/^gates\/([a-z-]+\.m[jt]s|settings-allowlist\.json)$/.test(p));
  assert.deepEqual(inGate, []);
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
// #272 C18: two applies on one home at one commit each take a backup (the last assertion).
test('the owner\'s own live agent is never deleted, and an old manifest deletes nothing', t => {
  const repo = sharedRepo();
  const h = home(t);
  writeTree(h, { '.claude/agents/my-own.md': plainAgent('my-own') });
  assert.equal(applyBound(repo, h).code, 0);
  // A manifest from before the gate: the same files, no gate block.
  const mf = join(h, '.pact', 'install.json');
  const old = JSON.parse(readFileSync(mf, 'utf8'));
  delete old.gate;
  writeFileSync(mf, JSON.stringify(old));
  const dry = install(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.equal(total(dry, 'Delete'), 0, dry.out);
  assert.match(dry.stdout, /^Gate: no gate recorded at the last install$/m, dry.out);
  const r = applyBound(repo, h);
  assert.equal(r.code, 0, r.out);
  assert.ok(existsSync(join(h, '.claude', 'agents', 'my-own.md')));
  for (const f of readdirSync(join(repo, 'pact', 'agents'))) assert.ok(existsSync(join(h, '.claude', 'agents', f)), f);
  assert.equal(readdirSync(join(h, '.pact', 'backups')).length, 2);
});

// PACT-126 C3: applyBound's kept hash only picks a likely one, so a stale pick costs a start and changes nothing else.
test('applyBound with a stale kept hash falls back to a dry run, and installs what a fresh apply installs', t => {
  const repo = sharedRepo();
  // The kept hash is picked by a block's name and not its text, so a home with the same names and another text gets a stale one.
  const homeOf = text => {
    const h = home(t);
    writeTree(h, { '.pact/config.json': '{"schema": 1, "edits": [{"mark": "moves", "op": "add-after", "file": "extra.md"}]}\n', '.pact/blocks/extra.md': `- **Extra.** ${text}\n` });
    return h;
  };
  passed(applyBound(repo, homeOf('One text.')));
  const kept = homeOf('Another text.');
  const before = starts();
  passed(applyBound(repo, kept));
  assert.equal(starts() - before, 3, 'the stale apply, the dry run and the apply');
  const fresh = homeOf('Another text.');
  const beforeFresh = starts();
  passed(applyBound(repo, fresh, { fresh: true }));
  assert.equal(starts() - beforeFresh, 2, 'fresh: the dry run and the apply, past the kept hash');
  // Backup names carry a timestamp.
  const tree = h => listTree(h).map(p => p.replace(/\\/g, '/')).filter(p => !p.startsWith('.pact/backups/'));
  assert.deepEqual(tree(kept), tree(fresh));
});

// ------------------------------------------------------------ gate fingerprints

// The one end-to-end case for the runner's gate block (#210, at Test): the
// in-process rows check the block's lines, this one that the runner hands it
// the last install's record and today's gate.
test('bad case: an edited install script is flagged in the dry run', t => {
  const repo = makeRepo(t);
  const h = home(t);
  assert.equal(applyBound(repo, h).code, 0);
  const p = join(repo, 'gates', 'install-run.mts');
  writeFileSync(p, `${readFileSync(p, 'utf8')}// edited\n`);
  commitAll(repo);
  const r = install(repo, h);
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^Gate: CHANGED since the last install$/m, r.out);
  assert.match(r.stdout, /^ {2}changed gates\/install-run\.mts$/m, r.out);
});

// ------------------------------------------------------------ fails closed

// The Node install runs every check in-process on the Node that started it
// (S6, rows P2 and R4), so these cases plant faults in the renderer's core,
// and the Node lookup cases show that nothing on PATH is ever run as Node.

test('bad case: a renderer with no RESULT line refuses, and --apply changes nothing', t => {
  const repo = makeRepo(t, root => wrapCheck(root, 'render-core', { after: 'r.lines.pop();' }));
  const h = home(t);
  const r = install(repo, h, { apply: true });
  refused(r, /^REFUSED: the renderer did not end with "RESULT: pass"\./m);
  assert.deepEqual(listTree(h), ['.claude']);
  assert.doesNotMatch(r.stdout, /^seam-a\| /m, 'seam A ran after the renderer failed');
});

// A floor one major above this Node shows the bootstrap's refusal, through a whole install; package.test.mts has the minor's cases.
test('bad case: a Node older than the bootstrap\'s floor refuses', t => {
  const above = `${Number(process.versions.node.split('.')[0]) + 1}.0`;
  const repo = makeRepo(t);
  edit(repo, 'gates/install.mjs', "const FLOOR = '24.15';", `const FLOOR = '${above}';`);
  const r = install(repo, home(t));
  refused(r, new RegExp(`^REFUSED: the install needs Node ${above.replace('.', '\\.')} or later; this is Node `, 'm'));
  assert.doesNotMatch(r.stdout, /^Install from commit /m, r.out);
});

// PACT-440: the launcher's builder choice stops before it deletes a package or starts npm. The preload makes it read Node 24.14, and with type
// stripping off, as on a Node too old for it, a .mts loaded before the refusal would crash instead.
test('bad case (PACT-440): gates/launch-builder.mjs on Node 24.14 refuses, says to update Node, and touches no package', t => {
  const repo = makeRepo(t);
  const h = home(t);
  const kept = join(repo, 'pact', 'deps', 'node_modules', 'kept');
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, 'x');
  const { NODE_OPTIONS: _, ...env } = process.env;
  const as = `data:text/javascript,${encodeURIComponent("Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '24.14.0' } });")}`;
  const r = spawnSync(process.execPath, ['--no-experimental-strip-types', '--import', as, join(repo, 'gates', 'launch-builder.mjs'), '--home', h], { cwd: h, env: { ...env, HOME: h, USERPROFILE: h }, encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(r.stdout.trim().split(/\r?\n/), ['REFUSED: the builder needs Node 24.15 or later; this is Node 24.14.0. [node-old]', 'NEXT: update Node to 24.15 or later, then run the same command again.', 'RESULT: refused']);
  assert.ok(existsSync(kept), 'the packages were deleted before the refusal');
  const text = readFileSync(join(repo, 'gates', 'launch-builder.mjs'), 'utf8');
  assert.equal(/^const FLOOR = '([^']+)'/m.exec(text)?.[1], NODE_FLOOR);
  assert.equal(existsSync(join(h, '.pact')), false);
});

test('bad case: a crash refuses, and its stderr is never echoed', t => {
  const repo = makeRepo(t, root => wrapCheck(root, 'render-core', { before: "process.stderr.write('CANARYcrash boom\\n'); process.exit(134);" }));
  const r = install(repo, home(t));
  refused(r, /^REFUSED: the install runner did not end with a pass\./m);
  assert.doesNotMatch(r.out, /CANARYcrash/);
});

// No Node lookup happens (S6, P2): with no Node on PATH, the install still
// runs every check on the Node that started it.
test('with no Node on PATH, the install runs on the Node that started it', t => {
  for (const d of basePath()) {
    assert.ok(!existsSync(join(d, WIN ? 'node.exe' : 'node')), `node found in ${d}; the test would pass for the wrong reason`);
  }
  const r = install(sharedRepo(), home(t), { path: basePath() });
  passed(r);
  assert.ok(r.stdout.includes(`Node: ${process.execPath} (${process.version})`), r.out);
});

// A shim first on PATH is never run (S6, P2): the install passes on the Node that started it.
test('a node.cmd shim first on PATH is never run', { skip: !WIN && 'a .cmd shim runs only on Windows (not run)' }, t => {
  const d = tempDir(t, 'pact-shim-');
  const marker = join(d, 'ran');
  writeFileSync(join(d, 'node.cmd'), `@echo ran> "${marker}"\r\n@"${process.execPath}" %*\r\n`);
  const r = install(sharedRepo(), home(t), { path: [d, ...basePath()] });
  passed(r);
  assert.ok(!existsSync(marker), 'the node.cmd shim ran');
});

// The bootstrap's own case check, before anything is staged; the runner's
// copy in parseTree is a row in install-core.test.mts (#210, at Test). The
// runner's copy refuses in the same words, so a marker the planted runner
// prints first shows which one refused (#210, round 2).
test('bad case: two paths in the commit that differ only in case refuse', t => {
  const MARK = 'MARK the runner started';
  const repo = makeRepo(t, root => edit(root, 'gates/install-run.mts', "  const tree = requestPart.parseTree(readFileSync(join(work, 'tree')));", `  say('${MARK}');\n  const tree = requestPart.parseTree(readFileSync(join(work, 'tree')));`));
  assert.ok(install(repo, home(t)).stdout.includes(MARK), 'control: the planted runner prints its marker when it starts');
  // Built in the index, since a folding disk cannot hold both files.
  const tmp = join(repo, 'Executability-lens.tmp');
  writeFileSync(tmp, plainAgent('Executability-lens'));
  const id = git(repo, 'hash-object', '-w', tmp).trim();
  rmSync(tmp);
  git(repo, 'update-index', '--add', '--cacheinfo', `100644,${id},pact/agents/Executability-lens.md`);
  git(repo, 'commit', '-q', '-m', 'case collision');
  assert.match(git(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'pact/agents'), /Executability-lens\.md[\s\S]*executability-lens\.md|executability-lens\.md[\s\S]*Executability-lens\.md/);
  const r = install(repo, home(t));
  refused(r, /^REFUSED: the commit holds two paths that differ only in case: /m);
  assert.ok(!r.stdout.includes(MARK), 'the runner started, so the bootstrap did not refuse');
});

// The bootstrap walks PATH itself and skips relative entries (S6, G2), so on
// any OS a git in the working folder, or named by a "." on PATH, never runs.
test('bad case: a git planted in the folder the install runs from is never run', t => {
  const repo = makeRepo(t);
  const marker = join(repo, 'planted-ran');
  if (WIN) cpSync(process.execPath, join(repo, 'git.exe'));
  else {
    writeFileSync(join(repo, 'git'), `#!/bin/sh\ntouch "${marker}"\nexit 1\n`);
    chmodSync(join(repo, 'git'), 0o755);
  }
  const r = install(repo, home(t), { path: ['.', dirname(process.execPath), ...basePath()] });
  passed(r);
  assert.ok(!existsSync(marker), 'the planted git ran');
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('lines built from the install record are cleaned', t => {
  const repo = sharedRepo();
  const h = home(t);
  assert.equal(applyBound(repo, h).code, 0);
  const mf = join(h, '.pact', 'install.json');
  const m = JSON.parse(readFileSync(mf, 'utf8'));
  m.gate.push({ path: 'gates/\u001b[2Kx', sha256: 'aa' });
  m.files.push({ harness: 'claude', path: '.claude/agents/\u001b[2Ky.md', sha256: 'aa' });
  m.commit = '\u001b[2Kc';
  writeFileSync(mf, JSON.stringify(m));
  const r = install(repo, h);
  assert.ok(!r.stdout.includes('\x1b'), JSON.stringify(r.stdout));
});
test('bad case: a live agents folder that is a link refuses', t => {
  const repo = sharedRepo();
  const h = home(t);
  const elsewhere = tempDir(t, 'pact-elsewhere-');
  try {
    symlinkSync(elsewhere, join(h, '.claude', 'agents'), 'junction');
  } catch {
    t.skip('cannot create a link here');
    return;
  }
  const r = install(repo, h, { apply: true });
  refused(r);
  assert.match(r.stdout, /path through a link/);
  assert.deepEqual(listTree(elsewhere), []);
});

// ADR 0069: a planted name that doesn't match its file, which seam A refuses, passes because only the commit is checked.
test('the check runs on the commit, not on uncommitted edits, and says so', t => {
  const repo = makeRepo(t);
  const p = join(repo, 'pact', 'agents', 'executability-lens.md');
  const text = readFileSync(p, 'utf8');
  assert.match(text, /^name: executability-lens$/m);
  writeFileSync(p, text.replace(/^name: executability-lens$/m, 'name: other-lens'));
  const r = install(repo, home(t));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /uncommitted edits are not checked/);
});

// ------------------------------------------------------------ the check's own output


/** Replace the one `from` in seam A's files with `to`. */
function plantSeamAOnce(root, from, to) {
  plantModule(join(root, 'gates'), 'seam-a', from, to);
}

test('bad case: a seam A that leaves a file off its install list refuses', t => {
  const repo = makeRepo(t, root =>
    plantSeamAOnce(root, '// @@TEST-INSTALL-HOOK@@', "if (dest === '@claude/agents/scout.md') continue;"),
  );
  const r = install(repo, home(t));
  refused(r);
  assert.match(r.stdout, /copy set/);
});

test('bad case: seam A output cannot carry control codes or hide the gate block', t => {
  const repo = makeRepo(t, root => wrapCheck(root, 'seam-a-core', { after: "r.lines.unshift('\\x1b[1A\\x1b[2K\\rGate: unchanged since the last install');" }));
  const r = install(repo, home(t));
  assert.equal(r.code, 0, r.out);
  assert.ok(!r.stdout.includes('\x1b') && !r.stdout.includes('\r'), JSON.stringify(r.stdout));
  assert.match(r.stdout, /^seam-a\| \?\[1A\?\[2K\?Gate: unchanged/m);
  const lines = r.stdout.split('\n');
  const lastSeam = lines.findLastIndex(l => l.startsWith('seam-a|'));
  const gate = lines.findIndex(l => /^Gate: /.test(l));
  assert.ok(gate > lastSeam, r.stdout);
});

// #261 C5
test('canary: the install never echoes agent file content', t => {
  const C = 'CANARYzq';
  const repo = makeRepo(t, root => {
    writeTree(root, {
      'pact/agents/c1.md': plainAgent('c1', [`model: ${C}: x`, `${C}key: y`]),
      'pact/agents/c2.md': agent([`name: ${C}`, 'description: x', READ_ONLY]),
    });
  });
  const r = install(repo, home(t));
  refused(r);
  assert.ok(!r.out.includes(C), r.out);
});

// ------------------------------------------------------------ the pact text (#33)

// unlisted-live (#261, S5): the review file is never laid over a live file the pact did not put there.
test('bad case: a live .pact/review.md the record does not list refuses, on the dry run and on --apply, and nothing is written', t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.pact'), { recursive: true });
  writeFileSync(join(h, '.pact', 'review.md'), 'my own notes\n');
  const before = listTree(h);
  for (const r of [install(repo, h), install(repo, h, { apply: true })]) {
    refused(r);
    assert.match(r.stdout, /^REFUSED: \.pact\/review\.md already exists, and the install record does not list it, so the pact did not put it there\. Move it out of the way, then install again\./m, r.out);
  }
  assert.deepEqual(listTree(h), before);
  assert.equal(readFileSync(join(h, '.pact', 'review.md'), 'utf8'), 'my own notes\n');
});

// ------------------------------------------------------------ the check's runner, on real Node

// ------------------------------------------------------------ the renderer (#53)

const sha256 = b => createHash('sha256').update(b).digest('hex');

// The renderer's lines the planted cases hook onto.
const R_HASH = '`RENDERED ${sha256(rendered)}`';
const R_RENDER = '  const { rendered, diff } = apply(lines, swaps);';

/** Replace the one `from` in the renderer's files with `to`. */
function plantRenderer(root, from, to) {
  plantModule(join(root, 'gates'), 'render', from, to);
}

/**
 * The repo's committed rules file: its source bytes, and the render a home
 * with no configuration of its own gets, the pact's default (#183 T4a), from
 * the renderer run on the repo's own default folder.
 */
function rulesOf(t, repo) {
  const source = readFileSync(join(repo, 'pact', 'rules.md'));
  const out = tempDir(t, 'pact-render-');
  const r = runCore('render', [join(repo, 'pact', 'rules.md'), out, tempDir(t, 'pact-nohome-'), join(repo, 'builder', 'default-config')]);
  assert.equal(r.failed, false, r.lines.join('\n'));
  // The renderer's own output, which its RENDERED line names, and what Claude Code receives from it.
  const configured = readFileSync(join(out, 'CLAUDE.md'));
  const { rules: rendered } = claudeCut(forClaude(configured.toString('utf8')));
  assert.notDeepEqual(rendered, Buffer.from(forClaude(withoutOpenMarks(source.toString('utf8')))), 'the default changes nothing, so this test would pass for the wrong reason');
  return { source, configured, rendered };
}

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('bad case: a record whose rules-file hash is not the rendered bytes\' hash is drift, and --apply refuses', t => {
  const repo = sharedRepo();
  const { source, rendered } = rulesOf(t, repo);
  const h = home(t);
  assert.equal(applyBound(repo, h).code, 0);
  // The hash an install that ignored the render would have recorded.
  const mf = join(h, '.pact', 'install.json');
  const m = JSON.parse(readFileSync(mf, 'utf8'));
  m.files.find(f => f.path === '.claude/CLAUDE.md').sha256 = sha256(source);
  writeFileSync(mf, JSON.stringify(m));
  const dry = install(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.equal(total(dry, 'Drift'), 1, dry.out);
  assert.match(dry.stdout, /^ {2}\.claude\/CLAUDE\.md \(changed since the install\)$/m, dry.out);
  const r = applyBound(repo, h);
  refused(r, /^REFUSED: installed files or settings entries changed since the last install\./m);
  assert.deepEqual(readFileSync(join(h, '.claude', 'CLAUDE.md')), rendered);
});

// PACT-446 C3, C4: a home folder kept in git, on a clone that converts line endings.
test('installed files whose line endings alone changed are no drift and are written back; a real edit in one is drift', async t => {
  const repo = sharedRepo();
  const h = home(t);
  passed(await applyBoundInProcess(repo, h));
  const rels = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8')).files.map(f => f.path).filter(p => p.endsWith('.md'));
  assert.ok(rels.includes('.claude/CLAUDE.md') && rels.some(p => p.startsWith('.claude/agents/')), rels.join(', '));
  const wrote = new Map<string, string>(rels.map(p => [p, readFileSync(join(h, p), 'latin1')]));
  for (const [p, text] of wrote) writeFileSync(join(h, p), text.replaceAll('\n', '\r\n'), 'latin1');

  const claudeMd = join(h, '.claude', 'CLAUDE.md');
  const converted = readFileSync(claudeMd);
  writeFileSync(claudeMd, Buffer.concat([converted, Buffer.from('mine\r\n')]));
  const edited = await installInProcess(repo, h);
  assert.equal(total(edited, 'Drift'), 1, edited.out);
  assert.match(edited.stdout, /^ {2}\.claude\/CLAUDE\.md \(changed since the install\)\r?$/m, edited.out);
  writeFileSync(claudeMd, converted);

  const dry = await installInProcess(repo, h);
  assert.equal(total(dry, 'Drift'), 0, dry.out);
  assert.equal(total(dry, 'Yours, left as is'), 0, dry.out);
  passed(await applyBoundInProcess(repo, h));
  for (const [p, text] of wrote) assert.equal(readFileSync(join(h, p), 'latin1'), text, p);
  // C6: the backup names the bytes it copied, line endings and all.
  const backups = join(h, '.pact', 'backups');
  const kept = readdirSync(backups).flatMap(b => JSON.parse(readFileSync(join(backups, b, 'manifest.json'), 'utf8')).entries).filter(e => e.path === '.claude/CLAUDE.md' && e.was === 'file');
  assert.deepEqual(kept.map(e => e.sha256), [sha256(converted)]);
});

test('bad case: a renderer that reports a hash other than its output\'s refuses', t => {
  const repo = makeRepo(t, root => plantRenderer(root, R_HASH, "`RENDERED ${'0'.repeat(64)}`"));
  const h = home(t);
  const r = install(repo, h, { apply: true });
  refused(r);
  assert.match(r.stdout, /^REFUSED: the rendered rules file's hash does not match the one the renderer reported\./m, r.out);
  assert.deepEqual(listTree(h), ['.claude']);
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('the renderer and the rules file come from the commit: working-tree-only edits to them are not what runs', t => {
  const repo = makeRepo(t);
  const { configured } = rulesOf(t, repo);
  writeFileSync(join(repo, 'gates', 'render.mts'), "process.stdout.write('RESULT: fail\\n');\nprocess.exit(1);\n");
  const md = join(repo, 'pact', 'rules.md');
  writeFileSync(md, `${readFileSync(md, 'utf8')}CANARYworktree\n`);
  const r = install(repo, home(t));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^render\| RESULT: pass$/m, r.out);
  assert.match(r.stdout, new RegExp(`^render\\| RENDERED ${sha256(configured)}$`, 'm'), r.out);
  assert.match(r.stdout, /uncommitted edits are not checked/, r.out);
});

// The runner loads the renderer's core in-process (S3), so that is the file a commit can lack.
test('bad case: a commit with no renderer refuses', t => {
  const repo = makeRepo(t, root => rmSync(join(root, 'gates', 'render-core.mjs')));
  const r = install(repo, home(t));
  refused(r, /^REFUSED: the commit's gates\/render-core\.mjs could not be loaded\./m);
});

// Fail closed (#155): a core the runner can't load refuses before it runs.
test("bad case: a commit with seam A's core deleted refuses, since the runner can't load it", t => {
  const repo = makeRepo(t, root => rmSync(join(root, 'gates', 'seam-a-core.mts')));
  const r = install(repo, home(t));
  refused(r, /^REFUSED: the commit's gates\/seam-a-core\.mts could not be loaded\./m);
  assert.doesNotMatch(r.stdout, /^seam-a\| /m, r.out);
});

// #PACT-147 C2: unmoved legacy payload files committed alongside the moved tree are not staged or installed.
test('C2: unmoved legacy payload files in a commit are ignored by staging and never installed', t => {
  const repo = makeRepo(t, root => writeTree(root, {
    'claude/CLAUDE.md': '# legacy rules\n',
    'claude/agents/legacy-only.md': plainAgent('legacy-only'),
    'claude/tools/poster.mjs': '// legacy tool\n',
  }));
  const h = home(t);
  passed(applyBound(repo, h));
  assert.equal(existsSync(join(h, '.claude', 'agents', 'legacy-only.md')), false);
  assert.equal(existsSync(join(h, '.pact', 'builder', 'claude')), false);
  assert.doesNotMatch(readFileSync(join(h, '.claude', 'CLAUDE.md'), 'utf8'), /# legacy rules/);
});

