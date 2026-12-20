// PACT-293 probe, dropped before the PR is ready: does each candidate package
// keep the guarantee the pact's own helper keeps? Each test prints one line,
//   FIT <row>.<id> <holds|breaks|n/a> <what was seen>
// and passes either way, so every OS reports every row. The lines are the
// measurement; the issue carries them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDir } from './tree.mjs';

const req = createRequire(fileURLToPath(new URL('../../pact/deps/package.json', import.meta.url)));
const win = process.platform === 'win32';
const fit = (t, id, ok, seen) => {
  const line = `FIT ${id} ${ok === null ? 'n/a' : ok ? 'holds' : 'breaks'} ${seen}`;
  t.diagnostic(line);
  console.log(line);
};
const inDir = (dir, f) => {
  const was = process.cwd();
  process.chdir(dir);
  try {
    return f();
  } finally {
    process.chdir(was);
  }
};
/** A file the OS will run: a copy of node itself, renamed. */
const exe = p => {
  fs.copyFileSync(process.execPath, p);
  if (!win) fs.chmodSync(p, 0o755);
};
const tryLink = (target, path, type) => {
  try {
    fs.symlinkSync(target, path, type);
    return true;
  } catch (e) {
    return e.code;
  }
};

// ---------------------------------------------------------------- row 9: program lookup

test('row 9: which never returns the current folder', { timeout: 120_000 }, t => {
  const which = req('which');
  const dir = tempDir(t);
  const bin = join(dir, 'bin');
  const cwd = join(dir, 'cwd');
  fs.mkdirSync(bin);
  fs.mkdirSync(cwd);
  const name = win ? 'probe.exe' : 'probe';
  exe(join(bin, name));
  exe(join(cwd, name));
  const got = inDir(cwd, () => which.sync('probe', { path: bin, pathExt: win ? '.EXE' : undefined, nothrow: true }));
  fit(t, '9.which-cwd', got === join(bin, name), `absolute PATH=[bin], cwd holds ${name} -> ${got && relative(dir, got)}`);
});

test('row 9: which skips a relative PATH entry', { timeout: 120_000 }, t => {
  const which = req('which');
  const dir = tempDir(t);
  fs.mkdirSync(join(dir, 'rel'));
  exe(join(dir, 'rel', win ? 'probe.exe' : 'probe'));
  const got = inDir(dir, () => which.sync('probe', { path: 'rel', pathExt: win ? '.EXE' : undefined, nothrow: true }));
  fit(t, '9.which-relative', got === null, `PATH=[rel] -> ${got}`);
});

test('row 9: which takes only a regular file', { timeout: 120_000 }, t => {
  const which = req('which');
  const dir = tempDir(t);
  fs.mkdirSync(join(dir, win ? 'probe.exe' : 'probe'));
  const got = which.sync('probe', { path: dir, pathExt: win ? '.EXE' : undefined, nothrow: true });
  fit(t, '9.which-regular-file', got === null, `a folder named like the program -> ${got && relative(dir, got)}`);
});

test('row 9: cross-spawn never runs an npm .cmd shim', { timeout: 120_000 }, t => {
  if (!win) return fit(t, '9.cross-spawn-shim', null, 'npm shims are Windows only');
  const { spawnSync: cs } = req('cross-spawn');
  const dir = tempDir(t);
  fs.writeFileSync(join(dir, 'probe.cmd'), '@echo off\r\necho SHIM-RAN\r\n');
  const r = cs('probe', [], { env: { ...process.env, PATH: dir }, encoding: 'utf8', timeout: 60_000 });
  fit(t, '9.cross-spawn-shim', !String(r.stdout).includes('SHIM-RAN'), `PATH=[dir with probe.cmd] -> stdout ${JSON.stringify(String(r.stdout).trim())}`);
});

test('row 9: cross-spawn never searches the spawn folder', { timeout: 120_000 }, t => {
  const { spawnSync: cs } = req('cross-spawn');
  const dir = tempDir(t);
  const bin = join(dir, 'bin');
  const cwd = join(dir, 'cwd');
  fs.mkdirSync(bin);
  fs.mkdirSync(cwd);
  if (win) {
    fs.writeFileSync(join(bin, 'probe.cmd'), '@echo off\r\necho FROM-PATH\r\n');
    fs.writeFileSync(join(cwd, 'probe.cmd'), '@echo off\r\necho FROM-CWD\r\n');
  } else {
    fs.writeFileSync(join(bin, 'probe'), `#!/bin/sh\necho FROM-PATH\n`, { mode: 0o755 });
    fs.writeFileSync(join(cwd, 'probe'), `#!/bin/sh\necho FROM-CWD\n`, { mode: 0o755 });
  }
  const r = cs('probe', [], { env: { ...process.env, PATH: bin }, cwd, encoding: 'utf8', timeout: 60_000 });
  const out = String(r.stdout).trim();
  fit(t, '9.cross-spawn-cwd', out === 'FROM-PATH', `PATH=[bin], cwd holds its own probe -> ${JSON.stringify(out)}`);
});

