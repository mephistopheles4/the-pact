// program.mts (PACT-293): finding a program on PATH, and running one, for the
// tools that start other programs. The lookup is the `which` package and the
// run is `cross-spawn`; this file keeps the one rule neither package keeps:
// the current folder is searched only when PATH names it by an absolute path. On Windows `which` looks in the
// current folder before PATH, and takes a relative PATH entry as given, so
// only absolute entries go in and only a match inside one of them comes out.
// `cross-spawn` is always handed that absolute path, so it does no lookup of
// its own; on Windows it runs an npm `.cmd` through cmd.exe with its escaping.

import type { ChildProcess, SpawnOptions, SpawnSyncOptions } from 'node:child_process';
import { delimiter as hostDelimiter, dirname, isAbsolute } from 'node:path';
import { depsRequire } from '../deps-load.mjs';

/** An environment, as process.env gives it. */
type Env = Record<string, string | undefined>;

/** The value of PATH in `env`, matched without regard to case, as Windows reads it; '' when unset. */
function pathOf(env: Env): string {
  for (const [k, v] of Object.entries(env ?? {})) if (k.toUpperCase() === 'PATH' && typeof v === 'string') return v;
  return '';
}

/** PATH's absolute entries: quotes off, relative and empty entries out. */
export function absoluteEntries(env: Env, platform: string): string[] {
  const win = platform === 'win32';
  return pathOf(env)
    .split(win ? ';' : ':')
    .map(raw => raw.replace(/^"(.*)"$/, '$1'))
    .filter(dir => (win ? /^[A-Za-z]:[\\/]/.test(dir) : dir.startsWith('/')));
}

/**
 * `name`'s absolute path from PATH's absolute entries, or null.
 * `exts` is the Windows extensions to
 * try, in order (`.EXE` alone unless the caller takes an npm `.cmd` too); an
 * extension earlier in the list wins over an entry earlier in PATH, and one
 * element holding several (`.COM;.EXE`) searches them as the shell does, entry
 * by entry. A match comes back with its extension in lower case, as a
 * program is named on disk.
 */
export function findProgram(name: string, { env, platform = process.platform, exts = ['.EXE'] }: { env: Env; platform?: string; exts?: string[] }): string | null {
  const win = platform === 'win32';
  const dirs = absoluteEntries(env, platform);
  if (dirs.length === 0) return null;
  const fold = (s: string) => (win || platform === 'darwin' ? s.toLowerCase() : s).replace(/[\\/]+$/, '');
  const allowed = new Set(dirs.map(fold));
  const which = depsRequire('which');
  for (const ext of win ? exts : ['']) {
    const all: string[] | null = which.sync(name, { path: dirs.join(win ? ';' : hostDelimiter), pathExt: win ? ext.toLowerCase() : undefined, all: true, nothrow: true });
    const hit = (all ?? []).find(p => isAbsolute(p) && allowed.has(fold(dirname(p))));
    if (hit) return hit;
  }
  return null;
}

/**
 * Runs `file`, an absolute path findProgram gave, as spawnSync does; an npm
 * `.cmd` on Windows runs through cmd.exe, its arguments escaped. A path or argument cmd.exe can't take
 * safely (a line break, or ^ or % in the path) comes back as the result's `error`, as a failed spawn does.
 */
export function runProgram(file: string, args: string[], opts: SpawnSyncOptions) {
  if (!isAbsolute(file)) throw new TypeError('runProgram takes the absolute path findProgram gave');
  try {
    return depsRequire('cross-spawn').spawnSync(file, args, opts);
  } catch (error) {
    if ((error as { code?: string })?.code !== 'ERR_INVALID_ARG_VALUE') throw error;
    return { pid: 0, output: [], stdout: '', stderr: '', status: null, signal: null, error: error as Error };
  }
}

/**
 * Starts `file`, an absolute path findProgram gave, as spawn does; an npm `.cmd` on Windows runs through cmd.exe,
 * its arguments escaped.
 */
export function startProgram(file: string, args: string[], opts: SpawnOptions): ChildProcess {
  if (!isAbsolute(file)) throw new TypeError('startProgram takes the absolute path findProgram gave');
  return depsRequire('cross-spawn').spawn(file, args, opts);
}
