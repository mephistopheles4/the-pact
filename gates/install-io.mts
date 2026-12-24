// The install's file system reads and writes (#153, S3), used by the runner
// (gates/install-run.mts) only: hashing, the stage's tree state, the link test
// that replaces the reparse-attribute test (S7), live file states and the
// writes. It makes no decision; gates/install-core.mts and the modules beside it do. Nothing here runs
// on import, and no error's text leaves here unhandled by the runner.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { depsRequire } from '../pact/deps-load.mts';
import * as deps from './deps.mts';
import * as core from './install-core.mts';
import * as antigravityPart from './install-antigravity.mts';
import * as backupPart from './install-backup.mts';
import { FOLD_CASE, realOrResolved } from './paths.mts';
import { lineFeeds } from './shared.mts';

export const sha256 = b => createHash('sha256').update(b).digest('hex');
export const blobId = b => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
export const fileSha256 = p => sha256(readFileSync(p));
const fold = s => (FOLD_CASE ? s.toLowerCase() : s);

/** A file's bytes, or null when it does not exist. Any other error throws. */
export function readOptional(p) {
  try {
    return readFileSync(p);
  } catch (e) {
    if (e && e.code === 'ENOENT') return null;
    throw e;
  }
}

/**
 * Everything under `root` as one text: each entry's relative path and kind,
 * and each file's hash, sorted. Hidden entries are included. A link is
 * recorded as one and never followed.
 */
