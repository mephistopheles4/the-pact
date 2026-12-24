// search-mcp.test.mts (PACT-368 C3): the pact's search server for Antigravity's
// agents, driven as search() on planted folders and once over MCP, as
// Antigravity starts it.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import cp, { spawn, spawnSync } from 'node:child_process';
import fs, { chmodSync, existsSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join, parse, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import * as mcp from '../../pact/tools/search-mcp.mjs';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';
import { until } from './wait.mts';

type Tool = 'grep' | 'glob';
type Over = Partial<Parameters<typeof mcp.search>[2]>;
/** An answer from the server; its result is whatever the method gives. */
type Answer = { result?: any; error?: { message: string } };

const { LIMITS, rootFolders, search, validRoots } = mcp;
const WIN = process.platform === 'win32';
const SCRIPT = join(REPO, 'pact', 'tools', 'search-mcp.mjs');

/** A folder with `files`, as its real path; a git repository unless `repo` is false. */
function folder(t: TestContext, files: Record<string, string>, { repo = true } = {}) {
  const root = realpathSync.native(tempDir(t, 'pact-search-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  if (repo) git(root, 'init', '-q');
  return root;
}
function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}
/** The results of one search, sorted, without the line that names the root. */
async function found(tool: Tool, args: Parameters<typeof mcp.search>[1], root: string, over: Over = {}) {
  const [head, ...rest] = (await search(tool, args, { roots: [root], ...over })).split('\n');
  assert.equal(head, `Paths are relative to ${root}`);
  return rest.sort();
}
/** Records what this process opens or reads by name (`read`) and the programs it starts, until the test ends. */
function watch(t: TestContext) {
  const read: string[] = [];
  const started: { file: string; pid?: number }[] = [];
  const kept = Object.fromEntries(Object.entries(fs).filter(([name, fn]) => /Sync$/.test(name) && typeof fn === 'function'));
  const start: any = cp.spawn;
  const note = (fn: any) => Object.assign((...a) => (read.push(String(a[0])), fn(...a)), fn, fn.native && { native: (...a) => (read.push(String(a[0])), fn.native(...a)) });
  for (const [name, fn] of Object.entries(kept)) (fs as any)[name] = note(fn);
  cp.spawn = (...a: any[]): any => {
    const child = start(...a);
    started.push({ file: a[0], pid: child.pid });
    return child;
  };
  syncBuiltinESMExports();
  t.after(() => {
    Object.assign(fs, kept);
    cp.spawn = start;
    syncBuiltinESMExports();
  });
  return { read, started };
}
const refuses = (run: () => unknown, rule: string) => assert.rejects(async () => run(), e => e instanceof mcp.SearchRefusal && e.rule === rule, rule);

test('PACT-368 C3: grep takes an extended expression and a pattern that starts with a dash, and leaves out ignored files', async t => {
  const root = folder(t, { '.gitignore': 'out/\n', 'a.txt': 'one\nfoo\nbar\n', 'b.txt': '-foo\nFOO\n', 'out/c.txt': 'foo\n' });
  assert.deepEqual(await found('grep', { pattern: '^(foo|bar)$' }, root), ['a.txt:2:foo', 'a.txt:3:bar']);
  assert.deepEqual(await found('grep', { pattern: '-foo' }, root), ['b.txt:1:-foo']);
  assert.deepEqual(await found('grep', { pattern: '^foo$', case_insensitive: true }, root), ['a.txt:2:foo', 'b.txt:2:FOO']);
  assert.deepEqual(await found('grep', { pattern: '(foo|bar)', fixed_strings: true }, root), ['No matches.']);
  assert.deepEqual(await found('glob', { pattern: '**/*.txt' }, root), ['a.txt', 'b.txt']);
});

test('PACT-368 C3: * stays in one folder in both tools, and a path narrows the search while results stay relative to the root', async t => {
  const root = folder(t, { 'gate/a.mjs': 'needle\n', 'gate/in/b.mjs': 'needle\n', 'other/[c].mjs': 'needle\n' });
  assert.deepEqual(await found('glob', { pattern: 'gate/*.mjs' }, root), ['gate/a.mjs']);
  assert.deepEqual(await found('grep', { pattern: 'needle', glob: 'gate/*.mjs' }, root), ['gate/a.mjs:1:needle']);
  assert.deepEqual(await found('glob', { pattern: '**/*.mjs', path: 'gate' }, root), ['gate/a.mjs', 'gate/in/b.mjs']);
  assert.deepEqual(await found('grep', { pattern: 'needle', path: 'other/[c].mjs' }, root), ['other/[c].mjs:1:needle']);
  assert.deepEqual(await found('grep', { pattern: 'needle', path: join(root, 'other') }, root), ['other/[c].mjs:1:needle']);
  await refuses(() => search('glob', { pattern: '*', path: 'gate/a.mjs' }, { roots: [root] }), 'search/path');
});

test('PACT-368 C3: a path with a space and an accent comes back as it is on disk', async t => {
  const root = folder(t, { 'my files/café.txt': 'needle\n' });
  assert.deepEqual(await found('glob', { pattern: '**/*.txt' }, root), ['my files/café.txt']);
  assert.deepEqual(await found('grep', { pattern: 'needle' }, root), ['my files/café.txt:1:needle']);
});

test("PACT-368 C3: the owner's own git settings change neither the matches nor their form", async t => {
  const root = folder(t, { 'sub/a.txt': 'foo|bar\nfoo\n' });
  for (const [k, v] of [['grep.patternType', 'fixed'], ['grep.column', 'true'], ['grep.fullName', 'true'], ['color.grep', 'always'], ['submodule.recurse', 'true']]) git(root, 'config', k, v);
  assert.deepEqual(await found('grep', { pattern: '^(foo|bar)$', path: 'sub' }, root), ['sub/a.txt:2:foo']);
});

test('PACT-368 C3: a worktree and a subfolder opened as the root each give paths relative to themselves', async t => {
  const main = folder(t, { 'sub/a.txt': 'needle\n' });
  git(main, 'add', '.');
  git(main, 'commit', '-qm', 'x');
  const tree = join(realpathSync.native(tempDir(t, 'pact-search-tree-')), 'w');
  git(main, 'worktree', 'add', '-q', '--detach', tree);
  for (const [root, want] of [[main, 'sub/a.txt'], [tree, 'sub/a.txt'], [join(main, 'sub'), 'a.txt']]) {
    assert.deepEqual(await found('glob', { pattern: '**/a.txt' }, root), [want], root);
    assert.deepEqual(await found('grep', { pattern: 'needle' }, root), [`${want}:1:needle`], root);
  }
});

test('PACT-368 C3: a folder with no repository is searched too, and the .gitignore files in it hold', async t => {
  const root = folder(t, { 'a.txt': 'needle\n', 'in/b.txt': 'needle\n', 'in/.gitignore': 'c.txt\n', 'in/c.txt': 'needle\n' }, { repo: false });
  assert.deepEqual(await found('grep', { pattern: 'needle' }, root), ['a.txt:1:needle', 'in/b.txt:1:needle']);
  assert.deepEqual(await found('glob', { pattern: '**/*.txt' }, root), ['a.txt', 'in/b.txt']);
  assert.deepEqual(await found('glob', { pattern: '*.txt' }, root), ['a.txt']);
  assert.deepEqual(await found('glob', { pattern: '*.md' }, root), ['No matches.']);
});

test('PACT-368 C3: with no repository, a path below a .gitignore keeps to it, whatever characters its name has', async t => {
  const root = folder(t, { '.gitignore': '*.env\n', 'in/a.txt': 'needle\n', 'in/b.env': 'needle\n', '[x] y/z/k.txt': 'needle\n', 'x/no.txt': 'needle\n' }, { repo: false });
  assert.deepEqual(await found('grep', { pattern: 'needle', path: 'in' }, root), ['in/a.txt:1:needle']);
  assert.deepEqual(await found('glob', { pattern: '**/*', path: 'in' }, root), ['in/a.txt']);
  assert.deepEqual(await found('grep', { pattern: 'needle', path: 'in/a.txt' }, root), ['in/a.txt:1:needle']);
  assert.deepEqual(await found('grep', { pattern: 'needle', path: 'in/b.env' }, root), ['No matches.']);
  assert.deepEqual(await found('glob', { pattern: '**/*', path: '[x] y' }, root), ['[x] y/z/k.txt']);
  assert.deepEqual(await found('glob', { pattern: '*', path: '[x] y' }, root), ['No matches.']);
  assert.deepEqual(await found('grep', { pattern: 'needle', path: '[x] y', glob: 'z/*' }, root), ['[x] y/z/k.txt:1:needle']);
});

test("PACT-368 C3: git's own folder is not searched, by a path or a glob", async t => {
  const root = folder(t, { 'a.txt': 'x\n' });
  const paths = ['.git', '.git/config', ...(WIN ? ['.GIT', '.git.', '.git /config', 'GIT~1', 'GIT~1/config'] : [])];
  for (const path of paths) await refuses(() => search('grep', { pattern: 'repositoryformat', path }, { roots: [root] }), 'search/path');
  // Seen from a folder that is no repository, git takes another spelling for an ordinary folder.
  const above = folder(t, {}, { repo: false });
  fs.cpSync(root, join(above, 'sub'), { recursive: true });
  for (const [at, dir] of [[root, '.git'], [root, 'GIT~1'], [above, 'sub/.GIT'], [above, 'sub/GIT~1']]) {
    // A disk that doesn't take the spelling has no such folder.
    if (!existsSync(join(at, dir))) continue;
    const glob = `${dir}/*`;
    assert.deepEqual(await found('grep', { pattern: 'repositoryformat', glob }, at), ['No matches.'], glob);
    assert.deepEqual(await found('glob', { pattern: glob }, at), ['No matches.'], glob);
  }
});

test('PACT-368 C3: nothing outside the root comes back, by .. , an absolute path or a linked folder', async t => {
  for (const repo of [true, false]) {
    const top = folder(t, { 'root/a.txt': 'needle\n', 'out/secret.txt': 'needle\n' }, { repo });
    const root = join(top, 'root');
    symlinkSync(join(top, 'out'), join(root, 'link'), 'junction');
    assert.deepEqual(await found('grep', { pattern: 'needle' }, root), ['a.txt:1:needle'], `repo ${repo}`);
    for (const pattern of ['**/*.txt', 'link/*']) assert.ok(!(await found('glob', { pattern }, root)).some(l => l.includes('secret')), `repo ${repo} ${pattern}`);
    for (const path of ['..', '../out', 'link', join(top, 'out'), 'gone']) await refuses(() => search('grep', { pattern: 'needle', path }, { roots: [root] }), 'search/path');
    for (const pattern of ['../out/*', 'in/../../out/*', '..\\out\\*', `${top}/out/*`]) {
      await refuses(() => search('glob', { pattern }, { roots: [root] }), 'search/pattern');
      await refuses(() => search('grep', { pattern: 'needle', glob: pattern }, { roots: [root] }), 'search/pattern');
    }
  }
});

test('PACT-368 C3: the home folder, a folder above it, a drive root, a file and a folder that is gone are no roots', async t => {
  const top = folder(t, { 'home/work/a.txt': '', 'b.txt': '' }, { repo: false });
  const home = join(top, 'home');
  const work = join(home, 'work');
  for (const bad of [home, top, parse(top).root, join(top, 'gone'), join(top, 'b.txt'), 'work', '']) await refuses(() => validRoots([bad], home), 'search/no-root');
  // A drive's root that is not above the home folder.
  await refuses(() => validRoots([parse(top).root], process.platform === 'win32' ? '\\\\?\\Volume{none}\\home' : home), 'search/no-root');
  await refuses(() => validRoots([], home), 'search/no-root');
  assert.deepEqual(validRoots([home, work, work], home), [work]);
  assert.deepEqual(rootFolders([{ uri: pathToFileURL(work).href }, { uri: 'https://example.com/x' }, { uri: 'work' }]), [work]);
});

test('PACT-368 C3: a search stops at 200 results, at 64 KiB and at its time limit, says so, and cuts a long line', async t => {
  const root = folder(t, { 'many.txt': 'needle\n'.repeat(500), 'wide.txt': `wide${'x'.repeat(100_000)}\n`, 'big.txt': `big${'y'.repeat(490)}\n`.repeat(190) });
  const many = await found('grep', { pattern: 'needle' }, root);
  assert.equal(many.filter(l => l.startsWith('many.txt:')).length, LIMITS.results);
  assert.ok(many.some(l => l.startsWith('truncated: true (stopped at 200 results')));
  assert.deepEqual(await found('grep', { pattern: '^wide' }, root), [`wide.txt:1:wide${'x'.repeat(LIMITS.excerpt - 4)}…`]);
  const big = await search('grep', { pattern: '^big' }, { roots: [root] });
  assert.match(big, /truncated: true \(stopped at 64 KiB/);
  assert.ok(Buffer.byteLength(big) < LIMITS.bytes + 200, String(Buffer.byteLength(big)));
  // With no time left, in a repository and out of one, no git starts.
  assert.equal(LIMITS.ms, 10_000);
  const limits = { ...LIMITS, ms: 0 };
  const { started: programs } = watch(t);
  for (const at of [root, folder(t, { 'a/b.txt': 'needle\n' }, { repo: false })]) {
    for (const [tool, pattern] of [['grep', 'needle'], ['glob', '**/*']] as [Tool, string][]) assert.match(await search(tool, { pattern }, { roots: [at], limits: limits as any }), /truncated: true \(stopped at 0 seconds/, tool);
  }
  assert.deepEqual(programs, []);
});

// PATH's git on Windows is a launcher, and stopping it would leave the git it started. The slow one is a real search
// there, since a planted git would not be the program that starts; elsewhere it is a git that never ends.
test('PACT-368 C3: at the time limit the git that searches is stopped, and on Windows it is the real one', async t => {
  const root = folder(t, { 'a.txt': `${'a'.repeat(5000)}\n` }, { repo: false });
  const own = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim();
  const bin = folder(t, { git: '#!/bin/sh\nexec /bin/sleep 600\n' }, { repo: false });
  chmodSync(join(bin, 'git'), 0o755);
  const { started: programs } = watch(t);
  // The limit runs on the mocked clock, which moves only once git has started.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const answer = search('grep', { pattern: '^(a*)*(a*)*\\1\\2b' }, { roots: [root], env: WIN ? process.env : { PATH: bin }, limits: { ...LIMITS, ms: 1000 } as any });
  await until(() => programs.length === 1, 'the search starts git');
  t.mock.timers.tick(1000);
  assert.match(await answer, /truncated: true \(stopped at 1 seconds/);
  assert.equal(programs.length, 1);
  assert.equal(resolve(programs[0].file), WIN ? resolve(own, 'git.exe') : join(bin, 'git'));
  assert.throws(() => process.kill(programs[0].pid, 0), { code: 'ESRCH' });
});

test('PACT-368 C3: paths are checked before they are read, and links are not followed', async t => {
  const host = 'pact-no-such-host.invalid';
  for (const repo of [true, false]) {
    const root = folder(t, { 'a.txt': 'needle\n' }, { repo });
    symlinkSync(`\\\\${host}\\share`, join(root, 'far'), 'dir');
    symlinkSync(`\\\\${host}\\share\\b.txt`, join(root, 'far.txt'), 'file');
    if (repo) git(root, '-c', 'core.symlinks=true', 'add', '.');
    const { read, started: programs } = watch(t);
    for (const path of [`\\\\${host}\\share`, `//${host}/share/b.txt`, `\\\\?\\UNC\\${host}\\share`, 'far', 'far/b.txt', 'far.txt']) {
      for (const tool of ['grep', 'glob'] as const) await refuses(() => search(tool, { pattern: 'needle', path }, { roots: [root] }), 'search/path');
    }
    assert.deepEqual(programs, [], 'a refused path starts no git');
    assert.deepEqual(await found('grep', { pattern: 'needle' }, root), ['a.txt:1:needle']);
    assert.deepEqual(await found('glob', { pattern: '**/*' }, root), ['a.txt']);
    assert.ok(read.includes(join(root, 'far')), 'the link itself was looked at');
    assert.deepEqual(read.filter(p => (p.includes(host) && !p.startsWith(root)) || p.startsWith(join(root, 'far', '/'))), [], 'nothing past it was');
  }
});

test('PACT-368 C3: a search fetches nothing, and takes no folder for a repository but one with a .git', async t => {
  const root = folder(t, { 'repo/kept/a.txt': 'needle\n', 'repo/gone/b.txt': 'needle\n', 'mark.cjs': "require('fs').writeFileSync(require('path').join(__dirname, 'ran.log'), 'x');\n" });
  const repo = join(root, 'repo');
  git(repo, 'init', '-q');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'x');
  // An index that holds a folder as one entry, whose object is missing: listing it makes git fetch, by the program the config names.
  git(repo, 'sparse-checkout', 'init', '--cone', '--sparse-index');
  git(repo, 'sparse-checkout', 'set', 'kept');
  const tree = spawnSync('git', ['rev-parse', 'HEAD:gone'], { cwd: repo, encoding: 'utf8' }).stdout.trim();
  fs.rmSync(join(repo, '.git', 'objects', tree.slice(0, 2), tree.slice(2)), { force: true });
  for (const [k, v] of [['core.repositoryformatversion', '1'], ['extensions.partialClone', 'origin'], ['remote.origin.url', repo], ['remote.origin.promisor', 'true'], ['remote.origin.uploadpack', `node "${root.replaceAll('\\', '/')}/mark.cjs"`]]) git(repo, 'config', k, v);
  const carried = join(root, 'vendor', 'x');
  fs.cpSync(join(repo, '.git'), carried, { recursive: true });
  spawnSync('git', ['config', '--file', join(carried, 'config'), 'core.worktree', '../../repo']);
  const ran = join(root, 'ran.log');
  for (const path of ['repo', 'vendor/x']) {
    for (const tool of ['grep', 'glob'] as const) {
      const run = search(tool, { pattern: '*', fixed_strings: true, path }, { roots: [root] });
      if (path === 'repo') await run.catch(() => null);
      else await refuses(() => run, 'search/git-failed');
      assert.equal(existsSync(ran), false, `${tool} ${path}`);
    }
    spawnSync('git', ['ls-files', '--stage'], { cwd: join(root, path) });
    assert.equal(existsSync(ran), true, `control: git ls-files runs it in ${path}`);
    fs.rmSync(ran);
  }
});

test("PACT-368 C3: a search starts none of the repository's programs, and git's own variables don't move it", async t => {
  const root = folder(t, { 'a.txt': 'needle\n', 'watch.sh': '#!/bin/sh\necho ran > "$(dirname "$0")/ran.log"\n' });
  chmodSync(join(root, 'watch.sh'), 0o755);
  git(root, 'add', '.');
  git(root, 'config', 'core.fsmonitor', `${root.replaceAll('\\', '/')}/watch.sh`);
  const ran = join(root, 'ran.log');
  const other = folder(t, { 'other.txt': 'needle\n' });
  const kept = { ...process.env };
  t.after(() => ['GIT_DIR', 'GIT_WORK_TREE'].forEach(k => (kept[k] === undefined ? delete process.env[k] : (process.env[k] = kept[k]))));
  Object.assign(process.env, { GIT_DIR: join(other, '.git'), GIT_WORK_TREE: other });
  assert.deepEqual(await found('glob', { pattern: '*.txt' }, root), ['a.txt']);
  assert.deepEqual(await found('grep', { pattern: 'needle' }, root), ['a.txt:1:needle']);
  assert.equal(existsSync(ran), false);
  delete process.env.GIT_DIR;
  delete process.env.GIT_WORK_TREE;
  git(root, 'status');
  assert.equal(existsSync(ran), true, 'control: git status runs it');
});

test("PACT-368 C3: a bad expression, and no git on PATH, are refusals that say what to do", async t => {
  const root = folder(t, { 'a.txt': 'x\n' });
  await refuses(() => search('grep', { pattern: '(' }, { roots: [root] }), 'search/git-failed');
  await refuses(() => search('grep', { pattern: 'x' }, { roots: [root], env: { PATH: '' } }), 'search/no-git');
});

/** The server as Antigravity starts it, in `cwd`: `ask` sends one request and gives its answer; `roots`, when given, are the open folders. */
function started(t: TestContext, cwd: string, roots: string[] | null) {
  const child = spawn(process.execPath, [SCRIPT], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  const ended = new Promise(done => child.on('close', done));
  t.after(async () => {
    child.stdin.end();
    await ended;
  });
  const waiting = new Map<number, (m: Answer) => void>();
  const send = (m: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  createInterface({ input: child.stdout }).on('line', line => {
    // A line that is no message throws: standard output holds nothing else.
    const m = JSON.parse(line);
    if (m.method === 'roots/list') send({ id: m.id, result: { roots: roots.map(p => ({ uri: pathToFileURL(p).href })) } });
    else if (waiting.has(m.id)) waiting.get(m.id)(m);
  });
  let id = 0;
  const ask = (method: string, params = {}) =>
    new Promise<Answer>(done => {
      waiting.set((id += 1), done);
      send({ id, method, params });
    });
  return { ask, send, stop: () => (child.stdin.end(), ended) };
}

test("PACT-368 C1, C3: over MCP it offers two read-only tools, searches the open folders as they are at each call, and else the folder it starts in", { timeout: 120_000 }, async t => {
  const root = folder(t, { 'a.txt': 'needle\n' });
  // Its own subtest, so each server ends before the folder it runs in goes: Windows removes no folder in use.
  await t.test('one server that asks for the open folders, and one that has none to ask for', async t => {
    const open = async (roots: string[] | null) => {
      const s = started(t, root, roots);
      // agy 1.6.3 asks for the newer protocol first, and initializes when that is refused.
      assert.ok((await s.ask('server/discover')).error);
      const { result } = await s.ask('initialize', { protocolVersion: '2025-11-25', capabilities: roots ? { roots: { listChanged: true } } : {}, clientInfo: { name: 'test', version: '1' } });
      assert.equal(result.protocolVersion, '2025-11-25');
      s.send({ method: 'notifications/initialized' });
      return s;
    };
    const call = async (s: ReturnType<typeof started>, args = { pattern: 'needle' }) => (await s.ask('tools/call', { name: 'grep', arguments: args })).result;
    const roots: string[] = [];
    const s = await open(roots);
    const { tools } = (await s.ask('tools/list')).result;
    assert.deepEqual(tools.map((x: { name: string }) => x.name), ['grep', 'glob']);
    for (const x of tools) assert.deepEqual([x.annotations.readOnlyHint, x.annotations.destructiveHint, x.inputSchema.required], [true, false, ['pattern']], x.name);
    const none = await call(s);
    assert.equal(none.isError, true);
    assert.match(none.content[0].text, /^REFUSED search\/no-root .*\nNEXT: \S/);
    roots.push(root);
    s.send({ method: 'notifications/roots/list_changed' });
    assert.equal((await call(s)).content[0].text, `Paths are relative to ${root}\na.txt:1:needle`);
    assert.equal((await s.ask('tools/call', { name: 'glob', arguments: { pattern: '*.txt' } })).result.content[0].text, `Paths are relative to ${root}\na.txt`);
    const missing = await s.ask('tools/call', { name: 'grep', arguments: {} });
    assert.equal(missing.result.isError, true);
    assert.match(missing.result.content[0].text, /REFUSED search\/arguments .*pattern.*\nNEXT: \S/);
    const odd = await call(s, { pattern: 'a\0b' });
    assert.equal(odd.isError, true);
    assert.match(odd.content[0].text, /^REFUSED search\/failed .*\nNEXT: \S/);
    // Antigravity's own client may give no folders: then the folder the server starts in.
    const alone = await open(null);
    assert.equal((await call(alone)).content[0].text, `Paths are relative to ${root}\na.txt:1:needle`);
    assert.equal(await alone.stop(), 0, 'it ends with its input');
  });
});
