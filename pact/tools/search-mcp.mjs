// search-mcp.mjs (PACT-368): a read-only search server for the pact's agents on
// Antigravity, whose command line gives a subagent no way to list or search
// files. Each read-only agent's file starts it over standard input and output
// as the MCP server `pact-search`, with two tools, `grep` and `glob`.
//
// git does the searching and the listing: `git grep` and `git ls-files`, and
// `git grep --no-index` in a folder with no repository. .gitignore holds in both.
// It writes no file, and starts git with those two subcommands alone, after
// one `git --exec-path` on Windows.
//
// It searches the folders Antigravity has open, asked for at each call, since
// the answer right after a start can be empty. It never searches the home
// folder, a folder above it or a drive's root. A path is checked by its text
// before it is read, and no link below the open folder is followed: a result
// reached through one is dropped, since git follows a Windows junction.
//
// Standard output holds MCP messages only. A refusal goes back as the tool's
// error, or to standard error when the server can't start; each ends in a NEXT:
// line. Nothing here runs on import.

import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEPS_NEXT, DepsMissing, depsRequire } from '../deps-load.mjs';
import { findProgram } from './program.mjs';

export const LIMITS = Object.freeze({ results: 200, bytes: 64 * 1024, ms: 10_000, excerpt: 500 });
// What one line of git's output may take in memory: a path, a line number and an excerpt fit well inside it.
const LINE_BYTES = 16 * 1024;
const WIN = process.platform === 'win32';
const FOLD_CASE = WIN || process.platform === 'darwin';
const fold = (/** @type {string} */ p) => (FOLD_CASE ? p.toLowerCase() : p);

export const NEXT_FOR = Object.freeze({
  'search/usage': 'NEXT: start it with no arguments; the pact\'s install writes the line that does into each agent file.',
  'search/deps': DEPS_NEXT,
  'search/no-root': 'NEXT: open the project\'s own folder in Antigravity, then search again; the home folder, a folder above it and a drive\'s root are never searched.',
  'search/arguments': 'NEXT: call the tool again with the arguments its description lists; pattern is always needed.',
  'search/path': 'NEXT: give the path of a file or folder inside the open folder (for glob, a folder), outside .git and with no link on the way to it, or leave path out to search all of it.',
  'search/pattern': 'NEXT: give a glob relative to the folder searched, with no .. in it and no leading slash, such as **/*.mjs.',
  'search/no-git': 'NEXT: install git and put its folder on PATH, then start Antigravity again.',
  'search/git-failed': 'NEXT: correct the pattern if git\'s message names it (fixed_strings: true takes it as plain text); otherwise run git status in that folder to see what stops git.',
  'search/failed': 'NEXT: search again with a shorter pattern or a narrower path; if that fails too, report this line to whoever started you.',
});

/** A refusal, by its NEXT_FOR word. */
export class SearchRefusal extends Error {
  constructor(/** @type {keyof typeof NEXT_FOR} */ rule, /** @type {string} */ why) {
    super(why);
    this.rule = rule;
  }
}

/** The lines a refusal prints: what failed, then its way out. */
export const refusalLines = (/** @type {keyof typeof NEXT_FOR} */ rule, /** @type {string} */ why) => [`REFUSED ${rule} ${why}`, NEXT_FOR[rule]];

/** `path` relative to `root`, or null when it is not `root` or under it; by the text of both, reading nothing. */
function below(/** @type {string} */ root, /** @type {string} */ path) {
  const rel = relative(root, path);
  return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) ? null : rel;
}

/** What is at `rel` below `root`, or null when nothing is or a link is on the way. Each part is read before the next, so no link is followed. */
function plain(/** @type {string} */ root, /** @type {string} */ rel) {
  let at = root;
  try {
    let stat = lstatSync(at);
    for (const part of rel ? rel.split(sep) : []) {
      at = join(at, part);
      stat = lstatSync(at);
      if (stat.isSymbolicLink()) return null;
    }
    return stat;
  } catch {
    return null;
  }
}

/** `path`'s real path, or null when there is none. */
function real(/** @type {string} */ path) {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
}

/** True when `path`, below `root` with no link on the way, is a .git or in one: by its real name, since a disk may take other spellings. */
function inGitFolder(/** @type {string} */ root, /** @type {string} */ path) {
  const name = real(path);
  return name === null || relative(root, name).split(sep).some(part => part.toLowerCase() === '.git');
}

/**
 * The folders to search: each open folder's real path, less those that are gone, no folder, the home folder or
 * above it, or a drive's root. Refuses when none is left.
 * @param {string[]} folders
 * @param {string} [home]
 */
