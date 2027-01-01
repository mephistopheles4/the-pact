// Runs the install script (gates/install.mjs) end to end, against a throwaway
// git repo built from this tree and a throwaway --home folder. Never touches
// ~/.pact or ~/.claude.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import nodeModule, { syncBuiltinESMExports } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { COPY_DIRS, COPY_FILES, COPY_SKIP } from './copy-list.mts';
import { REPO } from './text.mts';
import { longTmp, tempDir } from './tree.mts';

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

function envWith(pathDirs, extra = {}): Record<string, string> {
  const env: Record<string, string> = {};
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
export function makeRepo(t, mutate?, { npm = 'planted', acl = 'planted' } = {}) {
  return repoFrom(tempDir(t, 'pact-repo-'), mutate, npm, acl);
}

// PACT-326: each test file builds one base repo per npm and ACL mode, with git's objects packed, and every repo after it is a
// copy of that folder, .git included, with the files' times kept so git's index still matches them. A repo no
// `mutate` touches starts no git process; one that `mutate` changes gets that change as one more commit. Before, each
// repo copied the tree and ran git init, three git config calls, git add and git commit.
const bases = new Map(); // npm and ACL mode -> base repo folder
function baseRepo(npm, acl) {
  const key = `${npm}-${acl}`;
  let base = bases.get(key);
  if (base === undefined) {
    base = join(sharedFolder(), `base-${key}`);
    mkdirSync(base);
    buildRepo(base, npm, acl);
    git(base, 'gc', '-q');
    bases.set(key, base);
  }
  return base;
}

/** A repo at `root`: a copy of the file's base repo, with `mutate`'s change committed on top. */
function repoFrom(root, mutate?, npm = 'planted', acl = 'planted') {
  cpSync(baseRepo(npm, acl), root, { recursive: true, preserveTimestamps: true });
  if (mutate) {
    mutate(root);
    commitAll(root);
  }
  return root;
}

function buildRepo(root, npm, acl) {
  // The install drops gates/tests before any check, so the copy leaves it out.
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
  if (acl === 'planted') plantAcl(root);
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
  const p = join(root, 'gates', 'install.mjs');
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(IDENTITY_HOOK).length, 2, 'the bootstrap holds the identity hook once');
  writeFileSync(p, s.replace(IDENTITY_HOOK, () => IDENTITY_STAND_IN));
}

// PACT-303: since PACT-296 each install starts npm three times (four on an
// apply, with two npm ci runs), and the install tests run hundreds of
// installs: that tripled the gate, worst on Windows, where a process start
// and each new file cost most. npm's part of the install is tested once
// end to end (makeRepo's { npm: 'real' }, in install-smoke) and its pieces
// in process (deps.test.mts). Every other repo the harness builds answers
// npm's version and registry, and for npm ci writes a stand-in tree
// (PACT-326, the owner's call): for each package the manifest in its folder
// names, a folder holding a package.json and an index.cjs that loads that
// package by name from this checkout's pact/deps/node_modules, which the
// runner holds to the lockfile. That is what an install needs to see the
// packages as installed: its checks load them through pact/deps-load.mts,
// it hashes, compares and moves the tree, and refuses a link in it, and the
// stand-in tree is plain folders and files. It is two files a package, not
// the 1,293 files of the real tree, which each install linked before. The
// checkout's tree is only read, through require. Any other npm call still
// reaches npm. The path goes into the planted code as hex, which no
// character can break out of.
export const NPM_HOOK = '// @@TEST-NPM-HOOK@@';
const NPM_TREE = join(REPO, 'pact', 'deps', 'node_modules');
// The file each stand-in package resolves its real package from: Node's require, rooted beside the real tree.
const NPM_FROM = join(REPO, 'pact', 'deps', 'stand-in.cjs');
const npmStandIn = from => `if (args[0] === '--version') return { status: 0, out: '11.0.0\\n' }; if (args[0] === 'config') return { status: 0, out: 'https://registry.npmjs.org/\\n' }; if (args[0] === 'ci') { const fs = process.getBuiltinModule('node:fs'); const from = Buffer.from('${Buffer.from(from, 'utf8').toString('hex')}', 'hex').toString('utf8'); for (const name of Object.keys(JSON.parse(fs.readFileSync(join(dir, 'package.json'), 'utf8')).dependencies ?? {})) { const p = join(dir, 'node_modules', ...name.split('/')); fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(join(p, 'package.json'), JSON.stringify({ name, private: true, main: 'index.cjs' })); fs.writeFileSync(join(p, 'index.cjs'), 'module.exports = require("node:module").createRequire(' + JSON.stringify(from) + ')(' + JSON.stringify(name) + ');\\n'); } return { status: 0, out: '' }; }`;
function plantNpm(root) {
  const p = join(root, 'gates', 'deps.mts');
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(NPM_HOOK).length, 2, 'deps.mts holds the npm hook once');
  assert.ok(existsSync(NPM_TREE), `${NPM_TREE} is missing; run npm ci --prefix pact/deps --ignore-scripts --no-bin-links at the repo root`);
  writeFileSync(p, s.replace(NPM_HOOK, () => npmStandIn(NPM_FROM)));
}

