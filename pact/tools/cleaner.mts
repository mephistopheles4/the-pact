#!/usr/bin/env node
// The cleaner (#438). It removes leftover worktrees under .claude/worktrees/
// and their local branches with its own fixed git commands, so no shell text
// has to be read to tell a removal apart.
//
//   node cleaner.mjs show   [--recoverable] [--repo <dir>] [--worktree <name>]...
//   node cleaner.mjs remove [--recoverable] [--repo <dir>] [--worktree <name>]... [--yes <tag>[,<tag>]...] [--override <folder>=<tag>[,...]]
//   (remove needs --yes, --override or both)
//
// show names back each candidate with what it holds and ends its block with a
// tag over everything it read. remove reads everything again and removes a
// candidate only when its fresh tag is in --yes: `git worktree remove`, then,
// only when git exited 0 and the folder is gone, its branch. It never
// touches a stash, a remote or anything it did not name, and keeps a worktree
// that is in use or holds commits found nowhere else on a detached head. A
// lock Claude Code wrote for a stopped background session (#492) is unlocked
// just before its removal and put back if git refuses; any other lock stands.
//
// The branch (PACT-267). One a worktree, rebase or bisect uses stays: that is
// asked first, in any letter case where the file system folds case (PACT-268).
// Then `git branch -d` runs. When git refuses, the branch still goes if a
// remote-tracking ref holds its tip and no worktree, rebase or bisect uses it, with `git update-ref -d <ref> <tip>`, which git
// refuses once the ref has moved. Otherwise it stays, with the reason, and the
// worktree counts as removed. show also offers each `worktree-*` branch left
// with no worktree (stranded), by tag, when a remote-tracking ref holds its tip.
//
// A status file holds nothing once its process is provably gone (PACT-267): it is
// named for its pid, its pidDomain is the cleaner's own, so that pid means the
// same here (but on macOS, where it names no machine, so another Mac sharing
// the home folder matches too), and signal 0 finds no such process. Any doubt
// keeps the worktree.
//
// A finished background session (PACT-80) is one whose status file says kind
// "bg", status "idle", an 8-hex jobId that opens its sessionId, a positive pid
// and a file named <pid>.json; anything else is live and keeps its worktree in
// use. A worktree held by exactly one finished session, whose lock is that
// session's own (`claude session <folder> (pid <n>)`, n its pid), is read on
// as free, and its tag covers the [jobId, pid] pair. Any other worktree a
// finished session holds stays in use. remove then, in this order: leaves it
// when git would refuse (yes path), reads the session again, runs
// `claude stop <jobId>` (claude by its absolute path, no shell, 30 s), waits up
// to 15 s until no status file names the folder and the stopped pid is not
// alive, reads the folder once more and leaves it if anything changed, and
// only then removes as it does for any worktree. With no claude
// found, the cleaner stops nothing and the worktree stays in use.
//
// The session (PACT-36). A worktree's background session is the one
// job whose ~/.claude/jobs/<short>/state.json names the folder as its
// worktreePath, matched at read time; the job joins the tag. After a worktree
// is counted removed, remove runs `claude agents --json --all` once, and for
// each job whose entry says done or stopped, whose branch git no longer
// lists, with nothing at its folder again, `claude rm <short>` (claude by its absolute path, no shell, its output discarded, 30 s). A job
// whose worktree is already gone gets its own block and tag. Any doubt leaves
// the session on the list, named with a fixed reason, and never sets the exit.
//
// Commits found nowhere else on a branch (PACT-494) stay on it: the branch is
// never deleted. A yes takes the folder, unless a soft risk (below), a
// submodule, an edit git is told not to check or a failed read is there too.
//
// The override (#523) is the one way past a refusal to remove a worktree, but
// for settled submodules (below). A soft risk (changed or untracked files, a
// lock that is not a stopped session's) gets a warning naming what is lost, an undo line with
// full hashes, and a 16-hex override tag, and remove --override
// <folder>=<tag> takes only a pair whose folder and fresh tag match. It reads
// the folder once more before lifting a lock, lifts any lock, and passes
// --force at most once, in a `git worktree remove`, only when changed or
// untracked files were listed; never -f, -D or --delete. A hard keep (in use,
// a link, a submodule, edits git is told not to check, a read that failed)
// gets no override tag. A session passes it only on the owner's own words in
// chat; remove's lines go to chat only. Every git call carries the pins that
// keep a setting from hiding an untracked file or an edit.
//
// A settled submodule (PACT-175). Without --recoverable, a worktree
// whose populated submodules are all settled gets a yes tag: no lock but a
// stopped session's, each git folder in the admin folder's modules and walked
// before git reads it, the worktree clean, and in each submodule every commit
// on a remote-tracking ref, nothing hidden and nothing changed or untracked.
// remove reads the folder once more, then passes --force once, which git
// refuses on a locked worktree.
//
// --recoverable (#446) also keeps a worktree
// whose removal could lose what git does not hold, or run a program: ignored
// files or links, a filter a session could have set, a populated submodule,
// or edits git is told not to check. It needs git 2.45.
//
// Output is fixed words, names relative to .claude/worktrees/ or the
// worktree, branch names, short hashes, stash refs and counts, every name
// escaped. git's own output is never printed, but for one line when git refuses
// to remove a worktree or delete a branch (PACT-170): its last fatal line, paths made relative, any URL
// credential dropped, cut to 300 characters, escaped and quoted. Package links
// (inside node_modules, leading inside the worktree, read without a stat or a
// real-path call) don't keep a worktree in the default mode; remove unlinks
// each before git runs. The last line is a RESULT line:
//   0  RESULT: shown <n> <tags>              or  removed <r> left 0 changed 0
//   1  RESULT: removed <r> left <l> changed <c>
//   2  RESULT: refused <count>     a usage fault; nothing run, with a NEXT: line
//                                  of fixed words for each rule refused
//   4  RESULT: unavailable         git missing or too old (2.36, or 2.45 with
//                                  --recoverable), a linked folder, the
//                                  sessions check failed, a read failed, or a
//                                  home folder it can't write, as in Codex's
//                                  sandbox, a repository that opens a
//                                  network path, or a git folder that is no
//                                  whole .git (each with a NEXT: line)
//
// show ends, when it has tags, with how to use them (HOW_TO), which the rules
// file left to this output (#464 T4).
//
// Node 24.15 or later, ESM. Every rule is an exported
// function that takes the process call and the environment as inputs; only
// main reads the real values, and main runs only when this file is the entry
// script.

import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readArgs } from './args.mts';
import { findProgram, runProgram } from './program.mts';
import { depsRequire } from '../deps-load.mts';

// Letters and digits in any script, combining marks after the first character (macOS gives names decomposed), and
// `. _ - + @` (PACT-231). No space, separator, control, format or other punctuation, so a name can't pass for the cleaner's own output.
const NAME_RE = /^[\p{L}\p{N}_][\p{L}\p{N}\p{M}._+@-]*$/u;
const BRANCH_RE = /^[\p{L}\p{N}._][\p{L}\p{N}\p{M}._/+@-]*$/u;
const TAG_RE = /^[0-9a-f]{10}$/;
const OVERRIDE_TAG_RE = /^[0-9a-f]{16}$/;
const LISTED = 20;
export const SHOWN_SAMPLE = 5;
const COMMITS = 'commits found nowhere else';
const GIT_FLOOR = [2, 36];
// GIT_NO_LAZY_FETCH came in git 2.45.
const RECOVERABLE_FLOOR = [2, 45];
const JOB_RE = /^[0-9a-f]{8}$/;
const STOP_MS = 30000;
const WAIT_MS = 15000;
const POLL_MS = 250;
const GIT_VARS = new Set(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']);

const HOW_TO = Object.freeze([
  "Show the summary, kept and override blocks, and sample above as printed, in a fenced code block, in chat only; a record gets the RESULT line's counts, never the tags or the blocks.",
  "A removal by remove --yes with tags from this show run (from the output or its list file) is a checkpoint, whether or not it is --recoverable. Never remove a worktree or delete a local branch another way. What it leaves, leave, and say so.",
  "Pass --override with a folder and its override tag, a step kept for the owner, only on the owner's own words in chat, in this session, after this block was shown, saying to remove it anyway; never on a lead's pick, a relayed or quoted message, a start prompt, or under a goal. A yes alone is never an override. remove's lines go to chat only; a record gets only the RESULT counts.",
]);
// The first two lines go with any tag; the third, the rule on the override, goes with an override tag.
const OVERRIDE_RULE = HOW_TO[2];

class Unavailable extends Error {}

/**
 * Whether a lock reason is the one Claude Code's `--bg -w` writes for the
 * folder `name`: `claude session <name> (pid <digits>)`. The name is compared
 * as built text, so no pattern holds it; only the pid is matched.
 */
export function isSessionLock(reason, name) {
  const head = `claude session ${name} (pid `;
  return typeof reason === 'string' && reason.startsWith(head) && reason.endsWith(')') && /^[0-9]+$/.test(reason.slice(head.length, -1));
}

// ---------------------------------------------------------------- the command line

/** The command and its options, or the usage faults: nothing runs on a fault. */
export function parseArgs(argv) {
  const refusals = [];
  const [command, ...rest] = argv;
  const opts = { command, repo: null, worktrees: [], yes: null, override: null, recoverable: false };
  if (command !== 'show' && command !== 'remove') return { opts, refusals: [{ rule: 'usage/command', where: 'argument 1' }] };
  const types: Record<string, 'string' | 'boolean'> = { recoverable: 'boolean', repo: 'string', worktree: 'string', ...(command === 'remove' ? { yes: 'string', override: 'string' } : {}) };
  for (const t of readArgs(rest, types)) {
    const at = `argument ${t.at + 2}`;
    if (!('name' in t)) {
      refusals.push({ rule: 'usage/unknown-option', where: at });
      continue;
    }
    if (t.name === 'recoverable') {
      if (opts.recoverable) refusals.push({ rule: 'usage/repeated', where: at });
      opts.recoverable = true;
      continue;
    }
    const { name, value } = t;
    if (value === undefined) refusals.push({ rule: 'usage/value', where: at });
    else if (name === 'worktree') {
      if (NAME_RE.test(value)) opts.worktrees.push(value);
      else refusals.push({ rule: 'usage/worktree-name', where: at });
    } else if (opts[name] !== null) refusals.push({ rule: 'usage/repeated', where: at });
    else if (name === 'repo') opts.repo = value;
    else if (name === 'override') {
      // Each pair is a folder and its tag, split at the last `=`; a pair with no `=` has an empty folder.
      const pairs = value.split(',').map(p => {
        const eq = p.lastIndexOf('=');
        return { folder: eq < 0 ? '' : p.slice(0, eq), tag: eq < 0 ? p : p.slice(eq + 1) };
      });
      const badTag = pairs.some(p => !OVERRIDE_TAG_RE.test(p.tag));
      const badName = pairs.some(p => !NAME_RE.test(p.folder));
      if (badTag) refusals.push({ rule: 'usage/tag', where: at });
      if (badName) refusals.push({ rule: 'usage/override-name', where: at });
      if (!badTag && !badName) opts.override = pairs;
    } else {
      const tags = value.split(',');
      if (tags.every(tag => TAG_RE.test(tag))) opts.yes = tags;
      else refusals.push({ rule: 'usage/tag', where: at });
    }
  }
  if (command === 'remove' && opts.yes === null && opts.override === null && !refusals.some(r => r.rule === 'usage/tag' || r.rule === 'usage/override-name')) refusals.push({ rule: 'usage/yes-missing', where: 'option --yes' });
  return { opts, refusals };
}

// ---------------------------------------------------------------- output

const cp = String.fromCodePoint;
const ESCAPED_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Zs}\\"]/gu;

/**
 * A name as printed, in one pass: a backslash doubled, a quote escaped when
 * the name goes in quotes, and every control, separator, format or
 * direction character but the space as \u{hex}.
 */
export function esc(s, inQuotes = false) {
  return s.replace(ESCAPED_RE, ch => {
    if (ch === ' ') return ' ';
    if (ch === '\\') return '\\\\';
    if (ch === '"') return inQuotes ? '\\"' : '"';
    return `\\u{${ch.codePointAt(0).toString(16)}}`;
  });
}

// The bidi controls, held as code points so this file carries none itself.
const BIDI = [cp(0x202a), cp(0x202e), cp(0x2066), cp(0x2069)];
if (!BIDI.every(ch => esc(ch) !== ch)) throw new Error('the escape table misses a direction character');

// ---------------------------------------------------------------- git

/** git's absolute path from PATH's absolute entries (program.mts), or null. */
export function findGit(env, platform = process.platform) {
  return findProgram('git', { env, platform });
}

/**
 * claude from PATH's absolute entries, as the file to run and the arguments that go first; or null. On Windows a
 * claude.exe on any entry comes first, then npm's claude.cmd, which runProgram runs through cmd.exe.
 */
export function findClaude(env, platform = process.platform) {
  const file = findProgram('claude', { env, platform, exts: ['.EXE', '.CMD'] });
  return file ? { file, args: [] } : null;
}

/** The environment git runs with: the caller's, without the four variables that point git elsewhere. */
export function gitEnv(env) {
  return Object.fromEntries(Object.entries(env ?? {}).filter(([k, v]) => typeof v === 'string' && !GIT_VARS.has(k.toUpperCase())));
}

/**
 * A git runner: git by its absolute path, no shell, from an empty folder,
 * with the fixed flags, an empty hooks folder and, on every call, the pins
 * that keep a setting from hiding an untracked file or an edit. No call
 * fetches a missing object (PACT-350): the cleaner asks no remote for
 * anything, so git 2.45 is told not to, and any git may use no transport.
 * `spawn` stands in for the process call in tests. Returns
 * { ok, stdout }; git's stderr is dropped.
 */
