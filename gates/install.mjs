#!/usr/bin/env node
// The install bootstrap (#153, S3), dry run by default:
//   node gates/install.mjs [--apply --commit <id>] [--rendered-hash <hash>]
//        [--home <path>] [--review-folder <path>] [--project-folder <path>]
// The only part of the install that runs from the working tree, so it stays
// small, imports only node: built-ins, uses only syntax Node 16 parses (an old
// Node still reaches the floor message) and reads no option but --home, only
// after the runner passed and asked for the identity step. It stages
// HEAD's files through one batched git read, each blob checked by its id, and
// starts the runner (gates/install-run.mts) from the stage, committed code only,
// with an allow-listed environment and a time limit. Every error becomes a
// fixed message.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FLOOR = '24.15'; // the lowest Node 24 the pact's packages take; equal to gates/shared.mts's NODE_FLOOR
const LIMIT_MS = 300000; // the runner's checks, until it prints CHECKS DONE (S5, control 3)
const WIN = process.platform === 'win32';
const FOLD = WIN || process.platform === 'darwin';
// Git variables that redirect the repository or its config. Their presence
// refuses, to show the shell is set up oddly; the real control is that no git
// call inherits them (KEEP below). The two agent identity sets empty in its
// sessions, where git reads nothing from them, count only with a value.
const GIT_REDIRECTS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT'];
const EMPTY_PASSES = ['GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT'];
// The only variables git and the runner get from the owner's environment.
const KEEP = ['PATH', 'SystemRoot', 'windir', 'HOME', 'USERPROFILE', 'TEMP', 'TMP', 'TMPDIR'];
// PACT-290: what the runner's npm needs beyond KEEP: its cache, config and proxy. The runner gets them; git never does. gates/deps.mts's NPM_ENV_KEYS, which a test holds equal.
const NPM_KEEP = ['APPDATA', 'LOCALAPPDATA', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'npm_config_cache', 'npm_config_registry', 'npm_config_userconfig', 'http_proxy', 'https_proxy', 'no_proxy'];
const SIGNALS = WIN ? ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] : ['SIGINT', 'SIGTERM', 'SIGHUP'];
// What a run that ends between the runner's BACKUP STARTED and CHECKS DONE says (#272, S9): core.STAGING_LEFT's words, which this file can't import.
const STAGED = '.pact/backups may hold a staging folder with a copy of your settings: check it and delete it; the next dry run names it.';

const say = s => process.stdout.write(`${s}\n`);
class Stop extends Error {}
let work = null;
let child = null;
let backupStarted = false;

// The next step each refusal names (PACT-209): fixed words on a NEXT: line straight after the REFUSED line.
const AGAIN = 'NEXT: run the install again; if it refuses the same way, stop and tell the owner.';
const CLONE = 'NEXT: check the clone with git status and git fsck; once it is whole, run the install again. If it refuses the same way, stop and tell the owner.';
const COMMIT = "NEXT: check out a commit whose CI passed, as docs/install.md says; this one holds a file the install doesn't take. If it is the latest, tell the owner.";
const TEMP = 'NEXT: check that the temp folder has room and may be written, then run the install again.';
const PARTIAL = 'NEXT: stop and tell the owner: the home folder may hold part of this install. docs/install.md, "Roll back to an older version", says how to put a backup back.';

/** @returns {never} */
function refuse(why, next = AGAIN, outcome) {
  say(`REFUSED: ${why} ${outcome || 'Nothing was changed.'}`);
  say(next);
  say('RESULT: refused');
  throw new Stop();
}

function cleanup() {
  try {
    if (work) rmSync(work, { recursive: true, force: true });
  } catch (e) {}
  work = null;
}

// Stops the runner and all it started: taskkill from System32 by full path on Windows, the process group elsewhere.
function killTree() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (WIN) spawnSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true });
    else process.kill(-child.pid, 'SIGKILL');
  } catch (e) {}
}

