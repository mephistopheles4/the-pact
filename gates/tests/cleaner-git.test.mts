// The cleaner on real git in throwaway repositories (#438, PACT-517): each way git itself could lose a file or a commit, at
// least one real run of each refusal that protects them, and a comparison of git with the stand-in the other tests use.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import * as cleaner from '../../pact/tools/cleaner.mts';
import { clean, esc, findGit, realOf } from '../../pact/tools/cleaner.mts';
import { gitStandIn } from './git-stand-in.mts';
import { tempDir } from './tree.mts';
import { cleanerFixture, cp, LINK_KEEP, GIT_KEEP, linkKind, tagsOf, block, worktrees, branches, noPath, plantLink, fakeIo, RULE_LINE, HOW_TO_LINES, dirOf, overwrite, sessionLock, lockOf, otagOf, ytagOf, calls, undoArgs, full, busy, sessionsOf, plantSession, finished, yesOf, pkgLink, ignoreModules, pnpm, J1, withJob, showThen, stranded } from './cleaner-fixture.mts';

const { makeRepo, recording, realGitOld, recorded, cleanStatus, stopIo, sessionIo, subRepo, behind } = cleanerFixture(spawnSync);

/** Each git call of the same runs over `spawn`, and what came back, with paths, ids and tags made plain. */
function answersOf(t, spawn: any) {
  const f = cleanerFixture(spawn).makeRepo(t);
  const git = (...args) => f.git(f.root, ...args);
  const write = (dir, files) => {
    for (const [p, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, p)), { recursive: true });
      writeFileSync(join(dir, p), text as string);
    }
  };
  // What a remote holds, and a default branch.
  git('update-ref', 'refs/remotes/origin/main', 'main');
  git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  git('config', 'branch.plain.description', 'x');
  git('branch', 'worktree-held', 'main');
  f.add('plain');
  f.add('def', '-b', 'master');
  const dirty = f.add('dirty');
  write(dirty, { 'a.txt': 'edited\n', 'staged.txt': 's', 'new.txt': 'n', 'deep/er/x.txt': 'x', 'mixed/y.txt': 'y', 'mixed/.env': 'e', 'only/.env': 'e', '.env': 'e', 'build/out/b.bin': 'b' });
  f.git(dirty, 'add', 'staged.txt');
  mkdirSync(join(dirty, 'empty'));
  rmSync(join(f.add('deleted'), 'a.txt'));
  const ignoring = f.add('ignoring');
  write(ignoring, { '.env': 'e', 'build/b.bin': 'b' });
  for (const [name, how] of [['skipped', '--skip-worktree'], ['assumed', '--assume-unchanged']]) {
    const dir = f.add(name);
    f.git(dir, 'update-index', how, 'a.txt');
    write(dir, { 'a.txt': 'hidden edit\n' });
  }
  // Commits on a branch alone, on no branch, and on a branch a second one holds too.
  for (const name of ['ahead', 'shared']) f.git(f.add(name), 'commit', '-q', '--allow-empty', '-m', name);
  git('branch', 'shared-copy', 'shared');
  const loose = f.add('loose', '--detach');
  f.git(loose, 'commit', '-q', '--allow-empty', '-m', 'loose');
  f.add('at', '--detach');
  f.add('locked');
  git('worktree', 'lock', '--reason', 'by hand', f.wt('locked'));
  f.add('bare-lock');
  git('worktree', 'lock', f.wt('bare-lock'));
  f.add('session');
  sessionLock(f, 'session');
  rmSync(f.add('gone'), { recursive: true });
  const stashed = f.add('stashed');
  write(stashed, { 'a.txt': 'stashed\n' });
  f.git(stashed, 'stash', 'push', '-q', '-m', 'kept');
  symlinkSync(f.home, join(f.add('linking'), 'out'), linkKind);
  mkdirSync(join(f.add('nesting'), 'in', '.git'), { recursive: true });
  const used = f.add('used');
  plantSession(f, used, { pid: process.pid, kind: 'interactive' });

  const seen: any[] = [];
  const ids = new Map();
  const plain = text => [f.root, f.home].reduce((s, p, i) => s.replaceAll(p, `<${i}>`).replaceAll(p.replaceAll('\\', '/'), `<${i}>`), text)
    .replace(/<([01])>[^\s'"\0]*/g, p => p.replaceAll('\\', '/'))
    .replace(/\b[0-9a-f]{40}\b/g, id => ids.get(id) ?? (ids.set(id, `id${ids.size}`), ids.get(id)))
    .replace(/\b(?:[0-9a-f]{16}|[0-9a-f]{12}|[0-9a-f]{10}|[0-9a-f]{7})\b/g, '<hex>');
  const note = (args, r) => {
    // git's own core settings and the test's global file go by the system, and the cleaner reads neither.
    const out = args.includes('config') ? r.stdout.split(args.includes('-z') ? /(?<=\0)/ : /(?<=\n)/).filter(l => !/^(?:global\t|local\tcore\.|core\.)/.test(l)).join('') : r.stdout;
    // git words a refusal a little differently from one version to the next.
    const said = plain(r.stderr.split('\n').find(l => /^(?:fatal|error):/.test(l)) ?? '').toLowerCase().replace(/\.$/, '').replace('checked out at', 'used by worktree at');
    seen.push([args.slice(args.indexOf('-C') + 1).map(plain).join(' '), r.status, plain(out), said]);
    return r;
  };
  const over = { spawn: (file, args, opts) => (args.at(-1) === 'version' ? { status: 0, stdout: 'git version 2.50.0\n', stderr: '' } : note(args, spawn(file, args, opts))) };
  const run = (...argv) => {
    const r = f.run(argv, over);
    seen.push([argv[0], r.code, plain(r.out)]);
    return r.out;
  };
  run('show', '--recoverable');
  const shown = run('show');
  const pairs = ['dirty', 'deleted', 'locked', 'bare-lock'].map(n => [n, otagOf(shown, n)]).filter(([, tag]) => tag).map(p => p.join('='));
  assert.equal(pairs.length, 4, shown);
  // What git refuses, asked straight: the cleaner asks for none of it unless something changed since its read.
  for (const args of [
    ...['dirty', 'deleted', 'locked', 'bare-lock', 'nowhere'].map(n => ['worktree', 'remove', f.wt(n)]),
    ['worktree', 'remove', '--force', f.wt('locked')],
    ['worktree', 'unlock', f.wt('plain')],
    ['worktree', 'lock', f.wt('locked')],
    ['branch', '-d', 'plain'],
    ['branch', '-d', 'shared-copy'],
    ['branch', '-d', 'nowhere'],
    ['rev-parse', '--verify', '--end-of-options', 'refs/heads/nowhere'],
    ['update-ref', '--no-deref', '-d', 'refs/heads/shared-copy', git('rev-parse', 'main')],
    ['config', '--get-regexp', '^(extensions\\.partialclone|remote\\..*\\.promisor)$'],
  ]) note(['-C', '', ...args], spawn('git', args, { cwd: f.root, env: f.env, encoding: 'utf8' }));
  run('remove', '--yes', tagsOf(shown).join(','), '--override', pairs.join(','));
  run('show');
  return seen;
}

// PACT-517: what every stand-in test rests on. Each answer below is git's, for the states the cleaner reads and the removals it makes.
test('the git stand-in answers each call as git does: the reads, the refusals and the removals', t => {
  const real = answersOf(t, spawnSync);
  const stood = answersOf(t, gitStandIn());
  assert.ok(new Set(real.map(([call]) => call)).size > 50, 'positive control: the runs ask git for much');
  const lines = answer => (answer ?? []).flatMap(part => String(part).split(/(?<=[\n\0])/));
  const differ = real.flatMap((answer, i) => {
    const [git, standIn] = [lines(answer), lines(stood[i])];
    const at = git.findIndex((l, n) => l !== standIn[n]);
    return at < 0 && git.length === standIn.length ? [] : [{ call: answer[0], git: git.at(at), standIn: standIn.at(at) }];
  });
  assert.deepEqual(differ, []);
  assert.equal(stood.length, real.length);
});

// PACT-170: a worktree git's removal refuses for a submodule.
const SUBMODULE_KEEP = 'holds a submodule, which git will not remove without --force';

/** realOf with a spy for the real-path call. */
function spied(p, io, platform: any = process.platform) {
  const seen = [];
  const result = realOf(p, (x: any): any => {
    seen.push(x);
    return x;
  }, platform, io);
  return { seen, result };
}

/** The path comes back as given, with no real-path call and no call through a link. */
function expectGiven(p, io, platform?) {
  const { seen, result } = spied(p, io, platform);
  assert.equal(result, resolve(p));
  assert.deepEqual(seen, []);
  io.check();
}

// #438 C2
test('show names changed, untracked and ignored files, a lock, a gone folder and stash refs; names print escaped; no contents, subjects, paths or git text', t => {
  const f = makeRepo(t);
  const w = f.add('busy');
  f.git(w, 'checkout', '-q', '-b', 'busy-stash');
  writeFileSync(join(w, 'a.txt'), 'STASHED CONTENT\n');
  f.git(w, 'stash', 'push', '-q', '-m', 'STASH SUBJECT');
  f.git(w, 'checkout', '-q', 'busy');
  writeFileSync(join(w, 'a.txt'), 'CHANGED CONTENT\n');
  writeFileSync(join(w, 'new.txt'), 'UNTRACKED CONTENT\n');
  writeFileSync(join(w, '.env'), 'IGNORED CONTENT\n');
  mkdirSync(join(w, 'build'));
  writeFileSync(join(w, 'build', 'out.bin'), 'x');
  // #523: a name holding a colon withholds the override tag (the climb-out guard), so off Windows this file sits in a worktree of its own.
  const dressed = process.platform === 'win32' ? 'busy' : 'dress';
  writeFileSync(join(dressed === 'busy' ? w : f.add('dress'), process.platform === 'win32' ? 'x  kept- in use \'tag\'' : 'x  kept: in use "tag"'), 'x');
  writeFileSync(join(w, process.platform === 'win32' ? '```fence' : '```<!--fence'), 'x');
  f.add('a b', '-b', 'ab');
  const odd = `odd\n${cp(0x202e)}name.txt`;
  if (process.platform !== 'win32') writeFileSync(join(w, odd), 'x');
  const s = f.add('stashed');
  writeFileSync(join(s, 'a.txt'), 'S\n');
  f.git(s, 'stash', 'push', '-q', '-m', 'ANOTHER SUBJECT');
  f.add('locked');
  f.git(f.root, 'worktree', 'lock', f.wt('locked'));
  rmSync(f.add('gone'), { recursive: true, force: true });
  // An ignored link, which git leaves along with the folder.
  writeFileSync(join(f.root, '.git', 'info', 'exclude'), 'out\n');
  const outside = tempDir(t, 'pact-cleaner-ignored-');
  writeFileSync(join(outside, 'kept.txt'), 'x');
  symlinkSync(outside, join(f.add('lnk'), 'out'), process.platform === 'win32' ? 'junction' : 'dir');

  const r = f.run(['show']);
  assert.equal(r.code, 0, r.out);
  const busy = block(r.out, 'busy');
  assert.match(busy, /changed files, lost if overridden \(1\):\n {4}"a\.txt"$/m, r.out);
  assert.match(busy, /untracked files, lost if overridden \(\d+\):\n(?: {4}.*\n)* {4}"new\.txt"$/m, r.out);
  assert.match(busy, /ignored, deleted with the folder, with everything inside:\n {4}"\.env"\n {4}"build\/"$/m, r.out);
  // Windows names hold no colon or quote; elsewhere the quote inside is escaped.
  // The climb-out guard withholds the override tag for a name holding a colon or backslash.
  if (process.platform !== 'win32') assert.equal(otagOf(r.out, 'dress'), undefined, r.out);
  assert.match(block(r.out, dressed), process.platform === 'win32' ? /^ {4}"x {2}kept- in use 'tag'"$/m : /^ {4}"x {2}kept: in use \\"tag\\""$/m, 'a name that dresses its line prints in quotes');
  if (process.platform !== 'win32') assert.match(busy, /^ {4}"odd\\u\{a\}\\u\{202e\}name\.txt"$/m, r.out);
  // A run of backticks or a comment opener never starts a line, so it can't close the fenced block show's own last lines ask for.
  assert.match(busy, /^ {4}"```(?:<!--)?fence"$/m, r.out);
  assert.ok(r.lines.filter(l => !HOW_TO_LINES.includes(l)).every(l => /^(?:SUMMARY: |LIST: |and \d+ more removable$|worktree |RESULT: | {2}(?:WARNING: |[a-z])| {4}(?:"|stash@|and \d))/.test(l)), 'every line starts with fixed words or an indent');
  assert.equal(block(r.out, '"a b"'), '  kept: a folder name the cleaner does not read\n', r.out);
  // Only the stash made on its own branch: busy-stash's entry belongs to neither block.
  assert.match(block(r.out, 'stashed'), /^ {2}stash entries made on it, kept: the cleaner never touches stashes:\n {4}stash@\{0\}\n {2}tag /m, r.out);
  assert.doesNotMatch(busy, /stash/, r.out);
  assert.match(block(r.out, 'locked'), /^ {2}locked, its holder is not named: the override lifts the lock$/m, r.out);
  assert.match(block(r.out, 'gone'), /^ {2}folder gone, only git's record goes$/m, r.out);
  assert.match(block(r.out, 'gone'), /^ {2}tag [0-9a-f]{10}$/m, 'a record whose folder is gone stays a candidate (#454 C5)');
  // #454: a link anywhere keeps the worktree in every run, so the ignored-links line is no longer reached.
  assert.equal(block(r.out, 'lnk'), `  kept: ${LINK_KEEP}\n  links:\n    "out"\n`, r.out);
  assert.equal(esc(`a\r\n${cp(0x2066)}b\\${cp(0x2028)} c`), 'a\\u{d}\\u{a}\\u{2066}b\\\\\\u{2028} c');
  assert.doesNotMatch(r.out, /CONTENT|SUBJECT|fatal|error/i, r.out);
  assert.ok(r.lines.every(l => !/[\n\r]/.test(l)), 'one line per entry');
  noPath(f, r.out);
});

// #438 C3
test('a worktree holding a session status file\'s cwd, or the cleaner\'s own, is kept with no tag; a status file that does not read stops the run', async t => {
  const f = makeRepo(t);
  const used = f.add('used');
  const here = f.add('here');
  f.add('free');
  const sessions = join(f.home, '.claude', 'sessions');
  mkdirSync(sessions, { recursive: true });
  writeFileSync(join(sessions, '4242.json'), JSON.stringify({ pid: 4242, sessionId: 'SESSIONID-77', cwd: join(used, 'sub') }));
  const r = f.run(['show'], { cwd: here });
  assert.equal(r.code, 0, r.out);
  assert.equal(block(r.out, 'used'), '  kept: in use\n', r.out);
  assert.equal(block(r.out, 'here'), '  kept: in use\n', r.out);
  assert.equal(tagsOf(r.out).length, 1, r.out);
  const rm = f.run(['remove', '--yes', tagsOf(r.out).join(',')], { cwd: here });
  assert.equal(rm.lines.at(-1), 'RESULT: removed 1 left 0 changed 0', rm.out);
  assert.ok(existsSync(used) && existsSync(here));

  // The same, with both cwds reached through a link to the repository.
  const via = join(tempDir(t, 'pact-cleaner-via-'), 'repo');
  symlinkSync(f.root, via, process.platform === 'win32' ? 'junction' : 'dir');
  const linked = f.add('linked');
  writeFileSync(join(sessions, '4242.json'), JSON.stringify({ cwd: join(via, '.claude', 'worktrees', 'linked') }));
  const lr = f.run(['show'], { cwd: join(via, '.claude', 'worktrees', 'here') });
  assert.equal(block(lr.out, 'linked'), '  kept: in use\n', lr.out);
  assert.equal(block(lr.out, 'here'), '  kept: in use\n', lr.out);
  assert.ok(existsSync(linked));

  // A cwd under a link inside a worktree that points out of it, and a cwd that no longer exists reached through a link to the repository.
  const inner = f.add('inner');
  symlinkSync(tempDir(t, 'pact-cleaner-out-'), join(inner, 'out'), process.platform === 'win32' ? 'junction' : 'dir');
  f.add('gone-cwd');
  writeFileSync(join(sessions, '4242.json'), JSON.stringify({ cwd: join(inner, 'out') }));
  writeFileSync(join(sessions, '4343.json'), JSON.stringify({ cwd: join(via, '.claude', 'worktrees', 'gone-cwd', 'deleted') }));
  const ir = f.run(['show'], { cwd: f.root });
  assert.equal(block(ir.out, 'inner'), '  kept: in use\n', ir.out);
  assert.equal(block(ir.out, 'gone-cwd'), '  kept: in use\n', ir.out);
  rmSync(join(sessions, '4343.json'));

  // A network or device path is compared as given, never resolved on disk.
  const seen = [];
  const rp = p => {
    seen.push(p);
    return p;
  };
  for (const p of ['\\\\nohost.invalid\\share\\x', '//nohost.invalid/share/x']) assert.equal(realOf(p, rp), resolve(p));
  assert.equal(realOf('/net/nohost.invalid/x', rp, 'darwin'), resolve('/net/nohost.invalid/x'), 'macOS autofs');
  // A local path that reaches a share through a link is not resolved either (a dangling link stands in for the share).
  const toShare = join(tempDir(t, 'pact-cleaner-share-'), 'share');
  const linkMade = plantLink('//nohost.invalid/share', toShare, 'dir');
  if (linkMade) assert.equal(realOf(join(toShare, 'x'), rp), join(toShare, 'x'));
  assert.deepEqual(seen, []);
  // A missing leaf: the walk stops at the deepest folder it listed, which alone is resolved, and the rest is joined back on.
  const gone = join(f.root, 'missing', 'leaf');
  const rpMissing = p => {
    seen.push(p);
    if (p.startsWith(join(f.root, 'missing'))) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return p;
  };
  assert.equal(realOf(gone, rpMissing), gone);
  assert.deepEqual(seen, [f.root]);
  if (process.platform === 'win32') assert.equal(realOf(`\\\\?\\${f.root}`), realpathSync.native(f.root), 'a device prefix before a drive letter is local');

  for (const [why, plant] of [
    ['no JSON', () => writeFileSync(join(sessions, 'bad.json'), '{"cwd": "BROKEN-SUBSTRING')],
    ['no string cwd', () => writeFileSync(join(sessions, 'bad.json'), '{"cwd": 5, "sessionId": "SESSIONID-88"}')],
    ['a folder that cannot be listed', () => {
      rmSync(sessions, { recursive: true, force: true });
      writeFileSync(sessions, 'not a folder');
    }],
    ['another folder that cannot be listed', () => {
      rmSync(sessions, { force: true });
      symlinkSync(join(f.home, 'no-such-folder'), sessions, process.platform === 'win32' ? 'junction' : 'dir');
    }],
    ['a settings folder that cannot be listed', () => {
      rmSync(join(f.home, '.claude'), { recursive: true, force: true });
      symlinkSync(join(f.home, 'no-such-folder'), join(f.home, '.claude'), process.platform === 'win32' ? 'junction' : 'dir');
    }],
  ] satisfies [string, (...args: any[]) => any][]) {
    plant();
    for (const args of [['show'], ['remove', '--yes', '0000000000']]) {
      const u = f.run(args, { cwd: here });
      const what = `${args[0]}, ${why}`;
      assert.equal(u.code, 4, `${what}: ${u.out}`);
      assert.equal(u.lines.at(-1), 'RESULT: unavailable', what);
      assert.equal(u.lines.at(-2), 'the cleaner is unavailable: the sessions check failed', what);
      assert.doesNotMatch(u.out, /BROKEN|SESSIONID|bad\.json|4242/, what);
    }
  }
  rmSync(join(f.home, '.claude'), { force: true });
  assert.equal(f.run(['show']).code, 0, 'a missing settings folder runs');
  mkdirSync(join(f.home, '.claude'));
  assert.equal(f.run(['show']).code, 0, 'a missing sessions folder runs');

  // #442: the walk never touches another host. Each claim is its own subtest, so a run on the base shows each failure apart.
  const SHARE = '//nohost.invalid/share';
  const fresh = st => tempDir(st, 'pact-cleaner-fake-');

  await t.test('C1: a link to a link to a share (absolute target) is given back, with no real-path call', st => {
    const root = fresh(st);
    expectGiven(join(root, 'a', 'x'), fakeIo(root, { [join(root, 'a')]: { link: join(root, 'b') }, [join(root, 'b')]: { link: SHARE } }));
  });

  await t.test('C2: the same with a relative target', st => {
    const root = fresh(st);
    expectGiven(join(root, 'a', 'x'), fakeIo(root, { [join(root, 'a')]: { link: 'b' }, [join(root, 'b')]: { link: SHARE } }));
  });

  if (process.platform === 'win32') {
    await t.test('C3: a link target in an NT form, or root- or drive-relative, is given back', st => {
      for (const target of ['\\??\\GLOBALROOT\\Device\\Mup\\nohost.invalid\\s', '\\Device\\Mup\\nohost.invalid\\s', '\\??\\UNC\\nohost.invalid\\s', '\\x', 'C:x']) {
        const root = fresh(st);
        expectGiven(join(root, 'lnk', 'x'), fakeIo(root, { [join(root, 'lnk')]: { link: target } }));
      }
    });
  }

  await t.test('C4: two links pointing at each other are given back with no hang; a chain is given back past 40 links, not at 40', st => {
    const root = fresh(st);
    expectGiven(join(root, 'a', 'x'), fakeIo(root, { [join(root, 'a')]: { link: 'b' }, [join(root, 'b')]: { link: 'a' } }));
    const chain = n => Object.fromEntries([[join(root, 'real'), 'dir'], ...Array.from({ length: n }, (_, i) => [join(root, `l${i}`), { link: i === n - 1 ? 'real' : `l${i + 1}` }])]);
    expectGiven(join(root, 'l0', 'x'), fakeIo(root, chain(41)));
    const { seen, result } = spied(join(root, 'l0', 'x'), fakeIo(root, chain(40)));
    assert.deepEqual(seen, [join(root, 'real')]);
    assert.equal(result, join(root, 'real', 'x'));
  });

  if (process.platform !== 'win32') {
    await t.test('C5: a link to the root, then net/host, is given back and nothing under /net is read', st => {
      const root = fresh(st);
      const io = fakeIo(root, { [join(root, 'lnk')]: { link: '/' } });
      expectGiven(join(root, 'lnk', 'net', 'nohost.invalid'), io);
      assert.ok(io.calls.every(c => !/^\/net(?:\/|$)/i.test(c.path)), 'a call under /net');
    });
  }

  await t.test('C6: a part the listing does not show is joined on unresolved, and nothing touches it', st => {
    const root = fresh(st);
    const io = fakeIo(root, { [join(root, 'real')]: 'dir' });
    const { seen, result } = spied(join(root, 'real', 'ghost', 'x'), io);
    assert.deepEqual(seen, [join(root, 'real')]);
    assert.equal(result, join(root, 'real', 'ghost', 'x'));
    assert.ok(io.calls.every(c => !c.path.includes('ghost')), 'a call named the unshown part');
    io.check();
  });

  await t.test('C6: a listing that fails other than ENOENT or ENOTDIR gives the path back', st => {
    const root = fresh(st);
    expectGiven(join(root, 'real', 'x'), fakeIo(root, { [join(root, 'real')]: 'dir' }, { fail: { [join(root, 'real')]: 'EACCES' } }));
  });

  await t.test('C6: an entry that is neither a folder nor a link is not gone into', st => {
    const root = fresh(st);
    const io = fakeIo(root, { [join(root, 'dev')]: 'other' });
    const { seen, result } = spied(join(root, 'dev', 'x'), io);
    assert.deepEqual(seen, [root]);
    assert.equal(result, join(root, 'dev', 'x'));
    assert.ok(io.calls.every(c => c.path !== join(root, 'dev')), 'the entry was listed');
  });

  await t.test('C6: more than 4096 steps give the path back', st => {
    const root = fresh(st);
    const p = `${join(root, 'x')}${`${sep}..${sep}x`.repeat(2100)}`;
    expectGiven(p, fakeIo(root, { [join(root, 'x')]: 'dir' }));
  });

  if (process.platform === 'win32') {
    await t.test('C6: a short name or a trailing dot beside a link is not shown, so not touched', st => {
      for (const part of ['LNK~1', 'lnk.']) {
        const root = fresh(st);
        const io = fakeIo(root, { [join(root, 'lnk')]: { link: SHARE } });
        const { seen, result } = spied(join(root, part, 'x'), io);
        assert.deepEqual(seen, [root], part);
        assert.equal(result, join(root, part, 'x'));
        assert.ok(io.calls.every(c => !c.path.includes(part) && c.op === 'readdir'), part);
      }
    });

    await t.test('C6: two entries that fold to the part, or one that is a link, give the path back', st => {
      for (const [spec, part] of [
        [{ Lnk: { link: SHARE }, lnk: 'dir' }, 'LNK'],
        [{ kx: 'dir', [`${cp(0x212a)}x`]: { link: SHARE } }, 'Kx'],
        [{ Lnk: { link: 'real' }, real: 'dir' }, 'lnk'], // a single case match that is a link, to a plain local folder
      ] satisfies [Record<string, any>, string][]) {
        const root = fresh(st);
        const io = fakeIo(root, Object.fromEntries(Object.entries(spec).map(([k, v]) => [join(root, k), v])));
        expectGiven(join(root, part, 'x'), io);
        // Only listings of the folders on the way down to root: nothing under it, so nothing of either entry.
        assert.ok(io.calls.every(c => c.op === 'readdir' && (c.path === root || root.startsWith(c.path.endsWith(sep) ? c.path : c.path + sep))), part);
      }
    });
  }

  await t.test('C7: a chain of plain local links ends in one real-path call, on the physical folder', st => {
    const root = fresh(st);
    const spec = { [join(root, 'real')]: 'dir', [join(root, 'a')]: { link: 'b' }, [join(root, 'b')]: { link: join(root, 'real') } };
    const io = fakeIo(root, spec);
    const { seen, result } = spied(join(root, 'a', 'x'), io);
    assert.deepEqual(seen, [join(root, 'real')]);
    assert.equal(result, join(root, 'real', 'x'));
    assert.deepEqual(io.calls.filter(c => c.op === 'readlink').map(c => c.path), [join(root, 'a'), join(root, 'b')]);
    io.check();
    if (process.platform === 'win32') {
      const via = fakeIo(root, { ...spec, [join(root, 'c')]: { link: `\\\\?\\${join(root, 'real')}` } });
      const again = spied(join(root, 'c', 'x'), via);
      assert.deepEqual(again.seen, [join(root, 'real')]);
      assert.equal(again.result, join(root, 'real', 'x'));
    }
  });

  await t.test('C8: real links, absolute and relative, to a link to a share: given back, no real-path call (the ask\'s Done-when)', st => {
    const root = fresh(st);
    if (!plantLink(SHARE, join(root, 'b'), 'dir')) return st.skip('no link rights on this host');
    assert.ok(plantLink(join(root, 'b'), join(root, 'a'), 'dir') && plantLink('b', join(root, 'r'), 'dir'));
    const seen = [];
    const rp = p => {
      seen.push(p);
      return p;
    };
    for (const via of ['a', 'r']) assert.equal(realOf(join(root, via, 'x'), rp), join(root, via, 'x'), via);
    assert.deepEqual(seen, []);
    if (process.platform === 'win32') {
      mkdirSync(join(root, 'real'));
      symlinkSync(join(root, 'real'), join(root, 'j'), 'junction');
      const j = readdirSync(root, { withFileTypes: true }).find(e => e.name === 'j');
      assert.ok(j.isSymbolicLink(), 'the listing marks a junction as a link');
    }
  });

  await t.test('C9: /net on Linux, /net in any case and /Network/Servers on macOS: given back, no real-path call', () => {
    const seen = [];
    const rp = p => {
      seen.push(p);
      return p;
    };
    for (const [p, platform] of [['/net/nohost.invalid/x', 'linux'], ['/NeT/nohost.invalid/x', 'darwin'], ['/network/SERVERS/nohost.invalid/x', 'darwin']] satisfies [string, NodeJS.Platform][]) {
      assert.equal(realOf(p, rp, platform), resolve(p), `${platform} ${p}`);
    }
    assert.deepEqual(seen, []);
  });

  await t.test('C10: plainTarget says which link targets may be followed', () => {
    const plain = (t, platform) => cleaner.plainTarget(t, platform);
    for (const t of ['C:\\x', 'C:/x', '\\\\?\\C:\\x', 'rel\\x']) assert.equal(plain(t, 'win32'), true, t);
    for (const t of ['\\\\nohost.invalid\\s', '\\\\?\\UNC\\nohost.invalid\\s', '\\??\\UNC\\nohost.invalid\\s', '\\??\\GLOBALROOT\\Device\\Mup\\nohost.invalid\\s', '\\Device\\Mup\\nohost.invalid\\s', '\\x', 'C:x']) {
      assert.equal(plain(t, 'win32'), false, t);
    }
    assert.equal(plain('//nohost.invalid/s', 'linux'), false);
    for (const t of ['/x', 'rel/x']) assert.equal(plain(t, 'linux'), true, t);
  });

  // #442 C15: only on CI's gate-windows, never on the owner's host: an lstat on a junction whose target is a network path in NT form.
  if (process.platform === 'win32' && process.env.CI) {
    await t.test('C15: lstat on a junction set to \\??\\UNC\\nohost.invalid throws (any code, printed; gate-windows saw ENOENT), consistent with following the target', st => {
      const dir = tempDir(st, 'pact-cleaner-junction-');
      const junction = join(dir, 'j');
      mkdirSync(junction);
      // Node's 'junction' rewrites its target to a local path, so the reparse point is set by a DeviceIoControl call.
      const script = join(dir, 'set.ps1');
      writeFileSync(script, [
        'param($Dir, $Target)',
        'Add-Type -TypeDefinition @"',
        'using System; using System.IO; using System.Runtime.InteropServices; using System.Text; using Microsoft.Win32.SafeHandles;',
        'public static class Rp {',
        '  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]',
        '  static extern SafeFileHandle CreateFile(string n, uint access, uint share, IntPtr sa, uint disp, uint flags, IntPtr t);',
        '  [DllImport("kernel32.dll", SetLastError=true)]',
        '  static extern bool DeviceIoControl(SafeFileHandle h, uint code, byte[] inb, int inLen, IntPtr outb, int outLen, out int ret, IntPtr ov);',
        '  public static void Set(string dir, string target) {',
        '    using (var h = CreateFile(dir, 0x40000000, 7, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero)) {',
        '      if (h.IsInvalid) throw new IOException("open " + Marshal.GetLastWin32Error());',
        '      byte[] sub = Encoding.Unicode.GetBytes(target);',
        '      int pathLen = sub.Length + 4;',
        '      var buf = new byte[16 + pathLen];',
        '      BitConverter.GetBytes(0xA0000003u).CopyTo(buf, 0);',
        '      BitConverter.GetBytes((ushort)(8 + pathLen)).CopyTo(buf, 4);',
        '      BitConverter.GetBytes((ushort)sub.Length).CopyTo(buf, 10);',
        '      BitConverter.GetBytes((ushort)(sub.Length + 2)).CopyTo(buf, 12);',
        '      sub.CopyTo(buf, 16);',
        '      int ret;',
        '      if (!DeviceIoControl(h, 0x000900A4, buf, buf.Length, IntPtr.Zero, 0, out ret, IntPtr.Zero)) throw new IOException("set " + Marshal.GetLastWin32Error());',
        '    }',
        '  }',
        '}',
        '"@',
        '[Rp]::Set($Dir, $Target)',
        '',
      ].join('\n'));
      const r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', script, junction, '\\??\\UNC\\nohost.invalid\\s'], { encoding: 'utf8' });
      assert.equal(r.status, 0, `the junction was not set: ${r.stdout}${r.stderr}`);
      // gate-windows saw ENOENT, which libuv also gives a failed network lookup: lstat followed the target, so the walk never calls it.
      let thrown: any;
      assert.throws(() => lstatSync(junction), e => {
        thrown = e;
        return true;
      });
      st.diagnostic(`C15: lstat failed with ${thrown.code} (errno ${thrown.errno})`);
    });
  }

  // #442 C16: the walk calls no lstat, stat, realpath or access (PACT-319: by behaviour, not by reading its source). The fake io has only readdir and readlink; node:fs's lstat, stat, realpath and access throw and count while the walk runs, over trees that reach each of its branches.
  await t.test('C16: the walk makes no lstat, stat, realpath or access call, and the real-path call only on the folder it reached', st => {
    const root = fresh(st);
    const fs = createRequire(import.meta.url)('node:fs');
    const calls = [];
    const saved = {};
    for (const name of ['lstatSync', 'statSync', 'realpathSync', 'accessSync']) {
      saved[name] = fs[name];
      fs[name] = (...a) => {
        calls.push(name);
        throw new Error(`${name} called`);
      };
    }
    syncBuiltinESMExports();
    st.after(() => {
      Object.assign(fs, saved);
      syncBuiltinESMExports();
    });
    const spec = { [join(root, 'real')]: 'dir', [join(root, 'lnk')]: { link: 'real' }, [join(root, 'abs')]: { link: join(root, 'real') }, [join(root, '.git')]: 'dir', [join(root, 'dev')]: 'other' };
    const io = fakeIo(root, spec);
    const { seen, result } = spied(join(root, 'lnk', 'x'), io);
    assert.deepEqual(seen, [join(root, 'real')]);
    assert.equal(result, join(root, 'real', 'x'));
    io.check();
    // The other branches: a parent step, an absolute link, an entry that is no folder, a part no listing shows, a folder that cannot be listed, and a case-folded name.
    for (const [p, platform, fail] of [[[root, 'lnk', '..', 'real', 'x'].join(sep)], [join(root, 'abs', 'x')], [join(root, 'dev', 'x')], [join(root, 'gone', 'x')], [join(root, 'real', 'x'), process.platform, { [join(root, 'real')]: 'EACCES' }], [join(root, 'REAL', 'x'), 'win32']] satisfies [string, string?, Record<string, any>?][]) {
      spied(p, fakeIo(root, spec, { fail }), platform);
    }
    assert.deepEqual(calls, []);
  });
});

// #438 C4
test('remove with show\'s tags removes each worktree and its branch', t => {
  const f = makeRepo(t);
  f.add('done');
  const tags = tagsOf(f.run(['show']).out);
  const r = f.run(['remove', '--yes', tags.join(',')]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^worktree done: removed$/m, r.out);
  assert.equal(r.lines.at(-1), 'RESULT: removed 1 left 0 changed 0');
  assert.equal(worktrees(f), 1);
  assert.deepEqual(branches(f), ['main']);
});

// #438 C5
// PACT-170: a submodule no longer meets git's refusal at remove, since show keeps it; git's one line follows each refusal.
test('remove never forces: an untracked file and a lock each leave their worktree, with a fixed reason, git\'s line and exit 1; a submodule keeps its worktree at show', t => {
  const f = makeRepo(t);
  const sub = makeRepo(t);
  f.git(f.root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub.root, 'sub');
  f.git(f.root, 'commit', '-q', '-m', 'sub');
  writeFileSync(join(f.add('untracked'), 'new.txt'), 'x');
  f.add('locked');
  f.git(f.root, 'worktree', 'lock', f.wt('locked'));
  f.git(f.add('withsub'), '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init');
  // An untracked file in it, so the submodule is not settled (PACT-175 C8).
  writeFileSync(join(f.wt('withsub'), 'sub', 'new.txt'), 'x');
  const shown = f.run(['show']);
  const tags = tagsOf(shown.out);
  assert.equal(tags.length, 2);
  assert.match(block(shown.out, 'withsub'), new RegExp(`^ {2}kept: ${SUBMODULE_KEEP}$`, 'm'), shown.out);
  const r = f.run(['remove', '--yes', tags.join(',')]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^worktree untracked: left, git refused: it holds changed or untracked files\n {2}git said: "fatal: [^"\n]*\.claude\/worktrees\/untracked[^"\n]*"$/m, r.out);
  assert.match(r.out, /^worktree locked: left, git refused: it is locked\n {2}git said: "fatal: [^"\n]*locked[^"\n]*"$/m, r.out);
  assert.equal(r.lines.at(-1), 'RESULT: removed 0 left 2 changed 0');
  assert.equal(worktrees(f), 4);
  noPath(f, r.out);
});

// #438 C6, PACT-494 C1, C4
test('commits found nowhere else: on a detached head they keep the worktree, on a branch they stay with it and a yes takes the folder; a commit on another branch is neither', t => {
  const f = makeRepo(t);
  const own = f.add('own');
  f.git(own, 'commit', '-q', '--allow-empty', '-m', 'only here');
  const det = f.add('det', '--detach');
  f.git(det, 'commit', '-q', '--allow-empty', '-m', 'only here, detached');
  const shared = f.add('shared');
  f.git(shared, 'commit', '-q', '--allow-empty', '-m', 'also on copy');
  f.git(f.root, 'branch', 'copy', 'shared');
  const r = f.run(['show']);
  assert.match(block(r.out, 'own'), /^ {2}branch own stays with its 1 commits, found nowhere else$/m, r.out);
  assert.match(block(r.out, 'own'), /^ {2}tag [0-9a-f]{10}$/m, r.out);
  assert.equal(block(r.out, 'det'), '  kept: commits found nowhere else\n', r.out);
  assert.match(block(r.out, 'shared'), /^ {2}tag [0-9a-f]{10}$/m, r.out);
  // PACT-267 C2: git keeps a branch unmerged into HEAD and no remote holds it: the worktree counts as removed, and the line says why the branch stays.
  const rm = f.run(['remove', '--yes', tagsOf(r.out).join(',')]);
  assert.match(rm.out, /^worktree shared: removed; branch shared kept: it holds commits on no remote, and git does not count it as merged$/m, rm.out);
  assert.equal(rm.lines.at(-1), 'RESULT: removed 2 left 0 changed 0', rm.out);
  assert.equal(rm.code, 0, rm.out);
  assert.ok(!existsSync(own) && existsSync(det) && !existsSync(shared));
  assert.ok(branches(f).includes('own') && branches(f).includes('shared'));
});

// #438 C7
test('nothing outside the yes: changed facts and a worktree added after show are not touched', t => {
  const f = makeRepo(t);
  for (const b of ['main', 'dev']) f.git(f.root, 'update-ref', `refs/remotes/origin/${b}`, 'main');
  f.git(f.root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  const ign = f.add('ign');
  const many = f.add('many');
  for (let i = 1; i <= 25; i += 1) writeFileSync(join(many, `${String(i).padStart(2, '0')}.env`), 'x');
  writeFileSync(join(many, '.gitignore'), '*.env\n');
  f.git(many, 'add', '.gitignore');
  f.git(many, 'commit', '-q', '-m', 'ignore');
  f.git(f.root, 'branch', 'many-copy', 'many');
  const moved = f.add('moved');
  f.add('dev');
  const r = f.run(['show']);
  const tags = tagsOf(r.out);
  assert.equal(tags.length, 4, r.out);
  assert.match(block(r.out, 'many'), /and 5 more$/m, r.out);
  writeFileSync(join(ign, '.env'), 'x');
  rmSync(join(many, '25.env'));
  writeFileSync(join(many, '26.env'), 'x');
  // On a copy branch too, so only the tag over the tip can catch it.
  f.git(moved, 'commit', '-q', '--allow-empty', '-m', 'new');
  f.git(f.root, 'branch', 'moved-copy', 'moved');
  f.git(f.root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/dev');
  f.add('late');
  const rm = f.run(['remove', '--yes', tags.join(',')]);
  assert.equal(rm.code, 1, rm.out);
  assert.equal(rm.lines.at(-1), 'RESULT: removed 0 left 0 changed 4', rm.out);
  assert.equal(worktrees(f), 6);
});

// #438 C10
test('a hook planted through core.hooksPath does not run, and a git in --repo, the cwd or a relative PATH entry is not run', t => {
  const f = makeRepo(t);
  const hooks = tempDir(t, 'pact-cleaner-hooks-');
  const mark = join(f.home, 'ran');
  writeFileSync(join(hooks, 'reference-transaction'), `#!/bin/sh\necho hook > '${mark.replace(/\\/g, '/')}'\n`, { mode: 0o755 });
  f.git(f.root, 'config', 'core.hooksPath', hooks);
  const stub = `echo stub > "${mark}"\n`;
  for (const n of ['git', 'git.cmd', 'git.bat']) writeFileSync(join(f.root, n), `#!/bin/sh\n${stub}`, { mode: 0o755 });
  f.add('a');
  // The control: the planted hook runs for a plain git call.
  f.git(f.root, 'branch', 'probe');
  assert.ok(existsSync(mark), 'the planted hook runs without the cleaner');
  rmSync(mark);
  const env = { ...f.env, PATH: `.${delimiter}${(f.env as NodeJS.ProcessEnv).PATH ?? (f.env as NodeJS.ProcessEnv).Path}` };
  const tags = tagsOf(f.run(['show', '--repo', f.root], { env }).out);
  const r = f.run(['remove', '--repo', f.root, '--yes', tags.join(',')], { env });
  assert.equal(r.code, 0, r.out);
  assert.ok(!existsSync(mark), 'neither the hook nor a stub ran');
  // A relative PATH entry is skipped even where it resolves, from this process's folder, to a planted git.
  const stubs = tempDir(t, 'pact-cleaner-stubs-');
  for (const n of ['git', 'git.exe']) writeFileSync(join(stubs, n), stub);
  const rel = relative(process.cwd(), stubs);
  if (!isAbsolute(rel)) {
    const found = findGit({ PATH: `${rel}${delimiter}${env.PATH}` });
    assert.ok(found && isAbsolute(found) && !found.startsWith(stubs), found);
  }
});

// PACT-350: git fetches a partial clone's missing object by itself, on terms the repository's own config sets.
test('PACT-350: show fetches no missing object, runs no ssh command for one, and keeps that worktree alone', t => {
  const f = makeRepo(t);
  const w = f.add('w');
  f.add('fine');
  writeFileSync(join(w, 'b.txt'), 'b\n');
  f.git(w, 'add', 'b.txt');
  f.git(w, 'commit', '-q', '-m', 'second');
  const tree = f.git(w, 'rev-parse', 'HEAD^{tree}');
  f.git(f.root, 'merge', '-q', '--ff-only', 'w');
  f.git(f.root, 'reset', '-q', '--hard', 'HEAD~1');
  const mark = join(tempDir(t, 'pact-cleaner-ssh-'), 'ran');
  f.git(f.root, 'config', 'core.repositoryformatversion', '1');
  f.git(f.root, 'config', 'extensions.partialClone', 'origin');
  f.git(f.root, 'config', 'remote.origin.promisor', 'true');
  f.git(f.root, 'config', 'remote.origin.url', 'ssh://nohost.invalid/r');
  f.git(f.root, 'config', 'core.sshCommand', `echo ran > '${mark.replaceAll('\\', '/')}'; false`);
  const object = join(f.root, '.git', 'objects', tree.slice(0, 2), tree.slice(2));
  rmSync(object, { force: true });
  const rec = recording();
  const r = f.run(['show'], { spawn: rec.spawn });
  assert.equal(existsSync(mark), false, 'the ssh command ran');
  assert.ok(rec.calls.length > 0 && rec.calls.every(c => c.opts.env.GIT_NO_LAZY_FETCH === '1' && c.opts.env.GIT_ALLOW_PROTOCOL === 'none'), 'every git call carries both settings');
  assert.equal(r.code, 0, r.out);
  assert.equal(block(r.out, 'w'), '  kept: a read failed, so it is kept\n', r.out);
  assert.match(block(r.out, 'fine'), /^ {2}tag [0-9a-f]{10}$/m, r.out);
});

// #446 C2
test('--recoverable keeps a worktree where a filter program could run: a worktree-scope, included or local filter key, or a populated submodule, with no status call and no call inside the submodule', t => {
  const kept = '  kept: a filter program could run\n';
  const cases = [];
  // A worktree-scope key, on one worktree of two.
  const wc = makeRepo(t);
  wc.git(wc.root, 'config', 'extensions.worktreeConfig', 'true');
  wc.git(wc.add('wcfg'), 'config', '--worktree', 'filter.x.clean', 'cat');
  wc.add('other');
  cases.push([wc, 'wcfg', kept]);
  // A key in a file the local config includes.
  const inc = makeRepo(t);
  const incFile = join(tempDir(t, 'pact-cleaner-inc-'), 'inc.cfg');
  writeFileSync(incFile, '[filter "x"]\n\tclean = cat\n');
  inc.git(inc.root, 'config', 'include.path', incFile);
  inc.add('inc');
  cases.push([inc, 'inc', kept]);
  // A local override of the LFS filter's process.
  const lfs = makeRepo(t);
  lfs.git(lfs.root, 'config', 'filter.lfs.process', 'x');
  lfs.add('lfs');
  cases.push([lfs, 'lfs', kept]);
  // A populated submodule, beside a worktree whose submodule is not populated.
  const sm = makeRepo(t);
  const sub = makeRepo(t);
  sm.git(sm.root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub.root, 'sub');
  sm.git(sm.root, 'commit', '-q', '-m', 'sub');
  sm.git(sm.add('withsub'), '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init');
  sm.add('nosub');
  cases.push([sm, 'withsub', `${kept}  populated submodules:\n    "sub"\n`]);

  for (const [f, name, want] of cases as [any, string, string][]) {
    const rec = recorded();
    const r = f.run(['show', '--recoverable'], { spawn: rec.spawn });
    assert.equal(r.code, 0, `${name}: ${r.out}`);
    assert.equal(block(r.out, name), want, `${name}: ${r.out}`);
    const path = f.wt(name);
    assert.ok(!rec.calls.some(c => c.args.includes('status') && dirOf(c) === path), `${name}: no status call`);
    assert.ok(!rec.calls.some(c => dirOf(c).startsWith(join(path, 'sub'))), `${name}: no git call inside the submodule`);
    noPath(f, r.out);
  }
  assert.match(block(wc.run(['show', '--recoverable'], { spawn: recorded().spawn }).out, 'other'), /^ {2}tag /m, 'a worktree-scope key keeps only its own worktree');
  assert.match(block(sm.run(['show', '--recoverable'], { spawn: recorded().spawn }).out, 'nosub'), /^ {2}tag /m, 'a submodule that is not populated keeps nothing');
});

// #446 C4 (Test round 1, adversarial-lens F1 to F5 and F9)
test('--recoverable also keeps on a local lfs. or hook. key, the main worktree\'s too, a changed or untracked file, a submodule path through a link, a submodule folder holding files, or a read that fails', t => {
  const kept = reason => new RegExp(`^ {2}kept: ${reason}$`, 'm');
  // A local LFS extension beside a system-scope LFS filter (F1), and a config-set hook (F2): no status runs.
  // git 2.54 and later refuse every command while a hook's event has no command, so the hook case sets both.
  for (const [key, value, ...more] of [['lfs.extension.x.clean', 'x'], ['hook.x.event', 'reference-transaction', 'hook.x.command', 'true']]) {
    const f = makeRepo(t);
    f.git(f.root, 'config', key, value);
    if (more.length) f.git(f.root, 'config', ...more);
    const path = f.add('w');
    const rec = recorded();
    const r = f.run(['show', '--recoverable'], { spawn: rec.spawn });
    assert.match(block(r.out, 'w'), kept('a filter program could run'), `${key}: ${r.out}`);
    assert.ok(!rec.calls.some(c => c.args.includes('status') && dirOf(c) === path), `${key}: no status call`);
  }
  // A worktree-scope hook key on the main worktree, where branch -d runs, keeps every worktree (F2).
  const m = makeRepo(t);
  m.git(m.root, 'config', 'extensions.worktreeConfig', 'true');
  m.git(m.root, 'config', '--worktree', 'hook.x.command', 'x');
  m.add('a');
  m.add('b');
  const mr = m.run(['show', '--recoverable'], { spawn: recorded().spawn });
  assert.equal(tagsOf(mr.out).length, 0, mr.out);
  assert.match(block(mr.out, 'a'), kept('a filter program could run'), mr.out);

  // A changed or untracked file keeps the worktree, whatever git's untracked cache says (F4).
  const c = makeRepo(t);
  writeFileSync(join(c.add('edited'), 'a.txt'), 'changed\n');
  writeFileSync(join(c.add('untracked'), 'new.txt'), 'x');
  const cr = c.run(['show', '--recoverable'], { spawn: recorded().spawn });
  assert.equal(block(cr.out, 'edited'), '  kept: holds changed or untracked files\n  changed files:\n    "a.txt"\n', cr.out);
  assert.equal(block(cr.out, 'untracked'), '  kept: holds changed or untracked files\n  untracked files:\n    "new.txt"\n', cr.out);

  // Submodule paths: through a link (F3), a folder holding files with no .git (F5), a file where the folder goes (F9).
  const s = makeRepo(t);
  const sub = makeRepo(t);
  s.git(s.root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub.root, 'mods/sub');
  s.git(s.root, 'commit', '-q', '-m', 'sub');
  const linked = s.add('linked');
  rmSync(join(linked, 'mods'), { recursive: true, force: true });
  symlinkSync(tempDir(t, 'pact-cleaner-share-'), join(linked, 'mods'), process.platform === 'win32' ? 'junction' : 'dir');
  writeFileSync(join(s.add('unseen'), 'mods', 'sub', 'notes.txt'), 'x');
  const odd = s.add('odd');
  rmSync(join(odd, 'mods', 'sub'), { recursive: true, force: true });
  writeFileSync(join(odd, 'mods', 'sub'), 'x');
  s.add('clean');
  const sr = s.run(['show', '--recoverable'], { spawn: recorded().spawn });
  // #442: the listing-only walk sees the link first, so git's index is never read for this worktree.
  assert.equal(block(sr.out, 'linked'), `  kept: ${LINK_KEEP}\n  links:\n    "mods"\n`, sr.out);
  assert.equal(block(sr.out, 'unseen'), '  kept: a submodule folder holds files git does not see\n  submodule folders:\n    "mods/sub"\n', sr.out);
  assert.match(block(sr.out, 'odd'), kept('a read failed, so it is kept'), sr.out);
  assert.match(block(sr.out, 'clean'), /^ {2}tag [0-9a-f]{10}$/m, 'an empty submodule folder keeps nothing, and one bad worktree leaves the run going');
  noPath(s, sr.out);

  // Test round 2, adversarial-lens: a main-config hook keeps a gone record too (F1); a worktree-scope
  // core.worktree keeps it (F2); a branch naming a missing object keeps that worktree alone (F6);
  // a .git file naming another gitdir keeps it with no git call inside (F7); every call pins stat trust (F3).
  const g = makeRepo(t);
  g.git(g.root, 'config', 'extensions.worktreeConfig', 'true');
  g.git(g.root, 'config', '--worktree', 'hook.x.command', 'x');
  rmSync(g.add('gonewt'), { recursive: true, force: true });
  const gr = g.run(['show', '--recoverable'], { spawn: recorded().spawn });
  assert.match(block(gr.out, 'gonewt'), kept('a filter program could run'), gr.out);
  const d = makeRepo(t);
  d.git(d.root, 'config', 'extensions.worktreeConfig', 'true');
  const real = d.add('decoyed');
  writeFileSync(join(real, '.env'), 'x');
  d.git(real, 'config', '--worktree', 'core.worktree', tempDir(t, 'pact-cleaner-decoy-'));
  const dr = d.run(['show', '--recoverable'], { spawn: recorded().spawn });
  assert.match(block(dr.out, 'decoyed'), kept('its config points git at another folder'), dr.out);
  const mo = makeRepo(t);
  mo.add('missing');
  mo.add('fine');
  writeFileSync(join(mo.root, '.git', 'refs', 'heads', 'missing'), `${'1'.repeat(40)}\n`);
  const mr2 = mo.run(['show', '--recoverable'], { spawn: recorded().spawn });
  assert.equal(mr2.code, 0, mr2.out);
  assert.match(block(mr2.out, 'missing'), kept('a read failed, so it is kept'), mr2.out);
  assert.match(block(mr2.out, 'fine'), /^ {2}(?:tag [0-9a-f]{10}|kept: a read failed, so it is kept)$/m, 'the run goes on past the bad branch');
  const pt = makeRepo(t);
  const pw = pt.add('pointed');
  const other = pt.add('other');
  overwrite(join(pw, '.git'), readFileSync(join(other, '.git'), 'utf8'));
  const prec = recorded();
  const pr = pt.run(['show', '--recoverable'], { spawn: prec.spawn });
  assert.match(block(pr.out, 'pointed'), kept('its .git file names another git folder'), pr.out);
  assert.ok(!prec.calls.some(c => dirOf(c) === pw), 'no git call inside it');
  for (const c of prec.calls) for (const pin of ['core.checkStat=default', 'core.trustctime=true']) assert.ok(c.args.includes(pin), pin);
  // The admin folder's commondir must name the main repository's git folder too (extra read, adversarial-lens F1).
  const cd = makeRepo(t);
  const cdw = cd.add('common');
  const admin = join(cd.root, '.git', 'worktrees', 'common');
  writeFileSync(join(admin, 'commondir'), `${makeRepo(t).root.replace(/\\/g, '/')}/.git\n`);
  const crec = recorded();
  const cmr = cd.run(['show', '--recoverable'], { spawn: crec.spawn });
  assert.match(block(cmr.out, 'common'), kept('its .git file names another git folder'), cmr.out);
  assert.ok(!crec.calls.some(c => dirOf(c) === cdw), 'no git call inside it');

  // A gitlink path that could climb out of the worktree is never joined (Test round 2, data-lens F3).
  const climb = makeRepo(t);
  const cw = climb.add('climb');
  // The shared index read (PACT-312) answers with a well-formed line, so the path check is what keeps it; a line in
  // any other shape keeps it too, as the parser throws.
  for (const [bad, line] of [...['../escape', 'a/../../x', '/abs', 'C:/x', 'a\\b', 'a//b'].map(b => [b, `H 160000 ${'0'.repeat(40)} 0\t${b}`]), ['untagged', `160000 ${'0'.repeat(40)} 0\tsub`]]) {
    const rec = recorded();
    const answer = recording((file, args, opts) => (args.includes('ls-files') && args.includes('--stage') && args.includes('-v') ? { status: 0, stdout: `${line}\0`, stderr: '' } : rec.spawn(file, args, opts)));
    const r = climb.run(['show', '--recoverable', '--worktree', 'climb'], { spawn: answer.spawn });
    assert.match(block(r.out, 'climb'), kept('a read failed, so it is kept'), `${bad}: ${r.out}`);
  }
  assert.ok(existsSync(cw));
});

test('a session-locked worktree that git refuses is locked again with the same reason', t => {
  const f = makeRepo(t);
  writeFileSync(join(f.add('busy'), 'a.txt'), 'changed\n');
  sessionLock(f, 'busy');
  const r = f.run(['show']);
  const rm = f.run(['remove', '--yes', tagsOf(r.out).join(',')]);
  assert.equal(rm.code, 1, rm.out);
  assert.match(rm.out, /^worktree busy: left, git refused: it holds changed or untracked files$/m, rm.out);
  assert.doesNotMatch(rm.out, /the lock was not put back/, rm.out);
  assert.equal(lockOf(f, 'busy'), 'claude session busy (pid 4321)');
  assert.ok(existsSync(f.wt('busy')));
});

// #454 C2: a symlink the index tracks is a link all the same; the walk never asks git. POSIX only: Windows may check it out as a file,
// and a skip there would need a line in windows-skips.txt, so the test returns instead.
test('a worktree that checks out a tracked symlink is kept for it', t => {
  if (process.platform === 'win32') return;
  const f = makeRepo(t);
  symlinkSync('a.txt', join(f.root, 'tlink'));
  f.git(f.root, 'add', 'tlink');
  f.git(f.root, 'commit', '-q', '-m', 'link');
  f.add('tracked');
  const r = f.run(['show'], { spawn: recorded().spawn });
  assert.equal(block(r.out, 'tracked'), `  kept: ${LINK_KEEP}\n  links:\n    "tlink"\n`, r.out);
});

// #454 C4, C7: a gitlink at a path whose .git is no repository does not hide that .git from the keep; the cleaner's own read of the index failing keeps one worktree.
test('a staged gitlink over a .git folder that is no repository still keeps its worktree; a failing index read keeps that worktree alone', t => {
  const f = makeRepo(t);
  const w = f.add('fake');
  mkdirSync(join(w, 'sub', '.git'), { recursive: true });
  writeFileSync(join(w, 'sub', '.git', 'note.txt'), 'UNTRACKED CONTENT\n');
  // A HEAD alone is not a repository: git needs objects and refs too before it refuses a submodule, so only those two make it populated.
  writeFileSync(join(w, 'sub', '.git', 'HEAD'), 'ref: refs/heads/main\n');
  const head = f.git(w, 'rev-parse', 'HEAD');
  f.git(w, 'update-index', '--add', '--cacheinfo', `160000,${head},sub`);
  f.add('good');
  f.add('bad');
  const r = f.run(['show'], { spawn: cleanStatus().spawn });
  assert.equal(block(r.out, 'fake'), `  kept: ${GIT_KEEP}\n  .git entries:\n    "sub/.git"\n`, r.out);

  mkdirSync(join(f.wt('bad'), 'v', '.git'), { recursive: true });
  const failing = recording((file, args) => (args.includes('ls-files') && resolve(args[args.indexOf('-C') + 1]) === resolve(f.wt('bad')) ?{ status: 1, stdout: '', stderr: 'nope' } : args.includes('status') ? { status: 0, stdout: '', stderr: '' } : realGitOld && args.at(-1) === 'version' ? { status: 0, stdout: 'git version 2.45.0\n', stderr: '' } : null));
  const g = f.run(['show'], { spawn: failing.spawn });
  assert.equal(g.code, 0, g.out);
  assert.equal(block(g.out, 'bad'), '  kept: a read failed, so it is kept\n', g.out);
  assert.match(block(g.out, 'good'), /^ {2}tag [0-9a-f]{10}$/m, g.out);
});

// #442 C19 (decision 500, adversarial F2): the walk records a nested `.git` and never enters it, and git's status would probe the
// folder a nested pointer names, so a nested `.git` entry git does not vouch for keeps its worktree before status runs.
test('a nested .git entry that is no verified submodule keeps its worktree before git status runs, in either mode', t => {
  const f = makeRepo(t);
  const nw = f.add('nested');
  mkdirSync(join(nw, 'pkg'));
  writeFileSync(join(nw, 'pkg', '.git'), 'gitdir: elsewhere\n');
  const sw = f.add('sub');
  mkdirSync(join(sw, 'mods'));
  // A staged gitlink whose pointer names a folder outside the main repository's git folder: populated, but not one of ours.
  writeFileSync(join(sw, 'mods', '.git'), `gitdir: ${tempDir(t, 'pact-cleaner-gitdir-').replace(/\\/g, '/')}\n`);
  f.git(sw, 'update-index', '--add', '--cacheinfo', `160000,${f.git(sw, 'rev-parse', 'HEAD')},mods`);
  f.add('plain');
  for (const flags of [[], ['--recoverable']]) {
    const label = flags.join(' ') || 'default';
    const rec = recorded();
    const r = f.run(['show', ...flags], { spawn: rec.spawn });
    assert.equal(r.code, 0, `${label}: ${r.out}`);
    assert.equal(block(r.out, 'nested'), `  kept: ${GIT_KEEP}\n  .git entries:\n    "pkg/.git"\n`, `${label}: ${r.out}`);
    assert.match(block(r.out, 'sub'), flags.length ? /^ {2}kept: a filter program could run$/m : new RegExp(`^ {2}kept: ${GIT_KEEP}$`, 'm'), `${label}: ${r.out}`);
    for (const w of ['nested', 'sub']) assert.deepEqual(rec.calls.filter(c => dirOf(c) === f.wt(w) && c.args.includes('status')).map(c => c.args.join(' ')), [], `${label}: status ran in ${w}`);
    assert.ok(rec.calls.some(c => dirOf(c) === f.wt('plain') && c.args.includes('status')), `${label}: the filter sees a status call in the plain worktree`);
  }
  // The other side: a staged gitlink whose pointer names a folder under the main repository's git folder is one git sees,
  // so the default run goes past the nested .git check, to the submodule keep (PACT-170), which git's removal needs.
  const g = makeRepo(t);
  const hw = g.add('home');
  mkdirSync(join(hw, 'mods'));
  writeFileSync(join(hw, 'mods', '.git'), `gitdir: ${join(g.root, '.git', 'modules', 'mods').replace(/\\/g, '/')}\n`);
  g.git(hw, 'update-index', '--add', '--cacheinfo', `160000,${g.git(hw, 'rev-parse', 'HEAD')},mods`);
  const hr = g.run(['show'], { spawn: cleanStatus().spawn });
  assert.match(block(hr.out, 'home'), new RegExp(`^ {2}kept: ${SUBMODULE_KEEP}$`, 'm'), hr.out);
});

// #454 C1, on the platform where the bug is: real git lists nothing for an ignored junction to an empty folder.
test('on Windows an ignored junction to an empty folder keeps its worktree in both modes, and the files behind a junction are never named', { skip: process.platform !== 'win32' }, t => {
  const f = makeRepo(t);
  writeFileSync(join(f.root, '.git', 'info', 'exclude'), 'out\n');
  const w = f.add('empty');
  symlinkSync(tempDir(t, 'pact-cleaner-empty-'), join(w, 'out'), 'junction');
  const full = tempDir(t, 'pact-cleaner-full-');
  writeFileSync(join(full, 'TARGETFILE.txt'), 'x');
  writeFileSync(join(full, '.env'), 'SECRET CONTENT\n');
  mkdirSync(join(f.add('nested'), 'x'));
  symlinkSync(full, join(f.wt('nested'), 'x', 'j'), 'junction');
  for (const flags of [[], ['--recoverable']]) {
    const label = flags.join(' ') || 'default';
    const r = f.run(['show', ...flags], { spawn: recorded().spawn });
    assert.equal(block(r.out, 'empty'), `  kept: ${LINK_KEEP}\n  links:\n    "out"\n`, `${label}: ${r.out}`);
    assert.match(block(r.out, 'nested'), new RegExp(`^ {2}kept: ${LINK_KEEP}\\n {2}links:\\n {4}"x/j"\\n$`), `${label}: ${r.out}`);
    assert.equal(tagsOf(r.out).length, 0, `${label}: no tag`);
    assert.doesNotMatch(r.out, /TARGETFILE|\.env|SECRET/, `${label}: ${r.out}`);
  }
});

// #523 C3
test('#523 C3: remove --override removes the worktree and its branch with one forced call, and says what it deleted', t => {
  const f = makeRepo(t);
  busy(f);
  const rec = recording();
  const s = f.run(['show'], { spawn: rec.spawn });
  const o = otagOf(s.out, 'busy');
  assert.ok(o, s.out);
  const rm = f.run(['remove', '--override', `busy=${o}`], { spawn: rec.spawn });
  assert.equal(rm.code, 0, rm.out);
  assert.equal(rm.lines[0], RULE_LINE);
  assert.match(rm.out, /^worktree busy: removed, overridden: 1 changed file deleted, 1 untracked file deleted\n {2}undo: none; /m, rm.out);
  assert.equal(rm.lines.at(-1), 'RESULT: removed 1 left 0 changed 0');
  assert.ok(!existsSync(f.wt('busy')));
  assert.deepEqual(branches(f), ['main']);
  const removals = rec.calls.filter(c => c.args.includes('remove'));
  assert.equal(removals.length, 1);
  assert.equal(removals[0].args.filter(a => a === '--force').length, 1);
  assert.equal(removals[0].args.at(-2), '--force');

  // A deleted tracked file is a changed file too.
  const g = makeRepo(t);
  const d = g.add('del');
  rmSync(join(d, 'a.txt'));
  writeFileSync(join(d, 'new.txt'), 'x');
  const o2 = otagOf(g.run(['show']).out, 'del');
  assert.ok(o2);
  const r2 = g.run(['remove', '--override', `del=${o2}`]);
  assert.match(r2.out, /^worktree del: removed, overridden: 1 changed file deleted, 1 untracked file deleted$/m, r2.out);
  assert.ok(!existsSync(g.wt('del')));
});

// #523 C4
test('#523 C4: a lock that is not a stopped session\'s is lifted by an override, with the folder\'s undo line', t => {
  const f = makeRepo(t);
  f.add('lk');
  sessionLock(f, 'lk', 'mine');
  const tip = full(f, f.wt('lk'));
  const rec = recording();
  const s = f.run(['show'], { spawn: rec.spawn });
  const b = block(s.out, 'lk');
  assert.match(b, /^ {2}locked, its holder is not named: the override lifts the lock$/m, s.out);
  assert.match(b, new RegExp(`^ {2}undo, from the repository root: git worktree add -b lk \\.claude/worktrees/lk ${tip}; not restored: ignored files, the worktree's reflog, refs and config, the branch's reflog and upstream, the lock$`, 'm'), s.out);
  const o = otagOf(s.out, 'lk');
  assert.ok(o, s.out);
  // --yes alone leaves it, as today.
  const yes = f.run(['remove', '--yes', tagsOf(s.out).join(',')]);
  assert.match(yes.out, /^worktree lk: left, git refused: it is locked$/m, yes.out);
  const run = recording();
  const rm = f.run(['remove', '--override', `lk=${o}`], { spawn: run.spawn });
  assert.equal(rm.code, 0, rm.out);
  assert.match(rm.out, /^worktree lk: removed, overridden: lock removed$/m, rm.out);
  assert.equal(run.calls.filter(c => c.args.includes('--force')).length, 0);
  const seq = run.calls.map(c => (c.args.includes('unlock') ? 'unlock' : c.args.includes('remove') ? 'remove' : '')).filter(Boolean);
  assert.deepEqual(seq, ['unlock', 'remove']);
  f.git(f.root, ...undoArgs(rm.out));
  assert.ok(existsSync(f.wt('lk')) && lockOf(f, 'lk') === null);

  // A locked worktree with an untracked file: one --force, after the unlock.
  const g = makeRepo(t);
  writeFileSync(join(g.add('lku'), 'new.txt'), 'x');
  sessionLock(g, 'lku', 'mine');
  const go = otagOf(g.run(['show']).out, 'lku');
  const gr = recording();
  const grm = g.run(['remove', '--override', `lku=${go}`], { spawn: gr.spawn });
  assert.equal(grm.code, 0, grm.out);
  const order = gr.calls.map(c => (c.args.includes('unlock') ? 'unlock' : c.args.includes('--force') ? 'force' : '')).filter(Boolean);
  assert.deepEqual(order, ['unlock', 'force']);

  // A locked worktree on the default branch: the <branch> undo form, and it works.
  const h = makeRepo(t);
  h.git(h.root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  h.git(h.root, 'branch', 'trunk');
  h.git(h.root, 'update-ref', 'refs/remotes/origin/trunk', 'trunk');
  h.add('t', 'trunk');
  sessionLock(h, 't', 'mine');
  const ts = h.run(['show']);
  const htip = full(h, h.wt('t'));
  assert.match(block(ts.out, 't'), new RegExp(`^ {2}undo, from the repository root: git worktree add \\.claude/worktrees/t trunk \\(it was at ${htip}\\); not restored: ignored files, the worktree's reflog, refs and config, the lock$`, 'm'), ts.out);
  const hrm = h.run(['remove', '--override', `t=${otagOf(ts.out, 't')}`]);
  assert.equal(hrm.code, 0, hrm.out);
  h.git(h.root, ...undoArgs(hrm.out));
  assert.ok(existsSync(h.wt('t')));
});

// PACT-494 C1, C2
test('PACT-494 C1, C2: a clean worktree whose commits stay on its branch goes on a yes: no force, no branch command, the branch where it was, and an undo that works', t => {
  const f = makeRepo(t);
  const own = f.add('own');
  f.git(own, 'commit', '-q', '--allow-empty', '-m', 'only here');
  const tip = full(f, own);
  const undo = new RegExp(`^ {2}undo, from the repository root: git worktree add \\.claude/worktrees/own own \\(it was at ${tip}\\); not restored: ignored files, the worktree's reflog, refs and config$`, 'm');
  const s = f.run(['show']);
  const b = block(s.out, 'own');
  assert.match(s.lines[0], /^SUMMARY: 1 removable, 0 kept, 0 needs override$/, s.out);
  assert.doesNotMatch(b, /kept:|WARNING/, s.out);
  assert.equal(otagOf(s.out, 'own'), undefined, 'no override tag');
  assert.match(b, /^ {2}branch own stays with its 1 commits, found nowhere else$/m, s.out);
  assert.match(b, undo, s.out);
  const rec = recording();
  const rm = f.run(['remove', '--yes', ytagOf(s.out, 'own')], { spawn: rec.spawn });
  assert.equal(rm.code, 0, rm.out);
  assert.match(rm.out, /^worktree own: removed; branch own kept with 1 commits$/m, rm.out);
  assert.match(rm.out, undo, rm.out);
  assert.ok(!existsSync(own));
  for (const word of ['branch', 'update-ref', '--force']) assert.equal(calls(rec, word).length, 0, word);
  assert.equal(f.git(f.root, 'rev-parse', 'refs/heads/own'), tip);
  f.git(f.root, ...undoArgs(rm.out));
  assert.equal(full(f, own), tip);

  // A stopped session's lock is no soft risk, so it goes the same way.
  const g = makeRepo(t);
  g.git(g.add('done'), 'commit', '-q', '--allow-empty', '-m', 'only here');
  sessionLock(g, 'done');
  const gs = g.run(['show']);
  assert.equal(otagOf(gs.out, 'done'), undefined, gs.out);
  const grm = g.run(['remove', '--yes', String(ytagOf(gs.out, 'done'))]);
  assert.match(grm.out, /^worktree done: removed; branch done kept with 1 commits$/m, grm.out);
  assert.ok(!existsSync(g.wt('done')));
});

// PACT-494 C4
test('PACT-494 C4: commits on a branch with a hidden edit, a failed read or a submodule that isn\'t populated get no tag of either kind, and the block says why', t => {
  const f = makeRepo(t);
  const hides = f.add('hides');
  f.git(hides, 'commit', '-q', '--allow-empty', '-m', 'only here');
  f.git(hides, 'update-index', '--assume-unchanged', 'a.txt');
  const s = f.run(['show']);
  assert.equal(block(s.out, 'hides'), '  kept: hides edits from git\n  files git does not check for edits:\n    "a.txt"\n', s.out);

  const g = makeRepo(t);
  const unread = g.add('unread');
  g.git(unread, 'commit', '-q', '--allow-empty', '-m', 'only here');
  writeFileSync(join(unread, 'new.txt'), 'x');
  const gs = g.run(['show'], { lstat: () => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); } });
  assert.equal(block(gs.out, 'unread'), '  kept: a read failed, so it is kept\n', gs.out);

  const { f: h } = subRepo(t);
  h.git(h.add('bare'), 'commit', '-q', '--allow-empty', '-m', 'only here');
  const hs = h.run(['show']);
  assert.equal(block(hs.out, 'bare'), '  kept: holds a submodule, and its branch holds commits found nowhere else\n  push the branch, then run show again\n  submodules:\n    "sub"\n', hs.out);
});

// #523 C7
test('#523 C7: each hard keep gets no override tag, with an untracked file in it', t => {
  const f = makeRepo(t);
  const names = [];
  const hard = (name, setup, over = {}) => {
    const w = f.add(name);
    writeFileSync(join(w, 'new.txt'), 'x');
    setup(w);
    names.push([name, over]);
    return w;
  };
  hard('inuse', () => {});
  const sessions = join(f.home, '.claude', 'sessions');
  mkdirSync(sessions, { recursive: true });
  writeFileSync(join(sessions, '1.json'), JSON.stringify({ cwd: f.wt('inuse') }));
  // A link the platform can't plant (a local Windows run without Developer Mode) leaves this case out.
  if (!plantLink(tempDir(t, 'pact-cleaner-lk-'), join(hard('linked', () => {}), 'out'), linkKind)) names.pop();
  hard('pointer', w => overwrite(join(w, '.git'), `gitdir: ${join(f.home, 'elsewhere')}\n`));
  const gitlink = w => f.git(w, 'update-index', '--add', '--cacheinfo', `160000,${f.git(f.root, 'rev-parse', 'HEAD')},subx`);
  const adminOf = w => /^gitdir: (.+)$/m.exec(readFileSync(join(w, '.git'), 'utf8'))[1].trim();
  const modules = w => mkdirSync(join(adminOf(w), 'modules'));
  hard('gitlink', gitlink);
  // The admin folder's id differs from the worktree's folder: another worktree took the name `md` first.
  f.git(f.root, 'worktree', 'add', '-q', '--detach', join(tempDir(t, 'pact-cleaner-md-'), 'md'));
  const md = hard('md', modules);
  assert.notEqual(basename(adminOf(md)), 'md', 'the admin id differs from the folder');
  const skip = f.add('skip');
  f.git(skip, 'update-index', '--skip-worktree', 'a.txt');
  writeFileSync(join(skip, 'a.txt'), 'edited\n');
  writeFileSync(join(skip, 'new.txt'), 'x');
  f.add('a=b', '-b', 'ab2');
  const r = f.run(['show']);
  for (const [name] of names) assert.equal(otagOf(r.out, name), undefined, `${name}: ${r.out}`);
  assert.equal(otagOf(r.out, 'skip'), undefined);
  assert.match(block(r.out, 'skip'), /^ {2}branch skip at [0-9a-f]{7}\n {2}untracked files, git will refuse:\n {4}"new\.txt"\n {2}no override: git is told not to check edits in these files, and a yes deletes those edits too\n {4}"a\.txt"\n {2}tag [0-9a-f]{10}\n$/, r.out);
  assert.equal(block(r.out, '"a=b"'), '  kept: a folder name the cleaner does not read\n', r.out);
  // Without a soft risk, hidden edits still print the line.
  const g = makeRepo(t);
  const quiet = g.add('quiet');
  g.git(quiet, 'update-index', '--assume-unchanged', 'a.txt');
  assert.match(block(g.run(['show']).out, 'quiet'), /^ {2}no override: git is told not to check edits in these files/m);
  // The base-side check, on worktrees with no untracked file so git can refuse for the submodule alone: a gitlink and a modules folder.
  for (const [name, setup] of [['gitlink-only', gitlink], ['md-only', modules]] satisfies [string, (...args: any[]) => any][]) {
    const clean = f.add(name);
    setup(clean);
    const rm = spawnSync('git', ['worktree', 'remove', clean], { cwd: f.root, env: f.env, encoding: 'utf8' });
    assert.notEqual(rm.status, 0, `${name}: git refuses a submodule's worktree with nothing else wrong`);
  }
});

// #523 C16
test('#523 C16: a refused forced removal puts the lock back, runs no branch -d, says listed files may be gone, and counts left', t => {
  const f = makeRepo(t);
  writeFileSync(join(f.add('busy'), 'new.txt'), 'x');
  sessionLock(f, 'busy');
  const s = f.run(['show']);
  const refuse = recording((file, args) => (args.includes('worktree') && args.includes('remove') ? { status: 1, stdout: '', stderr: 'no' } : null));
  const rm = f.run(['remove', '--override', `busy=${otagOf(s.out, 'busy')}`], { spawn: refuse.spawn });
  assert.equal(rm.code, 1, rm.out);
  assert.deepEqual(rm.lines.slice(1), [
    'worktree busy: left, git refused: it holds changed or untracked files',
    '  git said: "no"',
    '  some listed files may already be gone',
    '  the folder stays: remove it by hand',
    '  the branch stays: busy',
    'RESULT: removed 0 left 1 changed 0',
  ]);
  assert.equal(lockOf(f, 'busy'), 'claude session busy (pid 4321)');
  assert.equal(refuse.calls.filter(c => c.args.includes('branch')).length, 0);
});

// #523 C17
test('#523 C17: the override read names what the plain read hides', t => {
  // (a) a hiding setting
  const f = makeRepo(t);
  f.git(f.root, 'config', 'status.showUntrackedFiles', 'no');
  writeFileSync(join(f.add('hid'), 'new.txt'), 'x');
  const a = f.run(['show']);
  assert.match(block(a.out, 'hid'), /^ {2}untracked files, lost if overridden \(1\):\n {4}"new\.txt"$/m, a.out);
  // (b) an untracked folder lists its files
  const g = makeRepo(t);
  const w = g.add('deep');
  mkdirSync(join(w, 'sub'));
  writeFileSync(join(w, 'sub', 'one.txt'), 'x');
  writeFileSync(join(w, 'sub', 'two.txt'), 'x');
  const b = block(g.run(['show']).out, 'deep');
  assert.match(b, /^ {4}"sub\/one\.txt"\n {4}"sub\/two\.txt"$/m, b);
  // (c) 25 files, all listed
  const h = makeRepo(t);
  const m = h.add('many');
  for (let i = 1; i <= 25; i += 1) writeFileSync(join(m, `f${String(i).padStart(2, '0')}.txt`), 'x');
  const c = block(h.run(['show']).out, 'many');
  assert.match(c, /WARNING: the override deletes 0 changed and 25 untracked/);
  assert.equal(c.split('\n').filter(l => /^ {4}"f\d\d\.txt"$/.test(l)).length, 25);
  assert.doesNotMatch(c, /and \d+ more/);
  // (d) a yes alone is not fooled by the setting: git sees the untracked file, and an ignored folder is listed
  const k = makeRepo(t);
  k.git(k.root, 'config', 'status.showUntrackedFiles', 'no');
  const kw = k.add('quiet');
  writeFileSync(join(kw, 'new.txt'), 'x');
  mkdirSync(join(kw, 'build'));
  writeFileSync(join(kw, 'build', 'out.bin'), 'x');
  const ks = k.run(['show']);
  assert.match(block(ks.out, 'quiet'), /^ {2}ignored, deleted with the folder, with everything inside:\n {4}"build\/"$/m, ks.out);
  const krm = k.run(['remove', '--yes', tagsOf(ks.out).join(',')]);
  assert.equal(krm.code, 1, krm.out);
  assert.ok(existsSync(join(kw, 'new.txt')));
});

// PACT-170 C1
test('PACT-170 C1: a worktree whose only links are package links is a candidate; remove deletes each link itself, then the worktree and its branch', t => {
  const f = makeRepo(t);
  ignoreModules(f);
  const w = f.add('pnpm');
  pnpm(w, 3);
  const r = f.run(['show']);
  assert.equal(r.code, 0, r.out);
  const b = block(r.out, 'pnpm');
  assert.match(b, /^ {2}package links: 4 inside node_modules; remove deletes each link itself, never what it points to$/m, r.out);
  assert.match(b, /^ {2}tag [0-9a-f]{10}$/m, r.out);
  noPath(f, r.out);
  const target = join(w, 'node_modules', '.pnpm', 'p1@1', 'node_modules', 'p1', 'index.js');
  const unlinked = [];
  const unlink = p => {
    unlinked.push(relative(w, p).split(sep).join('/'));
    unlinkSync(p);
    assert.ok(existsSync(target), 'what a link points to stays while its link goes');
  };
  const rm = f.run(['remove', '--yes', tagsOf(r.out).join(',')], { unlink });
  assert.equal(rm.code, 0, rm.out);
  assert.match(rm.out, /^worktree pnpm: removed$/m, rm.out);
  assert.deepEqual(unlinked, ['node_modules/.pnpm/p0@1/node_modules/p1', 'node_modules/p0', 'node_modules/p1', 'node_modules/p2']);
  assert.ok(!existsSync(w));
  assert.deepEqual(branches(f), ['main']);
});

// PACT-170 C3: B6, B7
test('PACT-170 C3: a package link that does not come off leaves its worktree with the code and the link, and the next one still goes; a link added after show is a change', t => {
  const f = makeRepo(t);
  ignoreModules(f);
  pnpm(f.add('stuck'), 1);
  pnpm(f.add('fine'), 1);
  const tags = tagsOf(f.run(['show']).out);
  assert.equal(tags.length, 2);
  const rec = recorded();
  const unlink = p => {
    if (resolve(p).startsWith(resolve(f.wt('stuck')))) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
    unlinkSync(p);
  };
  const rm = f.run(['remove', '--yes', tags.join(',')], { unlink, spawn: rec.spawn });
  assert.equal(rm.code, 1, rm.out);
  const shown = process.platform === 'win32' ? 'node_modules\\\\p0' : 'node_modules/p0';
  const lines = rm.lines.slice(rm.lines.indexOf('worktree stuck: left, a package link did not come off (EPERM): "node_modules/p0"'));
  assert.deepEqual(lines.slice(0, 3), [
    'worktree stuck: left, a package link did not come off (EPERM): "node_modules/p0"',
    `  remove that link itself, never with a recursive delete: from the worktree, rmdir "${shown}" in Command Prompt, rm "${shown}" elsewhere; then run show again`,
    '  the branch stays: stuck',
  ], rm.out);
  assert.match(rm.out, /^worktree fine: removed$/m, rm.out);
  assert.equal(rm.lines.at(-1), 'RESULT: removed 1 left 1 changed 0');
  assert.ok(existsSync(f.wt('stuck')));
  assert.ok(!rec.calls.some(c => c.args.includes('worktree') && (c.args.includes('remove') || c.args.includes('unlock')) && resolve(c.args.at(-1)) === resolve(f.wt('stuck'))), 'git is not asked about it');

  // B7
  const g = makeRepo(t);
  ignoreModules(g);
  const w = g.add('late');
  pnpm(w, 1);
  const lt = tagsOf(g.run(['show']).out);
  pkgLink(join('.pnpm', 'p0@1', 'node_modules', 'p0'), join(w, 'node_modules', 'again'));
  const gone = [];
  const late = g.run(['remove', '--yes', lt.join(',')], { unlink: p => gone.push(p) });
  assert.equal(late.lines.at(-1), 'RESULT: removed 0 left 0 changed 1', late.out);
  assert.deepEqual(gone, []);
  assert.ok(lstatSync(join(w, 'node_modules', 'p0')).isSymbolicLink());
});

// PACT-170 C6: B9
test('PACT-170 C6: a worktree git refuses for a submodule is kept by show with the hand removal, in both modes; an empty gitlink folder is not', t => {
  const f = makeRepo(t);
  const sub = makeRepo(t);
  f.git(f.root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub.root, 'sub');
  f.git(f.root, 'commit', '-q', '-m', 'sub');
  f.git(f.add('withsub'), '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init');
  f.git(f.add('lockedsub'), '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init');
  f.git(f.root, 'worktree', 'lock', '--reason', 'by hand', f.wt('lockedsub'));
  // An untracked file in each, so neither submodule is settled (PACT-175 C8).
  for (const name of ['withsub', 'lockedsub']) writeFileSync(join(f.wt(name), 'sub', 'new.txt'), 'x');
  f.add('admod');
  mkdirSync(join(f.root, '.git', 'worktrees', 'admod', 'modules'));
  const vend = f.add('vend');
  mkdirSync(join(vend, 'v'));
  writeFileSync(join(vend, 'v', 'f.txt'), 'x');
  f.git(vend, 'update-index', '--add', '--cacheinfo', `160000,${f.git(vend, 'rev-parse', 'HEAD')},v`);
  f.add('nosub');
  const hand = (name, locked?, why?) => `  kept: ${SUBMODULE_KEEP}\n${why ? `  not settled: ${why}\n` : ''}  to remove it by hand, first run git status in it and in each submodule: --force deletes their changed and untracked files. Then, from the repository root:\n${locked ? `    git worktree unlock .claude/worktrees/${name}\n` : ''}    git worktree remove --force .claude/worktrees/${name}\n`;
  const r = f.run(['show']);
  assert.equal(r.code, 0, r.out);
  assert.equal(block(r.out, 'withsub'), `${hand('withsub', false, 'changed or untracked files, listed below')}  changed files:\n    "sub"\n  submodules:\n    "sub"\n`, r.out);
  assert.equal(block(r.out, 'lockedsub'), `${hand('lockedsub', true, 'it is locked, and not by a stopped session')}  submodules:\n    "sub"\n`, r.out);
  assert.equal(block(r.out, 'admod'), hand('admod'), r.out);
  // A gitlink folder that holds a file and no .git is no populated submodule: no submodule keep.
  assert.doesNotMatch(block(r.out, 'vend'), new RegExp(SUBMODULE_KEEP), r.out);
  assert.match(block(r.out, 'nosub'), /^ {2}tag [0-9a-f]{10}$/m, 'an empty gitlink folder: git removes it, so it is a candidate');
  noPath(f, r.out);
  const rec = f.run(['show', '--recoverable'], { spawn: recorded().spawn });
  assert.equal(block(rec.out, 'admod'), hand('admod'), rec.out);
  // The keep follows git's own test: git refuses the populated one for its submodule, and the other not for one.
  const gitRemove = name => spawnSync('git', ['worktree', 'remove', f.wt(name)], { cwd: f.root, env: f.env, encoding: 'utf8' });
  const own = gitRemove('withsub');
  assert.notEqual(own.status, 0, 'git refuses a populated submodule');
  assert.match(own.stderr, /submodule/, own.stderr);
  assert.doesNotMatch(gitRemove('vend').stderr, /submodule/);
  // The printed commands remove the locked one.
  f.git(f.root, 'worktree', 'unlock', '.claude/worktrees/lockedsub');
  f.git(f.root, 'worktree', 'remove', '--force', '.claude/worktrees/lockedsub');
  assert.ok(!existsSync(f.wt('lockedsub')));
});

// PACT-184
test('PACT-184: a claude rm that writes more than a pipe buffer holds still counts as taken off', t => {
  const f = makeRepo(t);
  withJob(f, 'loud', J1);
  // A real child with the options the cleaner passed, writing 2 MiB to each stream: past Node's 1 MiB default buffer.
  const loud = `process.stdout.write('x'.repeat(2 * 1024 * 1024)); process.stderr.write('y'.repeat(2 * 1024 * 1024));`;
  const s = sessionIo(t, f, { rm: () => spawnSync(process.execPath, ['-e', loud], s.of('rm').at(-1).opts) });
  const { r } = showThen(f, s);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^worktree loud: removed\n {2}session taken off the list\nSESSIONS: taken off 1 stayed 0$/m, r.out);
});

// ---------------------------------------------------------------- PACT-175: settled submodules

const SETTLED = '  submodules, clean, every commit on a remote; remove passes --force once for them:';

const removeCalls = rec => rec.calls.filter(c => c.args.includes('worktree') && c.args.includes('remove'));

const notSettled = why => new RegExp(`^ {2}kept: ${SUBMODULE_KEEP}\\n {2}not settled: ${why}\\n {2}to remove it by hand`);

// PACT-175 C1, C6
test('PACT-175 C1, C6: a settled submodule: show gives a tag; remove passes --force once and removes the worktree, its admin folder and its branch', t => {
  const { f, src, withSub } = subRepo(t);
  withSub('settled');
  f.add('plain');
  const srcHead = src.git(src.root, 'rev-parse', 'HEAD');
  const shown = f.run(['show']);
  const tag = /^worktree settled\n(?: {2}.*\n)*? {2}tag ([0-9a-f]{10})$/m.exec(shown.out)?.[1];
  assert.equal(block(shown.out, 'settled'), `  branch settled at ${f.git(f.root, 'rev-parse', '--short=7', 'settled')}\n${SETTLED}\n    "sub"\n  tag ${tag}\n`, shown.out);
  assert.equal(tagsOf(shown.out).length, 2, shown.out);
  const rec = recording();
  const r = f.run(['remove', '--yes', tagsOf(shown.out).join(',')], { spawn: rec.spawn });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^worktree settled: removed$/m, r.out);
  assert.ok(!existsSync(f.wt('settled')), 'the folder is gone');
  assert.ok(!existsSync(join(f.root, '.git', 'worktrees', 'settled')), 'the admin folder, with the submodule\'s git folder, is gone');
  assert.ok(!branches(f).includes('settled'), 'the branch is gone');
  const calls = removeCalls(rec);
  const forced = calls.find(c => c.args.includes(f.wt('settled')));
  assert.equal(forced.args.filter(a => a === '--force' || a === '-f').length, 1, 'one --force, never twice');
  assert.equal(calls.find(c => c.args.includes(f.wt('plain'))).args.includes('--force'), false, 'no other worktree gains --force');
  assert.equal(calls.length, 2);
  assert.equal(src.git(src.root, 'rev-parse', 'HEAD'), srcHead, 'the source repository is as it was');
  noPath(f, shown.out + r.out);
});

// PACT-175 C2
test('PACT-175 C2: a submodule\'s ignored files are listed and covered by the tag; one added, or a commit made, after show reads as changed', t => {
  const { f, withSub } = subRepo(t);
  const dir = withSub('ign');
  writeFileSync(join(dir, 'sub', '.env'), 'x');
  const shown = f.run(['show']);
  assert.match(block(shown.out, 'ign'), new RegExp(`^${SETTLED}\\n {4}"sub"\\n {2}ignored in submodules, deleted with the folder:\\n {4}"sub/\\.env"\\n {2}tag `, 'm'), shown.out);
  // A second ignored file after show: the submodule's own .gitignore ignores build/.
  mkdirSync(join(dir, 'sub', 'build'));
  writeFileSync(join(dir, 'sub', 'build', 'out.txt'), 'y');
  const r = f.run(['remove', '--yes', tagsOf(shown.out).join(',')]);
  assert.match(r.out, /^RESULT: removed 0 left 0 changed 1$/m, r.out);
  assert.ok(existsSync(dir));

  const g = subRepo(t);
  const gd = g.withSub('moved');
  const shownG = g.f.run(['show']);
  g.f.git(join(gd, 'sub'), 'commit', '-q', '--allow-empty', '-m', 'local');
  const rg = g.f.run(['remove', '--yes', tagsOf(shownG.out).join(',')]);
  assert.match(rg.out, /^RESULT: removed 0 left 0 changed 1$/m, rg.out);
  assert.ok(existsSync(gd));
});

// PACT-175 C3: B1 to B5, B7 to B10
test('PACT-175 C3: each unsettled submodule keeps its worktree, with its line and no tag, and remove leaves it', t => {
  const { f, withSub } = subRepo(t);
  const sub = name => join(withSub(name), 'sub');
  writeFileSync(join(sub('b1'), 'new.txt'), 'x');
  writeFileSync(join(sub('b2'), 'a.txt'), 'changed\n');
  const b3 = sub('b3');
  const at = f.git(b3, 'rev-parse', 'HEAD');
  f.git(b3, 'checkout', '-q', '-b', 'side');
  f.git(b3, 'commit', '-q', '--allow-empty', '-m', 'side only');
  f.git(b3, 'checkout', '-q', '--detach', at);
  const b4 = sub('b4');
  f.git(b4, 'commit', '-q', '--allow-empty', '-m', 'detached only');
  f.git(b4, 'checkout', '-q', '--detach', at);
  const b5 = sub('b5');
  writeFileSync(join(b5, 'a.txt'), 'stashed\n');
  f.git(b5, 'stash', '-q');
  withSub('b7');
  f.git(f.root, 'worktree', 'lock', '--reason', 'by hand', f.wt('b7'));
  withSub('b8');
  mkdirSync(join(f.root, '.git', 'worktrees', 'b8', 'modules', 'other'), { recursive: true });
  writeFileSync(join(f.root, '.git', 'worktrees', 'b8', 'modules', 'other', 'HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(join(withSub('b9'), 'top.txt'), 'x');
  f.git(sub('b10'), 'remote', 'remove', 'origin');
  withSub('ok');
  const shown = f.run(['show']);
  const CHANGED = 'changed or untracked files, listed below';
  const COMMITS = 'submodule "sub" holds commits found nowhere else';
  const lines = {
    b1: CHANGED, b2: CHANGED, b3: COMMITS, b4: COMMITS, b5: COMMITS,
    b7: 'it is locked, and not by a stopped session', b8: 'its admin folder holds something other than its submodules\' git folders',
    b9: CHANGED, b10: 'submodule "sub" has no remote-tracking ref',
  };
  for (const [name, why] of Object.entries(lines)) {
    assert.match(block(shown.out, name), notSettled(why), `${name}: ${shown.out}`);
    assert.doesNotMatch(block(shown.out, name), /^ {2}(?:override )?tag /m, name);
  }
  assert.match(block(shown.out, 'b1'), /^ {2}changed files:\n {4}"sub"\n {2}submodules:\n {4}"sub"\n$/m, shown.out);
  assert.match(block(shown.out, 'b9'), /^ {2}untracked files:\n {4}"top\.txt"\n/m, shown.out);
  assert.match(block(shown.out, 'b7'), /^ {4}git worktree unlock \.claude\/worktrees\/b7$/m, shown.out);
  assert.equal(tagsOf(shown.out).length, 1, 'only ok has a tag');
  const before = worktrees(f);
  const r = f.run(['remove', '--yes', tagsOf(shown.out).join(',')]);
  assert.match(r.out, /^RESULT: removed 1 left 0 changed 0$/m, r.out);
  assert.equal(worktrees(f), before - 1, 'only ok goes');
  for (const name of Object.keys(lines)) assert.ok(existsSync(f.wt(name)), name);
  assert.ok(f.git(f.root, 'worktree', 'list', '--porcelain').includes('locked by hand'), 'b7 is still locked');
  assert.ok(f.git(b4, 'rev-list', '--reflog', '--not', '--remotes'), 'b4\'s commit is still there');
});

// PACT-175 C3: B6
test('PACT-175 C3 B6: .gitmodules setting ignore = all hides no untracked file in a submodule', t => {
  const { f, withSub } = subRepo(t, { gitmodules: ['submodule.sub.ignore', 'all'] });
  writeFileSync(join(withSub('b6'), 'sub', 'new.txt'), 'x');
  const shown = f.run(['show']);
  assert.match(block(shown.out, 'b6'), notSettled('changed or untracked files, listed below'), shown.out);
  assert.deepEqual(tagsOf(shown.out), []);
});

// PACT-175 C4
test('PACT-175 C4: a settled worktree locked by a stopped session: the lock is lifted and the worktree removed', t => {
  const { f, withSub } = subRepo(t);
  withSub('stopped');
  sessionLock(f, 'stopped');
  const shown = f.run(['show']);
  assert.match(block(shown.out, 'stopped'), /^ {2}locked by a stopped session; remove unlocks it$/m, shown.out);
  const r = f.run(['remove', '--yes', tagsOf(shown.out).join(',')]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^worktree stopped: removed$/m, r.out);
  assert.ok(!existsSync(f.wt('stopped')));
});

// PACT-175 C5, C7
test('PACT-175 C5, C7: --recoverable, in use and commits found nowhere else on its branch each still hold for a settled worktree', t => {
  const { f, withSub } = subRepo(t);
  withSub('rec');
  const busy = withSub('busy');
  f.git(withSub('ahead'), 'commit', '-q', '--allow-empty', '-m', 'only here');
  const r = f.run(['show', '--recoverable'], { spawn: recorded().spawn });
  assert.match(block(r.out, 'rec'), /^ {2}kept: a filter program could run$/m, r.out);
  const used = f.run(['show'], { cwd: busy });
  assert.equal(block(used.out, 'busy'), '  kept: in use\n', used.out);
  assert.match(block(used.out, 'ahead'), /^ {2}kept: holds a submodule, and its branch holds commits found nowhere else$/m, used.out);
  assert.doesNotMatch(block(used.out, 'ahead'), /tag /, 'no tag of either kind');
});

// PACT-175 C3: B12 to B19
test('PACT-175 C3: a submodule git folder the cleaner can\'t read through, or what git hides, keeps the worktree before or as git reads it', t => {
  const { f, withSub } = subRepo(t);
  const admin = name => join(f.root, '.git', 'worktrees', name, 'modules', 'sub');
  const sub = name => join(withSub(name), 'sub');
  sub('b12');
  const away = tempDir(t, 'pact-cleaner-away-');
  const linked = plantLink(away, join(admin('b12'), 'planted'), linkKind);
  sub('b13');
  writeFileSync(join(admin('b13'), 'objects', 'info', 'alternates'), `${away}\n`);
  // B14: core.worktree names a clean checkout of the same commit, so git's reads miss the file in b14's own folder.
  const b14 = sub('b14');
  f.git(b14, 'config', 'core.worktree', sub('b14src').replace(/\\/g, '/'));
  writeFileSync(join(b14, 'unseen.txt'), 'x');
  // B14: core.worktree naming a missing folder: only the config read, before git follows it, can say where it points.
  f.git(sub('b14gone'), 'config', 'core.worktree', join(away, 'gone').replace(/\\/g, '/'));
  const b15 = sub('b15');
  f.git(b15, 'update-index', '--skip-worktree', 'a.txt');
  writeFileSync(join(b15, 'a.txt'), 'hidden edit\n');
  f.git(sub('b16'), 'worktree', 'add', '-q', join(tempDir(t, 'pact-cleaner-subwt-'), 'w'));
  // B17: a second gitlink, not populated, whose folder holds a file.
  const b17 = withSub('b17');
  f.git(b17, 'update-index', '--add', '--cacheinfo', `160000,${f.git(join(b17, 'sub'), 'rev-parse', 'HEAD')},vend`);
  mkdirSync(join(b17, 'vend'));
  writeFileSync(join(b17, 'vend', 'f.txt'), 'x');
  f.git(b17, 'commit', '-q', '-m', 'vend');
  // B18: a replace ref that grafts a remote commit onto a local one, so --not --remotes would hide it.
  const b18 = sub('b18');
  const remoteTip = f.git(b18, 'rev-parse', 'HEAD');
  f.git(b18, 'commit', '-q', '--allow-empty', '-m', 'hidden by a graft');
  const local = f.git(b18, 'rev-parse', 'HEAD');
  f.git(b18, 'checkout', '-q', '--detach', remoteTip);
  f.git(b18, 'reflog', 'expire', '--expire=now', '--all');
  f.git(b18, 'replace', '--graft', remoteTip, local);
  // The graft hides the local commit from a plain read; the cleaner must still find it.
  assert.equal(f.git(b18, 'rev-list', local, '--not', '--remotes'), '');
  // B20: an include in the submodule's config (a missing local file here; a share in the attack).
  f.git(sub('b20'), 'config', 'include.path', join(away, 'missing.cfg').replace(/\\/g, '/'));
  // B20: a config value naming a network path, which git never reads for a status.
  f.git(sub('b20net'), 'config', 'remote.extra.url', '//pact.invalid/share/r');
  // B19: a submodule whose git folder is the main checkout's, outside this worktree's admin folder.
  f.git(f.root, '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init');
  const b19 = sub('b19');
  // Removed first: Git for Windows hides a .git file, and Windows refuses to overwrite a hidden file.
  rmSync(join(b19, '.git'));
  writeFileSync(join(b19, '.git'), `gitdir: ${join(f.root, '.git', 'modules', 'sub').replace(/\\/g, '/')}\n`);
  const shown = f.run(['show']);
  const lines = {
    b13: 'the git folder of submodule "sub" holds a link, or a file that points git elsewhere',
    b14: 'git reads another folder for submodule "sub"',
    b14gone: 'git reads another folder for submodule "sub"',
    b15: 'submodule "sub" holds edits git is told not to check',
    b16: 'submodule "sub" has worktrees of its own',
    b17: 'submodule folder "vend" holds files git does not see',
    b18: 'submodule "sub" holds commits found nowhere else',
    b19: 'the git folder of submodule "sub" is outside the worktree\'s admin folder',
    b20: 'the git folder of submodule "sub" holds a link, or a file that points git elsewhere',
    b20net: 'the git folder of submodule "sub" holds a link, or a file that points git elsewhere',
    ...(linked ? { b12: 'the git folder of submodule "sub" holds a link, or a file that points git elsewhere' } : {}),
  };
  for (const [name, why] of Object.entries(lines)) {
    assert.match(block(shown.out, name), notSettled(why), `${name}: ${shown.out}`);
    assert.doesNotMatch(block(shown.out, name), /^ {2}tag /m, name);
  }
  // B21: the submodule's own gitlink, not populated, whose folder holds a file.
  const deep = subRepo(t, { prep: src => {
    src.git(src.root, 'update-index', '--add', '--cacheinfo', `160000,${src.git(src.root, 'rev-parse', 'HEAD')},nested`);
    src.git(src.root, 'commit', '-q', '-m', 'nested');
  } });
  const b21 = join(deep.withSub('b21'), 'sub');
  mkdirSync(join(b21, 'nested'), { recursive: true });
  writeFileSync(join(b21, 'nested', 'f.txt'), 'x');
  const deepShown = deep.f.run(['show']);
  assert.match(block(deepShown.out, 'b21'), notSettled('submodule folder "sub/nested" holds files git does not see'), deepShown.out);
  assert.equal(tagsOf(deepShown.out).length, 0, deepShown.out);
});

// PACT-175 C3: B11
test('PACT-175 B11: a file written in a submodule while its finished session stops leaves the worktree, with no unlock and no removal', t => {
  const { f } = subRepo(t);
  const dir = finished(f, 'fin');
  f.git(dir, '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init');
  const s = stopIo(t, f, { during: () => writeFileSync(join(dir, 'sub', 'late.txt'), 'x') });
  const r = f.run(yesOf(f, s, 'fin'), s.over);
  assert.equal(s.stops().length, 1, r.out);
  assert.match(r.out, /^worktree fin: session stopped, left, it changed since the read$/m, r.out);
  assert.equal(removeCalls(s.rec).length, 0, r.out);
  assert.ok(!s.rec.calls.some(c => c.args.includes('unlock')), 'no unlock');
  assert.ok(existsSync(join(dir, 'sub', 'late.txt')));
});

// ---------------------------------------------------------------- PACT-189, PACT-192

// PACT-189 C2
test('PACT-189: a gone worktree whose admin folder still holds a submodule\'s git folder is kept with no tag, and remove leaves its record', t => {
  const { f, withSub } = subRepo(t);
  rmSync(withSub('gonesub'), { recursive: true, force: true });
  rmSync(f.add('goneplain'), { recursive: true, force: true });
  // A gitdir file past the pointer size git still reads: no admin folder the cleaner reads names the record, so it stays.
  rmSync(f.add('gonebig'), { recursive: true, force: true });
  const back = join(f.root, '.git', 'worktrees', 'gonebig', 'gitdir');
  writeFileSync(back, `${readFileSync(back, 'utf8').trimEnd()}${'\n'.repeat(5000)}`);
  assert.ok(existsSync(join(f.root, '.git', 'worktrees', 'gonesub', 'modules', 'sub')), 'the submodule\'s git folder is still there');
  const shown = f.run(['show']);
  assert.match(block(shown.out, 'gonesub'), new RegExp(`^ {2}kept: ${SUBMODULE_KEEP}$`, 'm'), shown.out);
  assert.doesNotMatch(block(shown.out, 'gonesub'), /^ {2}(?:override )?tag /m, shown.out);
  assert.equal(block(shown.out, 'gonebig'), '  kept: a read failed, so it is kept\n', shown.out);
  assert.match(block(shown.out, 'goneplain'), /^ {2}tag [0-9a-f]{10}$/m, 'a gone worktree with no modules folder is still a candidate');
  const r = f.run(['remove', '--yes', tagsOf(shown.out).join(',')]);
  assert.match(r.out, /^RESULT: removed 1 left 0 changed 0$/m, r.out);
  assert.ok(existsSync(join(f.root, '.git', 'worktrees', 'gonesub', 'modules', 'sub')), 'the submodule\'s git folder stays');
});

// PACT-192 C1
test('PACT-192: an include, a network-path value or a core.worktree in the worktree\'s own config.worktree, or in the repository\'s config, keeps it before git runs in it, in either mode', t => {
  const OWN = 'its git config includes another file, names a network path, or is a link';
  const f = makeRepo(t);
  f.git(f.root, 'config', 'extensions.worktreeConfig', 'true');
  const away = tempDir(t, 'pact-cleaner-away-');
  // A missing local file here; a share in the attack.
  const missing = join(away, 'missing.cfg').replace(/\\/g, '/');
  f.git(f.add('inc'), 'config', '--worktree', 'include.path', missing);
  f.git(f.add('net'), 'config', '--worktree', 'remote.extra.url', '//pact.invalid/share/r');
  // The NT spelling of a share, which Windows opens as one.
  f.git(f.add('netnt'), 'config', '--worktree', 'core.excludesFile', '\\??\\UNC\\pact.invalid\\share\\x');
  const wtree = f.add('wtree');
  f.git(wtree, 'config', '--worktree', 'core.worktree', wtree.replace(/\\/g, '/'));
  f.add('linked');
  const target = join(away, 'cfg');
  writeFileSync(target, '');
  const planted = plantLink(target, join(f.root, '.git', 'worktrees', 'linked', 'config.worktree'), 'file');
  if (!planted) t.diagnostic('no link could be made here, so the linked config.worktree case is not checked');
  f.add('plain');
  const lines = { inc: OWN, net: OWN, netnt: OWN, wtree: 'its config points git at another folder', ...(planted ? { linked: OWN } : {}) };
  for (const flags of [[], ['--recoverable']]) {
    const label = flags.join(' ') || 'default';
    const rec = recorded();
    const r = f.run(['show', ...flags], { spawn: rec.spawn });
    assert.equal(r.code, 0, `${label}: ${r.out}`);
    for (const [name, why] of Object.entries(lines)) {
      assert.equal(block(r.out, name), `  kept: ${why}\n`, `${label} ${name}: ${r.out}`);
      assert.deepEqual(rec.calls.filter(c => dirOf(c) === f.wt(name)).map(c => c.args.join(' ')), [], `${label} ${name}: git ran in the worktree`);
    }
    assert.match(block(r.out, 'plain'), /^ {2}tag [0-9a-f]{10}$/m, `${label}: ${r.out}`);
    assert.ok(rec.calls.some(c => dirOf(c) === f.wt('plain')), `${label}: the filter sees git calls in the plain worktree`);
  }
  // The repository's config: an include git loads only in one worktree keeps every linked worktree before git runs in it.
  const g = makeRepo(t);
  g.add('one');
  g.add('two');
  g.git(g.root, 'config', `includeIf.gitdir:${g.wt('one').replace(/\\/g, '/')}/.path`, missing);
  for (const flags of [[], ['--recoverable']]) {
    const label = flags.join(' ') || 'default';
    const rec = recorded();
    const r = g.run(['show', ...flags], { spawn: rec.spawn });
    for (const name of ['one', 'two']) {
      assert.equal(block(r.out, name), `  kept: ${OWN}\n`, `${label} ${name}: ${r.out}`);
      assert.deepEqual(rec.calls.filter(c => dirOf(c) === g.wt(name)).map(c => c.args.join(' ')), [], `${label} ${name}: git ran in the worktree`);
    }
    assert.ok(rec.calls.some(c => dirOf(c) === g.root), `${label}: the filter sees git calls in the main worktree`);
  }
  // PACT-312: one pass reads the repository's config once, and a failed read keeps every worktree that reaches it.
  const h = makeRepo(t);
  h.add('one');
  h.add('two');
  const repoConfig = args => args.includes('--file') && /[\\/]\.git[\\/]config$/.test(args[args.indexOf('--file') + 1]);
  const bad = recording((file, args) => (repoConfig(args) ? { status: 1, stdout: '', stderr: 'no' } : null));
  const hr = h.run(['show'], { spawn: bad.spawn });
  for (const name of ['one', 'two']) assert.equal(block(hr.out, name), '  kept: a read failed, so it is kept\n', `${name}: ${hr.out}`);
  assert.equal(bad.calls.filter(c => repoConfig(c.args)).length, 1, 'one read of the repository config per pass');
});

/** A worktree at origin/main, on a branch named as Claude Code names one, with no upstream. */
const fromOrigin = (f, name, branch = `worktree-${name}`) => f.add(name, '--no-track', '-b', branch, 'refs/remotes/origin/main');

const removeTagged = (f, over?) => f.run(['remove', '--yes', tagsOf(f.run(['show'], over).out).join(',')], over);

const HELD = 'another worktree, a rebase or a bisect uses it';

// PACT-267 C1
test('PACT-267 C1: with local main behind, a worktree whose tip is on origin/main goes with its branch and the branch\'s config; the report gives the tip', t => {
  const f = makeRepo(t);
  const tip = behind(f);
  fromOrigin(f, 'done');
  f.git(f.root, 'config', 'branch.worktree-done.description', 'left over');
  const r = removeTagged(f);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, new RegExp(`^worktree done: removed; branch worktree-done was at ${tip}$`, 'm'), r.out);
  assert.equal(r.lines.at(-1), 'RESULT: removed 1 left 0 changed 0');
  assert.deepEqual(branches(f), ['main']);
  assert.doesNotMatch(readFileSync(join(f.root, '.git', 'config'), 'utf8'), /worktree-done/);

  // The override deletes the branch the same way, and its undo line makes it again.
  fromOrigin(f, 'lk');
  sessionLock(f, 'lk', 'mine');
  const o = f.run(['remove', '--override', `lk=${otagOf(f.run(['show']).out, 'lk')}`]);
  assert.equal(o.code, 0, o.out);
  assert.match(o.out, new RegExp(`^worktree lk: removed, overridden: lock removed; branch worktree-lk was at ${tip}$`, 'm'), o.out);
  assert.deepEqual(branches(f), ['main']);
  f.git(f.root, ...undoArgs(o.out));
  assert.equal(f.git(f.root, 'rev-parse', 'refs/heads/worktree-lk'), tip);
});

// PACT-267 C3
test('PACT-267 C3: when git refuses, the branch stays if it moved, if anything else uses it, or if the remotes can\'t be read', t => {
  const admin = (f, ...p) => join(f.root, '.git', 'worktrees', 'other', ...p);
  const plant = (f, dir, file, text) => {
    mkdirSync(admin(f, dir), { recursive: true });
    writeFileSync(admin(f, dir, file), text);
  };
  const ref = 'refs/heads/worktree-x';
  // Each lands just before the cleaner's `branch -d`, after its read.
  const cases = {
    'a rebase': [HELD, f => plant(f, 'rebase-merge', 'head-name', `${ref}\n`)],
    'an am rebase': [HELD, f => plant(f, 'rebase-apply', 'head-name', `${ref}\n`)],
    'a rebase --update-refs': [HELD, f => plant(f, 'rebase-merge', 'update-refs', `${ref}\n${'1'.repeat(40)}\n${'0'.repeat(40)}\n`)],
    'a bisect in the main worktree': [HELD, f => writeFileSync(join(f.root, '.git', 'BISECT_START'), 'worktree-x\n')],
    'a checkout elsewhere': [HELD, f => f.git(f.wt('other'), 'checkout', '-q', 'worktree-x')],
    'state that can\'t be read': [HELD, f => mkdirSync(admin(f, 'BISECT_START'))],
    'remotes that can\'t be read': ['whether a remote holds its commits could not be read', () => {}, args => args.includes('rev-list') && args.includes('--max-count=1')],
    'a moved tip': ['it moved since the read', f => f.git(f.root, 'update-ref', ref, 'main'), null, 'remove'],
    // Past every check, so only the tip given to update-ref holds it.
    'a tip moved at the last moment': ['git refused it\n {2}git said: "[^"\n]+"', f => f.git(f.root, 'update-ref', ref, 'main'), null, 'update-ref'],
  };
  for (const [name, [why, change, fails, at = '-d']] of Object.entries<any[]>(cases)) {
    const f = makeRepo(t);
    behind(f);
    f.add('other');
    fromOrigin(f, 'x');
    const tags = tagsOf(f.run(['show', '--worktree', 'x']).out);
    let done = false;
    const { spawn } = recording((file, args, opts) => {
      if (fails?.(args)) return { status: 1, stdout: '', stderr: 'no' };
      if (done || !args.includes(at) || (at === '-d' && !args.includes('branch'))) return null;
      done = true;
      const r = at === 'remove' ? spawnSync(file, args, opts) : null;
      change(f);
      return r;
    });
    const r = f.run(['remove', '--worktree', 'x', '--yes', tags.join(',')], { spawn });
    assert.ok(done, name);
    assert.match(r.out, new RegExp(`^worktree x: removed; branch worktree-x kept: ${why}$`, 'm'), `${name}: ${r.out}`);
    assert.equal(r.code, 0, `${name}: ${r.out}`);
    assert.ok(branches(f).includes('worktree-x'), name);
  }
});

// PACT-267 C4, C8
test('PACT-267 C4, C8: show offers a stranded branch a remote holds, by tag, and remove deletes it; one that moved reads as changed; one on no remote is kept with no tag', t => {
  const f = makeRepo(t);
  const tip = behind(f);
  for (const b of ['worktree-a', 'worktree-b', 'worktree-a+b', 'other']) f.git(f.root, 'branch', '--no-track', b, 'refs/remotes/origin/main');
  f.git(f.root, 'branch', 'worktree-mine', 'main');
  const own = f.add('tmp', '--detach');
  f.git(own, 'commit', '-q', '--allow-empty', '-m', 'only here');
  f.git(own, 'branch', '-f', 'worktree-mine', 'HEAD');
  f.git(f.root, 'worktree', 'remove', own);
  const s = f.run(['show']);
  const b = stranded(s.out, 'worktree-a');
  assert.match(b, /^stranded branch worktree-a at [0-9a-f]{7}: its worktree is gone, every commit is on a remote\n {2}tag [0-9a-f]{10}\n$/, s.out);
  assert.ok(stranded(s.out, 'worktree-a\\+b'), s.out);
  assert.match(stranded(s.out, 'worktree-mine'), /^stranded branch worktree-mine at [0-9a-f]{7}: its worktree is gone\n {2}kept: it holds commits on no remote\n$/, s.out);
  assert.doesNotMatch(s.out, /branch other/, 'a branch not named worktree-* is not listed');
  assert.equal(tagsOf(s.out).length, 3, s.out);
  assert.equal(tagsOf(f.run(['show', '--worktree', 'a']).out).length, 1, '--worktree narrows to the folder name');

  f.git(f.root, 'update-ref', 'refs/heads/worktree-b', 'main');
  const rec = recording();
  const r = f.run(['remove', '--yes', tagsOf(s.out).join(',')], { spawn: rec.spawn });
  assert.match(r.out, new RegExp(`^stranded branch worktree-a: deleted; it was at ${tip}$`, 'm'), r.out);
  assert.equal(r.lines.at(-1), 'RESULT: removed 2 left 0 changed 1', r.out);
  assert.deepEqual(branches(f).sort(), ['main', 'other', 'worktree-b', 'worktree-mine']);
  for (const c of rec.calls) for (const bad of ['-D', '--delete', '--force', '-f']) assert.ok(!c.args.includes(bad), c.args.join(' '));
  noPath(f, s.out + r.out);

  // One another session checks out after remove's read is left, with the reason.
  const tag = tagsOf(f.run(['show', '--worktree', 'b']).out);
  let held = false;
  const late = recording((file, args) => {
    if (!held && args.includes('-d')) {
      held = true;
      f.add('late', 'worktree-b');
    }
    return null;
  });
  const l = f.run(['remove', '--yes', tag.join(',')], { spawn: late.spawn });
  assert.match(l.out, new RegExp(`^stranded branch worktree-b: left: ${HELD}$`, 'm'), l.out);
  assert.equal(l.lines.at(-1), 'RESULT: removed 0 left 1 changed 0', l.out);
  assert.equal(l.code, 1);
});

// PACT-267 C5
test('PACT-267 C5: a worktree-* branch checked out anywhere, held by a paused rebase, whose folder is there, or that is the default is not offered', t => {
  const f = makeRepo(t);
  behind(f);
  const make = b => f.git(f.root, 'branch', '--no-track', b, 'refs/remotes/origin/main');
  make('worktree-elsewhere');
  f.git(f.root, 'worktree', 'add', '-q', join(tempDir(t, 'pact-cleaner-else-'), 'e'), 'worktree-elsewhere');
  make('worktree-folder');
  mkdirSync(f.wt('folder'), { recursive: true });
  make('worktree-trunk');
  f.git(f.root, 'update-ref', 'refs/remotes/origin/worktree-trunk', 'refs/remotes/origin/main');
  f.git(f.root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/worktree-trunk');
  // A real rebase of `top`, paused, that will also move worktree-Low: its format, not a copy of it. The capital is for
  // PACT-268: where the file system folds case, a rebase's names must be read in any letter case too.
  const top = f.add('top', '-b', 'worktree-Low');
  f.git(top, 'commit', '-q', '--allow-empty', '-m', 'low');
  f.git(top, 'checkout', '-q', '-b', 'worktree-up');
  f.git(top, 'commit', '-q', '--allow-empty', '-m', 'up');
  const p = spawnSync('git', ['rebase', '-q', '--update-refs', '--force-rebase', '--exec', 'exit 1', 'refs/remotes/origin/main'], { cwd: top, env: f.env, encoding: 'utf8' });
  assert.notEqual(p.status, 0);
  assert.match(f.git(top, 'status'), /rebas/, p.stderr);
  make('worktree-free');
  const s = f.run(['show']);
  assert.deepEqual([...s.out.matchAll(/^stranded branch (\S+)/gm)].map(m => m[1]), ['worktree-free'], s.out);

  // In a submodule the main worktree git lists is its git folder, so what uses a branch can't be read there: none is offered.
  const sup = makeRepo(t);
  sup.git(sup.root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', f.root, 'sub');
  const sub = join(sup.root, 'sub');
  sup.git(sub, 'branch', '--no-track', 'worktree-a', 'refs/remotes/origin/main');
  const r = sup.run(['show'], { cwd: sub });
  assert.match(stranded(r.out, 'worktree-a'), /\n {2}kept: a read failed, so it is kept\n$/, r.out);
  assert.equal(tagsOf(r.out).length, 0, r.out);
});

// PACT-268 C1, C2, C3
test('PACT-268: a branch checked out under another letter case is in use where the file system folds case: not offered, and not deleted; elsewhere the two stay two branches', t => {
  const f = makeRepo(t);
  behind(f);
  const make = (g, b) => g.git(g.root, 'branch', '--no-track', b, 'refs/remotes/origin/main');
  const elsewhere = () => join(tempDir(t, 'pact-cleaner-case-'), 'e');
  const folds = existsSync(join(f.root, '.GIT'));
  make(f, 'worktree-foo');
  if (!folds) make(f, 'worktree-FOO');
  f.git(f.root, 'worktree', 'add', '-q', elsewhere(), 'worktree-FOO');
  const s = f.run(['show']);
  assert.equal(stranded(s.out, 'worktree-foo') === null, folds, s.out);
  // The file system decides, not the platform's name: a Linux folder that tells case apart does so under any platform.
  if (!folds) {
    const git = cleaner.makeGit({ git: findGit(f.env) ?? 'git', env: f.env, cwd: tempDir(t, 'pact-cleaner-cwd-'), hooks: tempDir(t, 'pact-cleaner-hooks-') });
    const items = cleaner.readAll(git, { repo: f.root, worktrees: [], home: f.home, cwd: f.root, platform: 'win32' });
    assert.ok(items.some(i => i.stranded && i.name === 'worktree-foo'));
  }

  // The checkout lands after the read. Git's own `branch -d` would take the branch when main holds it, and refuse when not.
  for (const merged of [false, true]) {
    const g = makeRepo(t);
    const tip = behind(g);
    if (merged) g.git(g.root, 'reset', '-q', '--hard', tip);
    fromOrigin(g, 'x');
    if (!folds) make(g, 'worktree-X');
    const tags = tagsOf(g.run(['show', '--worktree', 'x']).out);
    const at = elsewhere();
    let done = false;
    const { spawn } = recording((file, args, opts) => {
      if (done || !args.includes('worktree') || !args.includes('remove')) return null;
      done = true;
      const r = spawnSync(file, args, opts);
      g.git(g.root, 'worktree', 'add', '-q', at, 'worktree-X');
      return r;
    });
    const r = g.run(['remove', '--worktree', 'x', '--yes', tags.join(',')], { spawn });
    assert.ok(done, r.out);
    assert.equal(branches(g).includes('worktree-x'), folds, r.out);
    if (folds) assert.match(r.out, new RegExp(`^worktree x: removed; branch worktree-x kept: ${HELD}$`, 'm'), r.out);
    assert.equal(g.git(at, 'rev-parse', 'HEAD'), tip, `merged ${merged}: the other worktree still has its commits`);
  }
});

// PACT-268 C4
test('PACT-268: in a submodule, a branch git lists as checked out is not called stranded', t => {
  const f = makeRepo(t);
  behind(f);
  const sup = makeRepo(t);
  sup.git(sup.root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', f.root, 'sub');
  const sub = join(sup.root, 'sub');
  sup.git(sub, 'worktree', 'add', '-q', '--no-track', '-b', 'worktree-w', join(sub, '.claude', 'worktrees', 'w'), 'refs/remotes/origin/main');
  sup.git(sub, 'branch', '--no-track', 'worktree-a', 'refs/remotes/origin/main');
  const r = sup.run(['show'], { cwd: sub });
  assert.equal(stranded(r.out, 'worktree-w'), null, r.out);
  assert.match(stranded(r.out, 'worktree-a'), /\n {2}kept: a read failed, so it is kept\n$/, r.out);
});

// PACT-267 C6, C7
test('PACT-267 C6, C7: a status file whose process is gone in the cleaner\'s own pid domain no longer holds its worktree; every doubt still does', t => {
  const f = makeRepo(t);
  const w = f.add('w');
  const own = cleaner.pidDomain();
  assert.match(own, process.platform === 'linux' ? /^linux:[0-9a-f]+:pid:\[\d+\]$/ : process.platform === 'darwin' ? /^darwin$/ : /^[a-z0-9]+:[^A-Z]+$/);
  // A real process, ended: the default liveness check runs, not a stand-in.
  const { pid } = spawnSync(process.execPath, ['-e', '']);
  const kept = (over, io?) => {
    rmSync(sessionsOf(f), { recursive: true, force: true });
    plantSession(f, w, { pid, kind: 'interactive', pidDomain: own, ...over });
    return block(f.run(['show'], io).out, 'w') === '  kept: in use\n';
  };
  assert.equal(kept({}), false, 'a gone process holds nothing');
  const doubts = {
    'a live or reused pid': [{ pid: process.pid }],
    'no pidDomain': [{ pidDomain: undefined }],
    'another pid namespace or machine': [{ pidDomain: `${own}x` }],
    'a file not named for its pid': [{ file: 'other' }],
    'a pid that is no number': [{ pid: String(pid) }],
    'a domain the cleaner can\'t build': [{ pidDomain: null }, { pidDomain: null }],
  };
  for (const [name, [over, io]] of Object.entries(doubts)) assert.equal(kept(over, io), true, name);
  const kill = t.mock.method(process, 'kill', () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); });
  assert.equal(kept({}), true, 'a process the check may not ask about');
  assert.ok(kill.mock.callCount() > 0);
  kill.mock.restore();
  assert.equal(cleaner.pidDomain('linux', { read: () => '\n', link: () => 'pid:[1]', host: () => 'h' }), null, 'an empty machine id');
  assert.equal(cleaner.pidDomain('linux', { read: () => { throw new Error('no'); }, link: () => 'pid:[1]', host: () => 'h' }), null, 'a machine id that does not read');
  assert.equal(cleaner.pidDomain('win32', { host: () => '' }), null, 'an empty host name');
  // PACT-270: the form Claude Code 2.1.354 wrote on a Mac.
  assert.equal(cleaner.pidDomain('darwin', { host: () => '' }), 'darwin');
  assert.equal(cleaner.pidDomain('win32', { host: () => 'HOST' }), 'win32:host');

  // A stopped session whose status file outlives it: the wait after the stop ends, and the worktree goes.
  rmSync(sessionsOf(f), { recursive: true, force: true });
  finished(f, 'fin', { pidDomain: own });
  let up = true;
  const s = stopIo(t, f, { alive: () => up, during: () => { up = false; plantSession(f, f.wt('fin'), { pidDomain: own, jobId: undefined, kind: 'interactive' }); } });
  const r = f.run(yesOf(f, s, 'fin'), s.over);
  assert.match(r.out, /^worktree fin: session stopped, removed$/m, r.out);
});
