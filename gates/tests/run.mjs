// The gate's test runner (#140): one fail-closed command per tier.
//
//   node gates/tests/run.mjs <changed|fast|full> [--base <ref>] [--reporter <spec|tap|dot|junit>] [--record <file>] [--skips <file>] [--list] [--host-fallback=<reason>]
//
// full is every top-level test file in this folder. The install tier is every
// test file that reaches install-harness.mts through its imports; fast is full
// minus the install tier.
// changed is the everyday run (#145): the tests the changed paths can reach,
// by the mapping rules in pick, with the reason for each file. Its changed set
// is what differs from the merge-base of HEAD and --base (default main), plus
// untracked files git doesn't ignore. With no --base, the base is the branch
// refs/heads/main, never a tag or other ref of that name.
// The runner starts this same Node (process.execPath) with --test, the cap of
// four files at once, and an explicit file list, with NODE_OPTIONS and
// NODE_TEST_CONTEXT cleared. A test file ends .test.mts, and one
// ending .test.mjs still runs; a name that only looks like a test's is
// refused, since a file the runner passed over would leave the run green. It
// never reports a pass it didn't earn: an empty pick, a refused name or a usage error exits 2 without starting node, and a
// killed node, a node that didn't start or a non-zero status exits 1. Its own
// lines go to stderr, so node's reporter output on stdout stays clean; the
// last line names the tier, the file count and the result. --record writes
// everything printed, as printed, with the result line, to a file outside the
// repo (#507): a record path inside the repo exits 2, a write that fails exits 3. --skips
// (full only, #351) fails a passing run unless it skipped exactly the tests a
// list names, by file and name, and prints each difference. --list
// prints the pick and runs nothing. --host-fallback=<reason> (fast and full,
// the = form only, a short reason in plain words, #383) prints the reason a
// session ran on the host rather than through athanor, before the run. Start it with NODE_OPTIONS cleared, as
// AGENTS.md shows: clearing it for the child can't reach this process.
// Only changed reads git: fast and full read the file system alone. The base
// is resolved to a commit before any other git call. The install skips this
// folder before any check, so this file is never staged or installed. Ordinary test
// code since #189, proved by use.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { posix } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';
import { readArgs } from '../../pact/tools/args.mts';
import { treeMatchesLock } from '../deps.mts';
import { COPY_DIRS, COPY_FILES } from './copy-list.mts';

export const TIERS = Object.freeze(['changed', 'fast', 'full']);
export const REPORTERS = Object.freeze(['spec', 'tap', 'dot', 'junit']);
export const CAP = 4;
/**
 * Each test's limit (PACT-280 item 4): a hung test fails and is named, where without one it held CI's job to its time limit.
 * Twice the slowest test measured on CI, rounded up to a whole minute; it only ends a hang (PACT-328). Measured: 131 s, the
 * Windows job's --apply install test, slowest of the 15 successful gate runs after PACT-326 merged (main and pull requests).
 * A change that makes a test slower than half this measures it on CI and moves the limit with it.
 */
export const TEST_TIMEOUT_MS = 300_000;
/** Loaded before every test file: a synchronous child that its caller gave no timeout gets one (hang-limits.mts), and a file off gates/testlint/program-files.txt starts no program (program-starts.mts). */
const HANG_LIMITS = new URL('./hang-limits.mts', import.meta.url).href;
/** What node is given to run the picked test files: the preload, the per-test limit and the cap, then the reporters and files. */
export const nodeArgs = (files, reporters = []) => [`--import=${HANG_LIMITS}`, '--test', `--test-concurrency=${CAP}`, `--test-timeout=${TEST_TIMEOUT_MS}`, ...reporters, ...files.map(f => `gates/tests/${f}`)];
/** The environment the test files get: the runner's own, cleaned, and whether this is a full run, the only one that judges an idle line of gates/testlint/program-files.txt. */
export const testEnv = tier => ({ ...cleanEnv(), PACT_TEST_FULL: tier === 'full' ? '1' : '' });
/** A top-level name that looks like a test file's: each one runs or refuses the run, so none is passed over in silence. */
const TEST_LIKE = /^(?:.*[._-])?(?:test|spec)s?\.[cm]?[jt]sx?$|^test-.*\.[cm]?[jt]sx?$/i;
/** A top-level test-file name the runner accepts; any other test-like name refuses the run. */
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.test\.m[jt]s$/;
/** A script's name without its ending, so the harness and the smoke set are found under either one. */
const stem = name => name.replace(/\.m[jt]s$/, '');
const HARNESS = 'install-harness';
/** The install smoke set: the install's happy path, run for every payload change. */
const SMOKE = 'install-smoke.test';
export const DEFAULT_BASE = 'main';
/** The gate's code is this folder outside the tests folder. */
const GATE_DIR = 'gates';
const TESTS_DIR = 'gates/tests';
/**
 * S6's rule (#145): the fast tier was re-timed quiet at 50.1 s, within 60 s,
 * so changed runs the fast tier beside its picks.
 */
