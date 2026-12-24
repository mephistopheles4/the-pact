// The pact's npm packages (PACT-290): what the install, the test runner and the
// gate's tests share about pact/deps/. The lockfile's shape, finding Node's own
// npm, npm's environment and flags, the registry as printed, npm's error code,
// and a hash of an installed tree. Node 24.15 or later, ESM, node: built-ins only, so the
// install can load it before any package is installed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The folder that holds the manifest, the lockfile and the audit exceptions, in the repo and under ~/.pact. */
export const DEPS_DIR_REL = 'pact/deps';

/** Keys a package.json may use to have npm install packages: the root's must hold none, or npx would install them with scripts on and no lockfile. */
const DEP_KEYS = ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies'];

/** The dependency keys a root package.json sets. @param {Record<string, unknown>} manifest */
export function rootDepsProblems(manifest) {
  return DEP_KEYS.filter(k => Object.hasOwn(manifest, k));
}

/** The only files pact/deps holds in the repo. */
export const DEPS_FILES = Object.freeze(['audit-ignore.json', 'package-lock.json', 'package.json']);

/** What a staged pact/deps holds beyond its own files, which npm would read (a shrinkwrap, an .npmrc). @param {string[]} names */
export const extraDepsFiles = names => names.filter(f => !DEPS_FILES.includes(f));

const SHA512 = /^sha512-[A-Za-z0-9+/]{86}==$/;
const NAME_RE = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/**
 * The lockfile entries taken from anywhere but their own name and version on
 * npm's registry, without a sha512 hash, with an install script, or as a link.
 * A git or file entry fails the registry match.
 * @param {{ lockfileVersion?: number, dependencies?: unknown, packages?: Record<string, { version?: string, resolved?: string, integrity?: string, hasInstallScript?: boolean, link?: boolean }> }} lock
 * @returns {string[]}
 */
export function lockProblems(lock) {
  // npm 7's format only: an older one has a `dependencies` tree npm may read instead of `packages`.
  if (lock.lockfileVersion !== 3 || 'dependencies' in lock) return ['(the lockfile format: npm 7 or later, lockfileVersion 3)'];
  return Object.entries(lock.packages ?? {}).flatMap(([path, e]) => {
    if (path === '') return [];
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    // A name and a version that can't walk the registry URL elsewhere (`..`, `/`).
    if (!NAME_RE.test(name) || !SEMVER_RE.test(e.version ?? '')) return [path];
    const want = `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${e.version}.tgz`;
    const ok = e.resolved === want && SHA512.test(e.integrity ?? '') && e.hasInstallScript !== true && e.link !== true;
    return ok ? [] : [path];
  });
}

/**
 * Node's own npm, beside the node binary that runs: never a bare name and never
 * PATH. Windows installs put it in <dir>/node_modules; others in <prefix>/lib.
 * @param {string} execPath
 * @returns {{ cli: string | null, tried: string[] }}
 */
