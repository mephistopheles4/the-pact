// program.mjs (PACT-293): finding a program on PATH, and running one, for the
// tools that start other programs. The lookup is the `which` package and the
// run is `cross-spawn`; this file keeps the one rule neither package keeps:
// the current folder is never searched. On Windows `which` looks in the
// current folder before PATH, and takes a relative PATH entry as given, so
// only absolute entries go in and only a match inside one of them comes out.
// `cross-spawn` is always handed that absolute path, so it does no lookup of
// its own; on Windows it runs an npm `.cmd` through cmd.exe with its escaping.

import { delimiter as hostDelimiter, dirname, isAbsolute } from 'node:path';
import { depsRequire } from '../deps-load.mjs';

/** The value of PATH in `env`, matched without regard to case, as Windows reads it; '' when unset. */
function pathOf(/** @type {Record<string, string | undefined>} */ env) {
  for (const [k, v] of Object.entries(env ?? {})) if (k.toUpperCase() === 'PATH' && typeof v === 'string') return v;
  return '';
}

/**
 * PATH's absolute entries: quotes off, relative and empty entries out.
 * @param {Record<string, string | undefined>} env
 * @param {string} platform
 */
export function absoluteEntries(env, platform) {
  const win = platform === 'win32';
  return pathOf(env)
    .split(win ? ';' : ':')
    .map(raw => raw.replace(/^"(.*)"$/, '$1'))
    .filter(dir => (win ? /^[A-Za-z]:[\\/]/.test(dir) : dir.startsWith('/')));
}

/**
 * `name`'s absolute path from PATH's absolute entries, or null: never the
 * current folder, never a relative entry. `exts` is the Windows extensions to
 * try, in order (`.EXE` alone unless the caller takes an npm `.cmd` too); an
 * extension earlier in the list wins over an entry earlier in PATH, and one
 * element holding several (`.COM;.EXE`) searches them as the shell does, entry
 * by entry. A match comes back with its extension in lower case, as a
 * program is named on disk.
 * @param {string} name
 * @param {{ env: Record<string, string | undefined>, platform?: string, exts?: string[] }} opts
 * @returns {string | null}
 */
export function findProgram(name, { env, platform = process.platform, exts = ['.EXE'] }) {
  const win = platform === 'win32';
  const dirs = absoluteEntries(env, platform);
  if (dirs.length === 0) return null;
  const fold = (/** @type {string} */ s) => (win || platform === 'darwin' ? s.toLowerCase() : s).replace(/[\\/]+$/, '');
  const allowed = new Set(dirs.map(fold));
  const which = depsRequire('which');
  for (const ext of win ? exts : ['']) {
    /** @type {string[] | null} */
    const all = which.sync(name, { path: dirs.join(win ? ';' : hostDelimiter), pathExt: win ? ext.toLowerCase() : undefined, all: true, nothrow: true });
    const hit = (all ?? []).find(p => isAbsolute(p) && allowed.has(fold(dirname(p))));
    if (hit) return hit;
  }
  return null;
}

/**
 * Runs `file`, an absolute path findProgram gave, as spawnSync does; an npm
 * `.cmd` on Windows runs through cmd.exe, its arguments escaped. A path or argument cmd.exe can't take
 * safely (a line break, or ^ or % in the path) comes back as the result's `error`, as a failed spawn does.
 * @param {string} file
 * @param {string[]} args
 * @param {import('node:child_process').SpawnSyncOptions} opts
 */
export function runProgram(file, args, opts) {
  if (!isAbsolute(file)) throw new TypeError('runProgram takes the absolute path findProgram gave');
  try {
    return depsRequire('cross-spawn').spawnSync(file, args, opts);
  } catch (error) {
    if (/** @type {{ code?: string }} */ (error)?.code !== 'ERR_INVALID_ARG_VALUE') throw error;
    return { pid: 0, output: [], stdout: '', stderr: '', status: null, signal: null, error: /** @type {Error} */ (error) };
  }
}

/**
 * Starts `file`, an absolute path findProgram gave, as spawn does; an npm `.cmd` on Windows runs through cmd.exe,
 * its arguments escaped.
 * @param {string} file
 * @param {string[]} args
 * @param {import('node:child_process').SpawnOptions} opts
 * @returns {import('node:child_process').ChildProcess}
 */
export function startProgram(file, args, opts) {
  if (!isAbsolute(file)) throw new TypeError('startProgram takes the absolute path findProgram gave');
  return depsRequire('cross-spawn').spawn(file, args, opts);
}
