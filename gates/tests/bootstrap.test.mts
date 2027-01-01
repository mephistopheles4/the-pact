// PACT-105 C22, C25 and C28, and PACT-238 C6: the release bootstrap. A stand-in for the pact's
// repo holds a stub install and a stub builder that record how they were run; no test here runs the
// install or reaches the network. Most tests also hand the bootstrap a stand-in for git (PACT-517).
// Real git, on a throwaway local repo, stays where its own answer is the point.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';

const BOOT = join(REPO, 'bin', 'pact.mjs');
const boot = () => import(pathToFileURL(BOOT).href);
const WIN = process.platform === 'win32';

const STUB = [
  "import { appendFileSync } from 'node:fs';",
  'const argv = process.argv.slice(1);',
  "const isApply = argv.includes('--apply');",
  "const record = { argv, cwd: process.cwd(), path: process.env.PATH ?? process.env.Path, nodeOptions: process.env.NODE_OPTIONS ?? null, home: process.platform === 'win32' ? process.env.USERPROFILE : process.env.HOME };",
  "appendFileSync(process.env.STUB_OUT, JSON.stringify(record) + '\\n');",
  'if (isApply && process.env.STUB_KILL_APPLY) { process.kill(process.pid, process.env.STUB_KILL_APPLY); }',
  'const out = isApply ? (process.env.STUB_APPLY_OUT ?? \'RESULT: pass\') : (process.env.STUB_DRY_OUT ?? \'RESULT: pass\');',
  "if (out) process.stdout.write(out + '\\n');",
  'process.exitCode = Number(isApply ? (process.env.STUB_APPLY_EXIT ?? 0) : (process.env.STUB_EXIT ?? 0));',
  '',
].join('\n');

const BUILDER_STUB = "import { writeFileSync } from 'node:fs';\nwriteFileSync(process.env.STUB_OUT + '.builder', JSON.stringify({ argv: process.argv.slice(1), cwd: process.cwd(), path: process.env.PATH ?? process.env.Path, nodeOptions: process.env.NODE_OPTIONS ?? null, home: process.platform === 'win32' ? process.env.USERPROFILE : process.env.HOME }));\nprocess.exitCode = Number(process.env.STUB_EXIT ?? 0);\n";

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

/** A real repo whose commits each hold the stub install in `folder`, with `release(name)` committing and tagging one. */
function remote(t, folder = 'gates') {
  const dir = tempDir(t, 'pact-remote-');
  git(dir, 'init', '-q', '-b', 'main');
  for (const [k, v] of [['user.email', 'test@example.invalid'], ['user.name', 'gate test'], ['commit.gpgsign', 'false'], ['tag.gpgsign', 'false']]) git(dir, 'config', k, v);
  mkdirSync(join(dir, folder));
  writeFileSync(join(dir, folder, 'install.mjs'), STUB);
  writeFileSync(join(dir, folder, 'launch-builder.mjs'), BUILDER_STUB);
  let n = 0;
  const release = (name, { annotated = false } = {}) => {
    writeFileSync(join(dir, 'n'), `${(n += 1)}\n`);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', name);
    git(dir, 'tag', ...(annotated ? ['-a', '-m', name] : []), name);
    return git(dir, 'rev-parse', 'HEAD');
  };
  return { dir, url: pathToFileURL(dir).href, release, branch: (name: string) => git(dir, 'branch', name) };
}

/**
 * The same repo for the tests where git's own answer isn't the point: `startGit` answers the bootstrap's questions, and a clone
 * writes the stub files. A clone keeps its head and whether it holds one commit in its .git folder, as a real one does. A
 * question the bootstrap never asked before throws, and fails the run.
 */