// ---------------------------------------------------------------- row 10: auth locks

/** proper-lockfile's own fs with mkdir counted; `firstRefusal` settles on the first EEXIST. */
const countingFs = () => {
  const gfs = req('graceful-fs');
  let refused;
  const firstRefusal = new Promise(r => (refused = r));
  const counts = { mkdir: 0, eexist: 0 };
  const wrapped = {
    ...gfs,
    mkdir(p, ...rest) {
      counts.mkdir += 1;
      const cb = rest.pop();
      return gfs.mkdir(p, ...rest, err => {
        if (err?.code === 'EEXIST' && ++counts.eexist === 1) refused();
        cb(err);
      });
    },
  };
  return { fs: wrapped, counts, firstRefusal };
};

test('row 10: proper-lockfile on the old lock path keeps an old minter out', { timeout: 120_000 }, async t => {
  const lockfile = req('proper-lockfile');
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date() });
  const dir = tempDir(t);
  const target = join(dir, 'claude');
  const path = join(dir, 'claude.lock');
  let told;
  const compromised = new Promise(r => (told = r));
  const release = await lockfile.lock(target, { lockfilePath: path, realpath: false, stale: 10_000, update: 5_000, onCompromised: e => told(e.code ?? e.message) });
  // The installed linear-app's takeLock, step by step: an exclusive write; on EEXIST, heldFile reads the
  // path as a PID file; one that won't read is stale and renamed away; then the write once more.
  let oldTook = false;
  let step;
  try {
    fs.writeFileSync(path, '4242', { flag: 'wx', mode: 0o600 });
    oldTook = true;
    step = 'first write ok';
  } catch (e) {
    step = `first write ${e.code}`;
    let readable = 'ok';
    try {
      fs.readFileSync(path, 'utf8');
    } catch (r) {
      readable = r.code;
    }
    step += `, read ${readable}`;
    if (readable !== 'ok') {
      try {
        fs.renameSync(path, `${path}.probe.stale`);
        step += ', rename ok';
        fs.writeFileSync(path, '4242', { flag: 'wx', mode: 0o600 });
        oldTook = true;
        step += ', second write ok';
      } catch (m) {
        step += `, then ${m.code}`;
      }
    }
  }
  let news = 'not asked: the old minter never took the lock';
  if (oldTook) {
    // The lease's next refresh is the first moment proper-lockfile can learn it lost the lock.
    t.mock.timers.tick(5_000);
    news = `told ${await compromised}`;
  }
  try {
    await release();
  } catch {}
  fit(t, '10.lockfile-old-minter', !oldTook, `new holds the lease at the old path; old minter: ${step}; new: ${news}`);
});

test('row 10: proper-lockfile waits for a held lock', { timeout: 120_000 }, async t => {
  const lockfile = req('proper-lockfile');
  const dir = tempDir(t);
  const target = join(dir, 'p');
  fs.writeFileSync(target, '');
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date() });
  const first = await lockfile.lock(target, { realpath: false, stale: 10_000 });
  const { fs: cfs, counts, firstRefusal } = countingFs();
  const second = lockfile.lock(target, { realpath: false, stale: 10_000, fs: cfs, retries: { retries: 5, minTimeout: 250, maxTimeout: 250, factor: 1, randomize: false } });
  await firstRefusal;
  await first();
  t.mock.timers.tick(250);
  let got;
  try {
    await (await second)();
    got = 'took it';
  } catch (e) {
    got = e.code;
  }
  let syncRetry;
  try {
    lockfile.lockSync(target, { realpath: false, retries: 3 });
    syncRetry = 'allowed';
  } catch (e) {
    syncRetry = e.message;
  }
  fit(t, '10.lockfile-wait', got === 'took it' && counts.mkdir >= 2, `second contender ${got} after ${counts.mkdir} attempts (${counts.eexist} refused); lockSync with retries: ${syncRetry}`);
});

// ---------------------------------------------------------------- row 13: atomic writes