export function findNpm(execPath) {
  const dir = dirname(execPath);
  const tried = [join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(dirname(dir), 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')];
  for (const p of tried) {
    try {
      if (lstatSync(p).isFile()) return { cli: p, tried: tried.slice(0, tried.indexOf(p) + 1) };
    } catch {}
  }
  return { cli: null, tried };
}

// The runner's own allow-list (gates/install.mjs KEEP), then what npm needs for its cache, config and proxy.
const KEEP = ['PATH', 'SystemRoot', 'windir', 'HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR'];
const NPM_KEEP = ['APPDATA', 'LOCALAPPDATA', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'npm_config_cache', 'npm_config_registry', 'npm_config_userconfig'];

/** npm's environment: the allow-lists' keys, the proxy keys in any case, and nothing else (no NODE_OPTIONS, no other npm_config_). */
export function npmEnv(/** @type {Record<string, string | undefined>} */ env) {
  /** @type {Record<string, string | undefined>} */
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (KEEP.includes(k) || NPM_KEEP.includes(k) || /^(https?|no)_proxy$/i.test(k)) out[k] = v;
  }
  return out;
}

/** The keys gates/install.mjs passes the runner beyond its own allow-list, so npm can get them. */
export const NPM_ENV_KEYS = Object.freeze([...NPM_KEEP, 'http_proxy', 'https_proxy', 'no_proxy']);

/** What every npm call the install makes carries: no network, no update check, no log file. */
export const LOCAL = Object.freeze(['--offline', '--no-update-notifier', '--logs-max=0']);

// Every call: no dev packages, no script, no bin link, no log file, nothing else asked of the registry.
const QUIET = ['--omit=dev', '--ignore-scripts', '--no-bin-links', '--logs-max=0', '--no-update-notifier', '--no-audit', '--no-fund'];

/** npm's arguments for `ci`, offline (from the cache only) or fetching what the cache lacks. */
export function npmArgs(/** @type {string} */ command, /** @type {'offline' | 'fetch'} */ mode) {
  return [command, mode === 'fetch' ? '--prefer-offline' : '--offline', ...QUIET];
}

/** The registry as the install prints it: origin and path, never a user, password, query or hash. */
export function shownRegistry(/** @type {string} */ text) {
  try {
    const u = new URL(String(text).trim());
    // The origin alone: some registries put a token, or a private org's name, in the path.
    return u.pathname === '/' ? `${u.origin}/` : `${u.origin}/…`;
  } catch {
    return '(a registry npm gave in a form the install does not print)';
  }
}

/** npm's error code from its output (ECONNREFUSED, E404, EINTEGRITY, ...), or 'unknown': the only part of its output the install prints. */
export function npmErrorCode(/** @type {string} */ text) {
  const m = /^npm (?:error|ERR!) code (E[A-Z0-9_]{1,40})$/m.exec(String(text));
  return m ? m[1] : 'unknown';
}

/**
 * A hash over an installed tree: each file's path from the tree's root, then its
 * sha256, sorted by path. `hash` is null when the folder is missing; `link`
 * names the first link or junction met, which the caller refuses.
 * @param {string} root
 * @returns {{ hash: string | null, link: string | null }}
 */
export function treeHash(root) {
  let top;
  try {
    top = lstatSync(root);
  } catch {
    return { hash: null, link: null };
  }
  if (top.isSymbolicLink()) return { hash: null, link: '.' };
  /** @type {string[]} */
  const lines = [];
  /** @type {string | null} */
  let link = null;
  /** @param {string} rel */
  const visit = rel => {
    if (link) return;
    const abs = rel ? join(root, ...rel.split('/')) : root;
    const st = lstatSync(abs);
    if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile())) {
      link = rel;
      return;
    }
    if (st.isDirectory()) {
      for (const e of readdirSync(abs).sort()) visit(rel ? `${rel}/${e}` : e);
      return;
    }
    lines.push(`${rel}\0${createHash('sha256').update(readFileSync(abs)).digest('hex')}\n`);
  };
  visit('');
  if (link) return { hash: null, link };
  lines.sort();
  return { hash: createHash('sha256').update(lines.join('')).digest('hex'), link: null };
}

/** The platform the check runs on, as npm matches a package's os, cpu and libc fields. */
export function hostPlatform() {
  const report = process.platform === 'linux' ? /** @type {any} */ (process.report?.getReport())?.header : null;
  return { os: process.platform, cpu: process.arch, libc: process.platform !== 'linux' ? null : report?.glibcVersionRuntime ? 'glibc' : 'musl' };
}

/** True when a lockfile field (os, cpu or libc) leaves out `value`: npm's rule, with `!name` excluding a name. */
function excludes(/** @type {unknown} */ list, /** @type {string | null} */ value) {
  if (!Array.isArray(list) || !list.length || value === null) return false;
  if (list.includes(`!${value}`)) return true;
  const plain = list.filter(x => typeof x === 'string' && !x.startsWith('!'));
  return plain.length > 0 && !plain.includes(value);
}

