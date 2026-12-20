// Test helpers for files a test names itself (#151): a temp folder per test,
// a tree written into it, and a file read as text. Nothing here reads the
// repo's payload, and importing this file touches nothing.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * The temp folder by its full long name. A Windows temp folder can carry a
 * short 8.3 name with a ~ (GitHub's runner has one, #351), which the install
 * refuses in a Claude home, so every test home is made under the long name.
 */
export const longTmp = () => realpathSync.native(tmpdir());

export function tempDir(t, prefix = 'pact-test-') {
  const d = mkdtempSync(join(longTmp(), prefix));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

/** Write { 'rel/path': text } under root. */
export function writeTree(root, files) {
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
 * @param {typeof import('node:fs')} fs
 */
export function leaseFs(fs) {
  const counts = { mkdir: 0, eexist: 0 };
  /** @type {Array<{ n: number, done: () => void }>} */
  const waiting = [];
  const later = (/** @type {Function} */ cb, /** @type {() => unknown} */ work) => {
    let err = null;
    let value;
    try {
      value = work();
    } catch (e) {
      err = e;
    }
    process.nextTick(() => cb(err, value));
  };
  const lastCb = (/** @type {unknown[]} */ args) => /** @type {Function} */ (args.pop());
  const wrapped = {
    ...fs,
    mkdir(/** @type {string} */ p, /** @type {unknown[]} */ ...rest) {
      counts.mkdir += 1;
      const cb = lastCb(rest);
      later((/** @type {any} */ err, /** @type {unknown} */ v) => {
        if (err?.code === 'EEXIST') {
          counts.eexist += 1;
          for (const w of waiting.filter(w => w.n <= counts.eexist)) w.done();
        }
        cb(err, v);
      }, () => fs.mkdirSync(p));
    },
    stat: (/** @type {string} */ p, /** @type {unknown[]} */ ...rest) => later(lastCb(rest), () => fs.statSync(p)),
    lstat: (/** @type {string} */ p, /** @type {unknown[]} */ ...rest) => later(lastCb(rest), () => fs.lstatSync(p)),
    utimes: (/** @type {string} */ p, /** @type {any} */ a, /** @type {any} */ m, /** @type {Function} */ cb) => later(cb, () => fs.utimesSync(p, a, m)),
    rmdir: (/** @type {string} */ p, /** @type {unknown[]} */ ...rest) => later(lastCb(rest), () => fs.rmdirSync(p)),
  };
  const refused = (/** @type {number} */ n = 1) => new Promise(done => (counts.eexist >= n ? done(undefined) : waiting.push({ n, done: () => done(undefined) })));
  return { fs: wrapped, counts, refused };
}