test('row 13: write-file-atomic replaces a link at the target instead of writing through it', { timeout: 120_000 }, t => {
  const wfa = req('write-file-atomic');
  const dir = tempDir(t);
  fs.mkdirSync(join(dir, 'out'));
  fs.mkdirSync(join(dir, 'in'));
  const outside = join(dir, 'out', 'file.txt');
  fs.writeFileSync(outside, 'OUTSIDE');
  const made = tryLink(outside, join(dir, 'in', 'dest.txt'), 'file');
  if (made !== true) return fit(t, '13.wfa-link', null, `no symlink here: ${made}`);
  wfa.sync(join(dir, 'in', 'dest.txt'), 'NEW');
  const after = fs.readFileSync(outside, 'utf8');
  const stillLink = fs.lstatSync(join(dir, 'in', 'dest.txt')).isSymbolicLink();
  fit(t, '13.wfa-link', after === 'OUTSIDE' && !stillLink, `file outside the folder now ${JSON.stringify(after)}, target still a link: ${stillLink}`);
});

test('row 13: write-file-atomic creates its temp file exclusively, beside the target, under a name the caller can check', { timeout: 120_000 }, t => {
  const wfa = req('write-file-atomic');
  const dir = tempDir(t);
  const opens = [];
  const real = fs.openSync;
  const cjsFs = req('fs');
  const was = cjsFs.openSync;
  cjsFs.openSync = function (p, f, ...rest) {
    opens.push([relative(dir, String(p)).split(sep).join('/'), f]);
    return real.call(this, p, f, ...rest);
  };
  try {
    wfa.sync(join(dir, 'settings.json'), '{}');
  } finally {
    cjsFs.openSync = was;
  }
  const flags = opens.map(([, f]) => f);
  const excl = flags.every(f => f === 'wx' || (typeof f === 'number' && (f & fs.constants.O_EXCL) !== 0));
  fit(t, '13.wfa-temp', excl, `opens ${JSON.stringify(opens)}`);
});

test('row 13: write-file-atomic breaks a hard link', { timeout: 120_000 }, t => {
  const wfa = req('write-file-atomic');
  const dir = tempDir(t);
  fs.writeFileSync(join(dir, 'a'), 'OLD');
  fs.linkSync(join(dir, 'a'), join(dir, 'b'));
  wfa.sync(join(dir, 'a'), 'NEW');
  const b = fs.readFileSync(join(dir, 'b'), 'utf8');
  fit(t, '13.wfa-hardlink', b === 'OLD', `the other name reads ${JSON.stringify(b)}`);
});

test('row 13: write-file-atomic keeps an existing mode', { timeout: 120_000 }, t => {
  if (win) return fit(t, '13.wfa-mode', null, 'no POSIX modes');
  const wfa = req('write-file-atomic');
  const dir = tempDir(t);
  fs.writeFileSync(join(dir, 'a'), 'x', { mode: 0o600 });
  fs.chmodSync(join(dir, 'a'), 0o600);
  wfa.sync(join(dir, 'a'), 'y');
  const mode = (fs.statSync(join(dir, 'a')).mode & 0o777).toString(8);
  fit(t, '13.wfa-mode', mode === '600', `mode after ${mode}`);
});

// ---------------------------------------------------------------- row 15: directory walks

test('row 15: recursive readdirSync does not descend a folder link', { timeout: 120_000 }, t => {
  const dir = tempDir(t);
  fs.mkdirSync(join(dir, 'root', 'a'), { recursive: true });
  fs.mkdirSync(join(dir, 'elsewhere'));
  fs.writeFileSync(join(dir, 'elsewhere', 'secret'), '');
  const made = tryLink(join(dir, 'elsewhere'), join(dir, 'root', 'a', 'link'), win ? 'junction' : 'dir');
  if (made !== true) return fit(t, '15.readdir-link', null, `no link here: ${made}`);
  const list = fs.readdirSync(join(dir, 'root'), { recursive: true }).map(String).map(p => p.split(sep).join('/'));
  const dirents = fs.readdirSync(join(dir, 'root'), { recursive: true, withFileTypes: true }).map(e => `${relative(join(dir, 'root'), join(e.parentPath, e.name)).split(sep).join('/')}:${e.isSymbolicLink() ? 'link' : e.isDirectory() ? 'dir' : 'file'}`);
  const through = list.some(p => p.endsWith('link/secret'));
  fit(t, '15.readdir-link', !through, `node ${process.version}; names ${JSON.stringify(list.sort())}; dirents ${JSON.stringify(dirents.sort())}`);
});