export const CHANGED_WITH_FAST = true;
/** More changed paths than this select every test, with no per-path mapping. */
export const MAX_CHANGED = 2000;
const MODULE_RE = /\.[cm]?[jt]s$/;
/** A path as the runner prints it: any character outside a plain set replaced. */
export const SHOWN = s => s.replace(/[^A-Za-z0-9._/ -]/g, '?');

// ------------------------------------------------------------ pick: pure

const IMPORT_RES = [
  /\bfrom\s*(['"`])([^'"`\n]+)\1/g,
  /\bimport\s*(['"`])([^'"`\n]+)\1/g,
  /\bimport\s*\(\s*(['"`])([^'"`\n]+)\1\s*\)/g,
  /\brequire\s*\(\s*(['"`])([^'"`\n]+)\1\s*\)/g,
];

/** The relative import specifiers in a module's source, comments included (a superset is the safe side). */
export function relativeImports(src) {
  const out = [];
  for (const re of IMPORT_RES) for (const m of src.matchAll(re)) if (m[2].startsWith('./') || m[2].startsWith('../')) out.push(m[2]);
  return out;
}

function skipBalanced(src, i) {
  // i is just past "${"; return the index just past the matching "}".
  let depth = 1;
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      i += 1;
      while (i < src.length && src[i] !== c) i += src[i] === '\\' ? 2 : 1;
    } else if (c === '{') depth += 1;
    else if (c === '}') depth -= 1;
    i += 1;
  }
  return i;
}

const REGEX_AFTER = new Set([...'(,=:[!&|?{};+-*%<>~^']);
const REGEX_AFTER_WORDS = new Set(['return', 'typeof', 'case', 'of', 'in', 'void', 'delete', 'throw', 'yield', 'await']);

/** The string literals in a module's source, in order; a template literal gives its static pieces. */
export function stringLiterals(src) {
  const out = [];
  let i = 0;
  let prev = '';
  let word = '';
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      const j = src.indexOf('\n', i);
      i = j < 0 ? n : j;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const j = src.indexOf('*/', i + 2);
      i = j < 0 ? n : j + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let s = '';
      i += 1;
      while (i < n && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\') {
          s += src[i + 1] ?? '';
          i += 2;
        } else s += src[i++];
      }
      i += 1;
      out.push(s);
      prev = '"';
      word = '';
      continue;
    }
    if (c === '`') {
      let s = '';
      i += 1;
      while (i < n && src[i] !== '`') {
        if (src[i] === '\\') {
          s += src[i + 1] ?? '';
          i += 2;
        } else if (src[i] === '$' && src[i + 1] === '{') {
          out.push(s);
          s = '';
          i = skipBalanced(src, i + 2);
        } else s += src[i++];
      }
      i += 1;
      out.push(s);
      prev = '"';
      word = '';
      continue;
    }
    if (c === '/' && (prev === '' || REGEX_AFTER.has(prev) || REGEX_AFTER_WORDS.has(word))) {
      // A regex literal: skip it, minding classes and escapes.
      i += 1;
      let inClass = false;
      while (i < n && src[i] !== '\n') {
        if (src[i] === '\\') i += 2;
        else if (src[i] === '[') (inClass = true), (i += 1);
        else if (src[i] === ']') (inClass = false), (i += 1);
        else if (src[i] === '/' && !inClass) break;
        else i += 1;
      }
      i += 1;
      prev = ')';
      word = '';
      continue;
    }
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    if (/[A-Za-z0-9_$]/.test(c)) word = /[A-Za-z0-9_$]/.test(prev) ? word + c : c;
    else word = '';
    prev = c;
    i += 1;
  }
  return out;
}

/** The chain of modules from `from` to the harness, through relative imports, or null. */
function harnessChain(from, sources) {
  const seen = new Set([from]);
  const queue = [[from]];
  while (queue.length) {
    const chain = queue.shift();
    const at = chain[chain.length - 1];
    for (const spec of relativeImports(sources.get(at) ?? '')) {
      const to = posix.normalize(posix.join(posix.dirname(at), spec));
      if (to.startsWith('../') || seen.has(to) || !sources.has(to)) continue;
      if (stem(to) === HARNESS) return [...chain, to];
      seen.add(to);
      queue.push([...chain, to]);
    }
  }
  return null;
}

/** Every module `from` reaches through relative imports inside the tests folder, itself excluded. */
function reach(from, sources) {
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length) {
    const at = queue.shift();
    for (const spec of relativeImports(sources.get(at) ?? '')) {
      const to = posix.normalize(posix.join(posix.dirname(at), spec));
      if (to.startsWith('../') || seen.has(to) || !sources.has(to)) continue;
      seen.add(to);
      queue.push(to);
    }
  }
  seen.delete(from);
  return seen;
}

/**
 * The text a module can name a path in, folded to lower case with forward
 * slashes: its source as written, and its string literals run together, with
 * and without a slash between them (a superset is the safe side).
 */
function namingText(src) {
  const lits = stringLiterals(src);
  return [src, lits.join('/'), lits.join('')].map(s => s.replace(/\\+/g, '/').replace(/\/{2,}/g, '/').toLowerCase()).join('\n');
}

/**
 * The forms in which a test can name a repo path: its file name, and every run
 * of two or more consecutive segments, which covers the path written out from
 * any folder and each parent folder of at least two segments.
 */
export function pathNames(path) {
  const segs = path.toLowerCase().split('/').filter(Boolean);
  const out = new Set(segs.length ? [segs[segs.length - 1]] : []);
  for (let i = 0; i < segs.length; i += 1) for (let j = i + 2; j <= segs.length; j += 1) out.add(segs.slice(i, j).join('/'));
  return [...out];
}

const under = (path, dir) => path === dir || path.startsWith(`${dir}/`);

/**
 * The files a tier runs, each with its reason. `entries` are the tests
 * folder's top-level entries, as { name, file } (file: a regular file); those
 * that don't look like a test are left out. `sources` maps each module under the tests folder, by its
 * posix path relative to that folder, to its text. For changed, `copyList` is
 * the install's copy list as { dirs, files }, `changed` the changed paths,
 * repo-relative with forward slashes, and `withFast` whether the fast tier
 * runs beside the picks (S6).
 * Returns { files: [{ file, reason }], refused: [{ name, why }], unmapped: [path] }.
 */
export function pick({ tier, entries, sources, copyList, changed = [], withFast = CHANGED_WITH_FAST }) {
  if (!TIERS.includes(tier)) throw new Error(`unknown tier: ${tier}`);
  const refused = [];
  const tests = [];
  for (const e of entries.filter(x => TEST_LIKE.test(x.name)).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (!PLAIN_NAME.test(e.name)) refused.push({ name: e.name, why: 'not a plain name ending .test.mts or .test.mjs' });
    else if (!e.file) refused.push({ name: e.name, why: 'not a regular file' });
    else tests.push(e.name);
  }
  const install = new Map();
  for (const name of tests) {
    const chain = harnessChain(name, sources);
    install.set(name, chain ? `install tier: imports ${chain.slice(1).map(SHOWN).join(' -> ')}` : null);
  }
  if (tier !== 'changed') {
    const files = [];
    for (const name of tests) {
      if (tier === 'full') files.push({ file: name, reason: install.get(name) ?? 'fast tier' });
      else if (!install.get(name)) files.push({ file: name, reason: 'fast tier: does not run the install' });
    }
    return { files, refused, unmapped: [] };
  }

  if (!copyList) throw new Error('changed needs the copy list');
  const smoke = tests.find(t => stem(t) === SMOKE);
  const payloadDirs = copyList.dirs.filter(d => d !== GATE_DIR);
  const isPayload = p => payloadDirs.some(d => under(p, d)) || copyList.files.includes(p);
  const reached = new Map(tests.map(t => [t, reach(t, sources)]));
  const texts = new Map([...sources].map(([k, v]) => [k, namingText(v)]));

  const why = new Map();
  const add = (file, reason) => {
    if (!why.has(file)) why.set(file, []);
    if (!why.get(file).includes(reason)) why.get(file).push(reason);
  };
  const all = reason => tests.forEach(t => add(t, reason));
  const unmapped = [];
  const paths = [...new Set(changed)].sort();
  // Past the bound, mapping each path costs more than it saves: run everything.
  if (paths.length > MAX_CHANGED) all(`over ${MAX_CHANGED} changed paths (${paths.length})`);
  for (const path of paths.length > MAX_CHANGED ? [] : paths) {
    const shown = SHOWN(path);
    // Rule 3: gate code selects the full tier.
    if (under(path, GATE_DIR) && !under(path, TESTS_DIR)) {
      all(`gate code changed: ${shown}`);
      continue;
    }
    let mapped = false;
    const rel = under(path, TESTS_DIR) ? path.slice(TESTS_DIR.length + 1) : null;
    // Rule 1: a changed test file runs itself.
    if (rel !== null && tests.includes(rel)) {
      add(rel, 'changed');
      mapped = true;
    }
    // Rule 2: a changed module in the tests folder runs every test that imports it, through any chain.
    if (rel !== null && sources.has(rel)) {
      for (const t of tests) {
        if (t !== rel && reached.get(t).has(rel)) {
          add(t, `imports changed ${shown}`);
          mapped = true;
        }
      }
    }
    // Rules 4 and 5: every test that names the path, in its own text or a
    // helper's. A test file or module that is in the tests folder now counts
    // as named only by a form that holds its file name, so a test that loads
    // it by path is picked, and one that names only the tests folder is not.
    const file = posix.basename(path).toLowerCase();
    const names = rel !== null && (tests.includes(rel) || sources.has(rel)) ? pathNames(path).filter(n => n === file || n.endsWith(`/${file}`)) : pathNames(path);
    for (const t of tests) {
      // A test that imports the path is already picked by rule 2.
      if (t === rel || reached.get(t).has(rel)) continue;
      const via = [t, ...[...reached.get(t)].sort()].find(m => names.some(n => texts.get(m)?.includes(n)));
      if (via !== undefined) {
        add(t, via === t ? `names ${shown}` : `names ${shown} in ${SHOWN(via)}`);
        mapped = true;
      }
    }
    // Rule 4: a payload path also runs the install smoke set.
    if (isPayload(path)) {
      if (smoke === undefined) throw new Error(`the install smoke set, ${SMOKE}, is missing`);
      add(smoke, `install smoke set: payload ${shown}`);
    }
    // Rule 6: a path no rule maps runs the fast tier (the smoke set is already in for a payload path).
    if (!mapped) {
      unmapped.push(path);
      for (const t of tests) if (!install.get(t)) add(t, 'fast tier: a changed path is unmapped');
    }
  }
  if (withFast) for (const t of tests) if (!install.get(t)) add(t, 'fast tier');
  const files = tests.filter(t => why.has(t)).map(t => ({ file: t, reason: why.get(t).join('; ') }));
  return { files, refused, unmapped };
}

// ------------------------------------------------------------ the skip list

// A skip line is the test file's name, a space and the test's name, with
// anything outside printable ASCII replaced, so a printed line is a list line
// and steers no terminal.
const PRINTABLE = s => s.replace(/[^\x20-\x7E]/g, '?');
const ENTITY = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unxmlOnce = s => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|amp|quot|apos));/gi, (m, dec, hex, name) => (dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITY[name.toLowerCase()]));
// Node 24.21 writes a quote in a name as &amp;quot; and 24.22 as &quot;, so
// the text is decoded until it stops changing; a name that spells out an
// entity is read as the character, on every Node alike.
const unxml = s => {
  for (let i = 0; i < 4; i += 1) {
    const next = unxmlOnce(s);
    if (next === s) break;
    s = next;
  }
  return s;
};

/** The tests node's junit report shows as skipped, as skip lines, subtests included. */
export function junitSkips(xml) {
  const out = [];
  // Attributes are read quote by quote: node leaves > unescaped inside a value. A self-closing testcase ends in / and holds no skip.
  for (const m of xml.matchAll(/<testcase\b((?:[^>"]|"[^"]*")*)>\s*<skipped\b/g)) {
    if (m[1].endsWith('/')) continue;
    const attr = key => unxml(new RegExp(`\\s${key}="([^"]*)"`).exec(m[1])?.[1] ?? '?');
    out.push(PRINTABLE(`${attr('file').split(/[\\/]/).pop()} ${attr('name')}`));
  }
  return out.sort();
}

/** A skip line's shape: a plain test-file name, a space, and a name in printable ASCII. */
const SKIP_LINE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.test\.m[jt]s [\x20-\x7E]+$/;

/**
 * A skip list's lines, sorted, and the numbers of the lines out of their
 * shape (#351, D6), so a file named by mistake is refused by line number and
 * never echoed. Blank lines and lines starting with # are left out.
 */
export function skipList(text) {
  const lines = [];
  const bad = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.trimEnd();
    if (l === '' || l.startsWith('#')) return;
    if (SKIP_LINE.test(l)) lines.push(l);
    else bad.push(i + 1);
  });
  return { lines: lines.sort(), bad };
}

/** Which seen skips the list lacks, and which listed skips weren't seen, each sorted; a line counts as often as it appears. */
export function skipDifference(listed, seen) {
  const left = new Map();
  for (const l of listed) left.set(l, (left.get(l) ?? 0) + 1);
  const notListed = [];
  for (const l of seen) {
    const n = left.get(l) ?? 0;
    if (n > 0) left.set(l, n - 1);
    else notListed.push(l);
  }
  return { notListed: notListed.sort(), notSeen: [...left].flatMap(([l, n]) => Array(n).fill(l)).sort() };
}

/** What node's ending means: { result, code }. Only a clean exit 0 with no error or signal is a pass. */
export function verdict({ error, code, signal }) {
  if (error) return { result: `fail (node did not start: ${SHOWN(String(error))})`, code: 1 };
  if (signal) return { result: `fail (node killed by ${SHOWN(String(signal))})`, code: 1 };
  if (code !== 0) return { result: `fail (exit ${code})`, code: 1 };
  return { result: 'pass', code: 0 };
}

// ------------------------------------------------------------ the shell

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');

// The next steps the runner's refusals name (PACT-209): fixed words on a NEXT: line straight above the RESULT line.
export const NEXT_FOR = Object.freeze({
  usage: 'NEXT: fix the command line as the run: line says, against the usage line, and run again; a --base that does not resolve needs a fetch first (git fetch origin) or a local ref.',
  names: 'NEXT: give each named test file a plain name ending .test.mts, as a regular file, then run again.',
  empty: 'NEXT: nothing to run: run the fast or full tier, or a --base your change differs from.',
  record: 'NEXT: give --record a file in a folder that exists and may be written, and run again.',
  deps: 'NEXT: run npm ci --prefix pact/deps --ignore-scripts --no-bin-links at the repo root, then run again.',
});

function usage(say, why) {
  say(`run: ${SHOWN(why)}`);
  say('usage: node gates/tests/run.mjs <changed|fast|full> [--base <ref>] [--reporter <spec|tap|dot|junit>] [--record <file>] [--skips <file>] [--list] [--host-fallback=<reason>]');
  say(NEXT_FOR.usage);
  say(`RESULT: refused, ${SHOWN(why)}`);
  return 2;
}

const PLAIN_REASON = /^[A-Za-z0-9 .,;:()-]{1,80}$/;

export function parseArgs(argv) {
  const opts = { tier: null, reporter: null, record: null, base: null, skips: null, list: false, hostFallback: null };
  const types = { reporter: 'string', record: 'string', base: 'string', skips: 'string', 'host-fallback': 'string', list: 'boolean' };
  for (const t of readArgs(argv, /** @type {const} */ (types), { inline: true })) {
    const word = 'word' in t ? t.word : '';
    // A word the runner can't place, after a reason, is most likely the rest of
    // an unquoted reason that PowerShell split: say so, and name none of it.
    const stray = opts.hostFallback !== null && !('name' in t) && (word.startsWith('-') ? !Object.hasOwn(types, word.split('=')[0].slice(2)) || word.startsWith('--host-fallback') : !(opts.tier === null && TIERS.includes(word)));
    if (stray) return { error: 'quote the --host-fallback reason - it reached the runner as more than one argument' };
    if (!('name' in t)) {
      if (word.startsWith('-')) return { error: `unknown option ${word}` };
      if (opts.tier !== null) return { error: `a second tier ${word}` };
      opts.tier = word;
    } else if (t.name === 'host-fallback') {
      // The = form only (#383): the athanor hook frees a host run by that one token.
      if (!t.inline) return { error: '--host-fallback takes its reason after =' };
      const reason = String(t.value).trim();
      if (reason === '') return { error: '--host-fallback needs a reason' };
      // The reason may reach a posted record, so it is a short reason in
      // plain words, and a refusal echoes none of it (#383, data-lens D1).
      // The refusals here pass through SHOWN, so they hold none of its marks.
      if (!PLAIN_REASON.test(reason) || reason.split(' ').some(w => w.length > 24)) return { error: '--host-fallback takes a short reason in plain words - at most 80 letters and digits and spaces and basic punctuation - no word over 24' };
      opts.hostFallback = reason;
    } else if (t.name === 'list') opts.list = true;
    else if (t.value === undefined || t.value === '') return { error: `--${t.name} needs a value` };
    else opts[t.name] = t.value;
  }
  if (opts.tier === null) return { error: 'no tier' };
  if (!TIERS.includes(opts.tier)) return { error: `unknown tier ${opts.tier}` };
  if (opts.reporter !== null && !REPORTERS.includes(opts.reporter)) return { error: `unknown reporter ${opts.reporter}` };
  if (opts.base !== null && opts.tier !== 'changed') return { error: `--base is for the changed tier only` };
  if (opts.base !== null && opts.base.startsWith('-')) return { error: `a base that starts with a dash` };
  // A narrower pick skips fewer tests, so only full can match the list.
  if (opts.skips !== null && opts.tier !== 'full') return { error: `--skips is for the full tier only` };
  // changed has no host fallback: athanor runs it (`athanor run changed`), and
  // when athanor can't, a fast run with the fallback covers building.
  if (opts.hostFallback !== null && opts.tier === 'changed') return { error: `--host-fallback is for the fast and full tiers only` };
  return { opts };
}

function readSources(dir, rel = '') {
  const out = new Map();
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) for (const [k, v] of readSources(dir, r)) out.set(k, v);
    else if (e.isFile() && MODULE_RE.test(e.name)) out.set(r, readFileSync(join(dir, r), 'utf8'));
  }
  return out;
}