// PACT-371: on Windows an install that finds Antigravity starts icacls once for each folder it reads or grants. Every
// repo but one built with { acl: 'real' } answers that each folder there already has its grant, and that a grant
// worked. antigravity-sandbox.test.mts runs the real program.
const ACL_CALLS = [
  ["const r = spawnSync(icaclsExePath(env), [target], { encoding: 'utf8', shell: false, windowsHide: true, timeout: 15000 });", "const r = { error: undefined, status: 0, stdout: `${antigravityPart.APP_CONTAINER_SID}:(OI)(CI)(RX)` };"],
  ["const r = spawnSync(icaclsExePath(env), [target, '/grant', `${antigravityPart.APP_CONTAINER_SID}:${grant}`], { encoding: 'utf8', shell: false, windowsHide: true, timeout: limit });", 'const r = { error: undefined, status: 0 };'],
];
function plantAcl(root) {
  const p = join(root, 'gates', 'install-io.mts');
  let s = readFileSync(p, 'utf8');
  for (const [from, to] of ACL_CALLS) {
    assert.equal(s.split(from).length, 2, 'install-io.mts holds each icacls call once');
    s = s.replace(from, () => to);
  }
  writeFileSync(p, s);
}

/** Refuses a run of a bootstrap whose identity step is not planted over. */
function standInOnly(args) {
  for (const a of args.map(String).filter(a => /(^|[\\/])install\.mjs$/i.test(a))) {
    if (existsSync(a) && readFileSync(a, 'utf8').includes(IDENTITY_HOOK)) throw new Error(`${a}: its identity step is not planted over, so an apply could call gh and GitHub as the owner; build the repo with makeRepo or sharedRepo`);
  }
}

/** Runs node with `args`, one of which must name the Node install script (#153). */
export function spawnNodeInstall(args, options) {
  if (!args.some(a => /install(?:\.mjs|-run\.mts)$/i.test(String(a)))) throw new Error('spawnNodeInstall: no argument names the Node install script, so this is not an install');
  standInOnly(args);
  started += 1;
  return spawnSync(process.execPath, args, options);
}

/** spawnNodeInstall's async form, for a test that signals or waits on a running install. */
export function spawnNodeInstallAsync(args, options) {
  if (!args.some(a => /install(?:\.mjs|-run\.mts)$/i.test(String(a)))) throw new Error('spawnNodeInstallAsync: no argument names the Node install script, so this is not an install');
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
    sharedRepoDir = repoFrom(join(sharedFolder(), 'repo'));
  }
  return sharedRepoDir;
}