export function treeState(root) {
  const entries = [];
  const dirs = [''];
  while (dirs.length) {
    const rel = dirs.pop();
    for (const d of readdirSync(join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${d.name}` : d.name;
      const st = lstatSync(join(root, r));
      if (st.isSymbolicLink()) entries.push(`link ${r}`);
      else if (st.isDirectory()) {
        entries.push(`dir ${r}`);
        dirs.push(r);
      } else entries.push(`file ${r} ${fileSha256(join(root, r))}`);
    }
  }
  return entries.sort().join('\n');
}

/**
 * The link test (S7, replacing the reparse-attribute test): true when any
 * segment of `rel` below `root` is a link, or resolves anywhere but its own
 * path, or can't be read. `root` itself is taken at its real path, so its own
 * ancestors (a moved home folder, a short name) are never judged. A segment
 * that does not exist ends the walk.
 */
export const throughLink = (root, rel) => throughLinkWith(FS_OPS, root, rel);

/** The link test on a given set of file operations, so a test can make lstat and realpath disagree (#272, S7). */
function throughLinkWith(ops, root, rel) {
  let real;
  try {
    real = ops.realpath(root);
  } catch (e) {
    return !(e && e.code === 'ENOENT');
  }
  let p = real;
  for (const seg of rel.split('/')) {
    p = join(p, seg);
    let st;
    try {
      st = ops.lstat(p);
    } catch (e) {
      if (e && e.code === 'ENOENT') return false;
      return true;
    }
    if (st.isSymbolicLink()) return true;
    try {
      if (fold(ops.realpath(p)) !== fold(p)) return true;
    } catch {
      return true;
    }
  }
  return false;
}

/**
 * The link test for a path under the home folder: a
 * harness's top folder may itself be a link, as a person's ~/.claude may be,
 * and is taken at its real path; the neutral home may not be one.
 */
export const throughHomeLink = (home, rel, ops = FS_OPS) => {
  const [top, ...rest] = rel.split('/');
  if (!rest.length || top.toLowerCase() === core.NEUTRAL_REL) return throughLinkWith(ops, home, rel);
  return throughLinkWith(ops, join(home, top), rest.join('/'));
};

/**
 * Whether `p`, or a folder that holds it, holds a .git entry: it is inside a
 * git work tree. `p` may be a file, and a file holds nothing: Unix says so
 * with ENOTDIR. Any other error counts as an entry, so the check fails closed.
 */
export function insideWorkTree(p) {
  // Start at the nearest part that exists, at its real path, so a linked folder above a file not yet made is followed.
  let there = resolve(p);
  while (!existsSync(there) && dirname(there) !== there) there = dirname(there);
  let dir = realOrResolved(there);
  for (;;) {
    if (holdsGit(dir)) return true;
    const up = dirname(dir);
    if (up === dir) return false;
    dir = up;
  }
}

const holdsGit = dir => {
  try {
    lstatSync(join(dir, '.git'));
    return true;
  } catch (e) {
    return !(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR'));
  }
};

/** Whether `p` is a folder, or a link to one. */
export function isFolder(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Whether `p` is a file, or a link to one. */
export function isFile(p: string) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/** A live path's state, as the plan reads it: whether anything is there, whether it is a file, its hash, and the hashes of the same text with LF and with CRLF line endings. */
export function liveState(p) {
  let st;
  try {
    st = statSync(p);
  } catch {
    return { exists: false, file: false, sha256: null, textSha256: [] };
  }
  if (!st.isFile()) return { exists: true, file: false, sha256: null, textSha256: [] };
  const bytes = readFileSync(p);
  const lf = lineFeeds(bytes);
  // The pact's Windows launchers are recorded with CRLF, every other file with LF.
  const crlf = Buffer.from(lf.toString('latin1').replaceAll('\n', '\r\n'), 'latin1');
  return { exists: true, file: true, sha256: sha256(bytes), textSha256: [sha256(lf), sha256(crlf)] };
}

/**
 * Whether anything is at `p`, a file, a folder or a link, read without
 * following a link (#203, the skill-clash check). An error other than "does
 * not exist" counts as present, so a path it can't read is never passed over.
 */
export function present(p) {
  try {
    lstatSync(p);
    return true;
  } catch (e) {
    return !(e && e.code === 'ENOENT');
  }
}

/** A folder's entries as the output checks read them: name, plain file or not, link or not, size. */
export function folderEntries(dir) {
  return readdirSync(dir).map(name => {
    const st = lstatSync(join(dir, name));
    return { name, file: st.isFile(), link: st.isSymbolicLink(), size: st.size };
  });
}

/**
 * Whether `dir` is a real folder, not a link, and every file and link under it is one of `files`, full paths. An empty
 * folder in it, which taking `files` out would leave behind, is false, and so is one that can't be read.
 */
export function holdsOnly(dir: string, files: string[]) {
  const known = new Set(files.map(f => fold(resolve(f))));
  try {
    if (!lstatSync(dir).isDirectory()) return false;
    const entries = readdirSync(dir, { withFileTypes: true });
    return entries.length > 0 && entries.every(e => {
      const p = join(dir, e.name);
      return e.isDirectory() ? holdsOnly(p, files) : known.has(fold(resolve(p)));
    });
  } catch {
    return false;
  }
}

/**
 * Writes `bytes` over `dest` atomically (write-file-atomic, PACT-293): a temp
 * file beside it, then a rename. The file keeps `dest`'s current mode, when
 * there is one and no `mode` is given; a hard link at `dest` loses only its own name, and a symlink
 * at `dest` is written through, so a dotfiles link stays a link. Then any
 * copy an earlier write left when it was killed goes (strayCopies).
 */
export function writeReplacing(dest: string, bytes: string | Uint8Array, mode?: number) {
  mkdirSync(dirname(dest), { recursive: true });
  depsRequire('write-file-atomic').sync(dest, bytes, mode === undefined ? {} : { mode });
  for (const p of strayCopies(dest)) {
    try {
      rmSync(p);
    } catch {
      // a copy that can't be removed now is tried again on the next write
    }
  }
}

/**
 * The temp files write-file-atomic leaves beside `dest`'s real path when a
 * write is killed: `<name>.<n>`, `n` a 32-bit unsigned number in
 * decimal, cut from a hash. Plain files only; any other name, a link or a
 * folder is never matched (decision 417).
 */
export function strayCopies(dest: string): string[] {
  let real;
  try {
    real = realpathSync(dest);
  } catch {
    return [];
  }
  const dir = dirname(real);
  const name = basename(real);
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter(n => n.startsWith(`${name}.`) && /^(?:0|[1-9]\d{0,9})$/.test(n.slice(name.length + 1)) && Number(n.slice(name.length + 1)) <= 0xffffffff)
    .map(n => join(dir, n))
    .filter(p => {
      try {
        return lstatSync(p).isFile();
      } catch {
        return false;
      }
    });
}

/** A link's target as a path to compare: no `\\?\` prefix and no closing separator, which Windows may add to a junction's. */
const linkText = p => fold(resolve(p.replace(/^\\\\\?\\/, '')));

/** What is at a skill folder's path, read without following it: 'absent', 'ours' (a link to `target`) or 'other'. */
export function linkState(p, target) {
  try {
    if (!lstatSync(p).isSymbolicLink()) return 'other';
    return linkText(resolve(dirname(p), readlinkSync(p))) === linkText(target) ? 'ours' : 'other';
  } catch (e) {
    return e && e.code === 'ENOENT' ? 'absent' : 'other';
  }
}

/** A link at `path` to the folder `target`: a symlink, or on Windows a directory junction, which needs no extra rights. It never replaces anything. */
export function makeLink(target, path) {
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir');
}

/** Removes a link and nothing it points at. */
export function removeLink(p) {
  try {
    unlinkSync(p);
  } catch {
    rmdirSync(p); // a Windows junction that will not unlink
  }
}

/** Whether a link can be made at all, tried inside the install's own work folder. */
export function canLink(work) {
  const probe = join(work, 'link-probe');
  try {
    makeLink(join(work, 'stage'), probe);
    removeLink(probe);
    return true;
  } catch {
    return false;
  }
}

/** Removes a folder only when it is empty. False when it could not tell or remove it: Windows keeps one a program runs in. @param {string} p */
export function removeIfEmpty(p) {
  try {
    rmdirSync(p);
  } catch (e) {
    return ['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(e?.code);
  }
  return true;
}

export const removeFile = p => unlinkSync(p);
export const exists = p => existsSync(p);

/** Other pact-install-* folders in the temp folder: what a hard stop left behind (S3, step 6). */
export function leftoverWorkFolders(tmp, own) {
  try {
    return readdirSync(tmp).filter(n => n.startsWith('pact-install-') && n !== own).length;
  } catch {
    return 0;
  }
}

// ------------------------------------------------------------ the backup (#272, S7)

/** The file operations the backup and prune steps use; a test passes a set with one that fails. */
export const FS_OPS = Object.freeze({
  mkdir: p => mkdirSync(p),
  open: (p, flags) => openSync(p, flags),
  write: (fd, bytes) => writeFileSync(fd, bytes),
  fsync: fd => fsyncSync(fd),
  close: fd => closeSync(fd),
  read: p => readFileSync(p),
  readdir: p => readdirSync(p),
  rename: (from, to) => renameSync(from, to),
  lstat: p => lstatSync(p),
  realpath: p => realpathSync.native(p),
  unlink: p => unlinkSync(p),
  rmdir: p => rmdirSync(p),
});

const presentWith = (ops, p) => {
  try {
    ops.lstat(p);
    return true;
  } catch (e) {
    return !(e && e.code === 'ENOENT');
  }
};

/** A folder's entry names, or none when the folder does not exist. */
function namesIn(ops, dir) {
  try {
    return ops.readdir(dir);
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    throw e;
  }
}

/** A new file, made exclusively, written and fsynced; its handle is closed whatever happens. */
function writeNew(ops, p, bytes) {
  const fd = ops.open(p, 'wx');
  try {
    ops.write(fd, bytes);
    ops.fsync(fd);
  } finally {
    ops.close(fd);
  }
}

/**
 * Removes `rel` under `home` by walking it (#272, S7): each entry read with
 * lstat, a link or reparse point removed without descending into it, a folder
 * whose real path is not its own refused before its entries are read, and
 * never a recursive remove. `last` names an
 * entry of the top folder removed after the others.
 */
function removeTree(ops, home, rel, last?) {
  const p = join(home, ...rel.split('/'));
  const st = ops.lstat(p);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    try {
      ops.unlink(p);
    } catch (e) {
      if (!st.isSymbolicLink()) throw e;
      ops.rmdir(p); // a Windows junction or folder link: removes the link only
    }
    return;
  }
  if (throughLinkWith(ops, home, rel)) throw new Error('a folder to remove resolves elsewhere');
  for (const n of ops.readdir(p).sort((a, b) => Number(a === last) - Number(b === last))) {
    removeTree(ops, home, `${rel}/${n}`);
  }
  ops.rmdir(p);
}

/**
 * Takes the backup (S7): after every check and before CHECKS DONE, a copy of
 * each `was: 'file'` entry and the manifest, built in a staging folder and
 * renamed into place, with the default modes. `entries` come from
 * backupPart.backupEntries; `now` gives the time; `started` runs once the checks
 * that create nothing have passed. On any failure it removes only what it
 * made and refuses with "Nothing was changed.", or, when that removal fails,
 * with a line naming the staging folder. Returns the backup's name and how
 * many files it copied.
 */
export function takeBackup(ops, { home, commit, entries, now, started }) {
  const at = rel => join(home, ...rel.split('/'));
  const link = rel => throughHomeLink(home, rel, ops);
  const B = backupPart.BACKUPS_REL;
  if (notPlainFolder(ops, home)) backupPart.backupStops.link(B);
  const left = namesIn(ops, at(B)).filter(n => n.startsWith('.staging-'));
  if (left.length) backupPart.backupStops.stagingLeft(left.length);
  for (const e of entries) if (e.was === 'file' && link(e.path)) backupPart.backupStops.link(e.path);
  const date = now();
  const base = backupPart.backupName(date, commit);
  const free = n => !presentWith(ops, join(at(B), n)) && !presentWith(ops, join(at(B), `.staging-${n}`));
  const name = [base, ...Array.from({ length: 98 }, (_, i) => `${base}-${String(i + 2).padStart(2, '0')}`)].find(free);
  if (!name) backupPart.backupStops.nameTaken();
  started();
  const stagingRel = `${B}/.staging-${name}`;
  const staging = at(stagingRel);
  const made = []; // the home folder, .pact and .pact/backups, each only when this run made it
  let stagingMade = false;
  try {
    for (const p of [home, at(core.NEUTRAL_REL), at(B)]) {
      if (presentWith(ops, p)) continue;
      ops.mkdir(p);
      made.push(p);
    }
    ops.mkdir(staging);
    stagingMade = true;
    const listed = [];
    for (const e of [...entries].sort((a, b) => (a.path < b.path ? -1 : 1))) {
      if (e.was !== 'file') {
        listed.push({ path: e.path, harness: e.harness, was: e.was, ...(e.was === 'link' ? { target: e.target } : {}) });
        continue;
      }
      const bytes = ops.read(at(e.path));
      const segs = e.path.split('/');
      for (let i = 1; i < segs.length; i++) {
        const d = join(staging, ...segs.slice(0, i));
        if (presentWith(ops, d)) continue;
        ops.mkdir(d);
      }
      const dest = join(staging, ...segs);
      writeNew(ops, dest, bytes);
      listed.push({ path: e.path, harness: e.harness, was: 'file', sha256: e.sha256, bytes: bytes.length });
    }
    const manifest = join(staging, 'manifest.json');
    writeNew(ops, manifest, Buffer.from(backupPart.manifestText({ commit, created: date.toISOString(), entries: listed })));
    ops.rename(staging, join(at(B), name));
    return { name, files: listed.filter(e => e.was === 'file').length };
  } catch (e) {
    try {
      if (stagingMade) removeTree(ops, home, stagingRel);
      for (const p of made.reverse()) if (!namesIn(ops, p).length) ops.rmdir(p);
    } catch {
      backupPart.backupStops.cleanup(stagingRel);
    }
    if (e instanceof core.Refusal) throw e;
    return backupPart.backupStops.failed();
  }
}

/**
 * Whether .pact/backups is anything but a plain folder or absent: a link, a
 * reparse point, a file (#272, S7). The backup refuses then, and the dry run
 * and the prune leave it alone.
 */
function notPlainFolder(ops, home) {
  if (throughLinkWith(ops, home, backupPart.BACKUPS_REL)) return true;
  try {
    return !ops.lstat(join(home, ...backupPart.BACKUPS_REL.split('/'))).isDirectory();
  } catch (e) {
    return !(e && e.code === 'ENOENT');
  }
}

/** A candidate for the prune (S8): a plain folder with a backup's name, holding a plain manifest of at most 1 MiB in this format; otherwise null. */
function candidateIn(ops, home, name) {
  if (!backupPart.BACKUP_NAME_RE.test(name)) return null;
  const rel = `${backupPart.BACKUPS_REL}/${name}`;
  try {
    const st = ops.lstat(join(home, ...rel.split('/')));
    if (st.isSymbolicLink() || !st.isDirectory() || throughLinkWith(ops, home, rel)) return null;
    const manifest = join(home, ...rel.split('/'), 'manifest.json');
    const ms = ops.lstat(manifest);
    if (!ms.isFile() || ms.size > backupPart.MANIFEST_CAP) return null;
    return backupPart.readManifest(name, ops.read(manifest).toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * What .pact/backups holds (S8, S9): `link`, true for anything but a plain folder or nothing (a file included), the staging folders
 * an earlier apply left, the candidates the prune may act on, and how many
 * other entries it leaves alone.
 */
export function scanBackups(home, ops = FS_OPS) {
  if (notPlainFolder(ops, home)) return { link: true, staging: [], candidates: [], others: 0 };
  const names = namesIn(ops, join(home, ...backupPart.BACKUPS_REL.split('/'))).sort();
  const staging = names.filter(n => n.startsWith('.staging-'));
  const candidates = [];
  let others = 0;
  for (const n of names.filter(x => !x.startsWith('.staging-'))) {
    const c = candidateIn(ops, home, n);
    if (c) candidates.push(c);
    else others++;
  }
  return { link: false, staging, candidates, others };
}

/**
 * Prunes old backups after a verified apply (S8): keeps the ten newest, this
 * run's (`own`) included, every one named after this run's, and every one
 * taken with no record, and removes the
 * rest by the same walk as the clean-up, each manifest last, so a backup left
 * half-removed stays a candidate. Never throws: an error stops the prune and
 * sets `failed`.
 */
export function pruneBackups(ops, { home, own }) {
  const out = { pruned: [], later: 0, others: 0, failed: false };
  try {
    const scan = scanBackups(home, ops);
    if (scan.link) return { ...out, failed: true };
    out.others = scan.others;
    const { remove, later } = backupPart.pruneSelect(scan.candidates, own);
    out.later = later;
    for (const name of remove) {
      removeTree(ops, home, `${backupPart.BACKUPS_REL}/${name}`, 'manifest.json');
      out.pruned.push(name);
    }
  } catch {
    out.failed = true;
  }
  return out;
}

// ------------------------------------------------------------ the pact's packages (PACT-290)

/** A folder's state for the packages' swap: 'none', 'folder', or 'link' for a link, a junction or anything not a plain folder. */
export function depsFolderState(p) {
  let st;
  try {
    st = lstatSync(p);
  } catch (e) {
    if (e && e.code === 'ENOENT') return 'none';
    throw e;
  }
  return st.isDirectory() && !st.isSymbolicLink() ? 'folder' : 'link';
}

/**
 * npm ci in `dir`, by Node's own npm, from the cache only or fetching what it
 * lacks. The result is a refusal's rule and words, or null when the tree is in
 * place. npm's output is read for its error code alone.
 */
export function npmCi({ dir, mode, env, cli }: { dir: string, mode: 'offline' | 'fetch', env: Record<string, string | undefined>, cli: string }) {
  const r = deps.runNpm(cli, deps.npmArgs('ci', mode), dir, env);
  if (r.status === 0) return null;
  const code = deps.npmErrorCode(r.out);
  if (code === 'ENOTCACHED') return { rule: 'deps-not-cached', why: "npm's cache lacks a package pact/deps/package-lock.json pins, and the install ran npm offline." };
  return { rule: 'deps-npm-failed', why: `npm ci for the pact's packages failed: exit ${r.status === null ? 'none (stopped)' : r.status}, npm code ${code}.` };
}

/**
 * The pact's packages, checked and installed in `dir`, a copy of pact/deps, by
 * Node's own npm: the install's stage, or the launcher's clone for its builder
 * (gates/launch-builder.mjs). From npm's cache only, or with `fetch` what it lacks
 * too; `say` gets the line that names the registry before any fetch. The
 * result is a refusal's rule and words, or the npm it ran and what it made.
 */
export function installPackages({ dir, env, fetch, execPath, say }: { dir: string, env: Record<string, string | undefined>, fetch: boolean, execPath: string, say: (line: string) => void }): { rule: string, why: string } | { cli: string, env: Record<string, string | undefined>, tree: string, lock: string } {
  // npm would read an npm-shrinkwrap.json over the lockfile, and an .npmrc as its config.
  const extra = deps.extraDepsFiles(readdirSync(dir));
  if (extra.length) return { rule: 'deps-lock', why: `pact/deps holds ${core.formatPlain(extra[0])}, which npm would read; it holds only ${deps.DEPS_FILES.join(', ')}.` };
  const lockBytes = readFileSync(join(dir, 'package-lock.json'));
  let lock;
  try {
    lock = JSON.parse(lockBytes.toString('utf8'));
  } catch {
    return { rule: 'deps-lock', why: 'pact/deps/package-lock.json is not JSON.' };
  }
  const lockFaults = deps.lockProblems(lock);
  if (lockFaults.length) return { rule: 'deps-lock', why: `pact/deps/package-lock.json takes ${lockFaults.length} package(s) the install does not, the first ${core.formatPlain(lockFaults[0])}.` };
  const npm = deps.findNpm(execPath);
  if (npm.cli === null) return { rule: 'deps-npm-missing', why: `this Node has no npm beside it; the install looked at ${npm.tried.map(core.formatPlain).join(' and ')}.` };
  const forNpm = deps.npmEnv(env);
  const major = deps.npmMajor(deps.runNpm(npm.cli, ['--version', ...deps.LOCAL], dir, forNpm).out);
  if (major === null || major < 10) return { rule: 'deps-npm-old', why: `the npm beside this Node is ${major === null ? 'of a version the install could not read' : `npm ${major}`}; the install needs npm 10 or later.` };
  const registry = deps.shownRegistry(deps.runNpm(npm.cli, ['config', 'get', 'registry', ...deps.LOCAL], dir, forNpm).out.split('\n')[0]);
  say(`Packages: npm ${major} beside this Node, registry ${core.formatPlain(registry)}, ${fetch ? 'fetching what the cache lacks (--fetch)' : 'from the cache only'}`);
  const failed = npmCi({ dir, mode: fetch ? 'fetch' : 'offline', env: forNpm, cli: npm.cli });
  if (failed) return failed;
  const native = deps.nativeFile(join(dir, 'node_modules'));
  if (native) return { rule: 'deps-native', why: `pact/deps installs a native binary, node_modules/${core.formatPlain(native)}; the pact takes pure JavaScript and WebAssembly, and native binaries only from the @napi-rs/keyring platform packages on its list.` };
  const tree = deps.treeHash(join(dir, 'node_modules')).hash;
  if (tree === null) return { rule: 'deps-tree', why: 'npm left a link, or no tree, in the stage.' };
  return { cli: npm.cli, env: forNpm, tree, lock: sha256(lockBytes) };
}

const DEPS_LEFT_RE = /^\.deps-(?:next|old)(?:-\d+)?$/;

/**
 * Deletes what swaps leave in ~/.pact/deps, and returns the names it could not: Windows keeps a file a program has
 * loaded, such as a native module (PACT-453). Never throws, and leaves a link or a file alone.
 * @param {string} depsHome
 * @returns {string[]}
 */
export function sweepDeps(depsHome) {
  const left = [];
  try {
    if (depsFolderState(depsHome) !== 'folder') return left;
    for (const d of readdirSync(depsHome, { withFileTypes: true })) {
      if (!DEPS_LEFT_RE.test(d.name) || !d.isDirectory()) continue;
      try {
        rmSync(join(depsHome, d.name), { recursive: true, force: true });
      } catch {
        left.push(d.name);
      }
    }
  } catch {
    // ~/.pact/deps can't be read: the check that follows the writes reads it too, and reports that.
  }
  return left.sort();
}

/** The first of `name`, `name-2`, `name-3` that nothing in `dir` has. @param {string} dir @param {string} name */
function freeName(dir, name) {
  const taken = new Set(readdirSync(dir));
  let free = name;
  for (let n = 2; taken.has(free); n++) free = `${name}-${n}`;
  return join(dir, free);
}

/**
 * The swap (S9 of the spec): npm ci into ~/.pact/deps/.deps-next, then
 * node_modules to .deps-old and .deps-next/node_modules to node_modules. An
 * older leftover that can't be deleted keeps its name, and this swap takes the
 * next free one; the caller runs sweepDeps after it. A link anywhere refuses
 * before any write. When the first rename fails (a file held open on Windows), nothing changed; when the second fails,
 * the first is undone. When no packages are left in place, the words say so. Returns a refusal's rule and words, or null.
 */
export function swapDeps({ depsHome, stageDeps, want, env, cli }: { depsHome: string, stageDeps: string, want: string, env: Record<string, string | undefined>, cli: string }) {
  const nm = join(depsHome, 'node_modules');
  for (const [p, name] of [[depsHome, '~/.pact/deps'], [nm, '~/.pact/deps/node_modules'], [join(depsHome, '.deps-next'), '~/.pact/deps/.deps-next'], [join(depsHome, '.deps-old'), '~/.pact/deps/.deps-old']]) {
    if (depsFolderState(p) === 'link') return { rule: 'deps-link', why: `${name} is a link, a junction or a file, not a plain folder.` };
  }
  mkdirSync(depsHome, { recursive: true });
  sweepDeps(depsHome);
  const next = freeName(depsHome, '.deps-next');
  const old = freeName(depsHome, '.deps-old');
  mkdirSync(next);
  for (const f of ['package.json', 'package-lock.json']) copyFileSync(join(stageDeps, f), join(next, f));
  const failed = npmCi({ dir: next, mode: 'offline', env, cli });
  if (failed) return failed;
  const made = deps.treeHash(join(next, 'node_modules'));
  if (made.hash !== want) return { rule: 'deps-tree', why: "the packages npm installed in ~/.pact/deps differ from the ones the checks ran on; it was left as it was." };
  const had = depsFolderState(nm) === 'folder';
  if (had) {
    try {
      renameSync(nm, old);
    } catch {
      return { rule: 'deps-busy', why: '~/.pact/deps/node_modules could not be moved aside: a program may be using it. It was left as it was.' };
    }
  }
  try {
    renameSync(join(next, 'node_modules'), nm);
  } catch {
    const missing = (olds: string) => ({ rule: 'deps-busy', why: `the new packages could not be moved into place: a program may be using ~/.pact/deps. ~/.pact/deps/node_modules is missing now, and ${olds}.` });
    if (!had) return missing('there were no old packages to put back');
    try {
      renameSync(old, nm);
    } catch {
      return missing(`the old packages are in ~/.pact/deps/${basename(old)}`);
    }
    return { rule: 'deps-busy', why: 'the new packages could not be moved into ~/.pact/deps/node_modules; the old ones were put back.' };
  }
  return null;
}

// ------------------------------------------------------------ Windows AppContainer ACLs (PACT-351 S2)

/** Path to icacls.exe under SystemRoot (never resolved from PATH). */
export const icaclsExePath = (env: NodeJS.ProcessEnv) => join(env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');

/** Reads `target`'s ACL via `%SystemRoot%\System32\icacls.exe` without a shell. */
export function readWindowsAcl(target: string, env: NodeJS.ProcessEnv): { ok: boolean, stdout: string, status: number | null } {
  const r = spawnSync(icaclsExePath(env), [target], { encoding: 'utf8', shell: false, windowsHide: true, timeout: 15000 });
  return { ok: !r.error && r.status === 0, stdout: r.stdout ?? '', status: r.status };
}

// PACT-444: a grant is written to every file under the folder. On CI's Windows runners the Node folder, 1,995 files,
// took under 0.8 s, idle or with the suite running, yet one grant there was cut off, most likely by the 15 s
// limit it had. This one leaves room for a stall like that, and for a Node folder that holds many global packages.
const GRANT_LIMIT_MS = 60000;

/** Grants `*S-1-15-2-1:<grant>` (RX or X only) on `target` via `%SystemRoot%\System32\icacls.exe` without a shell. */
export function grantWindowsAcl(target: string, grant: string, env: NodeJS.ProcessEnv, limit = GRANT_LIMIT_MS): { ok: boolean, status: number | null, timedOut: boolean } {
  const r = spawnSync(icaclsExePath(env), [target, '/grant', `${antigravityPart.APP_CONTAINER_SID}:${grant}`], { encoding: 'utf8', shell: false, windowsHide: true, timeout: limit });
  return { ok: !r.error && r.status === 0, status: r.status, timedOut: (r.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT' };
}