/** What a tests folder holds, as pick takes it: its top-level names, all of them, and the text of every module in it. */
export const readTests = dir => ({
  entries: readdirSync(dir, { withFileTypes: true }).map(e => ({ name: e.name, file: e.isFile() })),
  sources: readSources(dir),
});

/** `p` with links, junctions and short (8.3) names resolved, through its nearest existing ancestor. */
function realish(p) {
  const rest = [];
  let at = resolve(p);
  for (;;) {
    try {
      return join(realpathSync.native(at), ...rest);
    } catch {
      const up = dirname(at);
      if (up === at) return resolve(p);
      rest.unshift(basename(at));
      at = up;
    }
  }
}

/** Whether `child` is `parent` or under it, compared as real paths. */
function inside(parent, child) {
  const rel = relative(realish(parent), realish(child));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function cleanEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(?:NODE_OPTIONS|NODE_TEST_CONTEXT)$/i.test(k)) env[k] = v;
  return env;
}

/**
 * git's environment: the runner's own, minus every GIT_ variable but tracing,
 * so an inherited GIT_DIR, work tree, index or config can't point the changed
 * set at another repo or rewrite how git reads this one.
 */
function gitEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^GIT_/i.test(k) || /^GIT_TRACE$/i.test(k)) env[k] = v;
  return env;
}