test('row 15: globSync does not descend a folder link', { timeout: 120_000 }, t => {
  const dir = tempDir(t);
  fs.mkdirSync(join(dir, 'root', 'a'), { recursive: true });
  fs.mkdirSync(join(dir, 'elsewhere'));
  fs.writeFileSync(join(dir, 'elsewhere', 'secret'), '');
  const made = tryLink(join(dir, 'elsewhere'), join(dir, 'root', 'a', 'link'), win ? 'junction' : 'dir');
  if (made !== true) return fit(t, '15.glob-link', null, `no link here: ${made}`);
  const list = fs.globSync('**', { cwd: join(dir, 'root') }).map(p => p.split(sep).join('/'));
  fit(t, '15.glob-link', !list.some(p => p.endsWith('link/secret')), `node ${process.version}; ${JSON.stringify(list.sort())}`);
});

test('row 15: recursive readdirSync and globSync refuse an unreadable folder', { timeout: 120_000 }, t => {
  if (win || process.getuid?.() === 0) return fit(t, '15.unreadable', null, win ? 'no POSIX modes' : 'root reads everything');
  const dir = tempDir(t);
  fs.mkdirSync(join(dir, 'root', 'shut'), { recursive: true });
  fs.writeFileSync(join(dir, 'root', 'shut', 'f'), '');
  fs.chmodSync(join(dir, 'root', 'shut'), 0o000);
  let rd;
  try {
    rd = `listed ${JSON.stringify(fs.readdirSync(join(dir, 'root'), { recursive: true }))}`;
  } catch (e) {
    rd = `threw ${e.code}`;
  }
  let gl;
  try {
    gl = `listed ${JSON.stringify(fs.globSync('**', { cwd: join(dir, 'root') }))}`;
  } catch (e) {
    gl = `threw ${e.code}`;
  }
  fs.chmodSync(join(dir, 'root', 'shut'), 0o755);
  fit(t, '15.unreadable', rd.startsWith('threw') && gl.startsWith('threw'), `readdirSync ${rd}; globSync ${gl}`);
});

test('row 15: recursive readdirSync ends on a link back to an ancestor', { timeout: 120_000 }, t => {
  const dir = tempDir(t);
  fs.mkdirSync(join(dir, 'root', 'a'), { recursive: true });
  fs.writeFileSync(join(dir, 'root', 'a', 'f'), '');
  const made = tryLink(join(dir, 'root'), join(dir, 'root', 'a', 'loop'), win ? 'junction' : 'dir');
  if (made !== true) return fit(t, '15.readdir-loop', null, `no link here: ${made}`);
  tryLink(join(dir, 'root'), join(dir, 'root', 'a', 'loop2'), win ? 'junction' : 'dir');
  // In a child, so a loop that never ends is stopped by the spawn's timeout.
  const code = `const fs = require('node:fs'); try { const n = fs.readdirSync(process.argv[1], { recursive: true }).length; console.log('listed ' + n); } catch (e) { console.log('threw ' + e.code); }`;
  const r = spawnSync(process.execPath, ['-e', code, join(dir, 'root')], { encoding: 'utf8', timeout: 60_000 });
  const seen = r.error ? `stopped by the timeout (${r.error.code})` : String(r.stdout).trim() || `exit ${r.status} ${String(r.stderr).split('\n')[0]}`;
  fit(t, '15.readdir-loop', /^listed [0-9]{1,2}$/.test(seen), `node ${process.version}; two links back to the root; ${seen}`);
});

test('row 15: recursive readdirSync can skip .git before descending', { timeout: 120_000 }, t => {
  const dir = tempDir(t);
  fs.mkdirSync(join(dir, 'root', '.git', 'objects', 'aa'), { recursive: true });
  for (let i = 0; i < 50; i++) fs.writeFileSync(join(dir, 'root', '.git', 'objects', 'aa', `o${i}`), '');
  fs.writeFileSync(join(dir, 'root', 'file'), '');
  const list = fs.readdirSync(join(dir, 'root'), { recursive: true }).map(String);
  const inside = list.filter(p => p.split(/[\\/]/).length > 1 && p.split(/[\\/]/)[0] === '.git').length;
  fit(t, '15.readdir-prune', inside === 0, `entries read under .git: ${inside} of ${list.length}`);
});

test('probe sanity: the candidates load from pact/deps', () => {
  for (const n of ['which', 'cross-spawn', 'proper-lockfile', 'write-file-atomic']) assert.ok(req(n));
});