function standIn(folder = 'gates') {
  const url = 'https://example.invalid/the-pact';
  const id = (word: string) => createHash('sha1').update(word).digest('hex');
  const tags = new Map<string, { commit: string; object?: string }>();
  const files = new Map([['install.mjs', STUB], ['launch-builder.mjs', BUILDER_STUB]]);
  const held = new Map<string, [string, string][]>();
  const branches = new Map<string, string>();
  const release = (name: string, { annotated = false } = {}) => {
    const commit = id(`commit ${held.size} ${name}`);
    held.set(commit, [...files]);
    branches.set('main', commit);
    tags.set(name, { commit, ...(annotated ? { object: id(`tag ${name}`) } : {}) });
    return commit;
  };
  const said = (stdout: string, status = 0) => ({ status, stdout, stderr: '', error: undefined, signal: null });
  const answer = (args: string[]) => {
    const words = args.join(' ');
    if (words === 'rev-parse --is-inside-work-tree') return said('', 128);
    if (words === `ls-remote --tags ${url}`) return said([...tags].map(([name, { commit, object }]) => `${object ?? commit}\trefs/tags/${name}\n${object ? `${commit}\trefs/tags/${name}^{}\n` : ''}`).join(''));
    if (words === `ls-remote ${url} refs/heads/main`) return said(branches.has('main') ? `${branches.get('main')}\trefs/heads/main\n` : '');
    const clone = /^clone --quiet (--single-branch|--depth 1) --branch (\S+) -c core\.autocrlf=false -c core\.eol=lf -- (\S+) /.exec(words);
    if (clone?.[3] === url) {
      const dir = args.at(-1);
      // As git does: a branch wins over a tag of the same name.
      const commit = branches.get(clone[2]) ?? tags.get(clone[2])?.commit;
      if (!commit) return said('', 128);
      mkdirSync(join(dir, folder), { recursive: true });
      mkdirSync(join(dir, '.git'));
      for (const [name, text] of held.get(commit)) writeFileSync(join(dir, folder, name), text);
      writeFileSync(join(dir, '.git', 'HEAD'), `${commit}\n`);
      if (clone[1] === '--depth 1') writeFileSync(join(dir, '.git', 'shallow'), `${commit}\n`);
      return said('');
    }
    if (args[0] === '--git-dir' && words.endsWith(' rev-parse --verify HEAD')) return said(readFileSync(join(args[1], 'HEAD'), 'utf8'));
    if (args[0] === '--git-dir' && words.endsWith(' rev-parse --is-shallow-repository')) return said(`${existsSync(join(args[1], 'shallow'))}\n`);
    throw new Error(`the stand-in for git has no answer to: ${words}`);
  };
  const startGit: any = (_git: string, args: string[]) => {
    assert.deepEqual(args.slice(0, 2), ['-c', 'core.fsmonitor=false']);
    return answer(args.slice(2));
  };
  return { url, startGit, release, files, branches, branch: (name: string) => branches.set(name, branches.get('main')) };
}