// PACT-326: a repo a test builds the same way each time, made once per file under `key` and shared, as sharedRepo is.
const keyedRepos = new Map();
/** The file's one repo made by makeRepo(t, mutate) for `key`. Never change it: a test that does makes its own. */
export function sharedRepoFor(key, mutate) {
  let root = keyedRepos.get(key);
  if (root === undefined) {
    root = join(sharedFolder(), `repo-${keyedRepos.size}`);
    repoFrom(root, mutate);
    keyedRepos.set(key, root);
  }
  return root;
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


/** What install() and installInProcess() take: `apply` is true for the repo's HEAD, or a commit. */
type InstallOptions = { apply?: boolean | string; path?: string | string[]; env?: NodeJS.ProcessEnv; extra?: string[]; script?: string; cwd?: string };
/** The same for an apply bound to a dry run's hash; `fresh` always does the dry run first. */
type BoundOptions = InstallOptions & { fresh?: boolean };

/**
 * Runs the Node install (gates/install.mjs) on `repo` with `home` as its home
 * folder. `apply` passes --apply with the commit `apply` names (true: the
 * repo's HEAD).
 */
export function install(repo, home, { apply = false, path, env = {}, extra = [], script = join(repo, 'gates', 'install.mjs'), cwd = repo }: InstallOptions = {}) {
  path ??= [NODE_DIR, ...basePath()];
  const args = [script, '--home', home];
  if (apply) args.push('--apply', '--commit', apply === true ? git(repo, 'rev-parse', 'HEAD').trim() : apply);
  args.push(...extra);
  const r = spawnNodeInstall(args, { cwd, encoding: 'utf8', env: envWith(path, env), timeout: 180_000 });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
}

// PACT-306: an install in this process. The bootstrap costs a node start and
// about ten git starts, and the runner a second node start; on Windows those
// starts made most of the install tier's time. installInProcess stages each
// clean commit once per test file and calls the staged runner's run() (ADR
// 0217) with the bootstrap's environment, then applies the bootstrap's relay
// to its lines. Each install gets a fresh work folder, so the runner and its
// cores load fresh from that path: a planted edit is always the one that runs.
// A dirty tree, or an option this path doesn't model, takes install()'s real
// bootstrap. The bootstrap's own controls are tested through install(). An apply
// that marks the identity step mirrors the test repo's planted stand-in here, as
// the bootstrap would (PACT-307).
// gates/install.mjs's KEEP and NPM_KEEP, and its staged-path filter; install-run-call.test.mts holds them equal.
export const BOOT_KEEP = ['PATH', 'SystemRoot', 'windir', 'HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR'];
export const BOOT_NPM_KEEP = ['APPDATA', 'LOCALAPPDATA', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'npm_config_cache', 'npm_config_registry', 'npm_config_userconfig', 'http_proxy', 'https_proxy', 'no_proxy'];
export const bootStaged = rel => rel === 'AGENTS.md' || rel === 'docs/brand/scriptorium/scriptorium-mark.svg' || rel === 'examples/pact-config/builder.json' || (/^(builder|pact|gates|harnesses)\//.test(rel) && !/^gates\/((tests|mdlint|testlint|typecheck)\/|package(-lock)?\.json$)/.test(rel));
export const BOOT_AGAIN = 'NEXT: run the install again; if it refuses the same way, stop and tell the owner.';
export const BOOT_STAGED = '.pact/backups may hold a staging folder with a copy of your settings: check it and delete it; the next dry run names it.';
export const BOOT_PARTIAL = 'NEXT: stop and tell the owner: the home folder may hold part of this install. docs/install.md, "Roll back to an older version", says how to put a backup back.';
// gates/install.mjs's identity-step mark and the environment keys it drops for the step (PACT-307).
export const BOOT_REFRESH_RE = /^IDENTITY: ((?:claude|codex|antigravity)(?:,(?:claude|codex|antigravity))*)$/;
export const BOOT_REFRESH_DROP = /^(GH_TOKEN|GITHUB_TOKEN|GH_HOST|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN|GH_DEBUG|DEBUG|GH_CONFIG_DIR|PACT_GH_.*|NODE_OPTIONS|HOME|USERPROFILE)$/i;
const stages = new Map(); // commit -> { dir, tree, reachable }
let gitStarts = 0;
/** The git processes installInProcess has started in this process so far. */
export const inProcessGitStarts = () => gitStarts;

// PACT-517: each install turns the commit's scripts into plain JavaScript, nearly always the same scripts. Node's own
// function for it depends on its text and options alone, so its answers are kept here. The install's code runs as it
// ships, and a text it can't convert throws every time. What the real bootstrap starts keeps nothing.
const strip = nodeModule.stripTypeScriptTypes;
const strips = new Map<string, string>(); // options and text -> the answer
let stripRuns = 0;
/** How often Node has converted a script for an install in this process so far. */
export const inProcessStrips = () => stripRuns;
let stripMs = 0;
let stripCalls = 0;
process.on('exit', () => process.stderr.write(`STRIP ${basename(process.argv[1] ?? '')} calls=${stripCalls} runs=${stripRuns} ms=${Math.round(stripMs)}\n`));
const timed: any = (code, options) => {
  const key = `${JSON.stringify(options)}\n${code}`;
  let out = strips.get(key);
  if (out === undefined || process.env.PACT_TRIAL_OFF === '1') {
    stripRuns += 1;
    out = strip(code, options);
    strips.set(key, out);
  }
  return out;
};
nodeModule.stripTypeScriptTypes = (code, options) => {
  const from = performance.now();
  stripCalls += 1;
  try {
    return timed(code, options);
  } finally {
    stripMs += performance.now() - from;
  }
};
syncBuiltinESMExports();

// PACT-326: headState's answer, kept per repo with a fingerprint of every file in it, .git's HEAD, refs and index
// included: each file's path, size and change time. While the fingerprint is the same, nothing git reads has changed,
// so neither has its answer; any write, add, commit or checkout changes it and git runs again. A file changed at or
// after git's index was written could be changed again within the same clock tick with no new time, git's own "racy"
// case, so while any is, the answer is not kept. The cache lives in this harness only; the install's own checks are
// untouched.
const headStates = new Map(); // repo -> { print, state }
/** The fingerprint of a repo's tree: one line per file, path, size and change time in nanoseconds, objects left out. */
function treePrint(repo) {
  const lines = [];
  const index = statSync(join(repo, '.git', 'index'), { bigint: true, throwIfNoEntry: false });
  let racy = index === undefined;
  const walk = rel => {
    for (const e of readdirSync(join(repo, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (r === '.git/objects' || r === '.git/logs') continue;
      if (e.isDirectory()) walk(r);
      else {
        const s = statSync(join(repo, r), { bigint: true });
        lines.push(`${r} ${s.size} ${s.mtimeNs} ${s.ctimeNs}`);
        if (!r.startsWith('.git/') && index !== undefined && s.mtimeNs >= index.mtimeNs) racy = true;
      }
    }
  };
  walk('');
  return racy ? null : lines.join('\n');
}

/** HEAD's commit and whether the work tree is clean, from one git start or the harness's cache; null for a detached or unborn HEAD. */
function headState(repo) {
  const kept = headStates.get(repo);
  if (kept) {
    const now = treePrint(repo);
    if (now !== null && now === kept.print) return kept.state;
  }
  const state = headStateFromGit(repo);
  // Taken after git ran, since git status may refresh the index; a racy tree is not kept.
  const print = treePrint(repo);
  if (print === null) headStates.delete(repo);
  else headStates.set(repo, { print, state });
  return state;
}

function headStateFromGit(repo) {
  gitStarts += 1;
  const out = execFileSync('git', ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=normal'], { cwd: repo, encoding: 'utf8' });
  const recs = out.split('\0').filter(Boolean);
  const oid = /^# branch\.oid ([0-9a-f]{40})$/.exec(recs.find(r => r.startsWith('# branch.oid ')) ?? '');
  const head = recs.find(r => r.startsWith('# branch.head '));
  if (!oid || head === '# branch.head (detached)') return null;
  return { commit: oid[1], clean: recs.every(r => r.startsWith('# ')) };
}

/** The staged copy of `repo`'s clean `commit`, made once per test file. */
function stageFor(repo, commit) {
  // A commit names its tree and history, so repos built alike share one stage (PACT-326).
  const key = commit;
  let s = stages.get(key);
  if (s) return s;
  gitStarts += 2;
  const tree = execFileSync('git', ['ls-tree', '-r', '-z', '--full-tree', `${commit}^{tree}`], { cwd: repo, maxBuffer: 1 << 30 });
  const reachable = execFileSync('git', ['rev-list', commit], { cwd: repo, maxBuffer: 1 << 30 });
  const dir = join(sharedFolder(), `stage-${stages.size}`);
  for (const rec of tree.toString('utf8').split('\0')) {
    const rel = rec.split('\t')[1];
    if (rel && bootStaged(rel)) cpSync(join(repo, ...rel.split('/')), join(dir, ...rel.split('/')));
  }
  s = { dir, tree, reachable };
  stages.set(key, s);
  return s;
}

/** The environment the bootstrap gives the runner, from `env`, the install's own. */
function runnerEnv(env, cwd) {
  const out: Record<string, string> = {};
  for (const k of BOOT_KEEP.concat(BOOT_NPM_KEEP)) if (env[k] !== undefined) out[k] = env[k];
  if (env.CLAUDECODE !== undefined) out.CLAUDECODE = '1';
  if (env.CLAUDE_CODE_REMOTE !== undefined) out.CLAUDE_CODE_REMOTE = '1';
  out.PACT_INSTALL_CWD = cwd;
  return out;
}

/**
 * The bootstrap's identity step after a pass: for each provider the runner's line right before its pass names,
 * what the planted stand-in (IDENTITY_STAND_IN) does, with the environment the bootstrap gives the step.
 */
function identitySteps(lines, r, bootEnv, home) {
  const mark = lines.includes('CHECKS DONE') && lines.length > 1 ? BOOT_REFRESH_RE.exec(lines.at(-2)) : null;
  if (!mark) return;
  r.shown.pop(); // RESULT: pass, said after the steps
  const env = { ...Object.fromEntries(Object.entries(bootEnv).filter(([k, v]) => v !== undefined && !BOOT_REFRESH_DROP.test(k))), HOME: home, USERPROFILE: home };
  for (const provider of mark[1].split(',')) {
    writeFileSync(join(home, 'identity-runs'), JSON.stringify({ keys: Object.keys(env), home: env.HOME, userprofile: env.USERPROFILE, provider, script: 'gates/install-identity.mts' }) + '\n', { flag: 'a' });
    const fails = existsSync(join(home, 'identity-fails'));
    r.shown.push(...(fails ? [`REFUSED: agent identity (${provider}): planted.`, 'NEXT: planted.'] : [`agent identity (${provider}): planted`]));
    if (fails) {
      r.shown.push('RESULT: refused');
      r.code = 1;
      return;
    }
  }
  r.shown.push('RESULT: pass');
}

/** The bootstrap's relay over the runner's lines and exit code: what install() would print. */
function relayed(lines, code) {
  const shown = lines.filter(l => l !== 'CHECKS DONE' && !l.startsWith('IDENTITY: '));
  const last = lines.at(-1);
  if (code === 0 && last === 'RESULT: pass') return { code: 0, shown };
  if (last !== 'RESULT: refused') {
    const writing = lines.includes('CHECKS DONE');
    const staged = lines.includes('BACKUP STARTED') && !writing;
    shown.push(writing ? 'REFUSED: the install runner failed after it began writing; the home folder may hold part of this install.' : `REFUSED: the install runner did not end with a pass. ${staged ? BOOT_STAGED : 'Nothing was changed.'}`);
    shown.push(writing ? BOOT_PARTIAL : BOOT_AGAIN, 'RESULT: refused');
  }
  return { code: 1, shown };
}

/**
 * install() in this process (PACT-306): the same options and result, as a
 * promise. Falls back to install() where the real bootstrap is needed.
 */
export async function installInProcess(repo, home, { apply = false, path, env = {}, extra = [], script, cwd = repo }: InstallOptions = {}) {
  // Options whose effect lives in the bootstrap's own process (its git lookup and GIT_* checks, its temp
  // folder and home) take the real bootstrap.
  const own = path !== undefined || cwd !== repo || Object.keys(env).some(k => /^(GIT_|TMPDIR$|TEMP$|TMP$|HOME$|USERPROFILE$)/i.test(k));
  const state = script === undefined && !own ? headState(repo) : null;
  if (state === null || !state.clean) return install(repo, home, { apply, path, env, extra, script, cwd });
  path = [NODE_DIR, ...basePath()];
  const words = ['--home', home];
  if (apply) words.push('--apply', '--commit', apply === true ? state.commit : apply);
  words.push(...extra);
  const s = stageFor(repo, state.commit);
  const work = mkdtempSync(join(tmpdir(), 'pact-install-'));
  try {
    cpSync(s.dir, join(work, 'stage'), { recursive: true });
    writeFileSync(join(work, 'tree'), s.tree);
    writeFileSync(join(work, 'reachable'), s.reachable);
    // The identity step runs as the test repo's planted stand-in for the bootstrap's stepRun; a stage without it takes install().
    if (!readFileSync(join(s.dir, 'gates', 'install.mjs'), 'utf8').includes(IDENTITY_STAND_IN)) return install(repo, home, { apply, path, env, extra, script, cwd });
    const { run } = await import(pathToFileURL(join(work, 'stage', 'gates', 'install-run.mts')).href);
    let text = '';
    const code = await run({ argv: [work, state.commit, '0', '--', ...words], env: runnerEnv(envWith(path, env), cwd), write: t => { text += t; }, homedir });
    const lines = text.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const r = relayed(lines, code);
    if (r.code === 0) identitySteps(lines, r, envWith(path, env), resolve(home));
    const stdout = r.shown.map(l => `${l}\n`).join('');
    // A dry run that passed shows the hash its apply needs, so applyBoundInProcess need not run it again (PACT-371).
    const shown = !apply && r.code === 0 ? RENDERED_RE.exec(stdout) : null;
    if (shown) seenHashes.set(hashKey(repo, home, state.commit), shown[1]);
    return { code: r.code, stdout, stderr: '', out: stdout };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** applyBound() through installInProcess. */
export async function applyBoundInProcess(repo, home, { fresh = false, ...opts }: BoundOptions = {}) {
  const key = hashKey(repo, home, headState(repo)?.commit);
  const apply = hash => installInProcess(repo, home, { apply: true, ...opts, extra: [...(opts.extra ?? []), '--rendered-hash', hash] });
  const kept = fresh ? undefined : seenHashes.get(key);
  if (kept !== undefined) {
    const r = await apply(kept);
    if (!/^REFUSED: the hash given with --rendered-hash is not /m.test(r.stdout)) return r;
  }
  const hash = renderedHash(await installInProcess(repo, home, { ...opts, apply: false }));
  seenHashes.set(key, hash);
  return apply(hash);
}

const RENDERED_RE = /^ {2}rendered rules (?:file|of [a-z0-9, -]+, one hash over them all): sha256 ([0-9a-f]{64})\r?$/m;
/** The full rendered hash a dry run's Configuration block shows. */
export function renderedHash(r) {
  const m = RENDERED_RE.exec(r.stdout);
  assert.ok(m, r.out);
  return m[1];
}

// The rendered hash a dry run last showed, per key, in this test file's process.
const seenHashes = new Map();
let detectRels = null;

/**
 * What decides which hash is likely: the commit (the repo's path, with none), and in the home the
 * configuration, the blocks, the harnesses found and the ones recorded. It only
 * picks a hash to try: the install checks it, so a wrong pick costs a start.
 */
function hashKey(repo, home, commit = repo) {
  detectRels ??= JSON.parse(readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8')).map(h => h.detect.replace(/^~\//, ''));
  const at = rel => join(home, ...rel.split('/'));
  const config = at('.pact/config.json');
  const record = at('.pact/install.json');
  return JSON.stringify([
    commit,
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
export function applyBound(repo, home, { fresh = false, ...opts }: BoundOptions = {}) {
  const key = hashKey(repo, home, headState(repo)?.commit);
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
  const p = ['.mts', '.mjs'].map(end => join(root, 'gates', `${core}${end}`)).find(f => existsSync(f)) ?? '';
  const s = readFileSync(p, 'utf8');
  const head = 'export function check(argv) {';
  assert.equal(s.split(head).length, 2, `expected exactly one check() in gates/${core}`);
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
export function refused(r, says?) {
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