export function makeGit({ git, env, cwd, hooks, spawn = spawnSync }) {
  // `none` is no transport's name, so the list allows none.
  const clean = { ...gitEnv(env), GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' };
  // Untracked files and stat trust are pinned on every call (#523), so no setting hides an untracked file from the
  // cleaner or from git's own check, or makes an edited file read as clean.
  const pins = ['-c', 'status.showUntrackedFiles=normal', '-c', 'core.checkStat=default', '-c', 'core.trustctime=true'];
  return (dir, args) => {
    // git looks for a repository in `dir` alone: no higher, and never one not named .git (git 2.38), which a clone can
    // carry (PACT-350). A folder name holding the list's separator can't be given as a limit. No clone carries a path
    // through a .git folder, and a submodule's git folder there is one git would refuse too.
    const bare = dir.split(/[\\/]/).includes('.git') ? [] : ['-c', 'safe.bareRepository=explicit'];
    const above = dirname(dir);
    const here = above.includes(delimiter) ? clean : { ...clean, GIT_CEILING_DIRECTORIES: above };
    const r = spawn(git, ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false', '-c', `core.hooksPath=${hooks}`, ...pins, ...bare, '-C', dir, ...args], { cwd, env: here, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
    return { ok: !r.error && r.status === 0, stdout: typeof r.stdout === 'string' ? r.stdout : '', stderr: typeof r.stderr === 'string' ? r.stderr : '' };
  };
}

const SAID_MAX = 300;

/**
 * The one line of git's own words a refused removal prints (PACT-170): the
 * last stderr line that starts `fatal:` (git's own die comes last), else the
 * last that starts `error:`, else the first with text; each known absolute
 * path and the home folder made relative, a URL's `user:password@` dropped,
 * cut to 300 characters, then escaped and quoted as a file name is.
 */
export function gitSaid(stderr: string | undefined, paths: [string, string][], platform: string = process.platform) {
  const lines = (stderr ?? '').split(/\r?\n/);
  // git's own `die` comes last, after any line a child status, a filter or a fetch wrote.
  const last = (re: RegExp) => lines.findLast(l => re.test(l));
  let line = last(/^fatal:/) ?? last(/^error:/) ?? lines.find(l => l.trim() !== '');
  if (line === undefined) return '  git said nothing';
  const flags = FOLDS(platform) ? 'gi' : 'g';
  // The worktree's and the main worktree's paths first, then the home folder as a backstop.
  for (const [abs, rel] of [...paths, [homedir(), '~']]) {
    if (!abs) continue;
    for (const form of new Set([abs, abs.replace(/\\/g, '/'), abs.replace(/\//g, '\\')])) {
      line = line.replace(new RegExp(form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags), rel);
    }
  }
  // A credential written into a remote URL never prints.
  line = line.replace(/([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/\s@]*@/g, '$1');
  if (line.length > SAID_MAX) line = `${line.slice(0, SAID_MAX)}...`;
  // Beyond what every name gets, every character outside ASCII, so no lookalike quote, mark or selector in outside
  // text can seem to close the line's quotes.
  const shown = esc(line, true).replace(/[^\x00-\x7F]/gu, (ch: string) => `\\u{${ch.codePointAt(0)?.toString(16)}}`);
  return `  git said: "${shown}"`;
}

/** A read that must succeed: its stdout, or the run is unavailable. */
const read = (git, dir, args) => {
  const r = git(dir, args);
  if (!r.ok) throw new Unavailable('a read failed');
  return r.stdout;
};

/** The records of `git worktree list --porcelain -z`. */
export function parseWorktrees(out) {
  const records: Record<string, string>[] = [];
  let cur = null;
  for (const line of out.split('\0')) {
    if (line === '') {
      cur = null;
      continue;
    }
    if (cur === null) records.push((cur = {}));
    const at = line.indexOf(' ');
    const [key, value] = at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at + 1)];
    cur[key] = value;
  }
  return records.filter(r => typeof r.worktree === 'string');
}

/** The entries of `git status --porcelain=v1 -z`, sorted into changed, untracked and ignored. */
export function parseStatus(out) {
  const lists = { changed: [], untracked: [], ignored: [] };
  for (const e of out.split('\0')) {
    if (e.length < 4) continue;
    const code = e.slice(0, 2);
    (code === '??' ? lists.untracked : code === '!!' ? lists.ignored : lists.changed).push(e.slice(3));
  }
  return lists;
}

// ---------------------------------------------------------------- the reads

const fold = (p, platform) => (platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
// Two separators open a network or device path; resolving one on Windows can
// contact its host. A device prefix before a drive letter is a local path.
const NET_RE = /^[\\/]{2}/;
// An NT path (`\??\UNC\host\share`, `\??\GLOBALROOT\Device\Mup\...`) opens a share too; one naming a drive is local.
const NT_RE = /^[\\/]\?\?[\\/](?![A-Za-z]:)/;
const DEVICE_DRIVE_RE = /^[\\/]{2}[?.][\\/](?=[A-Za-z]:)/;
const local = p => p.replace(DEVICE_DRIVE_RE, '');

// A path under an autofs root mounts from the host named in it (#442). On
// Windows /net is a plain folder and none counts. On macOS /net and
// /Network/Servers count, in any case. Elsewhere /net counts, as written.
const AUTOFS_RE = /^\/net(?:\/|$)/;
const AUTOFS_MAC_RE = /^\/(?:net|network\/servers)(?:\/|$)/i;

/** Whether reading `p` could reach another host: a network path, or an autofs path under /net (macOS: also /Network/Servers). */
const remote = (p, platform) => NET_RE.test(local(p)) || NT_RE.test(p) || (platform === 'darwin' ? AUTOFS_MAC_RE.test(p) : platform !== 'win32' && AUTOFS_RE.test(p));

/**
 * Whether a link target, as `readlink` returned it, may be followed (#442).
 * It is checked on the raw string, before any resolve(), which would turn
 * `\??\GLOBALROOT\Device\Mup\h\s` into a drive path that looks local. On
 * Windows only a drive-absolute path, or a relative one with no drive letter,
 * is plain; elsewhere any target but one with two leading separators is.
 */
export function plainTarget(t, platform) {
  const s = local(t);
  if (platform === 'win32') return /^[A-Za-z]:[\\/]/.test(s) || !/^[\\/]|^[A-Za-z]:/.test(s);
  return !NET_RE.test(t);
}

// What the walk returns for a remote path and for any doubt alike: compare the path as written.
const REMOTE = 'remote';
// The walk's other doubts: a folder that can't be listed, a name two entries share, too many links or steps.
const DOUBT = 'doubt';
const MAX_HOPS = 40;
const MAX_STEPS = 4096;
const FOLDS = platform => platform === 'win32' || platform === 'darwin';

/**
 * The physical folder a path reaches, found without opening, probing or
 * resolving a part before its parent's listing has shown it is not a link
 * (#442). A part the listing does not show is never touched: on Windows a
 * name it hides (an 8.3 short name, a trailing dot) can open a junction, and
 * lstat on a junction to a network path can follow its target (it threw
 * ENOENT on Windows, as a failed lookup would, #442 C15). So the walk's own
 * code calls no lstat, stat, realpath or access (Node may lstat, on POSIX, an
 * entry whose type comes back unknown): `io.readdir` lists a folder and
 * `io.readlink` reads a link the listing showed. Returns REMOTE for a path
 * that reaches another host, DOUBT for one it can't tell, or
 * `{ real, rest }`: the folder reached, and the parts left unwalked. After
 * REMOTE or DOUBT a path is compared as written.
 */
function walk(p, platform, io) {
  const split = s => s.split(platform === 'win32' ? /[\\/]/ : '/').filter(Boolean);
  const { root } = parse(p);
  const todo = split(p.slice(root.length));
  let cur = root;
  let hops = 0;
  for (let steps = 0; todo.length; ) {
    if (++steps > MAX_STEPS) return DOUBT;
    const part = todo.shift();
    if (part === '.') continue;
    if (part === '..') {
      cur = dirname(cur); // cur is always physical, so this is the physical parent
      continue;
    }
    if (remote(join(cur, part), platform)) return REMOTE;
    const unwalked = { real: cur, rest: [part, ...todo], hops };
    let list;
    try {
      list = io.readdir(cur, { withFileTypes: true });
    } catch (e) {
      return e?.code === 'ENOENT' || e?.code === 'ENOTDIR' ? unwalked : DOUBT;
    }
    let entry = list.find(e => e.name === part);
    if (!entry && FOLDS(platform)) {
      const same = list.filter(e => e.name.toLowerCase() === part.toLowerCase());
      if (same.length > 1 || same[0]?.isSymbolicLink()) return DOUBT;
      entry = same[0];
    }
    if (!entry) return unwalked; // nothing touches the unshown name
    if (entry.isSymbolicLink()) {
      if (++hops > MAX_HOPS) return DOUBT;
      let target;
      try {
        target = io.readlink(join(cur, entry.name));
      } catch {
        return DOUBT;
      }
      if (!plainTarget(target, platform) || remote(target, platform)) return REMOTE;
      const t = local(target);
      const { root: tr } = parse(t);
      todo.unshift(...split(t.slice(tr.length)));
      if (tr) cur = tr; // an absolute target restarts at its root; a relative one starts in the link's folder
    } else if (entry.isDirectory()) {
      cur = join(cur, entry.name); // the entry's own name, so the next listing opens what was checked
    } else {
      return unwalked; // a file, a device or an unknown type is never gone into
    }
  }
  return { real: cur, rest: [], hops };
}

/**
 * A path's real path, so one reached through a link compares equal: the
 * physical folder the walk reached, resolved, with the unwalked rest joined
 * on. A path that is remote, or reaches a remote path through a link or a
 * chain of links, is never resolved on disk. `rp` stands in for the real-path
 * call in tests, `io` for the listing and link reads. The real-path call runs
 * only on a folder a listing showed (or the path's root), never on a part no
 * listing showed.
 */
export function realOf(p, rp = realpathSync.native, platform = process.platform, io = { readdir: readdirSync, readlink: readlinkSync }) {
  const given = resolve(local(p));
  if (remote(p, platform) || remote(given, platform)) return given;
  // The walk takes the path as written, so a `..` after a link is its physical parent.
  const start = local(p);
  const w = walk(isAbsolute(start) ? start : `${process.cwd()}${sep}${start}`, platform, io);
  if (w === REMOTE || w === DOUBT) return given;
  try {
    return join(rp(w.real), ...w.rest);
  } catch {
    return given;
  }
}

/**
 * Whether `p` opens a network path, by its text or through a link, found without touching the host (PACT-350). A path
 * the walk can't tell counts too where names fold, since another spelling can hide a link: a doubt, or on Windows a
 * part no listing shows that looks like a short name or ends in a dot or a space. With `whole`, on Windows, so does
 * any path not there to its end.
 */
function reachesShare(p: string, platform: string, whole: boolean = false) {
  if (remote(p, platform) || remote(resolve(local(p)), platform)) return true;
  const start = local(p);
  const w = walk(isAbsolute(start) ? start : `${process.cwd()}${sep}${start}`, platform, { readdir: readdirSync, readlink: readlinkSync });
  if (w === REMOTE) return true;
  if (w === DOUBT) return FOLDS(platform);
  return platform === 'win32' && (whole ? w.rest.length > 0 : w.rest.some(part => /~\d|[. ]$/.test(part)));
}

const ON_SHARE = 'repo/network';
const UNSETTLED = 'repo/search';
const POINTER_BYTES = 2 ** 20;

/**
 * The repository git would find from `start`, found once, here, from plain files and with no git run (PACT-350), so the
 * plain forms of a network path in those files never reach git: on Windows, opening one sends its host the owner's sign-in. The search goes up from
 * the real folder to the first `.git`, and git is then run from that folder alone and told to look no higher
 * (`makeGit`). Whatever git might read another way is refused, not worked out: a `.git` that is no whole repository,
 * which git passes over, and a git folder not named `.git`, which a clone can carry with its own config. `GIT_DIR`
 * would skip the search too, but with it set git no longer refuses a repository another user owns.
 * It holds for no hand-made or damaged git folder: a config include, an alternates file, a link inside it, a record's
 * own `commondir`, the main worktree's own files when the search starts in a linked one, and a HEAD git would reject
 * aren't checked (docs/threat-model.md).
 * Returns the folder, or why there is none: a key of NEXT_FOR, or null when no repository is there.
 */
function findRepo(start: string, platform: string): { top: string } | { why: string | null } {
  /** The entry `name` of `dir` by a listing alone, since an lstat on a junction can follow it; `odd` when names clash. */
  const entry = (dir, name) => {
    const same = readdirSync(dir, { withFileTypes: true }).filter(e => (FOLDS(platform) ? e.name.toLowerCase() === name.toLowerCase() : e.name === name));
    return same.length ? { e: same[0], odd: same.length > 1 || same[0].name !== name } : null;
  };
  /** A pointer file's one line; null when there is none, undefined when it can't be settled. */
  const line = (dir, name) => {
    const at = entry(dir, name);
    if (!at) return null;
    if (at.odd || !at.e.isFile() || lstatSync(join(dir, name)).size > POINTER_BYTES) return undefined;
    const text = readFileSync(join(dir, name), 'utf8').replace(/[\r\n]+$/, '');
    return text === '' || /[\r\n\0]/.test(text) ? undefined : text;
  };
  let dir;
  try {
    dir = realpathSync.native(start);
  } catch {
    return { why: null };
  }
  if (remote(dir, platform)) return { why: ON_SHARE };
  try {
    for (; ; dir = dirname(dir)) {
      const dot = entry(dir, '.git');
      if (dot) {
        if (dot.odd) return { why: UNSETTLED };
        let gitDir = join(dir, '.git');
        if (dot.e.isFile()) {
          const text = line(dir, '.git');
          if (!text?.startsWith('gitdir: ')) return { why: UNSETTLED };
          const target = text.slice('gitdir: '.length);
          if (remote(target, platform)) return { why: ON_SHARE };
          gitDir = resolve(dir, target);
        }
        if (reachesShare(gitDir, platform, true)) return { why: ON_SHARE };
        const shared = line(gitDir, 'commondir');
        if (shared === undefined) return { why: UNSETTLED };
        if (shared !== null && (remote(shared, platform) || reachesShare(resolve(gitDir, shared), platform, true))) return { why: ON_SHARE };
        const common = shared === null ? gitDir : resolve(gitDir, shared);
        // What git asks of a git folder before it takes it; without all three it goes on up.
        if (!entry(gitDir, 'HEAD') || !entry(common, 'objects') || !entry(common, 'refs')) return { why: UNSETTLED };
        const records = entry(common, 'worktrees');
        if (records && !records.odd && records.e.isDirectory()) {
          for (const r of readdirSync(join(common, 'worktrees'), { withFileTypes: true })) {
            if (r.isSymbolicLink()) return { why: UNSETTLED };
            if (!r.isDirectory()) continue;
            const admin = join(common, 'worktrees', r.name);
            const back = line(admin, 'gitdir');
            if (back === undefined) return { why: UNSETTLED };
            if (back !== null && (remote(back, platform) || reachesShare(resolve(admin, back), platform))) return { why: ON_SHARE };
          }
        } else if (records) return { why: UNSETTLED };
        return { top: dir };
      }
      if (entry(dir, 'HEAD') && (entry(dir, 'objects') || entry(dir, 'commondir'))) return { why: UNSETTLED };
      if (dirname(dir) === dir) return { why: null };
    }
  } catch {
    return { why: UNSETTLED };
  }
}

/** Every form a path is known by: as given, and its real path. */
const forms = p => [...new Set([resolve(local(p)), realOf(p)])];
const within = (inner, outer, platform) => {
  const a = fold(inner, platform);
  const b = fold(outer, platform);
  return a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);
};

/**
 * Whether a session record is finished (PACT-80): a background session the
 * status file calls idle, with an 8-hex jobId that opens its sessionId, and a
 * positive whole pid that names its file.
 * Anything else, a missing field included, is live.
 */
export const isFinished = r => r.kind === 'bg' && r.status === 'idle' && typeof r.jobId === 'string' && JOB_RE.test(r.jobId) && typeof r.sessionId === 'string' && r.sessionId.startsWith(r.jobId) && Number.isSafeInteger(r.pid) && r.pid > 0 && r.file === `${r.pid}.json`;

/**
 * Where a pid of this process means something, in the form Claude Code writes as a status file's `pidDomain`:
 * on Linux the machine id and the pid namespace, so a sandbox with its own namespace reads as
 * another place; on macOS the platform alone, which names no machine; elsewhere the host name.
 * null when a part is empty or can't be read.
 */
export function pidDomain(platform: string = process.platform, { read: readText = p => readFileSync(p, 'utf8'), link = p => readlinkSync(p), host = hostname }: { read?: (p: string) => string, link?: (p: string) => string, host?: () => string } = {}): string | null {
  try {
    const parts = platform === 'linux' ? [readText('/etc/machine-id').trim(), link('/proc/self/ns/pid')] : platform === 'darwin' ? [] : [host().toLowerCase()];
    return parts.every(Boolean) ? [platform, ...parts].join(':') : null;
  } catch {
    return null;
  }
}

/**
 * Whether a session record's process is provably gone: its pid names its file, its pidDomain is this
 * process's own, and no such process runs. Any doubt says no, but on macOS the pid can be another Mac's.
 */
const isGone = (r: { pid: any, pidDomain: any, file: string }, domain: string | null, alive: (pid: number) => boolean) => domain !== null && r.pidDomain === domain && Number.isSafeInteger(r.pid) && r.pid > 0 && r.file === `${r.pid}.json` && !alive(r.pid);

/**
 * The record of every Claude Code session status file: its cwd, kind, status,
 * jobId and pid. A file that does not read stops the run. One `gone` says yes to is left out.
 */
export function sessionCwds(home: string, platform: string = process.platform, gone: (r: any) => boolean = () => false) {
  const fail = () => new Unavailable('the sessions check failed');
  const list = dir => {
    try {
      return readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw fail();
    }
  };
  const claude = join(home, '.claude');
  const top = list(claude);
  if (!top) {
    // A settings folder that is there and can't be listed stops the run too.
    if (lstatSync(claude, { throwIfNoEntry: false })) throw fail();
    return [];
  }
  let entry = top.find(e => e.name === 'sessions');
  if (!entry && FOLDS(platform)) {
    const same = top.filter(e => e.name.toLowerCase() === 'sessions');
    if (same.length > 1) throw fail();
    entry = same[0];
  }
  if (!entry) return [];
  const dir = join(claude, entry.name);
  const files = list(dir);
  // A sessions folder that can't be listed stops the run.
  if (!files) throw fail();
  const status = files.filter(e => e.name.endsWith('.json'));
  return status.map(e => {
    let doc;
    try {
      doc = JSON.parse(readFileSync(join(dir, e.name), 'utf8'));
    } catch {
      throw fail();
    }
    if (typeof doc?.cwd !== 'string') throw fail();
    return { cwd: doc.cwd, kind: doc.kind, status: doc.status, jobId: doc.jobId, sessionId: doc.sessionId, pid: doc.pid, pidDomain: doc.pidDomain, file: e.name };
  }).filter(r => !gone(r));
}

// ---------------------------------------------------------------- the session list (PACT-36)

const JOB_MAX = 64 * 1024;
const OFF_STATES = new Set(['done', 'stopped']);
const NO_LIST = 'the session list could not be read';
const TWO_SESSIONS = 'more than one session names it';
const DISAGREE = 'the session records disagree';
const NO_CLAUDE = 'claude was not found';
const RUNNING = 'it may still be running';
const AGAIN = 'something is at its folder again';
const RM_REFUSED = 'claude rm refused it';
const BRANCH_THERE = 'its branch is still there';
const SURE_LINE = 'its background session leaves the session list after removal; its conversation stays in claude --resume';
const ORPHAN_LINE = 'its worktree is gone; remove takes its session off the list; its conversation stays in claude --resume';

/**
 * The background jobs Claude Code keeps, one folder each, `~/.claude/jobs/<short>/state.json` (PACT-36):
 * each one's short id and the fields the match reads, through listings alone. null when the list can't be read for
 * sure: a jobs folder, job folder or state.json that is a link or the wrong kind, a state.json over 64 KiB, one that
 * doesn't parse, or a listing that fails. No jobs folder is an empty list. Folders not named with 8 hex are skipped.
 */
export function jobRecords(home, platform = process.platform, readdir = readdirSync) {
  const list = dir => {
    try {
      return readdir(dir, { withFileTypes: true });
    } catch (e) {
      if (e?.code === 'ENOENT') return [];
      throw e;
    }
  };
  /** The entry named `name`, in any case where the file system folds case; two that differ only in case fail. */
  const pick = (entries, name) => {
    const exact = entries.find(e => e.name === name);
    if (exact || !FOLDS(platform)) return exact;
    const same = entries.filter(e => e.name.toLowerCase() === name.toLowerCase());
    if (same.length > 1) throw new Error('names that differ only in case');
    return same[0];
  };
  try {
    const claude = join(home, '.claude');
    const top = pick(list(claude), 'jobs');
    if (!top) return [];
    if (top.isSymbolicLink() || !top.isDirectory()) return null;
    const dir = join(claude, top.name);
    const jobs = [];
    for (const e of list(dir)) {
      if (!JOB_RE.test(e.name)) continue;
      if (e.isSymbolicLink() || !e.isDirectory()) return null;
      const folder = join(dir, e.name);
      const s = pick(list(folder), 'state.json');
      if (!s) continue;
      if (s.isSymbolicLink() || !s.isFile()) return null;
      const file = join(folder, s.name);
      if (lstatSync(file).size > JOB_MAX) return null;
      const doc = JSON.parse(readFileSync(file, 'utf8'));
      if (doc === null || typeof doc !== 'object') return null;
      jobs.push({ short: e.name, daemonShort: doc.daemonShort, template: doc.template, sessionId: doc.sessionId, worktreePath: doc.worktreePath, worktreeBranch: doc.worktreeBranch });
    }
    return jobs;
  } catch {
    return null;
  }
}

/** A job the match may take (PACT-36): its folder name is its daemonShort, a bg template, a sessionId the short id opens, a path. */
const isJob = j => JOB_RE.test(j.short) && j.daemonShort === j.short && j.template === 'bg' && typeof j.sessionId === 'string' && j.sessionId.startsWith(j.short) && typeof j.worktreePath === 'string';

/**
 * The session of one worktree (PACT-36), made at read time while the folder is there: null when no job
 * names it, `{ stay }` with the reason it stays on the list, or `{ job, sessionId }` for one sure match. `where` is
 * every form of the worktree's path; a job's path is compared in every form too, as a session's cwd is.
 */
export function sessionOf(jobs, where, branch, stops, platform = process.platform) {
  if (jobs === null) return { stay: NO_LIST };
  const same = jobs.filter(j => isJob(j) && forms(j.worktreePath).some(p => where.some(w => fold(p, platform) === fold(w, platform))));
  if (!same.length) return null;
  if (same.length > 1) return { stay: TWO_SESSIONS };
  const [j] = same;
  // The branch the job made, when it names one, and the finished session's own job, when there is one, must agree.
  if ((j.worktreeBranch != null && j.worktreeBranch !== branch) || (stops && stops[0] !== j.short)) return { stay: DISAGREE };
  return { job: j.short, sessionId: j.sessionId, branch };
}

/**
 * The sessions whose worktree is already gone (PACT-36): a job whose path, as written and never resolved, is a
 * folder name the cleaner reads directly under this repository's .claude/worktrees, with nothing at that path and no
 * record in git's worktree list. One block per folder name, in name order; two jobs for one name stay on the list.
 */
function orphansOf(jobs, records, main, container, worktrees, platform): Item[] {
  if (!jobs) return [];
  const listed = new Set(records.map(r => fold(resolve(r.worktree), platform)));
  const byName: Map<string, { path: string, jobs: any[] }> = new Map();
  for (const j of jobs) {
    if (!isJob(j) || remote(j.worktreePath, platform)) continue;
    const path = resolve(local(j.worktreePath));
    if (fold(dirname(path), platform) !== fold(container, platform)) continue;
    const name = basename(path);
    if (!NAME_RE.test(name) || (worktrees.length && !worktrees.includes(name))) continue;
    if (listed.has(fold(path, platform))) continue;
    try {
      if (present(path)) continue;
    } catch {
      continue; // a path that can't be checked is no orphan
    }
    const key = FOLDS(platform) ? name.toLowerCase() : name;
    const at = byName.get(key) ?? { path, jobs: [] };
    at.jobs.push(j);
    byName.set(key, at);
  }
  return [...byName.values()].sort((a, b) => (basename(a.path) < basename(b.path) ? -1 : 1)).map(({ path, jobs: js }) => {
    const name = basename(path);
    // A gone worktree is never kept; only its session can stay, and why is the session's `stay`, as a worktree's is.
    if (js.length > 1) return { name, path, orphan: true, keep: null, session: { stay: TWO_SESSIONS } };
    // With no branch named, remove couldn't check that the branch is gone, so the session stays.
    if (typeof js[0].worktreeBranch !== 'string') return { name, path, orphan: true, keep: null, session: { stay: DISAGREE } };
    const session = { job: js[0].short, sessionId: js[0].sessionId, branch: js[0].worktreeBranch };
    return { name, path, main, orphan: true, keep: null, session, tag: tagOf({ main, orphan: name, session }) };
  });
}

/**
 * Whether git lists no local branch of exactly that name (PACT-36), in the repository's main folder. A read
 * that fails counts as the branch being there.
 */
function branchGoneIn(git: (dir: string, args: string[]) => { ok: boolean, stdout: string }, main: string, branch: string) {
  const r = git(main, ['for-each-ref', '--format=%(refname)', `refs/heads/${branch}`]);
  return r.ok && !r.stdout.split('\n').includes(`refs/heads/${branch}`);
}

/**
 * Whether two branch names that differ only in letter case are one branch in this repository, asked of its own file
 * system: `.GIT` opens `.git`. A read that fails goes by the platform's usual file system. Git's `reftable` storage keeps
 * two such branches apart even there; reading them as one only keeps a branch.
 */
function foldsCase(main: string, platform: string) {
  try {
    lstatSync(join(main, '.git'));
    return present(join(main, '.GIT'));
  } catch {
    return FOLDS(platform);
  }
}

/**
 * What uses the repository's branches: `has(ref)` says whether a worktree of `records` has it checked out, or a rebase
 * or bisect under way in the main worktree or a linked one names it, which git's worktree list shows as detached. Names
 * that are one branch on this file system match in any letter case. `unread` is true when a rebase or bisect read
 * fails, or the main worktree's `.git` is no folder: `has` may then miss a rebase or bisect. `update-refs` also holds
 * hashes, which match no ref.
 */
function usedBranches(records: Record<string, string>[], main: string, platform: string): { has: (ref: string) => boolean, unread: boolean } {
  const folds = foldsCase(main, platform);
  const key = (ref: string) => (folds ? ref.toLowerCase() : ref);
  const used = new Set(records.map(r => r.branch).filter(Boolean).map(key));
  const has = (ref: string) => used.has(key(ref));
  const unlessMissing = (get: () => any) => {
    try {
      return get();
    } catch (e) {
      if (e?.code === 'ENOENT') return null;
      throw e;
    }
  };
  try {
    const gitDir = join(main, '.git');
    // In a submodule or with a separate git folder, rebase and bisect state sits elsewhere, so nothing can be told.
    if (!lstatSync(gitDir).isDirectory()) return { has, unread: true };
    const linked = unlessMissing(() => readdirSync(join(gitDir, 'worktrees'))) ?? [];
    for (const dir of [gitDir, ...linked.map((n: string) => join(gitDir, 'worktrees', n))]) {
      for (const file of [join('rebase-merge', 'head-name'), join('rebase-apply', 'head-name'), join('rebase-merge', 'update-refs'), 'BISECT_START']) {
        const text = unlessMissing(() => readFileSync(join(dir, file), 'utf8'));
        for (const line of (text ?? '').split('\n').map((l: string) => l.trim()).filter(Boolean)) used.add(key(line.startsWith('refs/') ? line : `refs/heads/${line}`));
      }
    }
    return { has, unread: false };
  } catch {
    return { has, unread: true };
  }
}

const MOVED = 'it moved since the read';
const REMOTES_UNREAD = 'whether a remote holds its commits could not be read';
const UNMERGED = 'it holds commits on no remote, and git does not count it as merged';
const BRANCH_USED = 'another worktree, a rebase or a bisect uses it';
const GIT_REFUSED = 'git refused it';

/**
 * Deletes one branch read at `tip`, unless something uses it. That is asked first, since git's own check misses a
 * checkout under another letter case; when the worktree list can't be read, `git branch -d` decides. That runs next.
 * When git refuses, `update-ref` pinned to the tip deletes the branch, once a remote-tracking ref holds the tip and
 * nothing uses the branch. Returns `{ ok, pinned }`, `pinned` when
 * the second way took it, or `{ ok: false, why }`, with git's `stderr` when git itself refused the second way.
 */
function deleteBranch(git: (dir: string, args: string[]) => { ok: boolean, stdout: string, stderr?: string }, main: string, branch: string, tip: string, platform: string): { ok: boolean, pinned?: boolean, why?: string, stderr?: string } {
  const ref = `refs/heads/${branch}`;
  const now = git(main, ['rev-parse', '--verify', '--end-of-options', ref]);
  if (!now.ok || now.stdout.trim() !== tip) return { ok: false, why: MOVED };
  const uses = () => {
    const list = git(main, ['worktree', 'list', '--porcelain', '-z']);
    return list.ok ? usedBranches(parseWorktrees(list.stdout), main, platform) : null;
  };
  if (uses()?.has(ref)) return { ok: false, why: BRANCH_USED };
  if (git(main, ['branch', '-d', branch]).ok) return { ok: true };
  const off = git(main, ['rev-list', '--max-count=1', '--not', '--remotes', '--not', '--end-of-options', tip]);
  if (!off.ok) return { ok: false, why: REMOTES_UNREAD };
  if (off.stdout.trim()) return { ok: false, why: UNMERGED };
  const used = uses();
  if (used === null || used.unread || used.has(ref)) return { ok: false, why: BRANCH_USED };
  const r = git(main, ['update-ref', '--no-deref', '-d', ref, tip]);
  if (!r.ok) return { ok: false, why: GIT_REFUSED, stderr: r.stderr ?? '' };
  // What `branch -d` does for the branch's own settings; a branch with none has no section, so the result says nothing.
  git(main, ['config', '--local', '--remove-section', `branch.${branch}`]);
  return { ok: true, pinned: true };
}

const STRANDED = 'worktree-';
const NO_REMOTE = 'it holds commits on no remote';

/**
 * The stranded branches: each local `worktree-<folder>` nothing uses, with nothing at its folder and no
 * worktree listed there. One whose tip a remote-tracking ref holds gets a tag; any other is kept. `held` keeps all.
 */
function strandedOf(git: (dir: string, args: string[]) => { ok: boolean, stdout: string }, { records, main, container, worktrees, defaults, recoverable, held, platform }: { records: Record<string, string>[], main: string, container: string, worktrees: string[], defaults: string[], recoverable: boolean, held: string | null, platform: string }): Item[] {
  const refs = read(git, main, ['for-each-ref', '--format=%(refname) %(objectname) %(symref)', `refs/heads/${STRANDED}*`]).split('\n').filter(Boolean);
  if (!refs.length) return [];
  const used = usedBranches(records, main, platform);
  // Every commit of these branches that no remote-tracking ref holds: a tip missing here is on a remote.
  const off = new Set(read(git, main, ['rev-list', '--not', '--remotes', '--not', `--branches=${STRANDED}*`]).split('\n'));
  const listed = new Set(records.map(r => fold(resolve(r.worktree), platform)));
  const items: Item[] = [];
  for (const line of refs) {
    const [ref, tip, symref] = line.split(' ');
    const branch = ref.slice('refs/heads/'.length);
    const folder = branch.slice(STRANDED.length);
    if (symref || used.has(ref) || defaults.includes(branch) || !NAME_RE.test(folder) || (worktrees.length && !worktrees.includes(folder))) continue;
    const path = join(container, folder);
    if (listed.has(fold(path, platform))) continue;
    try {
      if (present(path)) continue;
    } catch {
      continue; // a path that can't be checked may hold a folder
    }
    const onRemote = !off.has(tip);
    const keep = held ?? (used.unread ? READ_FAILED : onRemote ? null : NO_REMOTE);
    items.push({ name: branch, path, main, branch, tip, stranded: true, onRemote, keep, tag: keep ? null : tagOf({ main, stranded: branch, tip, ...(recoverable ? { recoverable } : {}) }) });
  }
  return items;
}

/**
 * Claude Code's list of background sessions, read once (PACT-36): a map from short id to its entry, an id two
 * entries carry mapping to null. null when claude fails, times out or prints what doesn't parse as a list.
 */
function agentsList(stopper) {
  const r = stopper.spawn(stopper.claude.file, [...stopper.claude.args, 'agents', '--json', '--all'], { cwd: stopper.cwd, env: stopper.env, encoding: 'utf8', timeout: STOP_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (r.error || r.status !== 0 || typeof r.stdout !== 'string') return null;
  let all;
  try {
    all = JSON.parse(r.stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(all)) return null;
  const byId = new Map();
  for (const e of all) if (e && typeof e.id === 'string') byId.set(e.id, byId.has(e.id) ? null : e);
  return byId;
}

/** One session off the list (PACT-36): null when `claude rm` took it off, else the reason it stays. */
function takeOff(path: string, session: any, entry: any, stopper: any, branchGone: (branch: string) => boolean) {
  if (!entry || entry.sessionId !== session.sessionId || !OFF_STATES.has(entry.state)) return RUNNING;
  // A branch still there may hold work claude rm could take with it: a branch the cleaner kept, or one never read.
  if (session.branch != null && !branchGone(session.branch)) return BRANCH_THERE;
  // Last, without following a link: anything at the folder, a new worktree of the same name included, keeps the session.
  try {
    if (present(path)) return AGAIN;
  } catch {
    return AGAIN;
  }
  // Its output is never read, so none is kept: output past a buffer would set r.error and read as a refusal (PACT-184).
  const r = stopper.spawn(stopper.claude.file, [...stopper.claude.args, 'rm', session.job], { cwd: stopper.cwd, env: stopper.env, stdio: 'ignore', timeout: STOP_MS, windowsHide: true });
  return !r.error && r.status === 0 ? null : RM_REFUSED;
}

/**
 * The sessions of the removed worktrees and of the orphans the yes named, one at a time in that order (PACT-36):
 * each `off` gains its `why` (null when taken off). `claude agents` runs once, and only when one session may go.
 * @param branchGone whether git lists no local branch of that name
 */
function takeOffAll(offs: any[], stopper: any, branchGone: (branch: string) => boolean) {
  const go = offs.filter(o => o.item.session && !o.item.session.stay);
  const listed = go.length && stopper.claude !== null ? agentsList(stopper) : null;
  for (const o of offs) {
    const s = o.item.session;
    o.why = s.stay ?? (stopper.claude === null ? NO_CLAUDE : listed === null ? NO_LIST : takeOff(o.item.path, s, listed.get(s.job), stopper, branchGone));
  }
}

/**
 * Whether `p` is a link, the installer's way: lstat sees symlinks and
 * junctions, and a real path that differs from the path given catches the
 * reparse points lstat reads as plain folders. A missing path is no link.
 */
const isLink = (p, platform) => {
  try {
    if (lstatSync(p).isSymbolicLink()) return true;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
  return fold(realpathSync.native(p), platform) !== fold(p, platform);
};
const present = p => {
  try {
    lstatSync(p);
    return true;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
};

/** Whether the folder holds a link anywhere inside, links never followed. */
function holdsLink(dir) {
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isSymbolicLink()) return true;
      if (e.isDirectory()) stack.push(join(d, e.name));
    }
  }
  return false;
}

// --recoverable's keeps, read before any `status` runs. A filter driver's
// program runs when `status` reads a changed file, and none of the fixed
// flags stops it; git's status runs one inside each populated submodule too.
// A session can write a filter into its repository's own config, or a key a
// global or system driver reads from it (an LFS extension), or a hook set in
// config, which the empty hooks folder doesn't cover; so a `filter.`, `lfs.`
// or `hook.` key of local or worktree scope keeps the worktree, as a config
// read that fails does; an included file counts in its includer's scope.
// Global, system and command scope stay as they are: a writer there already
// reaches every git call the owner runs.
const LOCAL_PROGRAM = /^(?:local|worktree)\t(?:filter|lfs|hook)\./i;
// A work tree set in config points git's reads at another folder than the one git's own check removes.
const LOCAL_WORKTREE = /^(?:local|worktree)\tcore\.worktree$/i;
const ELSEWHERE = 'its config points git at another folder';
const OWN_CONFIG = 'its git config includes another file, names a network path, or is a link';
const POINTER = 'its .git file names another git folder';
const POINTER_MAX = 4096;
const FILTER = 'a filter program could run';
const HIDES = 'hides edits from git';
const IGNORED = 'holds ignored files, which are not in git';
const CHANGED = 'holds changed or untracked files';
const LINKED = 'a submodule path goes through a link';
const UNSEEN = 'a submodule folder holds files git does not see';
const READ_FAILED = 'a read failed, so it is kept';
const LINK_KEEP = 'holds a link: remove the link itself first, never with a recursive delete, then the folder by hand';
const GIT_KEEP = 'holds a .git entry below its root, which git does not see';
const SUBMODULE_COMMITS = 'holds a submodule, and its branch holds commits found nowhere else';
const SUBMODULE_KEEP = 'holds a submodule, which git will not remove without --force';
// Why a worktree holding submodules is not settled (PACT-175): the first check that fails.
const NS_LOCKED = 'it is locked, and not by a stopped session';
const NS_CHANGED = 'changed or untracked files, listed below';
const NS_ADMIN = "its admin folder holds something other than its submodules' git folders";
const NS_READ = 'a read failed while checking its submodules';
const nsNested = (p: string) => `submodule ${quoted(p)} holds a submodule of its own`;
const nsRemote = (p: string) => `submodule ${quoted(p)} has no remote-tracking ref`;
const nsCommits = (p: string) => `submodule ${quoted(p)} holds commits found nowhere else`;
const nsChanged = (p: string) => `submodule ${quoted(p)} holds changed or untracked files`;
const nsUnseen = (p: string) => `submodule folder ${quoted(p)} holds files git does not see`;
const nsOutside = (p: string) => `the git folder of submodule ${quoted(p)} is outside the worktree's admin folder`;
const nsGitDir = (p: string) => `the git folder of submodule ${quoted(p)} holds a link, or a file that points git elsewhere`;
const nsWorktrees = (p: string) => `submodule ${quoted(p)} has worktrees of its own`;
const nsHidden = (p: string) => `submodule ${quoted(p)} holds edits git is told not to check`;
const nsElsewhere = (p: string) => `git reads another folder for submodule ${quoted(p)}`;

type IndexEntry = { tag: string, mode: string, path: string };

/**
 * One read of a worktree's index (PACT-312), shared in one pass by submodulesOf, subsBefore and the override read (the
 * nested `.git` check and heldBack run before it and read on their own):
 * `--stage` gives each entry's mode, and `-v` puts a tag before it, a lower-case letter for an assume-unchanged
 * entry and S for a skip-worktree one. A read that fails, or a line in any other shape, throws.
 */
function indexEntries(git: (dir: string, args: string[]) => { ok: boolean, stdout: string }, path: string): IndexEntry[] {
  return read(git, path, ['ls-files', '--stage', '-v', '-z']).split('\0').filter(Boolean).map(e => {
    const m = /^(\S) ([0-7]{6}) [0-9a-f]+ [0-3]\t([^]*)$/.exec(e);
    if (!m) throw new Error('an index line the cleaner does not read');
    return { tag: m[1], mode: m[2], path: m[3] };
  });
}

/**
 * The submodules git's removal refuses for (PACT-170), as git's own test
 * before a removal reads them: each gitlink in the worktree's index whose path
 * holds a `.git` entry (a populated submodule), or [] when only the admin
 * folder's `modules` folder is there; null
 * when git would find none. It reads the index entries indexEntries gave; an index path that could climb out of the
 * worktree throws.
 */
function submodulesOf(index: IndexEntry[], path: string, admin: string | null): string[] | null {
  const stage = index.filter(e => e.mode === '160000').map(e => e.path);
  if (stage.some(climbs)) throw new Error('an index path climbs');
  // Populated as git reads it: a `.git` entry at the gitlink's path. A folder holding files and no `.git` is not
  // one, and git refuses it, if at all, for its untracked files (checked against git in the gate, PACT-170).
  const held = stage.filter(p => present(join(path, p, '.git'))).sort();
  if (held.length) return held;
  return admin !== null && present(join(admin, 'modules')) ? [] : null;
}

/**
 * The links of `links` that are package links (PACT-170), sorted, when
 * every one is; else null. A package link sits below a `node_modules` part,
 * was listed as a link (not in `reparse`), and the cleaner's own walk, which
 * lists folders and reads links and never stats or resolves a part no listing
 * showed (#442), read it and reached a place inside `root` and not `root`
 * itself, with no `.` or `..` left unwalked. No real-path call runs on what
 * the walk reached. `root` is the root `walkTree` accepted. The listings are
 * cached for one call.
 */
export function packageLinks(root: string, links: string[], reparse: string[], platform: string, io: { readdir: Function, readlink: Function }): string[] | null {
  const seen: Map<string, any> = new Map();
  // The walk on one link can follow another before that link's own text check, so the walk's io refuses any folder
  // that is neither inside the worktree nor above it, and any link outside it: the walk then answers REMOTE, and
  // nothing outside is listed or read (Test round, adversarial F1).
  const outside = (p: string) => Object.assign(new Error(`outside the worktree: ${p}`), { code: 'EOUTSIDE' });
  const cached = {
    readdir: (dir: string, opts: any) => {
      if (!within(dir, root, platform) && !within(root, dir, platform)) throw outside(dir);
      if (!seen.has(dir)) {
        try {
          seen.set(dir, { list: io.readdir(dir, opts) });
        } catch (e) {
          seen.set(dir, { error: e });
        }
      }
      const hit = seen.get(dir);
      if (hit.error) throw hit.error;
      return hit.list;
    },
    readlink: (p: string) => {
      if (!within(p, root, platform)) throw outside(p);
      return io.readlink(p);
    },
  };
  const odd = new Set(reparse);
  for (const link of links) {
    const parts = link.split('/');
    // A link named .git is a pointer git reads files behind, so where it leads is not enough.
    if (odd.has(link) || !parts.slice(0, -1).includes('node_modules') || parts.some(p => p.toLowerCase() === '.git')) return null;
    const at = join(root, ...parts);
    let w;
    try {
      // The target read as text first: one that is not a plain local path, or that its own text places outside the
      // worktree (Windows resolves `..` in a target by text; another drive), is refused before any folder is listed.
      const target = cached.readlink(at);
      if (typeof target !== 'string' || !plainTarget(target, platform) || remote(target, platform)) return null;
      const byText = resolve(dirname(at), local(target));
      if (!within(byText, root, platform) || fold(byText, platform) === fold(root, platform)) return null;
      w = walk(at, platform, cached);
    } catch {
      return null;
    }
    if (typeof w === 'string' || !(w.hops >= 1) || w.rest.some((p: string) => p === '.' || p === '..')) return null;
    const reached = join(w.real, ...w.rest);
    if (!within(reached, root, platform) || fold(reached, platform) === fold(root, platform)) return null;
  }
  return [...links].sort();
}

/**
 * What git's removal would walk into or past without the cleaner seeing it
 * (#454): every link (a symlink or junction as Node reports it, file or
 * folder) and every `.git` entry below the root, in any case, as sorted
 * relative paths. A link is listed and never entered, and so is a `.git`
 * entry; the root's own `.git` is the pointer file `pointsHome` reads. A folder
 * whose real path differs from where the walk found it is a link too, the
 * installer's test, for a reparse point Node lists as a plain folder. A read
 * that fails throws, so the caller keeps that worktree.
 */
export function walkTree(root, readdir = readdirSync, real = realpathSync.native, platform = process.platform) {
  const links = [];
  const gits = [];
  // The links found only by the real-path test, never by the listing (PACT-170).
  const reparse = [];
  const realRoot = real(root);
  // A root swapped for a link after the caller's link check would be read through, so it is a failed read.
  if (fold(realRoot, platform) !== fold(root, platform)) throw new Error('the root is a link');
  const relOf = (p: string) => relative(root, p).split(sep).join('/');
  // fdir walks; its listings go through `readdir`, which sees each entry's type. It enters no link, and
  // `exclude` keeps it out of every .git folder and every folder whose real path differs.
  const listed = (dir: string, opts: { withFileTypes: true }) => {
    const list = readdir(dir, opts);
    for (const e of list) {
      const at = relOf(join(dir, e.name));
      if (e.isSymbolicLink()) links.push(at);
      else if (e.name.toLowerCase() === '.git' && at.includes('/')) gits.push(at);
    }
    return list;
  };
  const exclude = (name: string, dir: string) => {
    if (name.toLowerCase() === '.git') return true;
    const at = relOf(dir);
    if (fold(real(join(root, at)), platform) === fold(join(realRoot, at), platform)) return false;
    links.push(at);
    reparse.push(at);
    return true;
  };
  const { fdir } = depsRequire('fdir');
  new fdir({ fs: { ...nodeFs, readdirSync: listed } }).withErrors().exclude(exclude).crawl(root).sync();
  return { links: links.sort(), gits: gits.sort(), reparse: reparse.sort() };
}

/** The git folder a submodule's `.git` file at `p` names, when it names a folder under the main repository's git folder with no link on the way; else null. */
function submoduleGitDir(main, p, platform) {
  try {
    const st = lstatSync(p);
    if (!st.isFile() || st.size > POINTER_MAX) return null;
    const m = /^gitdir: (.+?)\r?\n?$/.exec(readFileSync(p, 'utf8'));
    if (!m) return null;
    const target = resolve(dirname(p), m[1]);
    const gitDir = join(main, '.git');
    if (remote(target, platform) || !within(target, gitDir, platform) || fold(target, platform) === fold(gitDir, platform)) return null;
    return throughLink(gitDir, relative(gitDir, target).split(sep).join('/'), platform) ? null : target;
  } catch {
    return null;
  }
}

/**
 * Whether the admin folder's `modules` folder holds nothing but the submodules' git folders `dirs` (PACT-175):
 * every entry, read by listings alone and never followed, is a folder on the way to one of them or one of them,
 * whose contents are not walked. A missing folder holds nothing. A listing that fails throws.
 */
function modulesHoldOnly(modules: string, dirs: string[], platform: string) {
  if (!present(modules)) return true;
  const want = dirs.map(d => fold(d, platform));
  const stack = [modules];
  while (stack.length) {
    const d = stack.pop() as string;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const at = join(d, e.name);
      const f = fold(at, platform);
      if (e.isSymbolicLink() || !e.isDirectory()) return false;
      if (want.includes(f)) continue;
      if (!want.some(w => w.startsWith(f + sep))) return false;
      stack.push(at);
    }
  }
  return true;
}

// The flag of every git call that reads a submodule (PACT-175): no protocol, so no read can fetch.
const SUB_PINS = ['-c', 'protocol.allow=never'];

/**
 * The checks on a worktree's populated submodules `subs` that run before any git call reads them (PACT-175), by
 * listings and small reads alone: the lock, the folders of gitlinks that are not populated, and each
 * submodule's git folder, which must sit in the admin folder's `modules`, hold no link and nothing that points git
 * elsewhere, no `modules` and no `worktrees`. Returns `{ why }`, the first failure's line, or `{ dirs }`, each
 * submodule's git folder in the order of `subs`.
 */
function subsBefore(git: (dir: string, args: string[]) => { ok: boolean, stdout: string }, { path, admin, main, subs, index, lock, name, platform }: { path: string, admin: string | null, main: string, subs: string[], index: IndexEntry[], lock: string | null, name: string, platform: string }): { why: string } | { dirs: string[] } {
  if (lock !== null && !isSessionLock(lock, name)) return { why: NS_LOCKED };
  try {
    // A gitlink that is not populated: git reads nothing in its folder, and --force deletes what is there.
    const stage = index.filter(e => e.mode === '160000').map(e => e.path);
    const unseen = stage.find(p => !subs.includes(p) && holdsAny(join(path, ...p.split('/'))));
    if (unseen !== undefined) return { why: nsUnseen(unseen) };
    if (admin === null) return { why: NS_READ };
    const modules = join(admin, 'modules');
    if (isLink(modules, platform)) return { why: NS_ADMIN };
    const dirs = [];
    for (const p of subs) {
      const d = submoduleGitDir(main, join(path, ...p.split('/'), '.git'), platform);
      // Its git folder in the admin folder's modules, where the removal deletes it and nothing else reads it.
      if (d === null || !within(d, modules, platform) || fold(d, platform) === fold(modules, platform)) return { why: nsOutside(p) };
      dirs.push(d);
    }
    if (dirs.some((d, i) => dirs.some((e, j) => i !== j && within(d, e, platform)))) return { why: NS_ADMIN };
    if (!modulesHoldOnly(modules, dirs, platform)) return { why: NS_ADMIN };
    for (const [i, p] of subs.entries()) {
      const d = dirs[i];
      // Listed before any git reads it (#442): a link there could send git, or git's forced delete, elsewhere.
      const w = walkTree(d, readdirSync, undefined, platform as NodeJS.Platform);
      if (w.links.length || w.gits.length) return { why: nsGitDir(p) };
      if (['commondir', join('objects', 'info', 'alternates'), join('info', 'grafts')].some(f => present(join(d, f)))) return { why: nsGitDir(p) };
      // Its config, read as a file with no includes before git loads it: an include, a network path or a work tree
      // elsewhere would point git's first read in the submodule somewhere else.
      for (const f of ['config', 'config.worktree']) {
        const file = join(d, f);
        if (!present(file)) continue;
        const why = configWhy(read(git, path, ['config', '--file', file, '--no-includes', '--list', '-z']), d, join(path, ...p.split('/')), p, platform);
        if (why) return { why };
      }
      if (present(join(d, 'modules'))) return { why: nsNested(p) };
      if (present(join(d, 'worktrees'))) return { why: nsWorktrees(p) };
    }
    return { dirs };
  } catch {
    return { why: NS_READ };
  }
}

/**
 * Why a submodule git folder's config, as `git config --list -z` printed it with no includes, keeps the worktree:
 * an include, a value naming a network path, or a `core.worktree` that is not the submodule's
 * folder `at`, resolved from the git folder `d` as git resolves it. Else null.
 */
function configWhy(out: string, d: string, at: string, p: string, platform: string) {
  for (const e of out.split('\0')) {
    if (!e) continue;
    const nl = e.indexOf('\n');
    const key = (nl < 0 ? e : e.slice(0, nl)).toLowerCase();
    const value = nl < 0 ? '' : e.slice(nl + 1);
    if (key.startsWith('include.') || key.startsWith('includeif.') || remote(value, platform)) return nsGitDir(p);
    if (key === 'core.worktree' && fold(realOf(resolve(d, value)), platform) !== fold(realOf(at), platform)) return nsElsewhere(p);
  }
  return null;
}

/**
 * Reads whether the populated submodules `subs` of the worktree at `path` are settled,
 * read after the worktree's status and `subsBefore`: `{ facts }`, one `{ path, head, ignored }` each, or `{ why }`,
 * the first check that fails. Every git call goes through the cleaner's runner, `-C` the submodule's folder.
 */
function settle(git: (dir: string, args: string[]) => { ok: boolean, stdout: string }, { path, subs, lists, platform }: { path: string, subs: string[], lists: { changed: string[], untracked: string[] }, platform: string }): { why: string } | { facts: { path: string, head: string, ignored: string[] }[] } {
  if (lists.changed.length || lists.untracked.length) return { why: NS_CHANGED };
  const take = (dir: string, args: string[]) => {
    const r = git(dir, [...SUB_PINS, ...args]);
    if (!r.ok) throw new Error('a read failed');
    return r.stdout;
  };
  try {
    const facts = [];
    for (const p of subs) {
      const at = join(path, ...p.split('/'));
      // git must read this folder: a core.worktree set in the git folder points it elsewhere.
      if (fold(resolve(take(at, ['rev-parse', '--show-toplevel']).trim()), platform) !== fold(realOf(at), platform)) return { why: nsElsewhere(p) };
      if (!take(at, ['for-each-ref', '--format=%(refname)', 'refs/remotes/']).trim()) return { why: nsRemote(p) };
      // HEAD's reflog too: a commit left by a checkout is in no ref, and the removal deletes the submodule's history.
      if (take(at, ['rev-list', '--all', '--reflog', '--not', '--remotes']).trim()) return { why: nsCommits(p) };
      // ls-files -v marks an assume-unchanged entry with a lower-case letter and a skip-worktree one with S.
      if (take(at, ['ls-files', '-v', '-z']).split('\0').some(e => /^(?:[a-z]|S) /.test(e))) return { why: nsHidden(p) };
      // A gitlink of its own that is not populated: no read sees what its folder holds, and --force deletes it.
      const inner = take(at, ['ls-files', '--stage', '-z']).split('\0').filter(e => e.startsWith('160000 ')).map(e => e.slice(e.indexOf('\t') + 1)).find(q => holdsAny(join(at, ...q.split('/'))));
      if (inner !== undefined) return { why: nsUnseen(`${p}/${inner}`) };
      // Untracked and ignored folders collapsed, so a large ignored tree is one name.
      const own = parseStatus(take(at, ['status', '--porcelain=v1', '-z', '--ignored', '--untracked-files=normal', '--no-renames', '--ignore-submodules=none']));
      // A backstop: the worktree's status already sees this when git passes the cleaner's -c pins to its child
      // status, which no test can make fail; this one names its flags itself.
      if (own.changed.length || own.untracked.length) return { why: nsChanged(p) };
      facts.push({ path: p, head: take(at, ['rev-parse', '--verify', '--end-of-options', 'HEAD']).trim(), ignored: [...own.ignored].sort() });
    }
    return { facts };
  } catch {
    return { why: NS_READ };
  }
}

/**
 * Why the config files git loads at its first call in a linked worktree keep it (PACT-192): the repository's `config`
 * and the admin folder's `config.worktree`, each read as a file with no includes, from the main worktree, before any
 * git call in the worktree. A file that is a link, an include, or a value naming a network path keeps it, as does any
 * `core.worktree`, and a read that fails. Else null.
 * @param cache the repository config's read, kept for one readAll pass
 */
function ownConfigKeep(git: (dir: string, args: string[]) => { ok: boolean, stdout: string }, main: string, admin: string, platform: string, cache: { repo?: { ok: boolean, stdout: string } }): string | null {
  try {
    const repoConfig = join(main, '.git', 'config');
    for (const file of [repoConfig, join(admin, 'config.worktree')]) {
      if (!present(file)) continue;
      if (isLink(file, platform)) return OWN_CONFIG;
      // The repository's config is one file for every worktree, so one pass reads it once (PACT-312), a failed read too.
      const list = () => git(main, ['config', '--file', file, '--no-includes', '--list', '-z']);
      const r = file === repoConfig ? (cache.repo ??= list()) : list();
      if (!r.ok) return READ_FAILED;
      for (const e of r.stdout.split('\0')) {
        if (!e) continue;
        const nl = e.indexOf('\n');
        const key = (nl < 0 ? e : e.slice(0, nl)).toLowerCase();
        if (key.startsWith('include.') || key.startsWith('includeif.') || (nl >= 0 && remote(e.slice(nl + 1), platform))) return OWN_CONFIG;
        if (key === 'core.worktree') return ELSEWHERE;
      }
    }
  } catch {
    return READ_FAILED;
  }
  return null;
}

/**
 * Whether the admin folder of the gone worktree at `path` holds a `modules` entry of any kind, as `submodulesOf` tests
 * for a worktree still there (PACT-189): each folder under
 * `<main>/.git/worktrees` whose `gitdir` file names `path`'s `.git` is read, with no git run. A listing or read that
 * fails throws, and so does a record no admin folder names.
 */
function goneModules(main: string, path: string, platform: string) {
  const root = join(main, '.git', 'worktrees');
  const dotGit = fold(join(path, '.git'), platform);
  let found = false;
  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const admin = join(root, e.name);
    const back = join(admin, 'gitdir');
    const st = lstatSync(back, { throwIfNoEntry: false });
    if (!st || !st.isFile() || st.size > POINTER_MAX) continue;
    const named = resolve(admin, readFileSync(back, 'utf8').trim());
    if (remote(named, platform) || fold(named, platform) !== dotGit) continue;
    found = true;
    if (present(join(admin, 'modules'))) return true;
  }
  if (!found) throw new Error('no admin folder names the worktree');
  return false;
}

/** Why the config read from `dir` keeps a worktree: a program or a work tree a session could have set, or a read that fails; else null. */
export function configKeep(git, dir) {
  const config = git(dir, ['config', '--show-scope', '--list', '--name-only']);
  if (!config.ok) return FILTER;
  const keys = config.stdout.split('\n');
  if (keys.some(l => LOCAL_PROGRAM.test(l))) return FILTER;
  if (keys.some(l => LOCAL_WORKTREE.test(l))) return ELSEWHERE;
  return null;
}

/**
 * Whether the worktree's `.git` file names its own folder under
 * `<main>/.git/worktrees/`, whose `gitdir` names it back, so no git call in
 * it is pointed at another repository or a remote path. Read with no git run.
 * Returns that admin folder's path, or null.
 */
function pointsHome(main, path, platform) {
  // A pointer file is one short line: a regular file, not a link, read only when small.
  const small = p => {
    const st = lstatSync(p);
    return st.isFile() && st.size <= POINTER_MAX ? readFileSync(p, 'utf8') : null;
  };
  const dotGit = join(path, '.git');
  const line = small(dotGit);
  const m = line === null ? null : /^gitdir: (.+?)\r?\n?$/.exec(line);
  if (!m) return null;
  const admin = resolve(path, m[1]);
  if (remote(admin, platform) || fold(dirname(admin), platform) !== fold(join(main, '.git', 'worktrees'), platform) || isLink(admin, platform)) return null;
  // git keeps both paths relative to the admin folder when they are relative.
  const back = small(join(admin, 'gitdir'));
  const common = small(join(admin, 'commondir'));
  if (back === null || common === null) return null;
  const commonDir = resolve(admin, common.trim());
  if (remote(commonDir, platform) || fold(commonDir, platform) !== fold(join(main, '.git'), platform)) return null;
  return fold(resolve(admin, back.trim()), platform) === fold(dotGit, platform) ? admin : null;
}

/** Whether any part of `rel` under `root` is a link, the installer's way, walked from the root, never statting through one. */
function throughLink(root, rel, platform) {
  let cur = root;
  for (const part of rel.split('/').filter(Boolean)) {
    cur = join(cur, part);
    if (!present(cur)) return false;
    if (isLink(cur, platform)) return true;
  }
  return false;
}

/** Whether a folder holds anything; a missing one holds nothing. */
function holdsAny(dir) {
  try {
    return readdirSync(dir).length > 0;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}

/**
 * Why --recoverable keeps the worktree at `path` before its status is read,
 * with the names it lists, or null. No git call runs inside a submodule: a
 * populated one is a gitlink in the worktree's index with a `.git` entry at
 * its path, read without statting through a link. A read that fails keeps
 * this worktree alone.
 */
export function heldBack(git, path, platform = process.platform) {
  const config = configKeep(git, path);
  if (config) return { keep: config, lists: [] };
  try {
    const entries = out => out.split('\0').filter(Boolean);
    const gitlinks = entries(read(git, path, ['ls-files', '--stage', '-z'])).filter(e => e.startsWith('160000 ')).map(e => e.slice(e.indexOf('\t') + 1));
    // An index path is the session's text: one that could climb out of the worktree is never joined.
    if (gitlinks.some(p => p.split('/').some(part => part === '' || part === '.' || part === '..' || /[\\:]/.test(part)))) return { keep: READ_FAILED, lists: [] };
    // Since #442 the walk keeps a worktree holding a link before this runs, so this keep is reached only by a link made
    // between the walk and this read. It stays as the second check.
    const linked = gitlinks.filter(p => throughLink(path, p, platform));
    if (linked.length) return { keep: LINKED, lists: [['submodule paths', linked]] };
    const populated = gitlinks.filter(p => present(join(path, p, '.git')));
    if (populated.length) return { keep: FILTER, lists: [['populated submodules', populated]] };
    // git leaves a submodule that isn't populated as an empty folder, and reads nothing inside it.
    const unseen = gitlinks.filter(p => holdsAny(join(path, p)));
    if (unseen.length) return { keep: UNSEEN, lists: [['submodule folders', unseen]] };
    // ls-files -v marks an assume-unchanged entry with a lower-case letter and a skip-worktree one with S.
    const hidden = entries(read(git, path, ['ls-files', '-v', '-z'])).filter(e => /^(?:[a-z]|S) /.test(e)).map(e => e.slice(2));
    if (hidden.length) return { keep: HIDES, lists: [['files git does not check for edits', hidden]] };
  } catch {
    return { keep: READ_FAILED, lists: [] };
  }
  return null;
}

/**
 * Whether a read after the stop found the worktree as it was (PACT-175, PACT-494). The stops are gone from it by then,
 * and which job matches the folder can turn on them, so that match is left out of both sides.
 */
const sameAfterStop = (fresh, facts) => Boolean(fresh.tag) && tagOf({ ...fresh.facts, session: undefined }) === tagOf({ ...facts, stops: undefined, session: undefined });

/** The tag: the first `length` hex (10 for a yes tag, 16 for an override tag) of SHA-256 over the JSON of a candidate's full facts. */
export const tagOf = (facts, length = 10) => createHash('sha256').update(JSON.stringify(facts)).digest('hex').slice(0, length);

// ---------------------------------------------------------------- the override read (#523)

/** Whether a name from git's own lists could climb out of the worktree when joined to it, as `heldBack` asks of an index path. */
const climbs = name => name.split('/').some(part => part === '' || part === '.' || part === '..' || /[\\:]/.test(part));

/**
 * What an override would take from a worktree whose folder is present and that
 * no hard keep holds. `submodules`: a gitlink in its index or a `modules`
 * folder in its admin folder (read with no git). Unless `recoverable`: the
 * entries git is told not to check (`hidden`), every changed and untracked
 * file with no folder collapsed, and one lstat tuple per such name, which are
 * never followed and run no git. A read that fails sets `failed`, which
 * withholds the override tag, and the yes tag too when commits are only on
 * the worktree's branch (F6, PACT-494).
 */
function overrideRead(git, path, admin, recoverable, lstat, index) {
  const risk = { submodules: false, hidden: [], failed: false, changed: [], untracked: [], files: [] };
  const take = args => {
    const r = git(path, args);
    if (!r.ok) risk.failed = true;
    return r.ok ? r.stdout : null;
  };
  if (index.some(e => e.mode === '160000')) risk.submodules = true;
  // The names the index holds: only these can be a deleted file, so a name outside it that lstat cannot find (a name git's text decodes to something else, or a race) bars the tag.
  const tracked = new Set(index.map(e => e.path));
  try {
    if (admin !== null && present(join(admin, 'modules'))) risk.submodules = true;
  } catch {
    risk.failed = true;
  }
  if (recoverable) return risk;
  // ls-files -v marks an assume-unchanged entry with a lower-case letter and a skip-worktree one with S.
  risk.hidden = index.filter(e => /^(?:[a-z]|S)$/.test(e.tag)).map(e => e.path);
  const status = take(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames']);
  if (status !== null) {
    const lists = parseStatus(status);
    risk.changed = lists.changed;
    risk.untracked = lists.untracked;
  }
  for (const name of [...risk.changed, ...risk.untracked]) {
    // A name is git's text, and the session's: one that could climb out of the worktree is never joined.
    if (climbs(name)) {
      risk.failed = true;
      break;
    }
    try {
      const st = lstat(join(path, name));
      risk.files.push([name, st.size, st.mtimeMs, st.ctimeMs, Number(st.ino)]);
    } catch (e) {
      // A deleted tracked file is gone: nulls in place of its numbers. Any other name that is not there is a failed read.
      if (e?.code === 'ENOENT' && tracked.has(name)) risk.files.push([name, null, null, null, null]);
      else {
        risk.failed = true;
        break;
      }
    }
  }
  return risk;
}

/** The override tag of an item with facts: 16 hex over the facts and the override read, or null when a keep, a hidden edit or a failed read bars it, or nothing soft stands in the way. */
function overrideTagOf(item, bare = false) {
  const { facts: all, risk: r } = item;
  // `bare`: the tag as a fresh read gives it once the sessions are gone, with no stops in the facts (PACT-80).
  const f = all && bare ? { ...all } : all;
  if (f && bare) {
    delete f.stops;
  }
  if (!f || !r || r.submodules || r.failed || r.hidden.length) return null;
  const soft = r.changed.length || r.untracked.length || (f.lock !== null && !isSessionLock(f.lock, f.folder));
  if (!soft) return null;
  return tagOf({ ...f, submodules: false, overrideChanged: r.changed, overrideUntracked: r.untracked, overrideFiles: r.files, override: true }, 16);
}

/**
 * One block of show: a linked worktree, a session whose worktree is gone (`orphan`, PACT-36), or a branch whose
 * worktree is gone (`stranded`, PACT-267).
 */
type Item = { name: string, path: string, branch?: string | null, tip?: string, keep: string | null, note?: string | string[], keepLists?: any[], facts?: any, risk?: any, tag?: string | null, overrideTag?: string | null, session?: { job?: string, sessionId?: string, branch?: string | null, stay?: string }, main?: string, orphan?: boolean, stranded?: boolean, onRemote?: boolean, removedOk?: boolean };

/**
 * Every candidate and keep, read fresh: the main worktree, then each linked
 * worktree directly under <main>/.claude/worktrees/, narrowed by --worktree.
 * `lstat` stands in for the lstat of the override read's file tuples.
 */
export function readAll(git, { repo, worktrees, home, cwd, platform, recoverable = false, claude = null, gone: sessionGone = undefined, readdir = readdirSync, readlink = readlinkSync, lstat = lstatSync }) {
  const records = parseWorktrees(read(git, repo, ['worktree', 'list', '--porcelain', '-z']));
  if (!records.length) throw new Unavailable('a read failed');
  const main = realpathSync.native(records[0].worktree);
  if (isLink(join(main, '.claude'), platform) || isLink(join(main, '.claude', 'worktrees'), platform)) throw new Unavailable('the worktrees folder or its parent is a link');
  const container = join(main, '.claude', 'worktrees');
  const sessions = sessionCwds(home, platform, sessionGone);
  const used = [...sessions.filter(r => !isFinished(r)).map(r => r.cwd), cwd].flatMap(forms);
  const finished = sessions.filter(isFinished).map(r => ({ jobId: r.jobId, sessionId: r.sessionId, file: r.file, pid: r.pid, forms: forms(r.cwd) }));
  // Claude Code's background jobs (PACT-36): a read that fails is null, which keeps every session on the list and never the run.
  const jobs = jobRecords(home, platform, readdir);
  const origin = read(git, main, ['for-each-ref', '--format=%(symref)', 'refs/remotes/origin/HEAD']).trim();
  const defaults = origin.startsWith('refs/remotes/origin/') ? [origin.slice('refs/remotes/origin/'.length)] : ['main', 'master'];
  const stashes = read(git, main, ['stash', 'list', '-z', '--format=%gd%x1f%gs']).split('\0').filter(Boolean).map(s => s.split('\x1f'));
  // `branch -d` runs from the main worktree, so a program its own config names keeps every worktree.
  const mainKeep = recoverable ? configKeep(git, main) : null;
  const mainHeld = mainKeep ? { keep: mainKeep, lists: [] } : null;
  const repoConfig: { repo?: { ok: boolean, stdout: string } } = {};
  /** Whether the repository is a partial clone, which can lack objects by design; asked only after a read failed. */
  const partial = () => git(main, ['config', '--get-regexp', '^(extensions\\.partialclone|remote\\..*\\.promisor)$']).ok;
  const items: Item[] = [];
  for (const rec of records.slice(1)) {
    if ('bare' in rec) continue;
    const path = resolve(rec.worktree);
    if (fold(dirname(path), platform) !== fold(container, platform)) continue;
    const name = basename(path);
    if (worktrees.length && !worktrees.includes(name)) continue;
    const branch = typeof rec.branch === 'string' && rec.branch.startsWith('refs/heads/') ? rec.branch.slice('refs/heads/'.length) : null;
    const item: Item = { name, path, branch, tip: rec.HEAD ?? '', keep: null };
    items.push(item);
    try {
      // A linked folder is kept before anything resolves or reads through it.
      if (isLink(path, platform)) {
        item.keep = 'the folder is a link';
        continue;
      }
      // In use when any form of a cwd sits in any form of the worktree: a link either way keeps it.
      const where = forms(path);
      if (used.some(c => where.some(w => within(c, w, platform)))) {
        item.keep = 'in use';
        continue;
      }
      // Held only by finished sessions (PACT-80): free to read on when remove can stop them, in use when it cannot.
      const mine = finished.filter(s => s.forms.some(c => where.some(w => within(c, w, platform))));
      let stops = null;
      if (mine.length) {
        // One finished session, whose pid is the one in the worktree's own lock, and whose jobId and sessionId no other
        // status file carries, so a stale lock or a second session never stops the wrong one.
        const lockPid = 'locked' in rec && isSessionLock(rec.locked, name) ? rec.locked.slice(`claude session ${name} (pid `.length, -1) : null;
        const twin = mine.length === 1 && sessions.some(r => r.file !== mine[0].file && (r.jobId === mine[0].jobId || r.sessionId === mine[0].sessionId || (typeof r.sessionId === 'string' && r.sessionId.startsWith(mine[0].jobId))));
        if (mine.length > 1 || twin || lockPid !== String(mine[0].pid)) {
          item.keep = 'in use';
          continue;
        }
        if (claude === null) {
          item.keep = 'in use';
          item.note = 'a finished background session holds it; claude was not found, so the cleaner does not stop it';
          continue;
        }
        stops = [mine[0].jobId, mine[0].pid];
      }
      // A name outside the --worktree set could dress its line.
      if (!NAME_RE.test(name)) {
        item.keep = 'a folder name the cleaner does not read';
        continue;
      }
      // A branch name outside the rule can't go in --exclude, so its commits go unread and the worktree stays.
      if (branch !== null && !BRANCH_RE.test(branch)) {
        item.keep = 'a branch name the cleaner does not read';
        continue;
      }
      const nowhere = branch === null
        ? read(git, main, ['rev-list', '--not', '--remotes', '--branches', '--not', '--end-of-options', item.tip])
        : read(git, main, ['rev-list', '--not', '--remotes', `--exclude=${branch}`, '--branches', '--not', '--end-of-options', `refs/heads/${branch}`]);
      const unpushed = nowhere.trim() ? nowhere.trim().split('\n').length : 0;
      // On a branch these commits stay on the branch after the folder goes, so the worktree is read on through every
      // later check. On a detached head nothing would name them: a hard keep.
      if (unpushed && branch === null) {
        item.keep = COMMITS;
        continue;
      }
      const gone = 'prunable' in rec || !present(path);
      // git lists no folder link to an empty folder and skips a `.git` entry, and its removal might walk into either,
      // so the cleaner walks a folder that is still there itself, in every run, links never entered (#454).
      // The walk runs no git and enters no link (it lists, and resolves the real path of each folder a listing
      // showed as plain), so it comes before any git call in the worktree (#442): git's status, its config and
      // its index reads follow a junction on Windows, and a session can plant one aimed at a share.
      let walked: { links: string[], gits: string[], reparse: string[] } = { links: [], gits: [], reparse: [] };
      if (present(path)) {
        try {
          walked = walkTree(path, readdir, undefined, platform);
        } catch {
          item.keep = READ_FAILED;
          item.keepLists = [];
          continue;
        }
      }
      // Without the flag, links that are all package links (PACT-170) read on: each was walked, by listings and
      // link reads alone, to a place inside the worktree, so nothing git follows in it leaves it. remove deletes them.
      let pkgLinks: string[] | null = null;
      if (walked.links.length && !recoverable) pkgLinks = packageLinks(path, walked.links, walked.reparse, platform, { readdir, readlink });
      // The main worktree's config keep reads nothing in this folder, so it still comes first. A link keeps the
      // worktree with no git call in it, so the changed and untracked files git would name are not listed.
      if (walked.links.length && !pkgLinks && !(recoverable && mainHeld)) {
        item.keep = LINK_KEEP;
        item.keepLists = [['links', walked.links, true], ['.git entries', walked.gits]];
        continue;
      }
      // A folder already gone holds nothing to lose; only git's record goes. A
      // record git calls prunable over a folder still there is read by nothing.
      // The main worktree's keep holds a gone record too, since `branch -d` runs there.
      // The pointer check runs in every run (#442): git's setup reads the root `.git` pointer and probes the folder it
      // names before any other work, so a pointer naming a share must keep the worktree before git runs in it.
      // The repository's config and the worktree's config.worktree are read next, as files, in every run (PACT-192): git
      // loads both, includes and all, at its first call in the worktree.
      let admin = null;
      let own: string | null = null;
      const held = recoverable && mainHeld
        ? mainHeld
        : gone
          ? (recoverable && present(path) ? { keep: READ_FAILED, lists: [] } : null)
          : (admin = pointsHome(main, path, platform)) === null
            ? { keep: POINTER, lists: [] }
            : (own = ownConfigKeep(git, main, admin, platform, repoConfig)) !== null
              ? { keep: own, lists: [] }
              : recoverable ? heldBack(git, path, platform) : null;
      if (held) {
        item.keep = held.keep;
        item.keepLists = held.lists;
        continue;
      }
      // A nested `.git` entry is never entered by the walk, and git's status probes the folder a nested pointer names,
      // so the keep for one is decided before status, from the index alone (#442). Only a populated submodule whose
      // pointer names a folder under the main repository's git folder is one git sees; any other entry keeps the worktree.
      if (walked.gits.length) {
        try {
          const gitlinks = new Set(read(git, path, ['ls-files', '--stage', '-z']).split('\0').filter(e => e.startsWith('160000 ')).map(e => e.slice(e.indexOf('\t') + 1)));
          walked.gits = walked.gits.filter(g => !(g.endsWith('/.git') && gitlinks.has(g.slice(0, -'/.git'.length)) && submoduleGitDir(main, join(path, g), platform) !== null));
        } catch {
          item.keep = READ_FAILED;
          item.keepLists = [];
          continue;
        }
        if (walked.gits.length) {
          item.keep = GIT_KEEP;
          item.keepLists = [['.git entries', walked.gits]];
          continue;
        }
      }
      // git's own test before a removal (PACT-170): a `modules` folder in the admin folder, or a gitlink whose path
      // holds a .git entry, and git refuses without --force, so a tag would only meet a refusal. No override takes
      // it either (#523). The keep names the hand removal, an unlock first when git lists a lock.
      let subs: string[] | null = null;
      let index: IndexEntry[] = [];
      const dir = `.claude/worktrees/${esc(name)}`;
      const subKeep = (why: string | null, lists: any[] = []) => {
        item.keep = SUBMODULE_KEEP;
        item.note = [
          ...(why ? [`not settled: ${why}`] : []),
          'to remove it by hand, first run git status in it and in each submodule: --force deletes their changed and untracked files. Then, from the repository root:',
          ...('locked' in rec ? [`  git worktree unlock ${dir}`] : []),
          `  git worktree remove --force ${dir}`,
        ];
        item.keepLists = [...lists, ['submodules', subs ?? []]];
      };
      if (!gone) {
        try {
          index = indexEntries(git, path);
          subs = submodulesOf(index, path, admin);
        } catch {
          item.keep = READ_FAILED;
          item.keepLists = [];
          continue;
        }
        // A modules folder with no populated submodule, or any with --recoverable, is kept as before. A populated one
        // reads on, after status, to the settled check (PACT-175).
        if (subs && (recoverable || !subs.length)) {
          subKeep(null);
          continue;
        }
      } else {
        // A gone folder's admin folder can still hold a submodule's git folder, which the removal deletes unread
        // (PACT-189): its `modules` keeps the record, as it keeps one whose folder is there.
        let modules;
        try {
          modules = goneModules(main, path, platform);
        } catch {
          item.keep = READ_FAILED;
          item.keepLists = [];
          continue;
        }
        if (modules) {
          subKeep(null);
          continue;
        }
      }
      // The checks that run before any git call reads a submodule (PACT-175), its status included.
      if (subs) {
        const before = subsBefore(git, { path, admin, main, subs, index, lock: 'locked' in rec ? String(rec.locked) : null, name, platform });
        if ('why' in before) {
          subKeep(before.why);
          continue;
        }
      }
      let status = '';
      if (!gone) {
        // --ignore-submodules=none: a submodule's changed or untracked files, or a HEAD the index doesn't record, show
        // as a change whatever .gitmodules or a setting says (PACT-175). Only a gitlink is affected.
        const r = git(path, [...(subs ? SUB_PINS : []), 'status', '--porcelain=v1', '-z', '--ignored', '--no-renames', '--ignore-submodules=none']);
        if (!r.ok && (recoverable || partial())) {
          item.keep = READ_FAILED;
          continue;
        }
        if (!r.ok) throw new Unavailable('a read failed');
        status = r.stdout;
      }
      const lists = parseStatus(status);
      const named = [['changed files', lists.changed], ['untracked files', lists.untracked], ['ignored files', lists.ignored]];
      // git's own check before a removal can trust a cache in the worktree's
      // index, which a session can write, so with the flag the cleaner's own
      // read of changed and untracked files keeps the worktree too.
      if (recoverable && (lists.changed.length || lists.untracked.length || lists.ignored.length)) {
        item.keep = lists.changed.length || lists.untracked.length ? CHANGED : IGNORED;
        item.keepLists = named;
        continue;
      }
      // A worktree whose submodules are settled reads on with them in its facts; any other keeps it (PACT-175).
      let settled: { path: string, head: string, ignored: string[] }[] | null = null;
      if (subs) {
        const s = settle(git, { path, subs, lists, platform });
        if ('why' in s) {
          subKeep(s.why, s.why === NS_CHANGED ? [['changed files', lists.changed], ['untracked files', lists.untracked]] : []);
          continue;
        }
        settled = s.facts.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      }
      // What an override would take (#523): read for a folder that is present, in every run, after every keep.
      item.risk = gone ? { submodules: false, hidden: [], failed: false, changed: [], untracked: [], files: [] } : overrideRead(git, path, admin, recoverable, lstat, index);
      const subjects = branch === null ? [] : [`WIP on ${branch}:`, `On ${branch}:`];
      // The session that ran here (PACT-36), matched now while the folder is there and carried to the removal.
      const session = sessionOf(jobs, where, branch, stops, platform);
      if (session) item.session = session;
      item.facts = {
        main,
        folder: name,
        branch,
        tip: item.tip,
        // The reason, not just a yes: a lock added, dropped or changed since show reads as changed.
        lock: 'locked' in rec ? rec.locked : null,
        gone,
        branchKept: unpushed ? COMMITS : branch !== null && defaults.includes(branch) ? 'the default branch' : null,
        ...lists,
        // The package links join the facts only when there are any, so every other tag is as it was (PACT-170 C5).
        ...(pkgLinks ? { packageLinks: pkgLinks } : {}),
        // The settled submodules join the facts only when there are any, so every other tag is as it was (PACT-175).
        ...(settled ? { submodules: settled } : {}),
        // The sessions join the facts, so a session that changes reads as changed.
        ...(stops ? { stops } : {}),
        // The session joins the facts only when a job named the folder (or the list failed), so every other tag is as it was.
        ...(session ? { session } : {}),
        stashes: stashes.filter(([, s]) => subjects.some(p => s?.startsWith(p))).map(([ref]) => ref),
        ...(unpushed ? { unpushed } : {}),
        // The flag joins the facts, so a tag from a run without it never passes a run with it.
        ...(recoverable ? { recoverable: true } : {}),
      };
      item.overrideTag = overrideTagOf(item);
      // With commits found nowhere else, a yes takes only a folder whose override read found nothing (PACT-494).
      if (unpushed && !item.overrideTag) {
        const { submodules, failed, hidden } = item.risk;
        if (failed) item.keep = READ_FAILED;
        else if (hidden.length) {
          item.keep = HIDES;
          item.keepLists = [['files git does not check for edits', hidden]];
        } else if (submodules) {
          item.keep = SUBMODULE_COMMITS;
          item.note = 'push the branch, then run show again';
          item.keepLists = [['submodules', index.filter(e => e.mode === '160000').map(e => e.path)]];
        }
      }
      item.tag = item.keep || (unpushed && item.overrideTag) ? null : tagOf(item.facts);
    } catch (e) {
      // With the flag, or in a partial clone, where no call fetches a missing object (PACT-350), one worktree's failing
      // read keeps that worktree alone.
      if (!recoverable && !partial()) throw e;
      item.keep = READ_FAILED;
      item.keepLists = [];
      delete item.facts;
      delete item.tag;
      delete item.risk;
      delete item.overrideTag;
      delete item.session;
    }
  }
  // The sessions whose worktree is already gone come after the worktrees (PACT-36).
  for (const o of orphansOf(jobs, records, main, container, worktrees, platform)) {
    // With no claude to take it off, an orphan's session stays, and it gets no tag (PACT-36).
    if (claude === null && o.session?.job) {
      o.session = { ...o.session, stay: NO_CLAUDE };
      o.tag = null;
    } else if (o.session?.branch && !branchGoneIn(git, main, o.session.branch)) {
      // Its branch still there, remove would keep the session, so show says so and gives no tag.
      o.session = { ...o.session, stay: BRANCH_THERE };
      o.tag = null;
    }
    items.push(o);
  }
  // The branches left with no worktree come last (PACT-267).
  items.push(...strandedOf(git, { records, main, container, worktrees, defaults, recoverable, held: mainKeep, platform }));
  // With no claude, or when its branch stays, a worktree's sure match stays too. A new object, so the facts' session,
  // which the tag covers, is unchanged.
  for (const i of items) {
    if (!i.session?.job || i.orphan) continue;
    if (claude === null) i.session = { ...i.session, stay: NO_CLAUDE };
    else if (i.session.branch && i.facts.branchKept) i.session = { ...i.session, stay: BRANCH_THERE };
  }
  return items;
}

// ---------------------------------------------------------------- show and remove

const short = tip => (/^[0-9a-f]{7,}$/.test(tip) ? tip.slice(0, 7) : 'unknown');

/** A name in quotes, a quote inside it escaped, so it can't pass for the cleaner's own words. */
const quoted = s => `"${esc(s, true)}"`;
/** A worktree folder name: as it is when it fits the --worktree set, else quoted. */
const folderName = s => (NAME_RE.test(s) ? s : quoted(s));

function listLines(title, names, show = quoted, cap = LISTED) {
  if (!names.length) return [];
  const shown = names.slice(0, cap).map(n => `    ${show(n)}`);
  return [`  ${title}:`, ...shown, ...(names.length > cap ? [`    and ${names.length - cap} more`] : [])];
}

/**
 * The undo line (#523): the first form that applies, with every name escaped.
 * `files`: the removal deletes changed or untracked files, which nothing
 * brings back. `stays`: the branch stays, so the worktree is added on it;
 * otherwise the branch is deleted and `-b` makes it again. Each form but
 * `none` says what it does not restore.
 */
function undoLine(f, { files, stays }) {
  const tail = (branchRef) => `; not restored: ignored files, the worktree's reflog, refs and config${branchRef ? ", the branch's reflog and upstream" : ''}${f.lock !== null ? ', the lock' : ''}`;
  if (files) return `  undo: none; the files above are gone for good${tail(false)}`;
  const dir = `.claude/worktrees/${esc(f.folder)}`;
  const root = '  undo, from the repository root: git worktree add';
  if (f.branch === null) return `${root} --detach ${dir} ${f.tip}${tail(false)}`;
  if (stays) return `${root} ${dir} ${esc(f.branch)} (it was at ${f.tip})${tail(false)}`;
  return `${root} -b ${esc(f.branch)} ${dir} ${f.tip}${tail(true)}`;
}

/** One candidate's name-back. */
export function blockLines(item) {
  // A session whose worktree is gone (PACT-36): its own block, with a tag when one job names the folder.
  if (item.orphan) return [`gone worktree ${folderName(item.name)}`, item.session?.stay ? `  its session stays in the list: ${item.session.stay}` : `  ${ORPHAN_LINE}`, ...(item.tag ? [`  tag ${item.tag}`] : [])];
  // A branch whose worktree is gone (PACT-267): one line, then its tag or why it is kept.
  if (item.stranded) return [`stranded branch ${esc(item.name)} at ${short(item.tip ?? '')}: its worktree is gone${item.onRemote ? ', every commit is on a remote' : ''}`, item.tag ? `  tag ${item.tag}` : `  kept: ${item.keep}`];
  const out = [`worktree ${folderName(item.name)}`];
  // The links list is never cut: each link is a step the owner must take by hand first.
  if (item.keep) return [...out, `  kept: ${item.keep}`, ...[item.note ?? []].flat().map(n => `  ${n}`),...(item.keepLists ?? []).flatMap(([title, names, all]) => listLines(title, names, quoted, all ? Infinity : LISTED))];
  const f = item.facts;
  const over = item.overrideTag ?? null;
  // With an override tag, the lists are the override read's: every file, no folder collapsed, none cut.
  const changed = over ? item.risk.changed : f.changed;
  const untracked = over ? item.risk.untracked : f.untracked;
  const files = Boolean(over) && changed.length + untracked.length > 0;
  const commitsStay = !over && f.branchKept === COMMITS;
  out.push(f.branch === null ? `  detached at ${short(f.tip)}` : `  branch ${esc(f.branch)} at ${short(f.tip)}`);
  // The session that ran here (PACT-36): it leaves the list after the removal, or the reason it stays.
  const s = item.session;
  if (s) out.push(s.stay ? `  its session stays in the list: ${s.stay}` : `  ${SURE_LINE}`);
  if (f.stops) out.push('  in use by a finished background session; remove stops it first');
  // The counts are printed so that a cut display still states the loss.
  if (files) out.push(`  WARNING: the override deletes ${changed.length} changed and ${untracked.length} untracked file(s) git holds no copy of`);
  if (over && f.branchKept === COMMITS) out.push(`  WARNING: the override removes the folder; branch ${esc(f.branch)} keeps its ${f.unpushed} commits`);
  if (commitsStay) out.push(`  branch ${esc(f.branch)} stays with its ${f.unpushed} commits, found nowhere else`);
  if (f.gone) out.push("  folder gone, only git's record goes");
  // A finished session's lock is not a stopped session's yet: the stops line above covers it.
  if (f.lock !== null && !f.stops) out.push(isSessionLock(f.lock, f.folder) ? '  locked by a stopped session; remove unlocks it' : over ? '  locked, its holder is not named: the override lifts the lock' : '  locked, git will refuse');
  if (over) {
    out.push(...listLines(`changed files, lost if overridden (${changed.length})`, changed, quoted, Infinity));
    out.push(...listLines(`untracked files, lost if overridden (${untracked.length})`, untracked, quoted, Infinity));
  } else {
    out.push(...listLines('changed files, git will refuse', f.changed));
    out.push(...listLines('untracked files, git will refuse', f.untracked));
  }
  out.push(...listLines('ignored, deleted with the folder, with everything inside', f.ignored));
  // The count, not the list: a pnpm install makes thousands (PACT-170).
  if (f.packageLinks) out.push(`  package links: ${f.packageLinks.length} inside node_modules; remove deletes each link itself, never what it points to`);
  // A settled worktree's submodules, every one, and their ignored files, which go with the folder (PACT-175).
  if (f.submodules) {
    out.push(...listLines('submodules, clean, every commit on a remote; remove passes --force once for them', f.submodules.map(s => s.path), quoted, Infinity));
    out.push(...listLines('ignored in submodules, deleted with the folder', f.submodules.flatMap(s => s.ignored.map(n => `${s.path}/${n}`))));
  }
  // Stash refs are git's own stash@{n}, never a name someone chose.
  out.push(...listLines('stash entries made on it, kept: the cleaner never touches stashes', f.stashes, esc));
  // The commits have a line of their own.
  if (f.branchKept && f.branchKept !== COMMITS) out.push(`  branch kept: ${f.branchKept}`);
  if (item.risk?.hidden.length) {
    const shown = listLines('no override: git is told not to check edits in these files, and a yes deletes those edits too', item.risk.hidden);
    shown[0] = shown[0].slice(0, -1);
    out.push(...shown);
  }
  if (over || commitsStay) out.push(undoLine(f, { files, stays: Boolean(f.branchKept) }));
  if (item.tag) out.push(over ? `  tag ${item.tag}: a yes alone leaves it, git refuses` : `  tag ${item.tag}`);
  if (over) out.push(`  override tag ${over}${files ? ` (deletes ${changed.length} changed, ${untracked.length} untracked)` : ''}: pass it as --override ${f.folder}=${over}, a step kept for the owner, only on the owner's own words in chat`);
  return out;
}

/** Why git refused a worktree, from the facts show named. */
const refusedFor = f => (f.changed.length || f.untracked.length ? 'left, git refused: it holds changed or untracked files' : f.lock !== null && !isSessionLock(f.lock, f.folder) ? 'left, git refused: it is locked' : 'left, git refused it');

/**
 * remove's work on the candidates whose yes tags are in `yes`, or whose folder
 * and override tag make a pair in `override` (#523). `again(name)` is the last
 * read of one folder, run before a forced removal.
 */
function removeAll(git, items, { yes, override }, platform, again, stopper) {
  const lines = [];
  const counts = { removed: 0, left: 0 };
  const wanted = new Set(yes ?? []);
  const pairs = (override ?? []).map(p => ({ ...p, hit: false }));
  const main = items.find(i => i.facts)?.facts.main;
  let stopped = false;
  /** The sessions to take off, after every removal (PACT-36). */
  const offs: { item: Item, at: number | null, why?: string | null }[] = [];
  for (const item of items) {
    // A session whose worktree is gone goes on its own yes; there is no worktree to remove.
    if (item.orphan) {
      if (item.tag && wanted.has(item.tag)) {
        wanted.delete(item.tag);
        offs.push({ item, at: null });
      }
      continue;
    }
    if (item.stranded) {
      if (!item.tag || !wanted.delete(item.tag)) continue;
      const head = `stranded branch ${esc(item.name)}`;
      const d = stopped ? { ok: false, why: 'the run stopped before it' } : deleteBranch(git, item.main as string, item.name, item.tip ?? '', platform);
      counts[d.ok ? 'removed' : 'left'] += 1;
      lines.push(d.ok ? `${head}: deleted; it was at ${item.tip}` : `${head}: left: ${d.why}`, ...(d.stderr === undefined ? [] : [gitSaid(d.stderr, [[item.main as string, '<repo>']], platform)]));
      continue;
    }
    const matched = item.overrideTag ? pairs.filter(p => p.folder === item.name && p.tag === item.overrideTag) : [];
    const forced = matched.length > 0;
    const byYes = Boolean(item.tag) && wanted.has(item.tag);
    if (!forced && !byYes) continue;
    for (const p of matched) p.hit = true;
    // Named in both lists, the forced path takes it and neither counts as changed.
    if (byYes) wanted.delete(item.tag);
    if (stopped) {
      counts.left += 1;
      lines.push(`worktree ${esc(item.name)}: left, the run stopped before it`);
      continue;
    }
    try {
      removeOne(git, item, main, platform, lines, counts, { again, forced, stopper });
    } catch {
      // A failure part way counts this item, and every one after it, as left.
      stopped = true;
      counts.left += 1;
      lines.push(`worktree ${esc(item.name)}: left, the run stopped here`);
    }
    // Only a worktree counted removed takes its session along; one left for any reason leaves it on the list.
    if (item.removedOk && item.session) offs.push({ item, at: lines.length });
  }
  // A branch is gone only when git lists no local branch of that exact name; a read that fails counts as there.
  // The main folder comes from a worktree's facts, or from an orphan when --worktree named only gone worktrees.
  const top = main ?? items.find(i => i.orphan && i.main)?.main;
  const branchGone = (b: string) => typeof top === 'string' && branchGoneIn(git, top, b);
  takeOffAll(offs, stopper, branchGone);
  // Each worktree's session line goes under its own report; an orphan's goes at the end. Later inserts first, so each index holds.
  for (const o of [...offs].reverse()) if (o.at !== null) lines.splice(o.at, 0, `  ${o.why ? `session stays in the list: ${o.why}` : 'session taken off the list'}`);
  for (const o of offs) if (o.at === null) lines.push(`gone worktree ${folderName(o.item.name)}: ${o.why ? `session stays in the list: ${o.why}` : 'session taken off the list'}`);
  const sessions = offs.length ? { off: offs.filter(o => !o.why).length, stayed: offs.filter(o => o.why).length } : null;
  return { lines, ...counts, changed: wanted.size + pairs.filter(p => !p.hit).length, sessions };
}

/**
 * One candidate's removal, its report added to `lines` and its count to
 * `counts`. With `again`, the removal is forced (#523): the folder is read once
 * more first, and any lock and any listed file go.
 */
function removeOne(git, item, main, platform, lines, counts, ctx) {
  const at = lines.length;
  const head = `worktree ${folderName(item.name)}`;
  const mark = { stopped: false };
  try {
    removeCore(git, item, main, platform, lines, counts, ctx, mark);
  } finally {
    // The report line gains the stop in front of its usual text (PACT-80).
    if (mark.stopped && lines[at]?.startsWith(`${head}: `)) lines[at] = `${head}: session stopped, ${lines[at].slice(head.length + 2)}`;
  }
}

/** The stop of one worktree's session (PACT-80 S3.3): whether `claude stop` exited 0 in time. */
function stopSession(item, stopper) {
  const r = stopper.spawn(stopper.claude.file, [...stopper.claude.args, 'stop', item.facts.stops[0]], { cwd: stopper.cwd, env: stopper.env, encoding: 'utf8', timeout: STOP_MS, windowsHide: true });
  return !r.error && r.status === 0;
}

/** Whether the folder is free (PACT-80 S3.4): no status file names it, and no stopped pid is alive. */
function folderFree(item, stopper, platform) {
  let held;
  try {
    const where = forms(item.path);
    held = stopper.cwds().some(c => forms(c).some(w => where.some(x => within(w, x, platform))));
  } catch {
    return false;
  }
  return !held && !stopper.alive(item.facts.stops[1]);
}

function removeCore(git, item, main, platform, lines, counts, { again: reread, forced, stopper }, mark) {
  const f = item.facts;
  const head = `worktree ${folderName(item.name)}`;
  const again = forced ? reread : null;
  const left = (why, extra = []) => {
    counts.left += 1;
    lines.push(`${head}: ${why}`, ...extra, ...(f.branch !== null ? [`  the branch stays: ${esc(f.branch)}`] : []));
  };
  if (f.stops) {
    // 1. Only when git would not refuse: the override covers what git refuses, the yes path does not.
    if (!forced && (f.changed.length || f.untracked.length || (f.lock !== null && !isSessionLock(f.lock, f.folder)))) return left('left, git would refuse, so the session was not stopped');
    // 2. The sessions, read again: nothing is stopped on a change.
    let fresh = null;
    try {
      fresh = reread(item.name);
    } catch {
      // a failed read is a change
    }
    if (!fresh?.facts || JSON.stringify(fresh.facts.stops) !== JSON.stringify(f.stops)) return left('left, it changed since the read');
    // 3. The session stops; a failure leaves the worktree, its branch and its lock as they are.
    if (!stopSession(item, stopper)) return left('left, the session did not stop');
    // 4. The wait for the folder to be free.
    mark.stopped = true;
    const end = stopper.now() + WAIT_MS;
    while (!folderFree(item, stopper, platform)) {
      if (stopper.now() >= end) return left('left, the session stopped but still holds the folder; run show again');
      stopper.sleep(POLL_MS);
    }
  }
  // A settled worktree's last read (PACT-175): --force will skip git's own check, so work written since remove's
  // read, a stopping session's included, leaves the worktree.
  // Any worktree is read again once its session has stopped: a commit the session made off the branch meanwhile would
  // go with the folder (PACT-494).
  if ((f.submodules || f.stops) && !forced) {
    let fresh = null;
    try {
      fresh = reread(item.name);
    } catch {
      // a failed read is a change
    }
    if (!fresh || !(f.stops ? sameAfterStop(fresh, f) : fresh.tag === item.tag)) return left('left, it changed since the read');
  }
  // The last read, before any lock is lifted: a hard keep that now holds, any fact that differs, or a read that throws leaves the worktree.
  if (again) {
    let fresh = null;
    try {
      fresh = again(item.name);
    } catch {
      // a failed read is a change
    }
    // After a stop the sessions are gone from a fresh read, so its tag is compared with the one the facts give without them.
    if (!fresh || fresh.overrideTag !== (f.stops ? overrideTagOf(item, true) : item.overrideTag)) return left('left, it changed since the read');
  }
  // Package links go first, each by one unlink of the link itself, never recursive and never its target (PACT-170);
  // unlink refuses a real folder. The first failure leaves this worktree alone, before any lock is lifted.
  for (const link of f.packageLinks ?? []) {
    try {
      stopper.unlink(join(item.path, ...link.split('/')));
    } catch (e) {
      const code = typeof e?.code === 'string' && /^[A-Z0-9_]+$/.test(e.code) ? e.code : 'unknown';
      const shown = platform === 'win32' ? link.replace(/\//g, '\\') : link;
      return left(`left, a package link did not come off (${code}): ${quoted(link)}`, [`  remove that link itself, never with a recursive delete: from the worktree, rmdir ${quoted(shown)} in Command Prompt, rm ${quoted(shown)} elsewhere; then run show again`]);
    }
  }
  const linksGone = f.packageLinks ? ['  its package links were deleted; a package install puts them back'] : [];
  // git's own words on a refusal, one line, its paths made relative (PACT-170).
  const said = (r: { stderr?: string }) => [gitSaid(r.stderr, [[item.path, `.claude/worktrees/${f.folder}`], [main, '<repo>']], platform)];
  const listed = again ? item.risk.changed.length + item.risk.untracked.length : 0;
  // A stopped session's own lock comes off just before the removal; git's other refusals still stand. An override lifts any lock.
  const lifted = f.lock !== null && (Boolean(again) || isSessionLock(f.lock, f.folder));
  if (lifted) {
    const u = git(main, ['worktree', 'unlock', item.path]);
    if (!u.ok) return left('left, git refused: it is locked', [...said(u), ...linksGone]);
  }
  // --force at most once: with an override's listed files, or for settled submodules on a yes (PACT-175), which an
  // override never reaches. git's own lock check still holds, since one --force never removes a locked worktree.
  const force = listed > 0 || (Boolean(f.submodules) && !again);
  const rm = git(main, ['worktree', 'remove', ...(force ? ['--force'] : []), item.path]);
  const ok = rm.ok;
  // A refusal leaves the lock as it was found.
  const relock = !ok && lifted ? (git(main, ['worktree', 'lock', ...(f.lock === '' ? [] : ['--reason', f.lock]), item.path]).ok ? [] : ['  the lock was not put back']) : [];
  const note = [...(ok ? [] : [...said(rm), ...linksGone]), ...(listed ? ['  some listed files may already be gone'] : [])];
  if (present(item.path)) {
    const link = isLink(item.path, platform) ? ['  it is a link: remove the link, not what it points to'] : holdsLink(item.path) ? ['  it holds a link: remove the link itself first, never with a recursive delete'] : [];
    return left(ok ? 'left' : refusedFor(f), [...note, ...relock, '  the folder stays: remove it by hand', ...link]);
  }
  if (!ok) return left(refusedFor(f), [...note, ...relock]);
  // The folder and git's record went, so the worktree counts as removed, whatever its branch does (PACT-267).
  const deleted = f.branch === null || f.branchKept ? { ok: true } : deleteBranch(git, main, f.branch, f.tip, platform);
  const tail = !deleted.ok ? `; branch ${esc(f.branch)} kept: ${deleted.why}` : deleted.pinned ? `; branch ${esc(f.branch)} was at ${f.tip}` : '';
  const why = deleted.stderr === undefined ? [] : said({ stderr: deleted.stderr });
  if (again) {
    const c = item.risk.changed.length;
    const u = item.risk.untracked.length;
    const parts = [
      ...(c ? [`${c} changed file${c === 1 ? '' : 's'} deleted`] : []),
      ...(u ? [`${u} untracked file${u === 1 ? '' : 's'} deleted`] : []),
      ...(f.lock !== null ? ['lock removed'] : []),
      ...(f.branchKept === COMMITS ? [`branch ${esc(f.branch)} kept with ${f.unpushed} commits`] : []),
    ];
    const undo = undoLine(f, { files: c + u > 0, stays: Boolean(f.branchKept) || !deleted.ok });
    lines.push(`${head}: removed, overridden: ${parts.join(', ')}${tail}`, ...why, undo);
    counts.removed += 1;
    item.removedOk = true;
    return;
  }
  if (f.branchKept === COMMITS) lines.push(`${head}: removed; branch ${esc(f.branch)} kept with ${f.unpushed} commits`, undoLine(f, { files: false, stays: true }));
  else lines.push(`${head}: removed${f.branchKept ? `; branch ${esc(f.branch)} kept: ${f.branchKept}` : tail}`, ...why);
  counts.removed += 1;
  item.removedOk = true;
}

/**
 * The one NEXT line each usage refusal earns (PACT-52): what to do instead, in
 * fixed words. It names no argument, path or value, so a refusal's output
 * still carries none.
 */
export const NEXT_FOR = Object.freeze({
  'usage/command': 'NEXT: the first argument is `show` or `remove`. `show` names each worktree it would remove, with its tags; `remove` takes the tags of a show run just before.',
  'usage/unknown-option': 'NEXT: the options are `--recoverable`, `--repo <dir>`, `--worktree <name>`, and, for `remove`, `--yes <tag>[,<tag>]...` and `--override <folder>=<tag>[,...]`. Drop the argument at the position the REFUSED line gives.',
  'usage/value': 'NEXT: the option at the position the REFUSED line gives takes a value straight after it. Add the value and run again.',
  'usage/repeated': 'NEXT: give `--recoverable`, `--repo`, `--yes` and `--override` once each, with several tags or pairs after one flag, comma between; only `--worktree` may repeat. Drop the repeat.',
  'usage/worktree-name': 'NEXT: `--worktree` takes a plain folder name under .claude/worktrees, as show prints it: letters and digits in any script, combining marks, dot, underscore, dash, plus and at, starting with a letter, digit or underscore, with no slash. Copy the name from a show block and run again.',
  'usage/tag': 'NEXT: `--yes` takes show\'s 10-character tags, comma between; `--override` takes `<folder>=<tag>` pairs with 16-character override tags. Copy them from the show blocks as printed.',
  'usage/override-name': 'NEXT: each `--override` pair is `<folder>=<tag>`, the folder a plain name as show prints it: letters and digits in any script, combining marks, dot, underscore, dash, plus and at, starting with a letter, digit or underscore, with no slash. Copy the pair from the show block and run again.',
  'home/unwritable': 'NEXT: run the same command outside your harness\'s sandbox, which keeps the home folder read-only. In Codex, ask to run it with escalated permissions; `show`, in the form your rules file gives, needs no asking once the pact is installed with the cleaner on.',
  'repo/network': 'NEXT: opening a network path can send your Windows sign-in to its host, so the cleaner opens none. Run it on the machine that holds the repository, or inside WSL for one kept there, and give `--repo` a full local path. If a worktree record names the share, `git worktree list` shows it, but opens the share too: run it only for a share you trust, then move or remove that worktree by hand.',
  'repo/search': 'NEXT: run the cleaner from the main worktree\'s top folder, or give it as `--repo`. The nearest git folder at or above the one given is not a whole `.git`: a bare repository, an empty or broken `.git`, or one the cleaner can\'t read. git may run programs such a folder names, so look at its config before you use git there.',
  'usage/yes-missing': 'NEXT: `remove` needs `--yes <tags>`, `--override <folder>=<tag>`, or both, from a show run just before. Run show, then remove with its tags.',
});

const refused = refusals => ({
  code: 2,
  lines: [...refusals.map(r => `REFUSED ${r.rule} ${r.where}`), ...new Set(refusals.map(r => NEXT_FOR[r.rule]).filter(Boolean)), `RESULT: refused ${refusals.length}`],
});
const unavailable = (why: string, next: string[] = []) => ({ code: 4, lines: [`the cleaner is unavailable: ${why}`, ...next, 'RESULT: unavailable'] });

/**
 * One run: `argv` after the script's name, and `io` holding env, home, cwd,
 * and optionally platform, spawn, rm, readdir, sleep, alive, pidDomain and now, which
 * stand in for the platform and the process, folder-delete, folder-read,
 * sleep, process-alive and clock calls in tests. Returns { code, lines }; the last line
 * is always the RESULT line.
 */
export function clean(argv, io) {
  const { opts, refusals } = parseArgs(argv);
  // The rule comes first in every run given an override, a refused one included: a reminder for later runs, not a control (decision 43).
  const first = r => (argv.includes('--override') ? { ...r, lines: [OVERRIDE_RULE, ...r.lines] } : r);
  if (refusals.length) return first(refused(refusals));
  return first(cleanRun(opts, io));
}

/** Path to the per-repo full show list file under `home` (PACT-272). */
export function showListPath(home, main) {
  const id = createHash('sha256').update(main).digest('hex').slice(0, 12);
  return join(home, `.pact-cleaner-show-${id}.txt`);
}

/** Write the full show list to `file` (mode 0600), refusing a symlink or non-regular file. */
function writeShowList(file, lines) {
  try {
    const st = lstatSync(file);
    if (st.isSymbolicLink() || !st.isFile()) throw new Unavailable('the show list path is not a regular file');
  } catch (e) {
    if (e instanceof Unavailable) throw e;
    if (e?.code !== 'ENOENT') throw new Unavailable('the show list path could not be read');
  }
  writeFileSync(file, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
}

/** Read shown yes-tags and override pairs from `file`; missing, symlink or unreadable returns empty sets. */
export function readShowList(file) {
  const yes: Set<string> = new Set();
  const overrides: Set<string> = new Set();
  try {
    const st = lstatSync(file);
    if (st.isSymbolicLink() || !st.isFile()) return { yes, overrides };
    const text = readFileSync(file, 'utf8');
    const r = /^RESULT: shown \d+ (\S+)$/m.exec(text);
    if (r) for (const t of r[1].split(',')) if (TAG_RE.test(t)) yes.add(t);
    const o = /^OVERRIDES: (\S+)$/m.exec(text);
    if (o) for (const p of o[1].split(',')) if (p.includes('=')) overrides.add(p);
  } catch {
    // missing or unreadable
  }
  return { yes, overrides };
}

/** Format `show` output with counts by kind, full kept/override blocks, sampled removable blocks, and full file lines (PACT-272). */
export function formatShow(items, listFile, prior = null) {
  const kept = items.filter(i => !i.tag && !i.overrideTag);
  const over = items.filter(i => Boolean(i.overrideTag));
  const removable = items.filter(i => Boolean(i.tag) && !i.overrideTag);
  const tags = items.filter(i => i.tag).map(i => i.tag);
  const allTags = prior ? [...new Set([...prior.yes, ...tags])] : tags;
  const overridePairs = over.map(i => `${i.name}=${i.overrideTag}`);
  const allOverrides = prior ? [...new Set([...prior.overrides, ...overridePairs])] : overridePairs;
  const fullLines = [
    ...items.flatMap(blockLines),
    ...(allOverrides.length ? [`OVERRIDES: ${allOverrides.join(',')}`] : []),
    `RESULT: shown ${allTags.length}${allTags.length ? ` ${allTags.join(',')}` : ''}`,
  ];
  const sample = removable.slice(0, SHOWN_SAMPLE);
  const omitted = removable.length - sample.length;
  // What the cut blocks would have said is lost for good (PACT-494).
  const losing = removable.slice(SHOWN_SAMPLE).filter(i => i.facts?.ignored.length || i.facts?.submodules?.some(s => s.ignored.length)).length;
  const how = tags.length || over.length ? (over.length ? HOW_TO : HOW_TO.slice(0, 2)) : [];
  const resultLine = `RESULT: shown ${tags.length}${tags.length && omitted === 0 ? ` ${tags.join(',')}` : ''}`;
  if (!items.length) return { lines: [resultLine], fullLines };
  const reasons: Map<string, number> = new Map();
  for (const i of kept) {
    const why = i.keep ?? i.session?.stay ?? 'kept';
    reasons.set(why, (reasons.get(why) ?? 0) + 1);
  }
  const keptPart = kept.length
    ? `${kept.length} kept (${[...reasons.entries()].map(([k, v]) => `${k}: ${v}`).join(', ')})`
    : '0 kept';
  const summary = `SUMMARY: ${removable.length} removable, ${keptPart}, ${over.length} needs override`;
  const lines = [
    summary,
    ...kept.flatMap(blockLines),
    ...over.flatMap(blockLines),
    ...sample.flatMap(blockLines),
    ...(omitted > 0 ? [`and ${omitted} more removable${losing ? `, ${losing} with ignored files that go with the folder: the list names them` : ''}`] : []),
    `LIST: ~/${basename(listFile)}`,
    ...how,
    resultLine,
  ];
  return { lines, fullLines };
}

/** One run's work after the command line has parsed. */
function cleanRun(opts, io) {
  const git = findGit(io.env, io.platform);
  if (git === null) return unavailable('git was not found');
  const made = [];
  let removing = false;
  try {
    let cwd;
    try {
      cwd = mkdtempSync(join(io.home, '.pact-cleaner-run-'));
    } catch {
      return unavailable('its run folder could not be made in the home folder', [NEXT_FOR['home/unwritable']]);
    }
    made.push(cwd);
    const hooks = mkdtempSync(join(io.home, '.pact-cleaner-hooks-'));
    made.push(hooks);
    const { recoverable } = opts;
    const run = makeGit({ git, env: io.env, cwd, hooks, spawn: io.spawn });
    const platform = io.platform ?? process.platform;
    const asked = resolve(io.cwd, opts.repo ?? '.');
    const shared = remote(asked, platform) || (opts.repo !== null && (remote(opts.repo, platform) || reachesShare(asked, platform, true)));
    const found = shared ? { why: ON_SHARE } : findRepo(asked, platform);
    if (!('top' in found) && found.why === ON_SHARE) return unavailable('the repository, or a worktree it lists, is on a network path', [NEXT_FOR['repo/network']]);
    if (!('top' in found) && found.why) return unavailable('the folder holds a git folder the cleaner does not run in', [NEXT_FOR['repo/search']]);
    // With no repository there, git still says whether it is missing or too old.
    const repo = 'top' in found ? found.top : cwd;
    const v = /^git version (\d+)\.(\d+)/.exec(read(run, repo, ['version']));
    const [major, minor] = recoverable ? RECOVERABLE_FLOOR : GIT_FLOOR;
    if (!v || Number(v[1]) * 1000 + Number(v[2]) < major * 1000 + minor) return unavailable(`git is missing or older than ${major}.${minor}`);
    const alive = io.alive ?? isAlive;
    const domain = io.pidDomain === undefined ? pidDomain(platform) : io.pidDomain;
    const gone = (r: any) => isGone(r, domain, alive);
    const readWith = { repo, home: io.home, cwd: io.cwd, platform, recoverable, claude: findClaude(io.env, io.platform), gone, readdir: io.readdir, readlink: io.readlink, lstat: io.lstat };
    const items = readAll(run, { ...readWith, worktrees: opts.worktrees });
    const repoMain = items.find(i => i.facts)?.facts.main ?? items.find(i => i.main)?.main ?? (() => {
      const recs = parseWorktrees(read(run, repo, ['worktree', 'list', '--porcelain', '-z']));
      return recs.length ? realpathSync.native(recs[0].worktree) : resolve(repo);
    })();
    const listFile = showListPath(io.home, repoMain);
    if (opts.command === 'show') {
      const prior = opts.worktrees.length ? readShowList(listFile) : null;
      const { lines, fullLines } = formatShow(items, listFile, prior);
      writeShowList(listFile, fullLines);
      return { code: 0, lines };
    }
    removing = true;
    // The last read of one folder, as the run's own read made it and reusing nothing from it (#523).
    const again = name => readAll(run, { ...readWith, worktrees: [name] }).find(i => i.name === name && !i.orphan && !i.stranded);
    const stopper = { claude: readWith.claude, spawn: io.spawn ?? runProgram, cwd, env: io.env, cwds: () => sessionCwds(io.home, platform, gone).map(r => r.cwd), alive, sleep: io.sleep ?? sleepMs, now: io.now ?? Date.now, unlink: io.unlink ?? unlinkSync };
    const shown = readShowList(listFile);
    const allowedYes = opts.yes ? opts.yes.filter(t => shown.yes.has(t)) : null;
    const unshownYes = opts.yes ? opts.yes.length - allowedYes.length : 0;
    const allowedOverride = opts.override ? opts.override.filter(p => shown.overrides.has(`${p.folder}=${p.tag}`)) : null;
    const unshownOverride = opts.override ? opts.override.length - allowedOverride.length : 0;
    const r = removeAll(run, items, { yes: allowedYes, override: allowedOverride }, platform, again, stopper);
    r.changed += unshownYes + unshownOverride;
    // The sessions' count sits above the RESULT line, which stays the last (PACT-36); a session that stays never changes the exit.
    const sessions = r.sessions ? [`SESSIONS: taken off ${r.sessions.off} stayed ${r.sessions.stayed}`] : [];
    return { code: r.left || r.changed ? 1 : 0, lines: [...r.lines, ...sessions, `RESULT: removed ${r.removed} left ${r.left} changed ${r.changed}`] };
  } catch (e) {
    // removeAll catches each removal's own failure; this is a failure around them.
    if (removing) return { code: 1, lines: ['the cleaner stopped part way; check git worktree list before running it again', 'RESULT: removed 0 left 0 changed 0'] };
    return unavailable(e instanceof Unavailable ? e.message : 'the cleaner failed before removing anything');
  } finally {
    // A run folder that can't be deleted (a handle held on Windows) never replaces the result with Node's error text.
    for (const d of made) {
      try {
        (io.rm ?? rmSync)(d, { recursive: true, force: true });
      } catch {
        // left under the home folder, empty
      }
    }
  }
}

// ---------------------------------------------------------------- main

/** Whether a process is alive: signal 0 throws ESRCH once it is gone. */
function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code !== 'ESRCH';
  }
}

/** A blocking sleep, as the rest of the run is synchronous. */
const sleepMs = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function main() {
  const r = clean(process.argv.slice(2), { env: { ...process.env }, home: homedir(), cwd: process.cwd() });
  process.stdout.write(`${r.lines.join('\n')}\n`);
  process.exitCode = r.code;
}

/** Whether this file is the entry script. Node added import.meta.main in 24.2; an earlier Node 24 compares the real paths instead. */
function isEntry() {
  if (typeof import.meta.main === 'boolean') return import.meta.main;
  try {
    return typeof process.argv[1] === 'string' && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) main();