const allowEnv = (extra, keys = KEEP) => {
  const env = {};
  for (const k of keys) if (process.env[k] !== undefined) env[k] = process.env[k];
  return Object.assign(env, extra);
};
// PACT-186: the runner's gh environment gate and PATH source read whether this
// runs inside a Claude Code session, or Claude Code cloud, and its working
// folder: only the runner gets these, as a mark each, never git.
const sessionEnv = () => ({
  ...(process.env.CLAUDECODE !== undefined ? { CLAUDECODE: '1' } : {}),
  ...(process.env.CLAUDE_CODE_REMOTE !== undefined ? { CLAUDE_CODE_REMOTE: '1' } : {}),
  PACT_INSTALL_CWD: process.cwd(),
});
// PACT-287: after an apply with the agent-identity switch on, the runner's last
// line but one names its providers (install-identity-core.mts's identityStepMark,
// read with its IDENTITY_STEP_RE's pattern), and the bootstrap runs the identity step,
// gates/install-identity.mts from the stage, committed code only, once for each,
// in order. The step gets the owner's own environment, which gh needs to find
// their login, less gh's token, host and config keys (and NODE_OPTIONS), with
// HOME and USERPROFILE naming the home the apply wrote to; its stdout is
// relayed. It names the clone, whose origin picks the repository the
// installation read runs against. A test plants over stepRun.
const REFRESH_RE = /^IDENTITY: ((?:claude|codex|antigravity)(?:,(?:claude|codex|antigravity))*)$/;
const REFRESH_DROP = /^(GH_TOKEN|GITHUB_TOKEN|GH_HOST|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN|GH_DEBUG|DEBUG|GH_CONFIG_DIR|PACT_GH_.*|NODE_OPTIONS|HOME|USERPROFILE)$/i;
/** @param {string} home */
const refreshEnv = home => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !REFRESH_DROP.test(k))), HOME: home, USERPROFILE: home });
// The home the runner wrote to: --home as install-request.mts's parseArgs reads it, each valued option taking the next word.
const VALUED = ['--commit', '--rendered-hash', '--home', '--review-folder', '--project-folder', '--release'];
/** @param {string[]} argv */
function homeOf(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--home') return resolve(argv[i + 1]);
    if (VALUED.includes(argv[i])) i++;
  }
  return homedir();
}
/** @type {(node: string, script: string, env: Record<string, string | undefined>, home: string, provider: string, clone: string) => { error?: Error, status: number | null, stdout?: string | null }} */
let stepRun = (node, script, env, home, provider, clone) => spawnSync(node, [script, '--home', home, '--provider', provider, '--clone', clone], { env, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', windowsHide: true, timeout: 600000, maxBuffer: 1 << 24 });
// @@TEST-IDENTITY-HOOK@@
const sha1 = (kind, b) => createHash('sha1').update(`${kind} ${b.length}\0`).update(b).digest('hex');
const same = (a, b) => (FOLD ? a.toLowerCase() === b.toLowerCase() : a === b);

// Git found by walking PATH's full entries: never a bare name, which Windows looks up in the current folder first (S6, G2).
function findGit() {
  for (const raw of (process.env.PATH || '').split(delimiter)) {
    const dir = raw.replace(/^"(.*)"$/, '$1');
    const p = join(dir, WIN ? 'git.exe' : 'git');
    try {
      if ((WIN ? /^[A-Za-z]:[\\/]/.test(dir) : dir.charAt(0) === '/') && statSync(p).isFile() && (WIN || accessSync(p, constants.X_OK) === undefined)) return p;
    } catch (e) {}
  }
  return null;
}

// Everything that runs before committed code (S3, steps 1 to 9).
function main() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  const [least, leastMinor] = FLOOR.split('.').map(Number);
  if (major < least || (major === least && minor < leastMinor)) refuse(`the install needs Node ${FLOOR} or later; this is Node ${process.versions.node}.`, `NEXT: update Node to ${FLOOR} or later and run the install again.`);
  for (const k of GIT_REDIRECTS) if (process.env[k] !== undefined && !(process.env[k] === '' && EMPTY_PASSES.includes(k))) refuse(`${k} is set; it redirects git.`, 'NEXT: unset it in this shell and run the install again.');

  const self = fileURLToPath(import.meta.url);
  const repo = dirname(dirname(self));
  const gitPath = findGit();
  if (!gitPath) refuse('no git found on PATH.', 'NEXT: install git, or put its folder on PATH as a full path, and run the install again.');
  const gitEnv = allowEnv({ GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_CONFIG_NOSYSTEM: '1', GIT_OPTIONAL_LOCKS: '0' });
  // No git output is ever printed: each call's bytes are parsed here, and any
  // failure is one fixed refusal.
  const git = (args, input, okCodes) => {
    const r = spawnSync(gitPath, ['--no-replace-objects', '-c', 'core.fsmonitor=false', '-C', repo].concat(args), { cwd: repo, env: gitEnv, input: input || '', maxBuffer: 1 << 30, windowsHide: true, shell: false });
    if (r.error || (okCodes || [0]).indexOf(r.status) < 0) refuse('a git command failed.', CLONE);
    return r;
  };

  // The repo is this file's clone, by real path, never the working folder.
  const real = p => {
    try {
      return realpathSync.native(p);
    } catch (e) {
      return refuse('the repository folder could not be read.', CLONE);
    }
  };
  const top = real(git(['rev-parse', '--show-toplevel']).stdout.toString('utf8').trim());
  if (!same(top, real(repo)) || !same(real(self), join(top, 'gates', 'install.mjs'))) refuse('this script is not at gates/install.mjs in the root of its git repository.', 'NEXT: run node gates/install.mjs from the root of a full clone of the pact, as docs/install.md says.');

  // Never the network: a partial clone refuses, read from two config keys
  // alone, so no remote address is ever read.
  if (git(['config', '--get', 'extensions.partialclone'], null, [0, 1]).status === 0) refuse('this is a partial clone; the install reads every blob locally and never fetches.', 'NEXT: install from a full clone (git clone with no --filter), as docs/install.md says.');
  if (git(['config', '--name-only', '--get-regexp', '^remote\\..*\\.promisor$'], null, [0, 1]).stdout.length) refuse('this is a partial clone; the install reads every blob locally and never fetches.', 'NEXT: install from a full clone (git clone with no --filter), as docs/install.md says.');

  // The commit, once, and its tree from the commit object itself.
  const commit = git(['rev-parse', 'HEAD']).stdout.toString('utf8').trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) refuse('HEAD is not a commit the install reads.', CLONE);
  const body = git(['cat-file', 'commit', commit]).stdout;
  const treeLine = /^tree ([0-9a-f]{40})\n/.exec(body.toString('latin1'));
  if (sha1('commit', body) !== commit || !treeLine) refuse('the commit object is not the commit HEAD names.', CLONE);
  const listing = git(['ls-tree', '-r', '-z', '--full-tree', treeLine[1]]).stdout;

  // Every record, then the staged set's checks, before anything is written (S6, G7).
  const all = [];
  for (const rec of listing.toString('utf8').split('\0')) {
    if (rec === '') continue;
    const m = /^(\d{6}) (\w+) ([0-9a-f]{40})\t([\s\S]+)$/.exec(rec);
    if (!m) refuse('git listed the commit in a form the install does not read.', CLONE);
    all.push({ mode: m[1], type: m[2], id: m[3], rel: m[4] });
  }
  const staged = [];
  const folded = new Set();
  for (const e of all) {
    if (!(e.rel === 'AGENTS.md' || e.rel === 'docs/brand/scriptorium/scriptorium-mark.svg' || e.rel === 'examples/pact-config/builder.json' || (/^(builder|pact|gates|harnesses)\//.test(e.rel) && !/^gates\/((tests|mdlint|testlint|typecheck)\/|package(-lock)?\.json$)/.test(e.rel)))) continue;
    const shownRel = e.rel.replace(/[^A-Za-z0-9._/-]/g, '?');
    if (e.mode !== '100644' || e.type !== 'blob') refuse(`the commit holds ${shownRel} with file mode ${e.mode}; only plain files (100644) are installed.`, COMMIT);
    for (const seg of e.rel.split('/')) if (!/^[A-Za-z0-9._-]+$/.test(seg) || seg === '.' || seg === '..') refuse(`the commit holds a path with unsafe characters: ${shownRel}.`, COMMIT);
    if (folded.has(e.rel.toLowerCase())) refuse(`the commit holds two paths that differ only in case: ${shownRel}.`, COMMIT);
    folded.add(e.rel.toLowerCase());
    staged.push(e);
  }

  // Dirty paths, counted without git status, which can run a clean filter:
  // tracked files whose bytes are not their blob, the index against the
  // commit, and untracked paths (S3, step 5).
  const dirty = new Set();
  for (const e of all.filter(x => x.type === 'blob')) {
    const p = join(repo, ...e.rel.split('/'));
    let bytes = null;
    try {
      bytes = e.mode === '120000' && lstatSync(p).isSymbolicLink() ? Buffer.from(readlinkSync(p, 'buffer')) : readFileSync(p);
    } catch (err) {}
    if (!bytes || sha1('blob', bytes) !== e.id) dirty.add(e.rel);
  }
  for (const rel of git(['diff-index', '--cached', '--no-ext-diff', '--name-only', '-z', commit]).stdout.toString('utf8').split('\0')) if (rel) dirty.add(rel);
  for (const rel of git(['ls-files', '--others', '--exclude-standard', '--directory', '--no-empty-directory', '-z']).stdout.toString('utf8').split('\0')) if (rel) dirty.add(rel);

  // One work folder (0700 on Unix) for the stage and every output, removed on every exit.
  try {
    work = mkdtempSync(join(tmpdir(), 'pact-install-'));
    mkdirSync(join(work, 'stage'));
    writeFileSync(join(work, 'tree'), listing, { flag: 'wx' });
  } catch (e) {
    refuse('the work folder could not be made in the temp folder.', TEMP);
  }
  writeFileSync(join(work, 'reachable'), git(['rev-list', commit]).stdout, { flag: 'wx' });
  const stage = join(work, 'stage');
  const out = git(['cat-file', '--batch'], `${staged.map(e => e.id).join('\n')}\n`).stdout;
  let pos = 0;
  for (const e of staged) {
    const nl = out.indexOf(10, pos);
    const head = nl < 0 ? null : /^([0-9a-f]{40}) blob (\d+)$/.exec(out.toString('latin1', pos, nl));
    if (!head || head[1] !== e.id) refuse('a blob the commit names could not be read.', CLONE);
    const bytes = out.subarray(nl + 1, nl + 1 + Number(head[2]));
    pos = nl + 2 + bytes.length;
    if (bytes.length !== Number(head[2]) || out[pos - 1] !== 10 || sha1('blob', bytes) !== e.id) refuse(`the bytes read for ${e.rel} are not its blob.`, CLONE);
    try {
      const dest = join(stage, ...e.rel.split('/'));
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes, { flag: 'wx' });
    } catch (err) {
      refuse('the stage could not be written.', TEMP);
    }
  }

  const runner = join(stage, 'gates', 'install-run.mts');
  if (!existsSync(runner)) refuse('the commit holds no install runner (gates/install-run.mts).', COMMIT);

  // The runner: committed code only, with no exec options, an allow-listed
  // environment, its own process group on Unix, and the command line as typed.
  const args = [runner, work, commit, String(dirty.size), '--'].concat(process.argv.slice(2));
  child = spawn(process.execPath, args, { cwd: stage, env: allowEnv(sessionEnv(), KEEP.concat(NPM_KEEP)), stdio: ['ignore', 'pipe', 'pipe'], detached: !WIN, windowsHide: true });
  let timedOut = false;
  let checksDone = false;
  /** @type {string | null} */
  let last = null;
  /** @type {string | null} */
  let before = null;
  // A RESULT: pass is shown once the next line comes or the run ends, so a failed refresh can end the run instead.
  let held = false;
  let partial = '';
  const timer = setTimeout(() => {
    timedOut = true;
    killTree();
  }, LIMIT_MS);
  // Only the runner's stdout is relayed; its stderr is drained, never shown. The refresh line is never shown.
  const relay = line => {
    backupStarted = line === 'BACKUP STARTED' || (backupStarted && line !== 'CHECKS DONE');
    if (line === 'CHECKS DONE') {
      checksDone = true;
      clearTimeout(timer);
      return;
    }
    if (held) say('RESULT: pass');
    before = last;
    last = line;
    held = line === 'RESULT: pass';
    if (!held && !REFRESH_RE.test(line)) say(line);
  };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    const lines = (partial + chunk).split('\n');
    partial = lines.pop();
    lines.forEach(relay);
  });
  child.stderr.resume();
  child.on('error', () => {});
  child.on('close', code => {
    clearTimeout(timer);
    if (partial) relay(partial);
    // ADR 0032's control 4: a pass is exit 0 and a last line of exactly RESULT: pass.
    const ok = !timedOut && code === 0 && last === 'RESULT: pass';
    if (held && !ok) say('RESULT: pass');
    // PACT-287: the identity step, only on the runner's own whole stdout line right before its pass, after its writes.
    const mark = ok && checksDone && before !== null ? REFRESH_RE.exec(before) : null;
    for (const provider of mark ? mark[1].split(',') : []) {
      const home = homeOf(process.argv.slice(2));
      const r = stepRun(process.execPath, join(work, 'stage', 'gates', 'install-identity.mts'), refreshEnv(home), home, provider, repo);
      const shown = String(r.stdout || '').split(/\r?\n/).filter(l => l !== '');
      shown.forEach(l => say(l));
      if (r.error || r.status !== 0) {
        if (!shown.some(l => l.indexOf('NEXT: ') === 0)) {
          say(`REFUSED: the identity step for ${provider} failed after the install wrote its files.`);
          say('NEXT: run the install again; if it refuses the same way, tell the owner, who can turn agent-identity off and apply.');
        }
        say('RESULT: refused');
        process.exitCode = 1;
        cleanup();
        return;
      }
    }
    if (ok) say('RESULT: pass');
    if (timedOut) say(`REFUSED: the install's checks did not finish within ${LIMIT_MS / 1000} s. ${backupStarted ? STAGED : 'Nothing was changed.'}`), say(AGAIN);
    else if (!ok && last !== 'RESULT: refused') say(checksDone ? 'REFUSED: the install runner failed after it began writing; the home folder may hold part of this install.' : `REFUSED: the install runner did not end with a pass. ${backupStarted ? STAGED : 'Nothing was changed.'}`), say(checksDone ? PARTIAL : AGAIN);
    if (!ok && (timedOut || last !== 'RESULT: refused')) say('RESULT: refused');
    process.exitCode = ok ? 0 : 1;
    cleanup();
  });
}

const stop = () => {
  killTree();
  cleanup();
};
for (const sig of SIGNALS) process.on(sig, () => process.exit((backupStarted && (say(`REFUSED: the install was stopped by a signal. ${STAGED}`), say('NEXT: check the staging folder as the line above says, then run the dry run again.'), say('RESULT: refused')), stop(), 1)));
process.on('exit', stop);
try {
  main();
} catch (e) {
  if (!(e instanceof Stop)) {
    say('REFUSED: the install bootstrap failed. Nothing was changed.');
    say(AGAIN);
    say('RESULT: refused');
  }
  process.exitCode = 1;
  cleanup();
}