export function validRoots(folders, home = homedir()) {
  const homeReal = real(home) ?? home;
  const roots = folders.flatMap(folder => {
    const path = isAbsolute(folder) ? real(folder) : null;
    if (path === null || !statSync(path).isDirectory() || parse(path).root === path || below(fold(path), fold(homeReal)) !== null) return [];
    return [path];
  });
  if (!roots.length) throw new SearchRefusal('search/no-root', 'no open folder can be searched');
  return [...new Set(roots)];
}

/** The folders of MCP `roots/list` URIs; one that names no local folder is left out. @param {{ uri: string }[]} roots */
export const rootFolders = roots =>
  roots.flatMap(({ uri }) => {
    try {
      return [fileURLToPath(uri)];
    } catch {
      return [];
    }
  });

/** What one search covers: its root, the folder it is held to, and the one file in it, if any. git's own folder is never one. */
function targetsFor(/** @type {'grep' | 'glob'} */ tool, /** @type {string[]} */ roots, /** @type {string | undefined} */ path) {
  if (path === undefined) return roots.map(root => ({ root, cwd: root, file: null }));
  for (const root of roots) {
    const rel = below(root, resolve(root, path));
    const stat = rel === null ? null : plain(root, rel);
    if (rel === null || stat === null) continue;
    const at = join(root, rel);
    if (inGitFolder(root, at)) continue;
    if (stat.isDirectory()) return [{ root, cwd: at, file: null }];
    if (stat.isFile() && tool === 'grep') return [{ root, cwd: dirname(at), file: basename(at) }];
  }
  throw new SearchRefusal('search/path', 'the path can\'t be searched');
}

function checkGlob(/** @type {string} */ glob) {
  if (/^(?:[\\/]|[A-Za-z]:)/.test(glob) || glob.split(/[\\/]/).includes('..')) throw new SearchRefusal('search/pattern', 'the glob leaves the folder searched');
  return glob;
}

/** True when `dir` or a folder above it holds a .git. */
function inRepo(/** @type {string} */ dir) {
  for (let at = dir; ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return true;
    if (dirname(at) === at) return false;
  }
}

/**
 * This process's environment without git's own variables: a GIT_DIR set for another repository would redirect the search.
 * git fetches nothing: git 2.45 is told not to, and any git may use no transport, since `none` is no transport's name.
 */
const gitEnv = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k))), GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' });

/** @type {Map<string, string>} */
const programs = new Map();
/**
 * The git that does the work, or null with none on PATH. On Windows PATH's git is a launcher, and stopping it leaves
 * the git it started running; `--exec-path` names the folder of the real one.
 */
function gitProgram(/** @type {Record<string, string | undefined>} */ env) {
  const found = findProgram('git', { env });
  if (!WIN || found === null) return found;
  let git = programs.get(found);
  if (git === undefined) {
    const r = spawnSync(found, ['--exec-path'], { env: gitEnv(), encoding: 'utf8', windowsHide: true, timeout: LIMITS.ms });
    const own = join((r.stdout ?? '').trim(), 'git.exe');
    git = isAbsolute(own) && existsSync(own) ? own : found;
    programs.set(found, git);
  }
  return git;
}

/** Collects results up to the limits; `full` names the limit that was reached. */
class Results {
  constructor(/** @type {typeof LIMITS} */ limits) {
    this.limits = limits;
    this.deadline = Date.now() + limits.ms;
    /** @type {string[]} */
    this.lines = [];
    this.count = 0;
    this.bytes = 0;
    /** @type {string | null} */
    this.full = null;
  }
  /** Adds one line; false once no more fits. */
  add(/** @type {string} */ line, counts = true) {
    if (this.full !== null) return false;
    const size = Buffer.byteLength(line) + 1;
    if (counts && this.count >= this.limits.results) this.full = `${this.limits.results} results`;
    else if (this.bytes + size > this.limits.bytes) this.full = `${this.limits.bytes / 1024} KiB`;
    else {
      this.lines.push(line);
      this.bytes += size;
      if (counts) this.count += 1;
      return true;
    }
    return false;
  }
  timeUp() {
    this.full ??= `${this.limits.ms / 1000} seconds`;
  }
}

/**
 * Runs git and hands `take` each record of its output, cut at LINE_BYTES, until `take` returns false or the time is up.
 * @param {string} git @param {string[]} args @param {string} cwd @param {number} end the byte that ends a record
 * @param {(record: string) => boolean} take @param {Results} results
 * @returns {Promise<void>}
 */
