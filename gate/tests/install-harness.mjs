// Runs the install script (gate/install.mjs) end to end, against a throwaway
// git repo built from this tree and a throwaway --home folder. Never touches
// ~/.pact or ~/.claude.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { COPY_DIRS, COPY_FILES, COPY_SKIP } from './copy-list.mjs';
import { REPO } from './text.mjs';
import { longTmp, tempDir } from './tree.mjs';

export const WIN = process.platform === 'win32';


function which(cmd) {
  const r = spawnSync(WIN ? 'where.exe' : 'which', [cmd], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} not found on PATH`);
  return r.stdout.split(/\r?\n/)[0].trim();
}

// git is looked up on first use, never at import (#151), so importing the
// harness starts no process. A missing one still fails the first install,
// naming it.
let base = null;
const NODE_DIR = dirname(process.execPath);

/** The folders an install's PATH holds besides node's: git's and the system's. */
export function basePath() {
  // On macOS, Homebrew's folder holds node beside git, so the system git's folder is used.
  base ??= Object.freeze([process.platform === 'darwin' ? '/usr/bin' : dirname(which('git')), ...(WIN ? [join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')] : ['/usr/bin', '/bin'])]);
  return base;
}

function envWith(pathDirs, extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^path$/i.test(k) || k === 'NODE_OPTIONS') continue;
    env[k] = v;
  }
  env.PATH = pathDirs.join(delimiter);
  // PACT-290: the install runs npm offline, from its cache. A test that hands the install another HOME keeps npm on this machine's cache, which CI's and the image's npm ci filled.
  env.npm_config_cache ??= NPM_CACHE;
  return { ...env, ...extra };
}
const NPM_CACHE = process.env.npm_config_cache ?? (process.platform === 'win32' ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'npm-cache') : join(homedir(), '.npm'));

export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

export function commitAll(root, msg = 'test') {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', msg);
}

/**
 * A git repo holding the files the install reads, committed; `mutate` runs
 * before the commit. The harness never reads the pact's agent list (#151), so
 * an agent-file change doesn't pick every install test.
 */
export function makeRepo(t, mutate, { npm = 'planted' } = {}) {
  return buildRepo(tempDir(t, 'pact-repo-'), mutate, npm);
}

function buildRepo(root, mutate, npm = 'planted') {
  // The install drops gate/tests before any check, so the copy leaves it out.
  const skip = new Set(COPY_SKIP.map(rel => join(REPO, ...rel.split('/'))));
  for (const d of COPY_DIRS) {
    cpSync(join(REPO, d), join(root, d), { recursive: true, filter: src => !skip.has(src) });
  }
  for (const f of COPY_FILES) {
    const to = join(root, ...f.split('/'));
    mkdirSync(dirname(to), { recursive: true });
    cpSync(join(REPO, ...f.split('/')), to);
  }
  writeFileSync(join(root, '.gitignore'), 'settings.json\n');
  plantRefresh(root);
  if (npm === 'planted') plantNpm(root);
  if (mutate) mutate(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'gate test');
  git(root, 'config', 'commit.gpgsign', 'false');
  commitAll(root);
  return root;
}

// The node starts this harness makes, to measure what a run costs. With
// PACT_TEST_COUNT_STARTS naming a file, each test file's process appends
// `<test file> <n>` to it on exit; without it nothing is written.
let started = 0;
if (process.env.PACT_TEST_COUNT_STARTS) {
  process.on('exit', () => appendFileSync(process.env.PACT_TEST_COUNT_STARTS, `${basename(process.argv[1] ?? '')} ${started}\n`));
}

/** The node starts the harness has made in this process so far. */
export const starts = () => started;

// PACT-287: the bootstrap's identity step calls gh and GitHub as the owner, so
// no install a test runs reaches it. Every repo the harness builds has it
// planted over: each run appends one JSON line, { keys, home, userprofile,
// provider, script } (the names of the environment it was given, its HOME and
// USERPROFILE, the provider and the step's path in the stage), to
// <home>/identity-runs, and refuses, with its own REFUSED and NEXT lines, while
// <home>/identity-fails exists.
export const IDENTITY_HOOK = '// @@TEST-IDENTITY-HOOK@@';
const IDENTITY_STAND_IN = "stepRun = (node, script, env, home, provider) => { writeFileSync(join(home, 'identity-runs'), JSON.stringify({ keys: Object.keys(env), home: env.HOME, userprofile: env.USERPROFILE, provider, script: script.split(/[\\\\/]/).slice(-2).join('/') }) + '\\n', { flag: 'a' }); const fails = existsSync(join(home, 'identity-fails')); return { status: fails ? 1 : 0, stdout: fails ? 'REFUSED: agent identity (' + provider + '): planted.\\nNEXT: planted.\\n' : 'agent identity (' + provider + '): planted\\n' }; };";
function plantRefresh(root) {
  const p = join(root, 'gate', 'install.mjs');
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(IDENTITY_HOOK).length, 2, 'the bootstrap holds the identity hook once');
  writeFileSync(p, s.replace(IDENTITY_HOOK, () => IDENTITY_STAND_IN));
}

// PACT-303: since PACT-296 each install starts npm three times (four on an
// apply, with two npm ci runs), and the install tests run hundreds of
// installs: that tripled the gate, worst on Windows, where a process start
// and each new file cost most. npm's part of the install is tested once
// end to end (makeRepo's { npm: 'real' }, in install-smoke) and its pieces
// in process (deps.test.mjs). Every other repo the harness builds answers
// npm's version and registry, and copies this checkout's pact/deps tree,
// which the runner holds to the lockfile, for npm ci. Any other npm call
// still reaches npm.
export const NPM_HOOK = '// @@TEST-NPM-HOOK@@';
const NPM_TREE = join(REPO, 'pact', 'deps', 'node_modules');
const NPM_STAND_IN = `if (args[0] === '--version') return { status: 0, out: '11.0.0\\n' }; if (args[0] === 'config') return { status: 0, out: 'https://registry.npmjs.org/\\n' }; if (args[0] === 'ci') { process.getBuiltinModule('node:fs').cpSync(${JSON.stringify(NPM_TREE)}, join(dir, 'node_modules'), { recursive: true }); return { status: 0, out: '' }; }`;
function plantNpm(root) {
  const p = join(root, 'gate', 'deps.mjs');
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(NPM_HOOK).length, 2, 'deps.mjs holds the npm hook once');
  assert.ok(existsSync(NPM_TREE), `${NPM_TREE} is missing; run npm ci --prefix pact/deps --ignore-scripts --no-bin-links at the repo root`);
  writeFileSync(p, s.replace(NPM_HOOK, () => NPM_STAND_IN));
}
/** Refuses a run of a bootstrap whose identity step is not planted over. */
function standInOnly(args) {
  for (const a of args.map(String).filter(a => /(^|[\\/])install\.mjs$/i.test(a))) {
    if (existsSync(a) && readFileSync(a, 'utf8').includes(IDENTITY_HOOK)) throw new Error(`${a}: its identity step is not planted over, so an apply could call gh and GitHub as the owner; build the repo with makeRepo or sharedRepo`);
  }
}

/** Runs node with `args`, one of which must name the Node install script (#153). */
export function spawnNodeInstall(args, options) {
  if (!args.some(a => /install(-run)?\.mjs$/i.test(String(a)))) throw new Error('spawnNodeInstall: no argument names the Node install script, so this is not an install');
  standInOnly(args);
  started += 1;
  return spawnSync(process.execPath, args, options);
}

/** spawnNodeInstall's async form, for a test that signals or waits on a running install. */
export function spawnNodeInstallAsync(args, options) {
  if (!args.some(a => /install(-run)?\.mjs$/i.test(String(a)))) throw new Error('spawnNodeInstallAsync: no argument names the Node install script, so this is not an install');
  standInOnly(args);
  started += 1;
  return spawn(process.execPath, args, options);
}

// One repo and one applied install per test file (PACT-114), made on first use
// and removed when the file's process exits. Each file runs in its own process
// and its tests run one at a time, so a test that only reads them can share
// them. A test that changes the repo or the home makes its own with makeRepo
// and home: the shared ones must stay as made.
let sharedRoot = null;
let sharedRepoDir = null;
let sharedApplied = null;

function sharedFolder() {
  if (sharedRoot === null) {
    sharedRoot = mkdtempSync(join(longTmp(), 'pact-shared-'));
    process.on('exit', () => rmSync(sharedRoot, { recursive: true, force: true }));
  }
  return sharedRoot;
}

/** The file's one unmodified repo, as makeRepo(t) builds it. Never change it. */
export function sharedRepo() {
  if (sharedRepoDir === null) {
    const root = join(sharedFolder(), 'repo');
    mkdirSync(root);
    sharedRepoDir = buildRepo(root);
  }
  return sharedRepoDir;
}

/** The file's one passing applyBound of sharedRepo() into a home holding an empty .claude: { repo, home, r }. Never change it. */
export function sharedInstall() {
  if (sharedApplied === null) {
    const repo = sharedRepo();
    const h = join(sharedFolder(), 'home');
    mkdirSync(join(h, '.claude'), { recursive: true });
    const r = applyBound(repo, h);
    passed(r);
    sharedApplied = Object.freeze({ repo, home: h, r });
  }
  return sharedApplied;
}

/** The environment a Node install runs with in a test: this one, minus NODE_OPTIONS, with PATH set. */
export function nodeEnv(extra = {}, path = [NODE_DIR, ...basePath()]) {
  return envWith(path, extra);
}


/**
 * Runs the Node install (gate/install.mjs) on `repo` with `home` as its home
 * folder. `apply` passes --apply with the commit `apply` names (true: the
 * repo's HEAD).
 */
export function install(repo, home, { apply = false, path, env = {}, extra = [], script = join(repo, 'gate', 'install.mjs'), cwd = repo } = {}) {
  path ??= [NODE_DIR, ...basePath()];
  const args = [script, '--home', home];
  if (apply) args.push('--apply', '--commit', apply === true ? git(repo, 'rev-parse', 'HEAD').trim() : apply);
  args.push(...extra);
  const r = spawnNodeInstall(args, { cwd, encoding: 'utf8', env: envWith(path, env), timeout: 180_000 });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
}

/** The full rendered hash a dry run's Configuration block shows. */
export function renderedHash(r) {
  const m = /^ {2}rendered rules (?:file|of [a-z0-9, -]+, one hash over them all): sha256 ([0-9a-f]{64})\r?$/m.exec(r.stdout);
  assert.ok(m, r.out);
  return m[1];
}

// The rendered hash applyBound last saw, per key, in this test file's process.
const seenHashes = new Map();
let detectRels = null;

/**
 * What decides which hash is likely: the repo, and in the home the
 * configuration, the blocks, the harnesses found and the ones recorded. It only
 * picks a hash to try: the install checks it, so a wrong pick costs a start.
 */
function hashKey(repo, home) {
  detectRels ??= JSON.parse(readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8')).map(h => h.detect.replace(/^~\//, ''));
  const at = rel => join(home, ...rel.split('/'));
  const config = at('.pact/config.json');
  const record = at('.pact/install.json');
  return JSON.stringify([
    repo,
    existsSync(config) ? readFileSync(config, 'base64') : null,
    listTree(at('.pact/blocks')),
    detectRels.map(rel => existsSync(at(rel))),
    existsSync(record) ? [JSON.parse(readFileSync(record, 'utf8')).harnesses] : null,
  ]);
}

/**
 * --apply bound by the rendered hash a dry run of the same repo and home shows
 * (#183 T4a): every home install renders a configuration, the pact's default
 * when the home folder holds none, so --apply needs the hash. The dry run is
 * an install of its own, so the apply first tries the hash last seen for a
 * likely-same repo and home, and does the dry run only when there is none or the
 * install refuses it as stale. `fresh` always does the dry run first, for a
 * test of that binding.
 */
export function applyBound(repo, home, { fresh = false, ...opts } = {}) {
  const key = hashKey(repo, home);
  const apply = hash => install(repo, home, { apply: true, ...opts, extra: [...(opts.extra ?? []), '--rendered-hash', hash] });
  const kept = fresh ? undefined : seenHashes.get(key);
  if (kept !== undefined) {
    const r = apply(kept);
    if (!/^REFUSED: the hash given with --rendered-hash is not /m.test(r.stdout)) return r;
  }
  const hash = renderedHash(install(repo, home, { ...opts, apply: false }));
  seenHashes.set(key, hash);
  return apply(hash);
}

/**
 * Plants a wrapper round a gate core's check(), the function the install's
 * runner calls in-process: `before` runs first, with `argv`, and `after` runs
 * on its result `r` before it is returned. Both may use `fs`. Edits the file
 * in `root`'s gate folder; the caller commits it.
 */
export function wrapCheck(root, core, { before = '', after = '' }) {
  const p = join(root, 'gate', `${core}.mjs`);
  const s = readFileSync(p, 'utf8');
  const head = 'export function check(argv) {';
  assert.equal(s.split(head).length, 2, `expected exactly one check() in gate/${core}.mjs`);
  writeFileSync(p, `${s.replace(head, 'function checkUnplanted(argv) {')}\nexport function check(argv) {\n  const fs = process.getBuiltinModule('node:fs');\n  ${before}\n  const r = checkUnplanted(argv);\n  ${after}\n  return r;\n}\n`);
  return p;
}
/**
 * The sum of a count line (Drift, Overwrite, Add, Delete, ...) over a dry run's
 * blocks, one per harness: a 0 in one block says nothing about the others.
 */
export function total(r, title) {
  const found = [...r.stdout.matchAll(new RegExp(`^${title}: (\\d+)\\r?$`, 'gm'))];
  assert.ok(found.length, r.out);
  return found.reduce((sum, m) => sum + Number(m[1]), 0);
}

/** An install that refused: exit 1, a REFUSED line, its NEXT line (PACT-209) just above the bootstrap's RESULT: refused last. */
export function refused(r, says) {
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /^REFUSED: /m, r.out);
  const lines = r.stdout.trimEnd().split(/\r?\n/);
  assert.equal(lines.at(-1), 'RESULT: refused', r.out);
  assert.match(lines.at(-2) ?? '', /^NEXT: \S/, r.out);
  if (says) assert.match(r.stdout, says, r.out);
}

/** An install that passed: exit 0 and RESULT: pass last. */
export function passed(r) {
  assert.equal(r.code, 0, r.out);
  assert.equal(r.stdout.trimEnd().split('\n').at(-1), 'RESULT: pass', r.out);
}

/** A throwaway home folder holding an empty .claude, so Claude Code is found in it. */
export function home(t) {
  const dir = tempDir(t, 'pact-home-');
  mkdirSync(join(dir, '.claude'));
  return dir;
}

export function listTree(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true }).map(String).sort();
}