/** One bootstrap run in-process, against a real repo, a stand-in or a bare address: its code, its lines, recorded runs, prompts, and home. */
async function run(t, from: string | { url: string; startGit?: any }, { argv = ['--default'], home = tempDir(t, 'pact-home-'), env, tty = false, answer, answers }: { argv?: string[]; home?: string; env?: any; tty?: boolean; answer?: any; answers?: any } = {}) {
  const { main } = await boot();
  const { url, startGit } = typeof from === 'string' ? { url: from, startGit: undefined } : from;
  const stubOut = join(tempDir(t, 'pact-stub-'), 'ran.jsonl');
  const lines = [];
  const prompts = [];
  const queue = answers ? [...answers] : [answer];
  const code = await main({
    argv: [...argv, '--home', home],
    env: { ...(env ?? process.env), STUB_OUT: stubOut },
    url,
    startGit,
    tty,
    ask: async prompt => {
      prompts.push(prompt);
      return queue.shift();
    },
    say: l => lines.push(l),
    stdio: 'ignore',
  });
  const runs = existsSync(stubOut)
    ? readFileSync(stubOut, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(l => JSON.parse(l))
    : [];
  const built = existsSync(`${stubOut}.builder`) ? JSON.parse(readFileSync(`${stubOut}.builder`, 'utf8')) : null;
  return { code, out: lines.join('\n'), ran: runs[0] ?? null, runs, built, prompts, home };
}

const source = home => join(home, '.pact', 'source');
const clones = home => (existsSync(source(home)) ? readdirSync(source(home)).filter(n => n !== 'clones.json').sort() : []);
const tagOf = out => /^Release: (\S+) /m.exec(out)?.[1] ?? null;
const HASH = 'a'.repeat(64);
const dryOutput = (tag, sha, { promptLine = 'Prompt: ready (warnings: 0, security-defaults: no, identity: no)', hash = HASH, drift = 'Drift: 0', workingTree = 'Working tree: clean', extra = [] } = {}) => [
  `Check: passed on commit ${sha}`,
  drift,
  ...extra,
  workingTree,
  ...(promptLine ? [promptLine] : []),
  "Dry run only. After the owner's go-ahead, run:",
  // A null tag is a checkout's own line, as main's clone prints it.
  `  env -u NODE_OPTIONS node ${tag === null ? "gates/install.mjs --home '/home/x'" : `'/home/x/.pact/source/${sha}/gates/install.mjs' --release ${tag}`} --apply --commit ${sha}${hash ? ` --rendered-hash ${hash}` : ''}`,
  'RESULT: pass',
].join('\n');

// PACT-238 C6, R1: what git lists, clones and answers for an annotated tag, whose own id is not its commit's.
for (const [how, repo] of [['real git', remote], ['the stand-in', () => standIn()]] as const) test(`bootstrap: with ${how}, an annotated tag is read as its commit, cloned as one commit, and its head checked`, async t => {
  const r = repo(t);
  r.release('v1.1.0');
  const top = r.release('v1.2.0', { annotated: true });
  const got = await run(t, r);
  assert.equal(got.code, 0, got.out);
  assert.match(got.out, new RegExp(`^Release: v1\\.2\\.0 \\(commit ${top}\\)$`, 'm'));
  assert.deepEqual(clones(got.home), [top]);
  assert.ok(existsSync(join(source(got.home), top, '.git', 'shallow')), 'the clone holds one commit');
});

// PACT-238 C6, R1
test('bootstrap: takes the highest stable tag by number and refuses a 0-tag repo cleanly', async t => {
  const r = standIn();
  r.release('v2.10.0');
  const top = r.release('v2.10.1', { annotated: true });
  r.release('v2.9.0');
  r.release('v1.10.0');
  r.release('v3.0.0-beta.1');
  const got = await run(t, r);
  assert.equal(got.code, 0, got.out);
  assert.match(got.out, new RegExp(`^Release: v2\\.10\\.1 \\(commit ${top}\\)$`, 'm'));
  assert.deepEqual(clones(got.home), [top]);

  const none = await run(t, standIn());
  assert.equal(none.code, 1, none.out);
  assert.match(none.out, /\[release-none\]/);
  assert.equal(existsSync(join(none.home, '.pact')), false);
});

// PACT-238 R1: the launcher on npm runs releases made after it, so this repo's install takes what 1.1.0 sends.
test('bootstrap: the installer here takes the arguments the published launcher sends', async () => {
  const { parseArgs } = await import(pathToFileURL(join(REPO, 'gates', 'install-request.mts')).href);
  const home = WIN ? 'C:\\home' : '/home/x';
  const dry = parseArgs(['--release', 'v1.1.0', '--fetch', '--home', home], process.platform);
  assert.deepEqual([dry.release, dry.fetch, dry.apply, dry.home], ['v1.1.0', true, false, home]);
  const commit = 'b'.repeat(40);
  const apply = parseArgs(['--release', 'v1.1.0', '--apply', '--commit', commit, '--rendered-hash', HASH, '--home', home], process.platform);
  assert.deepEqual([apply.release, apply.apply, apply.commit, apply.renderedHash, apply.home], ['v1.1.0', true, commit, HASH, home]);
});

// PACT-238 C6
test('bootstrap: runs the clone\'s install by its full path as a dry run, from the home folder, and refuses --channel/--apply/--yes/-y', async t => {
  const r = standIn();
  const sha = r.release('v1.1.0');
  const got = await run(t, r, { env: { ...process.env, NODE_OPTIONS: '--no-warnings' } });
  assert.equal(got.ran.nodeOptions, null);
  assert.deepEqual(got.ran.argv, [join(source(got.home), sha, 'gates', 'install.mjs'), '--release', 'v1.1.0', '--home', got.home]);
  assert.equal(realpathSync.native(got.ran.cwd), realpathSync.native(got.home));
  for (const argv of [['--default', '--channel', 'beta'], ['--default', '--channel', 'stable'], ['--default', '--apply'], ['--default', '--yes'], ['--default', '-y']]) {
    const refused = await run(t, r, { argv });
    assert.equal(refused.code, 1, argv.join(' '));
    assert.match(refused.out, /\[bootstrap-args\]/, argv.join(' '));
    assert.equal(refused.ran, null);
  }
});

// PACT-395: releases up to 1.1.0 hold their install in gate/.
test('bootstrap: a release from before gates/ runs, dry run and apply, from gate/', async t => {
  const r = standIn('gate');
  const sha = r.release('v1.1.0');
  const got = await run(t, r, { tty: true, answer: 'yes', env: { ...process.env, STUB_DRY_OUT: dryOutput('v1.1.0', sha), STUB_APPLY_OUT: 'RESULT: pass' } });
  assert.equal(got.code, 0, got.out);
  assert.deepEqual(got.runs.map(x => x.argv[0]), Array(2).fill(join(source(got.home), sha, 'gate', 'install.mjs')));
  // No published release holds gate/launch-builder.mjs, so the launcher never looks there.
  const builder = await run(t, r, { argv: ['--builder'] });
  assert.equal(builder.code, 1, builder.out);
  assert.match(builder.out, /^REFUSED: v1\.1\.0 does not hold .*\[release-builder\]\nNEXT: .*--default/m);
  assert.equal(builder.built, null);
});

// PACT-302, PACT-238 C6
test('bootstrap: --fetch is passed to the dry run only, never to apply, and refused twice or with --apply', async t => {
  const r = standIn();
  const sha = r.release('v1.1.0');
  const got = await run(t, r, {
    argv: ['--default', '--fetch'],
    tty: true,
    answer: 'yes',
    env: { ...process.env, STUB_DRY_OUT: dryOutput('v1.1.0', sha), STUB_APPLY_OUT: 'RESULT: pass' },
  });
  assert.equal(got.code, 0, got.out);
  assert.equal(got.runs.length, 2);
  assert.equal(got.runs[0].argv.includes('--fetch'), true);
  assert.equal(got.runs[1].argv.includes('--fetch'), false);
  assert.equal(got.runs[1].argv.includes('--apply'), true);
  assert.equal(got.runs[1].argv.includes('--rendered-hash'), true);
  for (const argv of [['--default', '--fetch', '--fetch'], ['--default', '--fetch', '--apply']]) {
    const bad = await run(t, r, { argv });
    assert.match(bad.out, /\[bootstrap-args\]/, argv.join(' '));
    assert.equal(bad.ran, null);
  }
});

test('bootstrap: refuses a clone whose head is not the tag\'s commit, and deletes it', async t => {
  const r = standIn();
  const sha = r.release('v1.1.0');
  const first = await run(t, r);
  const clone = join(source(first.home), sha);
  writeFileSync(join(clone, '.git', 'HEAD'), `${'e'.repeat(40)}\n`);
  const got = await run(t, r, { home: first.home });
  assert.equal(got.code, 1, got.out);
  assert.match(got.out, /\[release-head\]/);
  assert.equal(got.ran, null);
  assert.equal(existsSync(clone), false);
});

for (const [how, repo] of [['real git', remote], ['the stand-in', () => standIn()]] as const) test(`bootstrap: with ${how}, a branch that takes a release tag's name is refused, and its clone deleted`, async t => {
  const r = repo(t);
  r.release('v1.1.0');
  r.release('moved');
  r.branch('v1.1.0');
  const got = await run(t, r);
  assert.match(got.out, /\[release-head\]/);
  assert.equal(got.ran, null);
  assert.deepEqual(clones(got.home), []);
});

test('bootstrap: with no terminal and neither flag it refuses before it fetches or writes anything', async t => {
  const got = await run(t, 'file:///nowhere-at-all', { argv: [] });
  assert.equal(got.code, 1, got.out);
  assert.match(got.out, /\[bootstrap-choice\]/);
  assert.equal(existsSync(join(got.home, '.pact')), false);
});

test('bootstrap: on a terminal with neither flag it asks, and runs the dry run on the default answer only', async t => {
  const r = standIn();
  r.release('v1.1.0');
  assert.notEqual((await run(t, r, { argv: [], tty: true, answers: ['1', 'no'] })).ran, null);
  for (const answer of ['', 'yes', '3']) {
    const got = await run(t, r, { argv: [], tty: true, answer });
    assert.match(got.out, /\[bootstrap-choice\]/, answer);
    assert.equal(got.ran, null, answer);
  }
});

// PACT-105 C25, PACT-238 C6: the builder choice runs the clone's builder and never prompts to apply.
test('bootstrap: the builder choice, asked or flagged, runs the clone\'s builder and never prompts to apply', async t => {
  const r = standIn();
  const sha = r.release('v1.1.0');
  for (const how of [{ argv: [], tty: true, answer: '2' }, { argv: ['--builder'], tty: true, answer: 'yes' }, { argv: ['--builder', '--main'], tty: true, answer: 'yes' }]) {
    const got = await run(t, r, how);
    assert.equal(got.code, 0, got.out);
    const clone = join(source(got.home), sha);
    assert.equal(got.ran, null, 'no install ran');
    assert.deepEqual(got.built.argv, [join(clone, 'gates', 'launch-builder.mjs'), '--home', got.home]);
    assert.equal(got.built.nodeOptions, null);
    assert.match(got.out, /Nothing is installed yet/);
    assert.equal(got.prompts.some(p => p.includes('Type y or yes to apply')), false);
  }
});

// PACT-396: --fetch reaches the builder, and a release from before gates/launch-builder.mjs refuses with a way out.
test('bootstrap: the builder choice passes --fetch on, and refuses a release that holds no gates/launch-builder.mjs', async t => {
  const r = standIn();
  r.release('v1.2.0');
  const got = await run(t, r, { argv: ['--builder', '--fetch'] });
  assert.deepEqual(got.built.argv.slice(1), ['--fetch', '--home', got.home]);
  r.files.delete('launch-builder.mjs');
  r.release('v1.3.0');
  const old = await run(t, r, { argv: ['--builder'] });
  assert.equal(old.code, 1, old.out);
  assert.match(old.out, /^REFUSED: .*\[release-builder\]\nNEXT: .*--default/m);
  const main = await run(t, r, { argv: ['--builder', '--main'] });
  assert.match(main.out, /^REFUSED: main does not hold .*\[release-builder\]$/m);
});

test('bootstrap: a builder that fails ends the run as a failure, with no next step offered', async t => {
  const r = standIn();
  r.release('v1.1.0');
  const got = await run(t, r, { argv: ['--builder'], env: { ...process.env, STUB_EXIT: '1' } });
  assert.equal(got.code, 1, got.out);
  assert.doesNotMatch(got.out, /Nothing is installed yet/);
});

test('bootstrap: --default leaves an existing configuration as it is', async t => {
  const r = standIn();
  r.release('v1.1.0');
  const home = tempDir(t, 'pact-home-');
  mkdirSync(join(home, '.pact'));
  writeFileSync(join(home, '.pact', 'config.json'), '{"mine": 1}\n');
  const got = await run(t, r, { home });
  assert.equal(got.code, 0, got.out);
  assert.equal(readFileSync(join(home, '.pact', 'config.json'), 'utf8'), '{"mine": 1}\n');
});

test('bootstrap: keeps the last three clones it made, and no other folder is deleted', async t => {
  const r = standIn();
  const home = tempDir(t, 'pact-home-');
  const other = 'f'.repeat(40);
  mkdirSync(join(source(home), other), { recursive: true });
  const made = [];
  for (const n of [1, 2, 3, 4, 5]) {
    const tag = `v1.${n}.0`;
    made.push(r.release(tag));
    assert.equal((await run(t, r, { home })).code, 0);
  }
  assert.deepEqual(clones(home), [...made.slice(2), other].sort());
});

test('bootstrap: refuses a home folder inside a git work tree, or one that is not a full path', async t => {
  const inside = remote(t);
  inside.release('v1.1.0');
  const got = await run(t, inside, { home: inside.dir });
  assert.match(got.out, /\[home-work-tree\]/);
  assert.equal(existsSync(join(inside.dir, '.pact')), false);
  assert.match((await run(t, inside, { home: 'relative' })).out, /\[home-path\]/);
});

test('bootstrap: a git planted in the folder it runs from, or on a package-folder PATH entry, never runs', async t => {
  const r = remote(t);
  r.release('v1.1.0');
  const cwd = tempDir(t, 'pact-cwd-');
  const bin = join(cwd, 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  const mark = join(cwd, 'planted-ran');
  for (const dir of [cwd, bin]) {
    if (WIN) copyFileSync(process.execPath, join(dir, 'git.exe'));
    else {
      writeFileSync(join(dir, 'git'), `#!/bin/sh\ntouch '${mark}'\nexit 1\n`);
      chmodSync(join(dir, 'git'), 0o755);
    }
  }
  const path = [bin, '.', '', process.env.PATH ?? process.env.Path].join(delimiter);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^path$/i.test(k)));
  const was = process.cwd();
  process.chdir(cwd);
  let got;
  try {
    got = await run(t, r, { env: { ...env, PATH: path } });
  } finally {
    process.chdir(was);
  }
  assert.equal(got.code, 0, got.out);
  assert.equal(existsSync(mark), false);
  const passed = got.ran.path.split(delimiter);
  assert.deepEqual(passed.filter(p => p === bin || p === '.' || p === ''), [], 'the install is handed a PATH without them');
});