/** Run git in the repo with no shell; { out } on exit 0, else { error }. */
function gitRun(args) {
  const r = spawnSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', ...args], { cwd: REPO, env: gitEnv(), encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (r.error) return { error: `git did not start (${SHOWN(String(r.error.code ?? 'spawn failed'))})` };
  if (r.status !== 0) return { error: `git ${args[0]} exited ${r.status}` };
  return { out: r.stdout };
}

const nulList = s => s.split('\0').filter(p => p !== '');

/**
 * The changed set (S5): paths that differ between the merge-base of HEAD and
 * `base` and the working tree, staged or not, deleted and renamed files by
 * both paths, plus untracked files git doesn't ignore. The base is resolved to
 * a commit before any other git call. Returns { base, mergeBase, paths } or { error }.
 */
export function changedSet(base, shown = base) {
  if (base.startsWith('-')) return { error: 'a base that starts with a dash' };
  const sha = gitRun(['rev-parse', '--verify', '--quiet', '--end-of-options', `${base}^{commit}`]);
  if (sha.error) return { error: `the base ${shown} does not resolve to a commit` };
  const commit = sha.out.trim();
  if (!/^[0-9a-f]{40,64}$/.test(commit)) return { error: `the base ${shown} does not resolve to a commit` };
  // Paths are read relative to the repo's top, so the runner must sit at it:
  // in a tree nested inside another repo, every path would carry a prefix and
  // gate code would no longer select the full tier.
  const prefix = gitRun(['rev-parse', '--show-prefix']);
  if (prefix.error || prefix.out.trim() !== '') return { error: 'the runner is not at the top of its own git repository' };
  const mb = gitRun(['merge-base', commit, 'HEAD']);
  if (mb.error) return { error: `no merge-base of ${shown} and HEAD (${mb.error})` };
  const mergeBase = mb.out.trim();
  // --no-renames lists a rename as its deletion and its addition, so both
  // paths count. The working tree and the index are read separately, so a
  // staged change that the working copy undoes still counts.
  const diff = gitRun(['diff', '--no-renames', '--no-ext-diff', '--name-only', '-z', mergeBase, '--']);
  if (diff.error) return { error: diff.error };
  const staged = gitRun(['diff', '--cached', '--no-renames', '--no-ext-diff', '--name-only', '-z', mergeBase, '--']);
  if (staged.error) return { error: staged.error };
  const others = gitRun(['ls-files', '--others', '--exclude-standard', '--full-name', '-z']);
  if (others.error) return { error: others.error };
  return { base: commit, mergeBase, paths: [...new Set([...nulList(diff.out), ...nulList(staged.out), ...nulList(others.out)])].sort() };
}