function runGit(git, args, cwd, end, take, results) {
  return new Promise((done, fail) => {
    // git starts no fsmonitor, and takes as a repository only a folder with a .git (git 2.38).
    const child = spawn(git, ['-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit', ...args], { cwd, env: gitEnv(), shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stopped = false;
    const halt = () => {
      if (stopped) return;
      stopped = true;
      child.kill();
    };
    const timer = setTimeout(() => {
      results.timeUp();
      halt();
    }, Math.max(0, results.deadline - Date.now()));
    /** @type {Buffer[]} */
    let kept = [];
    let size = 0;
    const keep = (/** @type {Buffer} */ part) => {
      const room = LINE_BYTES - size;
      if (room > 0 && part.length) kept.push(part.subarray(0, room));
      size += Math.min(part.length, Math.max(room, 0));
    };
    child.stdout.on('data', (/** @type {Buffer} */ chunk) => {
      let from = 0;
      while (!stopped) {
        const at = chunk.indexOf(end, from);
        keep(chunk.subarray(from, at < 0 ? chunk.length : at));
        if (at < 0) return;
        const record = Buffer.concat(kept).toString('utf8');
        kept = [];
        size = 0;
        from = at + 1;
        if (!take(record)) halt();
      }
    });
    let err = '';
    child.stderr.on('data', d => {
      if (err.length < 2000) err += d;
    });
    child.on('error', () => {
      clearTimeout(timer);
      fail(new SearchRefusal('search/git-failed', 'git did not start'));
    });
    child.on('close', code => {
      clearTimeout(timer);
      // git grep exits 1 when nothing matches, and says nothing.
      if (stopped || code === 0 || (code === 1 && !err)) done();
      else fail(new SearchRefusal('search/git-failed', `git stopped: ${err.split(/\r?\n/)[0] || `exit code ${code}`}`));
    });
  });
}

/**
 * One tool call. Returns the text to answer with.
 * @param {'grep' | 'glob'} tool
 * @param {{ pattern: string, path?: string, glob?: string, fixed_strings?: boolean, case_insensitive?: boolean }} args
 * @param {{ roots: string[], env?: Record<string, string | undefined>, limits?: typeof LIMITS }} opts roots: from validRoots
 */
export async function search(tool, args, { roots, env = process.env, limits = LIMITS }) {
  const git = gitProgram(env);
  if (git === null) throw new SearchRefusal('search/no-git', 'git is not on PATH');
  if (tool === 'glob') checkGlob(args.pattern);
  else if (args.glob !== undefined) checkGlob(args.glob);
  const results = new Results(limits);
  for (const { root, cwd: at, file } of targetsFor(tool, roots, args.path)) {
    if (Date.now() >= results.deadline) results.timeUp();
    if (results.full !== null) break;
    results.add(`Paths are relative to ${root}`, false);
    // With no repository, git reads the .gitignore files from the folder it runs in down, so it runs in the root.
    const repo = inRepo(at);
    const cwd = repo ? at : root;
    const under = relative(cwd, at).replaceAll(sep, '/');
    const spec = (/** @type {string} */ glob) => `:(glob)${under && `${under.replace(/[*?[\\]/g, c => (c === '\\' ? '\\\\' : `[${c}]`))}/`}${glob}`;
    /** The path from the root of a file git named from `cwd`; null when it is gone, is no file, is in a .git, or is reached through a link. */
    const shown = (/** @type {string} */ name) => {
      const rel = relative(root, join(cwd, name));
      return plain(root, rel)?.isFile() && !inGitFolder(root, join(root, rel)) ? rel.replaceAll('\\', WIN ? '/' : '\\') : null;
    };
    if (tool === 'grep') {
      const where = file !== null ? [`:(literal)${under && `${under}/`}${file}`] : args.glob !== undefined || under ? [spec(args.glob ?? '**')] : [];
      const flags = ['grep', '-n', '-I', '-z', '--no-color', '--no-column', '--no-full-name', '--no-recurse-submodules', repo ? '--untracked' : '--no-index', '--exclude-standard'];
      flags.push(args.fixed_strings ? '-F' : '-E', ...(args.case_insensitive ? ['-i'] : []), '-e', args.pattern, '--', ...where);
      await runGit(git, flags, cwd, 0x0a, record => {
        const m = /^([^\0]+)\0(\d+)[\0:]([^]*)$/.exec(record);
        const path = m && shown(m[1]);
        if (!m || !path) return true;
        const text = m[3].replace(/\r$/, '');
        return results.add(`${path}:${m[2]}:${text.length > limits.excerpt ? `${text.slice(0, limits.excerpt)}…` : text}`);
      }, results);
    } else {
      // With no repository to list, every file that lacks a line nobody wrote.
      const list = repo ? ['ls-files', '-c', '-o', '-z'] : ['grep', '--no-index', '-L', '-z', '-F', '-e', randomUUID()];
      const seen = new Set();
      await runGit(git, [...list, '--exclude-standard', '--', spec(args.pattern)], cwd, 0, name => {
        // A file in a merge conflict is listed once per side.
        const path = seen.has(name) ? null : shown(name);
        seen.add(name);
        return path === null || results.add(path);
      }, results);
    }
  }
  if (!results.count) results.lines.push('No matches.');
  if (results.full !== null) results.lines.push(`truncated: true (stopped at ${results.full}; narrow the pattern or the path)`);
  return results.lines.join('\n');
}

/** The MCP server, not yet connected. */
export function buildServer() {
  const { McpServer, fromJsonSchema } = depsRequire('@modelcontextprotocol/server');
  const server = new McpServer({ name: 'pact-search', version: '1.0.0' });
  const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  const folders = async () => (server.server.getClientCapabilities()?.roots ? rootFolders((await server.server.listRoots()).roots) : [process.cwd()]);
  const answer = (/** @type {'grep' | 'glob'} */ tool) => async (/** @type {any} */ args) => {
    try {
      return { content: [{ type: 'text', text: await search(tool, args, { roots: validRoots(await folders()) }) }] };
    } catch (e) {
      const rule = e instanceof SearchRefusal ? e.rule : e instanceof DepsMissing ? 'search/deps' : 'search/failed';
      return { isError: true, content: [{ type: 'text', text: refusalLines(rule, e instanceof Error ? e.message.split(/\r?\n/)[0] : 'the search failed').join('\n') }] };
    }
  };
  const text = (/** @type {string} */ description) => ({ type: 'string', minLength: 1, description });
  const input = (/** @type {Record<string, object>} */ properties) => {
    const { '~standard': schema } = fromJsonSchema({ type: 'object', properties, required: ['pattern'], additionalProperties: false });
    // The package answers for arguments that don't fit, so the way out goes in its message.
    const validate = async (/** @type {unknown} */ args) => {
      const checked = await schema.validate(args);
      return checked.issues ? { issues: checked.issues.map((/** @type {{ message: string }} */ i) => ({ message: refusalLines('search/arguments', i.message).join('\n') })) } : checked;
    };
    return { '~standard': { ...schema, validate } };
  };
  const path = text('A file or folder inside the open folder to search; all of it when left out.');
  const globs = 'A glob relative to the folder searched: * stays in one folder, ** crosses folders, so **/*.mjs finds every .mjs file and *.mjs only those at the top. No {a,b}.';
  const left = 'Files .gitignore names are left out, and so is a repository inside the one searched, unless path names it.';
  server.registerTool(
    'grep',
    {
      description: `Searches file contents. Answers path:line:text, one match a line. ${left}`,
      inputSchema: input({
        pattern: text('A POSIX extended regular expression, such as foo|bar.'),
        path,
        glob: text(`Only files that match. ${globs}`),
        fixed_strings: { type: 'boolean', description: 'Takes the pattern as plain text.' },
        case_insensitive: { type: 'boolean' },
      }),
      annotations,
    },
    answer('grep'),
  );
  server.registerTool('glob', { description: `Lists files by name. ${left}`, inputSchema: input({ pattern: text(globs), path }), annotations }, answer('glob'));
  return server;
}

/** Starts the server on standard input and output. Returns the exit code of a start that failed, else 0. */
export async function main(/** @type {string[]} */ argv, { err = (/** @type {string} */ s) => void process.stderr.write(s) } = {}) {
  const refuse = (/** @type {keyof typeof NEXT_FOR} */ rule, /** @type {string} */ why) => {
    err(`${refusalLines(rule, why).join('\n')}\n`);
    return 2;
  };
  if (argv.length) return refuse('search/usage', 'the search server takes no arguments');
  try {
    const server = buildServer();
    const { StdioServerTransport } = depsRequire('@modelcontextprotocol/server/stdio');
    // Connected by hand, it speaks the protocol version `initialize` settles, in which a server can ask for the open folders.
    await server.connect(new StdioServerTransport());
    return 0;
  } catch (e) {
    if (e instanceof DepsMissing) return refuse('search/deps', e.message);
    throw e;
  }
}

/** True when this file is the script node was started with, compared by real path (macOS reaches /var through /private/var). */
const startedAsScript = () => {
  const self = fileURLToPath(import.meta.url);
  const at = process.argv[1] ? real(process.argv[1]) : null;
  return at !== null && at === real(self);
};
if (startedAsScript()) process.exitCode = await main(process.argv.slice(2));