test('bootstrap: run through a link to it, as a package\'s bin is, it still runs', t => {
  const dir = tempDir(t, 'pact-bin-');
  let entry = BOOT;
  if (!WIN) symlinkSync(BOOT, (entry = join(dir, 'pact')));
  const r = spawnSync(process.execPath, [entry, '--no-such-option'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /\[bootstrap-args\]/);
});

// PACT-238 C6: --release takes only stable semver tags vX.Y.Z with major >= 1.
test('bootstrap: --release installs exactly the stable semver tag named and refuses beta/rc/malformed tags', async t => {
  const r = standIn();
  const old = r.release('v1.2.1');
  r.release('v1.4.0');
  const exact = await run(t, r, { argv: ['--default', '--release', 'v1.2.1'] });
  assert.equal(tagOf(exact.out), 'v1.2.1');
  assert.deepEqual(exact.ran.argv.slice(1, 3), ['--release', 'v1.2.1']);
  assert.deepEqual(clones(exact.home), [old]);

  const missing = await run(t, r, { argv: ['--default', '--release', 'v2.0.0'] });
  assert.equal(missing.code, 1);
  assert.match(missing.out, /\[release-none\]/);

  for (const argv of [
    ['--default', '--release', 'v0.1.0'],
    ['--default', '--release', 'v1.2'],
    ['--default', '--release', 'v1.2.0-rc.1'],
    ['--default', '--release', 'v1.2.0-beta.1'],
    ['--default', '--release', 'v1.2.0-alpha.1'],
    ['--default', '--release', 'main'],
    ['--default', '--release'],
    ['--default', '--release', 'v1.1.0', '--release', 'v1.1.0'],
    ['--default', '--main', '--release', 'v1.1.0'],
    ['--default', '--release', 'v1.1.0', '--main'],
    ['--default', '--main', '--main'],
  ]) {
    const got = await run(t, 'file:///nowhere-at-all', { argv });
    assert.equal(got.code, 1, argv.join(' '));
    assert.match(got.out, /\[bootstrap-args\]/, argv.join(' '));
    assert.equal(got.ran, null);
    assert.equal(existsSync(join(got.home, '.pact')), false);
  }
});

// PACT-238 C6: planInteractiveApply fails closed on every non-ready condition.
test('planInteractiveApply: accepts exact ready tail and fails closed on every stop, mismatch, or missing Linux D-Bus', async () => {
  const { planInteractiveApply } = await boot();
  const sha = 'b'.repeat(40);
  const rel = { tag: 'v1.1.0', commit: sha };
  assert.deepEqual(
    planInteractiveApply(dryOutput('v1.1.0', sha, { promptLine: 'Prompt: ready (warnings: 2, security-defaults: yes, identity: no)' }), rel),
    { eligible: true, renderedHash: HASH, warnings: 2, securityDefaults: true, identity: false },
  );
  assert.deepEqual(
    planInteractiveApply(dryOutput('v1.1.0', sha, { promptLine: 'Prompt: ready (warnings: 1, security-defaults: no, identity: yes)' }), rel, { platform: 'linux', env: { DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus' } }),
    { eligible: true, renderedHash: HASH, warnings: 1, securityDefaults: false, identity: true },
  );
  assert.deepEqual(
    planInteractiveApply(dryOutput('v1.1.0', sha, { promptLine: 'Prompt: ready (warnings: 1, security-defaults: no, identity: yes)' }), rel, { platform: 'linux', env: {} }),
    { eligible: false },
  );
  for (const [label, out] of [
    ['missing Prompt line', dryOutput('v1.1.0', sha, { promptLine: null })],
    ['Prompt skip', dryOutput('v1.1.0', sha, { promptLine: 'Prompt: skip (drift; warnings: 0, security-defaults: no, identity: no)' })],
    ['wrong tag in apply line', dryOutput('v1.2.0', sha)],
    ['wrong commit in apply line', dryOutput('v1.1.0', 'c'.repeat(40))],
    ['main\'s apply line for a release', dryOutput(null, sha)],
    ['drift nonzero', dryOutput('v1.1.0', sha, { drift: 'Drift: 1' })],
    ['dirty tree', dryOutput('v1.1.0', sha, { workingTree: 'Working tree: DIRTY (1 path(s))' })],
    ['nothing to do', dryOutput('v1.1.0', sha, { extra: ['Nothing to do.'] })],
    ['refused line', dryOutput('v1.1.0', sha, { extra: ['REFUSED: something'] })],
    ['trailing text on apply line', `${dryOutput('v1.1.0', sha).replace('RESULT: pass', '')}extra\nRESULT: pass`],
  ]) {
    assert.deepEqual(planInteractiveApply(out, rel), { eligible: false }, label);
  }
  // PACT-393: main takes a checkout's line at its own commit, and no release's.
  const main = { tag: null, commit: sha };
  assert.deepEqual(planInteractiveApply(dryOutput(null, sha), main), { eligible: true, renderedHash: HASH, warnings: 0, securityDefaults: false, identity: false });
  // The documented command gives no --home, so the line holds none.
  assert.equal(planInteractiveApply(dryOutput(null, sha).replace(" --home '/home/x'", ''), main).eligible, true);
  assert.deepEqual(planInteractiveApply(dryOutput('v1.1.0', sha), main), { eligible: false });
  assert.deepEqual(planInteractiveApply(dryOutput(null, 'c'.repeat(40)), main), { eligible: false });
});

// PACT-393 C3: --main takes main's newest commit, past the newest tag, and installs it as a checkout.
test('bootstrap: with real git, --main clones main\'s head past the newest tag, says it is untested, asks once and applies that commit with no --release', async t => {
  const r = remote(t);
  r.release('v1.1.0');
  const head = r.release('ahead');
  git(r.dir, 'tag', '-d', 'ahead');
  // A branch whose name only ends like main's, which ls-remote lists first.
  git(r.dir, 'branch', 'a/refs/heads/main', 'v1.1.0');
  const env = { ...process.env, STUB_DRY_OUT: dryOutput(null, head), STUB_APPLY_OUT: 'RESULT: pass' };
  const got = await run(t, r, { argv: ['--default', '--main', '--fetch'], tty: true, answer: 'yes', env });
  assert.equal(got.code, 0, got.out);
  assert.equal(got.out.split('\n')[0], `Main: commit ${head}. This is untested main, not a release: its checks may have failed or still be running.`);
  assert.deepEqual(clones(got.home), [head]);
  assert.equal(got.prompts.length, 1);
  assert.match(got.prompts[0], new RegExp(`^Apply untested main \\(commit ${head}\\) now\\?`));
  const script = join(source(got.home), head, 'gates', 'install.mjs');
  assert.deepEqual(got.runs.map(x => x.argv), [
    [script, '--fetch', '--home', got.home],
    [script, '--apply', '--commit', head, '--rendered-hash', HASH, '--home', got.home],
  ]);

  assert.equal(git(join(source(got.home), head), 'rev-parse', '--is-shallow-repository'), 'false');
});

// PACT-393 C3
test('bootstrap: --main names the folder its apply line runs from, unless there is nothing to do', async t => {
  const r = standIn();
  const head = r.release('v1.1.0');
  const env = { ...process.env, STUB_DRY_OUT: dryOutput(null, head) };
  const folderLine = home => `The apply line above runs from this folder: ${join(source(home), head)}`;
  const declined = await run(t, r, { argv: ['--default', '--main'], tty: true, answer: 'no', env });
  assert.equal(declined.runs.length, 1);
  assert.equal(declined.out.split('\n').at(-1), folderLine(declined.home));
  const nothing = await run(t, r, { argv: ['--default', '--main'], env: { ...env, STUB_DRY_OUT: dryOutput(null, head, { extra: ['Nothing to do.'] }) } });
  assert.doesNotMatch(nothing.out, /The apply line above/);
  const skip = dryOutput(null, head, { promptLine: 'Prompt: skip (behind; warnings: 1, security-defaults: no, identity: no)' });
  const unasked = await run(t, r, { argv: ['--default', '--main'], tty: true, env: { ...env, STUB_DRY_OUT: skip } });
  assert.equal(unasked.code, 0, unasked.out);
  assert.equal(unasked.prompts.length, 0);
  assert.equal(unasked.out.split('\n').at(-1), folderLine(unasked.home));
});

// PACT-393 C3: a main that can't be read is refused, with a way out.
test('bootstrap: --main refuses a repository with no main branch', async t => {
  const r = standIn();
  r.release('v1.1.0');
  r.branches.delete('main');
  const got = await run(t, r, { argv: ['--default', '--main'] });
  assert.equal(got.code, 1, got.out);
  assert.match(got.out, /main branch could not be read\. \[release-list\]\nNEXT: /);
});

// PACT-238 C6: interactive prompt wording, y/yes gate (case-insensitive, trimmed), and non-TTY/skip fallbacks.
test('bootstrap: prompts once naming warnings, SECURITY DEFAULTS, and agent-identity; applies on y or yes in any case', async t => {
  const r = standIn();
  const sha = r.release('v1.1.0');
  const warnRun = await run(t, r, {
    tty: true,
    answer: 'yes',
    env: { ...process.env, DBUS_SESSION_BUS_ADDRESS: 'unix:path=/tmp/bus', STUB_DRY_OUT: dryOutput('v1.1.0', sha, { promptLine: 'Prompt: ready (warnings: 2, security-defaults: yes, identity: yes)' }), STUB_APPLY_OUT: 'RESULT: pass' },
  });
  assert.equal(warnRun.code, 0, warnRun.out);
  assert.equal(warnRun.prompts.length, 1);
  assert.match(warnRun.prompts[0], /2 warnings shown above, including SECURITY DEFAULTS; apply also runs the agent-identity step using your gh login/);
  assert.match(warnRun.out, /^Running dry run for v1\.1\.0; this can take a few minutes\.\.\.$/m);
  assert.match(warnRun.out, /^Applying v1\.1\.0 \(commit [0-9a-f]{40}\); this can take a few minutes\.\.\.$/m);
  assert.equal(warnRun.runs.length, 2);

  for (const ans of ['y', 'Y', 'YES', ' yes ']) {
    const accepted = await run(t, r, {
      tty: true,
      answer: ans,
      env: { ...process.env, STUB_DRY_OUT: dryOutput('v1.1.0', sha), STUB_APPLY_OUT: 'RESULT: pass' },
    });
    assert.equal(accepted.code, 0, accepted.out);
    assert.equal(accepted.runs.length, 2, `answer=${ans}`);
  }

  for (const ans of ['', 'no', 'n', 'yeah', 'yes please']) {
    const declined = await run(t, r, {
      tty: true,
      answer: ans,
      env: { ...process.env, STUB_DRY_OUT: dryOutput('v1.1.0', sha), STUB_APPLY_OUT: 'RESULT: pass' },
    });
    assert.equal(declined.code, 0, declined.out);
    assert.equal(declined.runs.length, 1, `answer=${ans}`);
    assert.match(declined.out, /Dry run only\. Nothing was changed\./);
  }

  const nonTty = await run(t, r, {
    tty: false,
    answer: 'yes',
    env: { ...process.env, STUB_DRY_OUT: dryOutput('v1.1.0', sha) },
  });
  assert.equal(nonTty.code, 0, nonTty.out);
  assert.equal(nonTty.prompts.length, 0);
  assert.equal(nonTty.runs.length, 1);

  const skipped = await run(t, r, {
    tty: true,
    answer: 'yes',
    env: { ...process.env, STUB_DRY_OUT: dryOutput('v1.1.0', sha, { promptLine: 'Prompt: skip (behind; warnings: 1, security-defaults: no, identity: no)' }) },
  });
  assert.equal(skipped.code, 0, skipped.out);
  assert.equal(skipped.prompts.length, 0);
  assert.doesNotMatch(skipped.out, /The apply line above/);
  assert.equal(skipped.runs.length, 1);
});

// PACT-238 C6: interrupted apply prints bootstrap-apply-interrupted on all OSes; RESULT: refused stays as printed.
test('bootstrap: an interrupted apply prints bootstrap-apply-interrupted and exits 1, while RESULT: refused is kept', async t => {
  const r = standIn();
  const sha = r.release('v1.1.0');
  const killed = await run(t, r, {
    tty: true,
    answer: 'yes',
    env: { ...process.env, STUB_DRY_OUT: dryOutput('v1.1.0', sha), STUB_KILL_APPLY: 'SIGTERM' },
  });
  assert.equal(killed.code, 1, killed.out);
  assert.match(killed.out, /\[bootstrap-apply-interrupted\]/);
  assert.match(killed.out, /^NEXT: /m);

  const refused = await run(t, r, {
    tty: true,
    answer: 'yes',
    env: { ...process.env, STUB_DRY_OUT: dryOutput('v1.1.0', sha), STUB_APPLY_OUT: 'REFUSED: drift\nNEXT: fix drift\nRESULT: refused', STUB_APPLY_EXIT: '1' },
  });
  assert.equal(refused.code, 1, refused.out);
  assert.doesNotMatch(refused.out, /\[bootstrap-apply-interrupted\]/);
  assert.match(refused.out, /REFUSED: drift/);
});