export async function main(argv) {
  const record = [];
  const say = line => {
    process.stderr.write(`${line}\n`);
    record.push(`${line}\n`);
  };
  const parsed = parseArgs(argv);
  if (parsed.error) return usage(say, parsed.error);
  const { tier, reporter, list } = parsed.opts;
  let recordPath = null;
  if (parsed.opts.record !== null) {
    recordPath = resolve(parsed.opts.record);
    if (inside(REPO, recordPath)) return usage(say, '--record must name a file outside the repo');
  }
  let listed = null;
  if (parsed.opts.skips !== null) {
    let read;
    try {
      read = skipList(readFileSync(resolve(parsed.opts.skips), 'utf8'));
    } catch {
      return usage(say, 'the --skips list cannot be read');
    }
    if (read.bad.length) return usage(say, `the --skips list holds a line out of its shape at line ${read.bad[0]}`);
    listed = read.lines;
  }

  let changed = [];
  let base = null;
  if (tier === 'changed') {
    // The default base is the branch itself, by its full name, so a tag or
    // another ref called main can't stand in for it.
    const given = parsed.opts.base;
    const set = given === null ? changedSet(`refs/heads/${DEFAULT_BASE}`, DEFAULT_BASE) : changedSet(given);
    if (set.error) return usage(say, set.error);
    changed = set.paths;
    base = `, base ${SHOWN(given ?? DEFAULT_BASE)} (${set.base.slice(0, 7)}), merge-base ${set.mergeBase.slice(0, 7)}, ${changed.length} changed paths`;
  }

  const { files, refused, unmapped } = pick({ tier, ...readTests(HERE), copyList: { dirs: COPY_DIRS, files: COPY_FILES }, changed });
  say(`run: tier ${tier}${base ?? ''}, cap ${CAP}${reporter ? `, reporter ${reporter}` : ''}${list ? ', list only' : ''}`);
  // PLAIN_REASON bounds the reason, so it prints as given.
  if (parsed.opts.hostFallback !== null) say(`host fallback: ${parsed.opts.hostFallback}`);
  if (refused.length) {
    for (const r of refused) say(`refused: gates/tests/${SHOWN(r.name)} (${r.why})`);
    say(NEXT_FOR.names);
    say(`RESULT: ${tier} tier, ${files.length} files, refused (${refused.length} test-file names refused)`);
    return 2;
  }
  for (const p of unmapped) say(`unmapped: ${SHOWN(p)} (no rule maps it, so the fast tier runs)`);
  // A reason is built from fixed text and names already passed through SHOWN.
  for (const f of files) say(`pick: gates/tests/${f.file} (${f.reason})`);
  if (files.length === 0) {
    say(NEXT_FOR.empty);
    say(`RESULT: ${tier} tier, 0 files, refused (an empty pick runs nothing)`);
    return 2;
  }
  if (list) {
    for (const f of files) process.stdout.write(`gates/tests/${f.file}\t${f.reason}\n`);
    say(`RESULT: ${tier} tier, ${files.length} files, listed, not run`);
    return 0;
  }

  // PACT-290: the pact's packages, as pact/deps's lockfile pins them, before any test imports one.
  if (!treeMatchesLock(join(REPO, 'pact', 'deps'))) {
    say('refused: pact/deps/node_modules is missing, or was not installed from pact/deps/package-lock.json as it stands');
    say(NEXT_FOR.deps);
    say(`RESULT: ${tier} tier, ${files.length} files, refused (the pact's packages are not installed)`);
    return 2;
  }

  const rep = reporter ?? (process.stdout.isTTY || listed ? 'spec' : null);
  // With a skip list, node also writes a junit report to a folder of its own, read once the run ends.
  const junitDir = listed ? mkdtempSync(join(tmpdir(), 'pact-skips-')) : null;
  const junit = junitDir ? join(junitDir, 'report.xml') : null;
  const reporters = junit ? [`--test-reporter=${rep}`, '--test-reporter-destination=stdout', '--test-reporter=junit', `--test-reporter-destination=${junit}`] : rep ? [`--test-reporter=${rep}`] : [];
  const args = nodeArgs(files.map(f => f.file), reporters);
  const outcome = await new Promise(done => {
    let child;
    try {
      child = spawn(process.execPath, args, { cwd: REPO, env: testEnv(tier), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      done({ error: e.code ?? 'spawn failed' });
      return;
    }
    let settled = false;
    const finish = r => {
      if (!settled) (settled = true), done(r);
    };
    for (const [stream, out] of [
      [child.stdout, process.stdout],
      [child.stderr, process.stderr],
    ]) {
      const dec = new StringDecoder('utf8');
      stream.on('data', d => {
        out.write(d);
        record.push(dec.write(d));
      });
      stream.on('end', () => record.push(dec.end()));
    }
    child.on('error', e => finish({ error: e.code ?? 'spawn failed' }));
    child.on('close', (code, signal) => finish({ code, signal }));
  });

  let { result, code } = verdict(outcome);
  if (junitDir) {
    let report = null;
    try {
      report = readFileSync(junit, 'utf8');
    } catch {
      // no report: the run fails below
    }
    rmSync(junitDir, { recursive: true, force: true });
    if (code === 0 && report === null) [result, code] = ['fail (no junit report to read the skips from)', 1];
    else if (code === 0) {
      const { notListed, notSeen } = skipDifference(listed, junitSkips(report));
      for (const l of notListed) say(`skip not in the list: ${l}`);
      for (const l of notSeen) say(`skip in the list but not seen: ${l}`);
      if (notListed.length || notSeen.length) say('NEXT: edit gates/tests/windows-skips.txt as a reviewed change: add each line "skip not in the list" names, remove each "skip in the list but not seen" names. A skip of a test that guards the installer\'s link, path or file handling goes to the owner, not into the list.');
      if (notListed.length || notSeen.length) [result, code] = [`fail (the skips differ from the list: ${notListed.length} not listed, ${notSeen.length} not seen)`, 1];
    }
  }
  const last = `RESULT: ${tier} tier, ${files.length} files, ${result}`;

  if (recordPath) {
    record.push(`${last}\n`);
    try {
      writeFileSync(recordPath, record.join(''));
    } catch (e) {
      say(`record: not written (${SHOWN(String(e.code ?? 'write failed'))})`);
      say(NEXT_FOR.record);
      say(`${last}; record refused`);
      return 3;
    }
  }
  process.stderr.write(`${last}\n`);
  return code;
}

// Run main when started as a script. Both sides are compared as real paths:
// node gives argv[1] as typed but import.meta.url with links resolved, so a
// plain compare would skip main, and exit 0 having run nothing, when the
// runner is started through a link, a junction or a short name.
const self = realish(fileURLToPath(import.meta.url));
const invoked = process.argv[1] ? realish(process.argv[1]) : '';
if (process.platform === 'win32' ? invoked.toLowerCase() === self.toLowerCase() : invoked === self) {
  main(process.argv.slice(2)).then(
    c => {
      process.exitCode = c;
    },
    e => {
      process.stderr.write(`RESULT: fail (runner error: ${SHOWN(String(e?.message ?? e))})\n`);
      process.exitCode = 1;
    },
  );
}
