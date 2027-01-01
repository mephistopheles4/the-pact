// Test helpers for files a test names itself (#151): a temp folder per test,
// a tree written into it, and a file read as text. Nothing here reads the
// repo's payload, and importing this file touches nothing.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

/**
 * The temp folder by its full long name. A Windows temp folder can carry a
 * short 8.3 name with a ~ (the default one on GitHub's runner does, #351), which the install
 * refuses in a Claude home, so every test home is made under the long name.
 */
export const longTmp = () => realpathSync.native(tmpdir());

export function tempDir(t, prefix = 'pact-test-') {
  const d = mkdtempSync(join(longTmp(), prefix));
  // Windows can hold a program's file for a moment after the program has ended. One that still runs fails the test.
  t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return d;
}

/** The 8.3 short name Windows gives `p`, or null when it gives none. */
export function shortName(p: string): string | null {
  // Verbatim, so Node does not escape the quotes cmd.exe reads.
  const r = spawnSync('cmd.exe', ['/d', '/s', '/c', `\"for %I in (\"${p}\") do @echo %~sI\"`], { encoding: 'utf8', windowsVerbatimArguments: true });
  const s = r.status === 0 ? r.stdout.trim() : '';
  return s && s.toLowerCase() !== p.toLowerCase() ? s : null;
}

/**
 * A temp folder that Windows gave a short name of its own, or null when no
 * drive here gives one. It tries the temp folder's drive, then the home
 * folder's: CI's temp folder is on a drive that may give none (PACT-462).
 */
export function shortNamedDir(t): string | null {
  for (const root of [longTmp(), realpathSync.native(homedir())]) {
    const d = mkdtempSync(join(root, 'pact-short-names-'));
    t.after(() => rmSync(d, { recursive: true, force: true }));
    // A parent's short name alone doesn't count: a drive can stop giving them.
    const short = shortName(d);
    if (short && basename(short).toLowerCase() !== basename(d).toLowerCase()) return d;
  }
  return null;
}

/** Write { 'rel/path': text or bytes } under root. */
export function writeTree(root, files: Record<string, string | Buffer>) {
  for (const [rel, text] of Object.entries(files)) {
    const p = join(root, ...rel.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
}

export function read(p) {
  return readFileSync(p, 'utf8');
}

/**
 * A node:fs whose callback calls proper-lockfile makes (mkdir, stat, lstat,
 * utimes, rmdir) run at once and answer on the next tick, so a test that
 * mocks setTimeout steps a lease with no real wait (GRIM-527). It counts the
 * lease attempts: `mkdir` for each try, `eexist` for each one refused, and
 * `refused(n)` resolves once the n-th is refused.
 */
export function leaseFs(fs: typeof import('node:fs')) {
  const counts = { mkdir: 0, eexist: 0 };
  const waiting: { n: number, done: () => void }[] = [];
  const later = (cb: Function, work: () => unknown) => {
    let err = null;
    let value;
    try {
      value = work();
    } catch (e) {
      err = e;
    }
    process.nextTick(() => cb(err, value));
  };
  const lastCb = (args: unknown[]) => args.pop() as Function;
  const wrapped = {
    ...fs,
    mkdir(p: string, ...rest: unknown[]) {
      counts.mkdir += 1;
      const cb = lastCb(rest);
      later((err: any, v: unknown) => {
        if (err?.code === 'EEXIST') {
          counts.eexist += 1;
          for (const w of waiting.filter(w => w.n <= counts.eexist)) w.done();
        }
        cb(err, v);
      }, () => fs.mkdirSync(p));
    },
    stat: (p: string, ...rest: unknown[]) => later(lastCb(rest), () => fs.statSync(p)),
    lstat: (p: string, ...rest: unknown[]) => later(lastCb(rest), () => fs.lstatSync(p)),
    utimes: (p: string, a: any, m: any, cb: Function) => later(cb, () => fs.utimesSync(p, a, m)),
    rmdir: (p: string, ...rest: unknown[]) => later(lastCb(rest), () => fs.rmdirSync(p)),
  };
  const refused = (n = 1) => new Promise(done => (counts.eexist >= n ? done(undefined) : waiting.push({ n, done: () => done(undefined) })));
  return { fs: wrapped, counts, refused };
}