/**
 * True when npm's tree under `dir` was made from the lockfile beside it: its .package-lock.json lists the same packages,
 * versions and hashes. Only an optional entry whose os, cpu or libc leaves out `host` may be absent (PACT-322, decision 442).
 */
export function treeMatchesLock(/** @type {string} */ dir, host = hostPlatform()) {
  const want = join(dir, 'package-lock.json');
  const have = join(dir, 'node_modules', '.package-lock.json');
  if (!existsSync(want) || !existsSync(have)) return false;
  /** @param {string} file */
  /** @param {string} file @returns {Record<string, { version?: string, integrity?: string, optional?: boolean, os?: string[], cpu?: string[], libc?: string[] }>} */
  const pkgs = file => JSON.parse(readFileSync(file, 'utf8')).packages ?? {};
  try {
    const w = pkgs(want);
    const h = pkgs(have);
    // npm leaves out an optional package built for another platform, such as another OS's keyring binary: only such an entry may be absent.
    const elsewhere = (/** @type {string} */ k) => w[k].optional === true && (excludes(w[k].os, host.os) || excludes(w[k].cpu, host.cpu) || excludes(w[k].libc, host.libc));
    const keys = Object.keys(w).filter(k => k !== '' && (Object.hasOwn(h, k) || !elsewhere(k)));
    const pick = (/** @type {typeof w} */ p, /** @type {string[]} */ ks) => JSON.stringify(ks.sort().map(k => [k, p[k]?.version, p[k]?.integrity]));
    return pick(w, keys) === pick(h, Object.keys(h).filter(k => k !== ''));
  } catch {
    return false;
  }
}

/**
 * The platform packages of @napi-rs/keyring 2.1.3, as its optionalDependencies
 * name them (PACT-322, D17): the only packages whose native binary the install
 * takes. A bump that adds one fails until this list is changed in review.
 */
export const KEYRING_PLATFORMS = Object.freeze(['darwin-arm64', 'darwin-x64', 'freebsd-x64', 'linux-arm-gnueabihf', 'linux-arm64-gnu', 'linux-arm64-musl', 'linux-riscv64-gnu', 'linux-x64-gnu', 'linux-x64-musl', 'win32-arm64-msvc', 'win32-ia32-msvc', 'win32-x64-msvc']);
/** A native binary the install takes: a .node file at the root of a listed keyring platform package, at node_modules' top level. */
const ALLOWED_NATIVE_RE = new RegExp(`^@napi-rs/keyring-(?:${KEYRING_PLATFORMS.join('|')})/[^/]+\\.node$`);

/**
 * The first native binary (.node) in a tree, by its path from the root (node_modules), or null.
 * The pact takes pure JavaScript and WebAssembly, and the keyring binaries on KEYRING_PLATFORMS' exact list.
 */
export function nativeFile(/** @type {string} */ root) {
  /** @type {string[]} */
  const stack = [''];
  while (stack.length) {
    const rel = /** @type {string} */ (stack.pop());
    const abs = rel ? join(root, ...rel.split('/')) : root;
    let names;
    try {
      names = readdirSync(abs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of names) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) stack.push(r);
      else if (/\.node$/i.test(e.name) && !ALLOWED_NATIVE_RE.test(r)) return r;
    }
  }
  return null;
}

/**
 * npm, run by this Node with the environment given, in `dir`. Its output is
 * read for the error code alone and never printed.
 * @param {string} cli
 * @param {string[]} args
 * @param {string} dir
 * @param {Record<string, string | undefined>} env
 */
export function runNpm(cli, args, dir, env) {
  // @@TEST-NPM-HOOK@@
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: dir, env, encoding: 'utf8', maxBuffer: 1 << 26, windowsHide: true, timeout: 240000 });
  return { status: r.status, out: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
}

/** npm's major version from `npm --version`, or null. */
export function npmMajor(/** @type {string} */ text) {
  const m = /^(\d{1,4})\.\d+\.\d+/.exec(String(text).trim());
  return m ? Number(m[1]) : null;
}
