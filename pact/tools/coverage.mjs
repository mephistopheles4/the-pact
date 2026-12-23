#!/usr/bin/env node
// The coverage hint. An opt-in pact tool: for one security finding
// it asks a decision model two questions about each entry of the project's
// threat model and one about each out-of-scope paragraph, and prints a hint.
// The hint is advisory: it rules nothing, and no rule reads it back.
//
//   node coverage.mjs entries (--repo-dir <dir> --base <ref> [--model <path>] | <file>)
//                                                                       print the draft entries file; sends nothing
//   node coverage.mjs ask --finding <file> --repo-dir <dir> --base <ref> [--model <path>] [--ref <record>]
//                                                                       print the JSON line, the hint line and a result line
//   node coverage.mjs status                                            show whether the hint works: the backend, the real questions
//                                                                       by project, and three test findings asked of the local Clef
//
// `--model` is the threat model's path in the repo, for one kept where the tool doesn't look.
//
// Run it from a scratch folder outside every repo, never from a repo.
//
// What leaves the machine: nothing with a local Clef, the default. With `jev`,
// chosen by `decision-model` in the user's own ~/.pact/config.json, and only
// for the repos their ~/.pact/coverage.json lists: the finding's text and the
// entries file's `entries` and `scope` maps, to one fixed host. The key is read
// from TYPESAFE_API_KEY and travels only in the Authorization header.
//
// Output is fixed words, names from the entries file and numbers. A refusal is
// one line `REFUSED <word>: <reason>` and the last line is a RESULT line; no
// reason holds matched text, an answer's body or an error's own words:
//   0  RESULT: pass            a hint, or a status whose test findings came out right or were not asked
//   1  RESULT: fail <word>     the hint is unavailable (clef-<state>, status-<code>, timeout, network, answer),
//                              or status got a test finding wrong (known-answers)
//   2  RESULT: refused <word>  coverage/usage, /config, /home, /finding, /git, /no-model, /draft, /entries, /size,
//                              /not-listed, /tls, /cloud, /key, /secret, /personal or /internal
// `entries` prints the file alone, so it can be redirected into one.
//
// Node 24 or later, ESM. Every rule is an exported
// function that takes what it needs as parameters; only main reads the real
// values, and main runs only when this file is the entry script. No flag, file
// or variable reaches the `fetch` it sends to jev with, and the local Clef is
// reached on `node:http`, which reads no proxy from the environment.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { homedir, userInfo } from 'node:os';
import { basename, dirname, join, posix, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DepsMissing, depsRequire } from '../deps-load.mjs';
import { readArgs } from './args.mjs';
import { findProgram } from './program.mjs';

// ---------------------------------------------------------------- limits and words

/** A deciding answer above YES is "likely covered"; from UNSURE to YES, "unsure"; below, "no entry found". */
export const YES = 0.75;
export const UNSURE = 0.5;
const NAMED = 3;
const MAX_ENTRIES = 64;
const MAX_TEXT = 4000;
const MAX_SOURCE = 200;
const MAX_FINDING = 8000;
const MAX_REQUEST = 30_000;
const TIMEOUT_MS = 60_000;
const LOG_ROLL = 1024 * 1024;
const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
const JEV_MODEL = 'jev-latest';

const ID_RE = /^[a-z0-9_]{1,48}$/;
const MODEL_RE = /^[a-z0-9][a-z0-9.-]{0,63}$/;
const BASE_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
const REF_RE = /^[A-Za-z0-9#._/-]{1,80}$/;
const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const ORIGIN_RE = /^(?:https:\/\/github\.com\/|git@github\.com:)([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?$/;
const LOOPBACK_RE = /^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/;
const CLEF_STATES = ['starting', 'not-set-up', 'failed'];
const VARIANTS = ['flash', 'full'];

const ENTRIES_PATH = 'docs/threat-entries.json';
const MODEL_PATH = 'docs/threat-model.md';
/** A threat model's whole file name, wherever a project keeps it. */
const MODEL_NAME_RE = /^threat[-_ ]?model\.md$/i;
/** A looser name, tried when no file has that one: both words, but no opening number, date or `ADR-<number>`, which marks a decision or a log. */
const LOOSE_NAME_RE = /^(?!\d|adr[-_ ]?\d).*threat.*model.*\.(?:md|markdown)$/i;
const MAX_PATH = 180;
/** A plain path from the repo's root: `/` between its parts, none of them empty, `.` or `..`. */
const repoPath = path => path.length <= MAX_PATH && !/[\\\p{Cc}]/u.test(path) && path.split('/').every(part => !['', '.', '..'].includes(part));

/** A refusal: a fixed word and a reason that holds no matched text. */
export class Refused extends Error {
  constructor(word, reason) {
    super(reason);
    this.word = word;
  }
}
const refuse = (word, reason) => {
  throw new Refused(word, reason);
};

const COVERAGE = 'node "$HOME/.pact/tools/coverage.mjs"';

/**
 * The next step each refusal word names (PACT-209), printed as a `NEXT:` line straight after the REFUSED line:
 * fixed words, never matched text. A test holds every refusal word in this file to an entry here.
 */
export const NEXT_FOR = Object.freeze({
  'coverage/usage': 'NEXT: the modes are entries, ask and status, with the options the header of coverage.mjs lists; fix the command line and run again.',
  'coverage/config': "NEXT: the file the line names is the owner's: tell the owner what the line says; docs/coverage.md gives its shape. Go on without the hint meanwhile.",
  'coverage/home': 'NEXT: run it from a scratch folder outside every repo and the Claude home, with CLAUDE_CONFIG_DIR unset or an absolute path.',
  'coverage/finding': "NEXT: write the finding's headline and evidence into the finding file, as UTF-8 and within the limit the line names, and run again.",
  'coverage/git': "NEXT: give --repo-dir the repo's folder and --base a ref that exists there, with git on PATH, and run again.",
  'coverage/no-model': 'NEXT: run again with --model <the path, in the repo, of the threat model this review read>. If the project has none, put this refusal in the round once, skip the hint for its other findings, and tell the owner that /pact:inscribe (pact-inscribe in Codex and Antigravity) writes one.',
  'coverage/draft': "NEXT: the threat model at that base doesn't read as entries; check --base, or tell the owner what the line names in the threat model. Go on without the hint meanwhile.",
  'coverage/entries': `NEXT: make the entries file again with ${COVERAGE} entries, and run again with it.`,
  'coverage/size': 'NEXT: shorten the finding and run again, or go on without the hint.',
  'coverage/not-listed': 'NEXT: go on without the hint; only the owner lists a repo for jev, in ~/.pact/coverage.json.',
  'coverage/tls': 'NEXT: unset NODE_TLS_REJECT_UNAUTHORIZED and run again.',
  'coverage/cloud': 'NEXT: go on without the hint; a cloud session sends nothing to jev.',
  'coverage/key': 'NEXT: go on without the hint, and tell the owner TYPESAFE_API_KEY is not set in their user environment.',
  'coverage/secret': 'NEXT: take the secret the line names out of the finding text and run again; never send it.',
  'coverage/personal': 'NEXT: take the personal detail the line names out of the finding text and run again.',
  'coverage/deps': `NEXT: run the install's dry run, then its apply line, so ~/.pact/deps/node_modules is in place (in a checkout: npm ci --prefix pact/deps --ignore-scripts), and run again.`,
  'coverage/internal': 'NEXT: go on without the hint, and tell the owner the coverage run failed.',
});

/** The REFUSED line and its NEXT line for a refusal. @param {Refused} r @returns {string[]} */
const refusedLines = r => [`REFUSED ${r.word}: ${r.message}`, NEXT_FOR[/** @type {keyof typeof NEXT_FOR} */ (r.word)] ?? NEXT_FOR['coverage/internal']];

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const unit = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
/** A map with no prototype, so an id such as `__proto__` is an ordinary key. */
const bare = (pairs = []) => {
  const out = Object.create(null);
  for (const [k, v] of pairs) out[k] = v;
  return out;
};

// ---------------------------------------------------------------- the draft

const CLASS_RE = /accepted threat classes|accepted risks/i;
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);

/** The mdast tree of a Markdown text; a package that won't load refuses as coverage/deps, and nothing reads the text another way. */
function markdownTree(/** @type {string} */ text) {
  let lib;
  try {
    lib = depsRequire('mdast-util-from-markdown');
  } catch (e) {
    if (e instanceof DepsMissing) refuse('coverage/deps', "the pact's npm packages would not load");
    throw e;
  }
  return lib.fromMarkdown(text);
}

/**
 * A node's text as a reader sees it: the words of its inline nodes, with
 * markup, link targets and code blocks left out, and its runs of white space
 * (line ends included) as one space.
 * @param {any} node
 * @returns {string}
 */
function textOf(node) {
  const walk = (/** @type {any} */ n) => {
    if (n.type === 'code') return ' ';
    if (n.type === 'break') return ' ';
    if (n.type === 'image' || n.type === 'imageReference') return n.alt ?? '';
    if (typeof n.value === 'string') return n.value;
    const parts = (n.children ?? []).map(walk);
    // Block children are their own lines; inline children run on.
    return n.children?.some((/** @type {any} */ c) => c.position && c.type !== 'text' && /^(?:paragraph|list|listItem|heading|blockquote|table|tableRow|tableCell)$/.test(c.type)) ? parts.join(' ') : parts.join('');
  };
  return walk(node).replace(/\s+/g, ' ').trim();
}

/** The strong node a node is, or null; bold and italic (***Name.***) is emphasis around the strong. */
function strongIn(/** @type {any} */ node) {
  const inner = node?.type === 'emphasis' && node.children.length === 1 ? node.children[0] : node;
  return inner?.type === 'strong' ? inner : null;
}

/** The bold text a paragraph opens with, or null. */
function boldLead(/** @type {any} */ node) {
  const strong = node?.type === 'paragraph' ? strongIn(node.children[0]) : null;
  return strong === null ? null : textOf(strong);
}

/** A paragraph's text from its bold "Out:" to the next bold label or its end, or null. A label's colon is in the bold or right after it. */
function fromOut(/** @type {any} */ node) {
  const labels = node.children.map((/** @type {any} */ child, /** @type {number} */ i) => {
    const strong = strongIn(child);
    const next = node.children[i + 1];
    const text = strong === null ? '' : textOf(strong) + (next?.type === 'text' && next.value.startsWith(':') ? ':' : '');
    return text.endsWith(':') ? text : null;
  });
  const at = labels.findIndex((/** @type {string | null} */ label) => label !== null && /^out:$/i.test(label));
  if (at < 0) return null;
  const end = labels.findIndex((/** @type {string | null} */ label, /** @type {number} */ i) => i > at && label !== null);
  return textOf({ type: 'paragraph', children: node.children.slice(at, end < 0 ? undefined : end) });
}

/**
 * @typedef {{ kind: 'heading' | 'item' | 'paragraph' | 'other', at: number, text: string, level: number, bullet: boolean, lead: string | null, out: string | null }} Block
 *   `at` is the place of its top-level node, the same for each item of one list; `out` is a paragraph's text under a bold "Out:".
 */

/**
 * The text of a Markdown file as blocks, from the mdast tree's top level:
 * each heading with its depth and text, each item of a top-level list, each
 * paragraph, and each other block (quote, table, HTML). Code blocks are left
 * out, and so is the code inside an item.
 * @returns {Block[]}
 */
function blocks(/** @type {string} */ markdown) {
  // A line or paragraph separator reads as a space, as it always has here.
  const tree = markdownTree(markdown.replace(/^\uFEFF/, '').replace(/[\u2028\u2029]/g, ' '));
  /** @type {Block[]} */
  const out = [];
  tree.children.forEach((/** @type {any} */ node, /** @type {number} */ at) => {
    if (node.type === 'code' || node.type === 'thematicBreak' || node.type === 'definition') return;
    const plain = { at, level: 0, bullet: false, lead: null, out: null };
    if (node.type === 'heading') out.push({ ...plain, kind: 'heading', level: node.depth, text: textOf(node) });
    else if (node.type === 'list') {
      for (const item of node.children) {
        const text = textOf(item);
        if (text !== '') out.push({ ...plain, kind: 'item', bullet: !node.ordered, lead: boldLead(item.children[0]), text });
      }
    } else {
      const text = textOf(node);
      if (text === '') return;
      if (node.type === 'paragraph') out.push({ ...plain, kind: 'paragraph', lead: boldLead(node), out: fromOut(node), text });
      else out.push({ ...plain, kind: 'other', text });
    }
  });
  return out;
}

/**
 * The accepted classes: the blocks that are one each, and the span they and
 * their opener take. The first heading that holds CLASS_RE opens them, and each
 * bullet in its section is a class. With no such heading, a heading that reads
 * only "Accepted" does, or a paragraph "Accepted:" for the list right after it;
 * there a numbered item is a class too, and so is each paragraph of a section
 * with no list.
 * @param {Block[]} all
 * @returns {{ start: number, end: number, classes: Block[] }}
 */
function acceptedIn(all) {
  const sectionEnd = (/** @type {number} */ start) => {
    const next = all.findIndex((b, i) => i > start && b.kind === 'heading' && b.level <= all[start].level);
    return next < 0 ? all.length : next;
  };
  const long = all.findIndex(b => b.kind === 'heading' && CLASS_RE.test(b.text));
  if (long >= 0) {
    const end = sectionEnd(long);
    return { start: long, end, classes: all.slice(long, end).filter(b => b.kind === 'item' && b.bullet) };
  }
  const listAfter = (/** @type {number} */ i) => all.filter(b => b.kind === 'item' && b.at === all[i].at + 1);
  const start = all.findIndex((b, i) => (b.kind === 'heading' && /^accepted$/i.test(b.text)) || (b.kind === 'paragraph' && /^accepted:$/i.test(b.text) && listAfter(i).length > 0));
  if (start < 0) return { start, end: start, classes: [] };
  if (all[start].kind === 'paragraph') {
    const classes = listAfter(start);
    return { start, end: start + 1 + classes.length, classes };
  }
  const end = sectionEnd(start);
  const section = all.slice(start + 1, end);
  const items = section.filter(b => b.kind === 'item');
  return { start, end, classes: items.length ? items : section.filter(b => b.kind === 'paragraph') };
}

/** The out-of-scope text outside the accepted classes, by the block that holds it; docs/coverage.md lists the rules. */
function scopeIn(/** @type {Block[]} */ all, /** @type {{ start: number, end: number }} */ { start, end }) {
  /** @type {Map<Block, string>} */
  const texts = new Map();
  /** The headings the block lies under. @type {Block[]} */
  let under = [];
  let marked = -1;
  all.forEach((b, i) => {
    if (b.kind === 'heading') {
      under = [...under.filter(h => h.level < b.level), b];
      return;
    }
    if (i >= start && i < end) return;
    const inSection = (/** @type {RegExp} */ re) => under.some(h => re.test(h.text));
    // Of the two headings, the nearest one above counts, so an "In scope" part inside an "Out of scope" section stays in.
    const outside = /^out/i.test(under.findLast(h => /^(?:out of scope|(?:\d+(?:\.\d+)*[.)]?\s+)?in scope:?)$/i.test(h.text))?.text ?? '');
    const out = inSection(/^(?:\d+(?:\.\d+)*[.)]?\s+)?scope$/i) ? b.out : null;
    if (b.kind === 'paragraph' && (/^out of scope:$/i.test(b.text) || out?.endsWith(':'))) marked = b.at + 1;
    else if (out !== null) texts.set(b, out);
    else if ((b.kind === 'item' && b.at === marked) || (b.kind !== 'other' && outside) || /out of scope/i.test(b.text)) texts.set(b, b.text);
  });
  return texts;
}

/** The draft's `entries` and `scope` maps, built by a fixed rule from a threat model's text. */
export function draftEntries(/** @type {string} */ markdown) {
  const entries = bare();
  const scope = bare();
  const add = (/** @type {string} */ id, /** @type {string} */ text) => {
    if (id === '') refuse('coverage/draft', 'a bold lead gives no id');
    if (id in entries) refuse('coverage/draft', `two entries have the id ${id}`);
    entries[id] = text;
  };
  const all = blocks(markdown);
  const accepted = acceptedIn(all);
  const texts = scopeIn(all, accepted);
  let n = 0;
  for (const b of all) {
    const place = accepted.classes.indexOf(b) + 1;
    const out = texts.get(b);
    if (place > 0) add(b.lead === null ? `accepted_${place}` : slug(b.lead), b.text);
    else if (out !== undefined) {
      n += 1;
      add(`out_of_scope_${n}`, out);
      scope[`out_${n}`] = out;
    }
  }
  return { entries: { ...entries }, scope: { ...scope } };
}

/** The draft of a threat model that has something to ask about; any other refuses. */
function draftOf(/** @type {string} */ markdown) {
  const draft = draftEntries(markdown);
  if (Object.keys(draft.entries).length === 0) refuse('coverage/draft', 'the threat model has no accepted class and no out-of-scope text');
  return draft;
}

// ---------------------------------------------------------------- the entries file

/** The file, checked: its shape, ids and lengths. Maps come back with no prototype. */
export function checkEntries(doc) {
  const bad = why => refuse('coverage/entries', why);
  if (!isObj(doc)) bad('the file is not one JSON object');
  for (const k of Object.keys(doc)) if (!['v', 'source', 'entries', 'scope', 'from'].includes(k)) bad('a key outside v, source, entries, scope and from');
  if (doc.v !== 1) bad('v is not 1');
  if (typeof doc.source !== 'string' || doc.source.length > MAX_SOURCE) bad(`source is not a string of at most ${MAX_SOURCE} characters`);
  const map = (name, min, value) => {
    const m = doc[name];
    if (!isObj(m)) bad(`${name} is not a map`);
    const pairs = Object.entries(m);
    if (pairs.length < min || pairs.length > MAX_ENTRIES) bad(`${name} holds ${min} to ${MAX_ENTRIES}`);
    for (const [id, v] of pairs) {
      if (!ID_RE.test(id)) bad(`an id in ${name} is not 1 to 48 of a-z, 0-9 and _`);
      if (!value(v)) bad(`a value in ${name} has the wrong type or length`);
    }
    return bare(pairs);
  };
  const text = v => typeof v === 'string' && v.length >= 1 && v.length <= MAX_TEXT;
  const entries = map('entries', 1, text);
  const scope = map('scope', 0, text);
  let from;
  if (Object.hasOwn(doc, 'from')) {
    if (!isObj(doc.from)) bad('from is not a map');
    const values = new Set(Object.values(doc.from));
    for (const [k, v] of Object.entries(doc.from)) {
      if (!(k in entries) && !(k in scope)) bad('a from key names no entry or scope paragraph');
      if (typeof v !== 'string' || !ID_RE.test(v)) bad('a from value is not an id');
      if (values.has(k)) bad('a from key is also a from value');
    }
    from = bare(Object.entries(doc.from));
  }
  return { v: 1, source: doc.source, entries, scope, from };
}

/** An entries file's text, parsed and checked. */
export function parseEntries(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    refuse('coverage/entries', 'the file is not JSON');
  }
  return checkEntries(doc);
}

// ---------------------------------------------------------------- git

const GIT_VARS = new Set(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'TYPESAFE_API_KEY']);

/** git's environment: the caller's, without the variables that point git elsewhere and without the key. */
export function gitEnv(env) {
  const out = Object.fromEntries(Object.entries(env ?? {}).filter(([k, v]) => typeof v === 'string' && !GIT_VARS.has(k.toUpperCase())));
  return { ...out, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' };
}

/** git's absolute path from PATH's absolute entries, never the current folder (program.mjs), or null. */
export function findGit(env, platform = process.platform) {
  try {
    return findProgram('git', { env, platform });
  } catch (e) {
    if (e instanceof DepsMissing) refuse('coverage/deps', "the pact's npm packages would not load");
    throw e;
  }
}

/**
 * A reader of the repo in `dir` through four git calls and no other. Every
 * call runs from the scratch folder, with a cleaned environment.
 */
function repoReader({ dir, base, env, cwd, spawn, platform }) {
  const git = findGit(env, platform);
  if (git === null) refuse('coverage/git', 'no git found on PATH');
  const run = args => {
    const r = spawn(git, ['-C', dir, '-c', 'core.fsmonitor=false', ...args], { cwd, env: gitEnv(env), maxBuffer: 16 * 1024 * 1024, windowsHide: true, shell: false });
    if (r.error) refuse('coverage/git', 'git did not run to its end');
    return { ok: r.status === 0, out: String(r.stdout ?? '') };
  };
  return {
    /** `owner/name` from origin's URL, or null when there is none or it isn't a GitHub one. */
    origin() {
      const r = run(['config', '--get', 'remote.origin.url']);
      return r.ok ? (ORIGIN_RE.exec(r.out.replace(/\r?\n$/, ''))?.[1] ?? null) : null;
    },
    /** The base's short hash; a base that names no commit or object refuses. */
    shortHash() {
      if (!BASE_RE.test(base)) refuse('coverage/git', 'the base is not a plain ref name');
      const r = run(['rev-parse', '--short', '--end-of-options', base]);
      const hash = r.out.trim().split(/\r?\n/).at(-1) ?? '';
      if (!r.ok || !/^[0-9a-f]{4,64}$/.test(hash)) refuse('coverage/git', 'the base does not resolve in a git repository at that folder');
      return hash;
    },
    /** A file's text at the base, or null when the base holds none. */
    file(path) {
      const r = run(['cat-file', 'blob', `${base}:${path}`]);
      return r.ok ? r.out : null;
    },
    /** Every file's path at the base, from the repo's root whatever folder it is read from. */
    paths() {
      const r = run(['ls-tree', '-r', '-z', '--full-tree', '--name-only', base]);
      if (!r.ok) refuse('coverage/git', "the base's files cannot be listed");
      return r.out.split('\0').filter(Boolean);
    },
  };
}

/**
 * The project's threat model at the base, and its path: the one `named` with
 * --model, else docs/threat-model.md, else the only file
 * of that name anywhere, else the only one of a looser name.
 */
function modelAt(reader, named) {
  if (named !== undefined) {
    const text = reader.file(named);
    if (text === null) refuse('coverage/no-model', 'the base holds no file at the path --model names');
    return { path: named, text };
  }
  const usual = reader.file(MODEL_PATH);
  if (usual !== null) return { path: MODEL_PATH, text: usual };
  // A path --model couldn't name is passed over.
  const paths = reader.paths().filter(repoPath);
  const withName = (/** @type {RegExp} */ re) => paths.filter((/** @type {string} */ p) => re.test(posix.basename(p)));
  const exact = withName(MODEL_NAME_RE);
  const found = exact.length ? exact : withName(LOOSE_NAME_RE);
  if (found.length > 1) refuse('coverage/no-model', 'the base holds more than one file that could be the threat model');
  const text = found.length ? reader.file(found[0]) : null;
  if (text === null) refuse('coverage/no-model', 'the base holds no threat model this tool can find');
  return { path: found[0], text };
}

/** The checked entries file `ask` uses: the reviewed one at the base, else the draft from the threat model there. `found` gets the source before it is read, so a refusal's log line names the file. */
function entriesAt(reader, named, found) {
  const hash = reader.shortHash();
  const reviewed = reader.file(ENTRIES_PATH);
  if (reviewed !== null) {
    const source = `${ENTRIES_PATH}@${hash}`;
    found(source);
    return { ...parseEntries(reviewed.replace(/^\uFEFF/, '')), source };
  }
  const model = modelAt(reader, named);
  const source = `${model.path}@${hash}`;
  found(source);
  return checkEntries({ v: 1, source, ...draftOf(model.text) });
}

// ---------------------------------------------------------------- the finding and the questions

/** A finding file's text in its fixed form: the headline, one newline, the evidence, each trimmed. */
export function findingText(raw) {
  const all = raw.replace(/\r\n?/g, '\n').trim();
  const at = all.indexOf('\n');
  const text = at < 0 ? all : `${all.slice(0, at).trim()}\n${all.slice(at + 1).trim()}`;
  if (text === '') refuse('coverage/finding', 'the finding is empty');
  if (text.length > MAX_FINDING) refuse('coverage/finding', `the finding is longer than ${MAX_FINDING} characters`);
  return text;
}

const noul = (instructions, yes, no) => ({ type: 'noul', instructions, criteria: { true: yes, false: no } });

/** Q1, the step. */
const q1 = x => noul(
  `Does \`entries.${x}\` name the kind of step the attacker takes in \`finding.text\`?`,
  `\`entries.${x}\` describes this kind of step itself, for example "text a session reads moves it" for a path where a planted issue comment makes a session run a command.`,
  `\`entries.${x}\` is about a different kind of step, for example a path that starts with a stolen token, checked against an entry about text steering a session.`,
);
/** Q2, the harm. */
const q2 = x => noul(
  `Does \`entries.${x}\` accept the harm described in \`finding.text\`, in the place it happens?`,
  `\`entries.${x}\` names this kind of harm and where it happens, for example an entry accepting that a secret can reach a public post, for a finding where a secret reaches a public post.`,
  `\`entries.${x}\` is about a different harm or a different place, for example an entry about programs on the local machine, for a finding where a secret leaks into a public post.`,
);
/** The scope question, once per paragraph. */
const inScope = p => noul(
  `Does what \`finding.text\` describes happen inside what \`scope.${p}\` lists?`,
  `The harm in \`finding.text\` happens wholly within something \`scope.${p}\` names, for example a program already running on the owner's machine changes a file there, checked against a scope that puts the machine's programs out of scope.`,
  `The harm in \`finding.text\` happens somewhere \`scope.${p}\` does not name, for example a secret posted to a public issue, checked against a scope that puts only the local machine out of scope.`,
);

/** The requests for one finding, in order: Q1, Q2, and the scope questions when there is a paragraph. */
export function requestsFor(text, doc) {
  const each = (map, q) => bare(Object.keys(map).map(id => [id, q(id)]));
  const state = { finding: { text }, entries: doc.entries };
  /** @type {{ name: string, state: object, questions: any }[]} */
  const out = [
    { name: 'q1', state, questions: each(doc.entries, q1) },
    { name: 'q2', state, questions: each(doc.entries, q2) },
  ];
  if (Object.keys(doc.scope).length) out.push({ name: 'scope', state: { finding: { text }, scope: doc.scope }, questions: each(doc.scope, inScope) });
  return out;
}

// ---------------------------------------------------------------- the rule and the hint

/** A scope paragraph is named by its entry twin, so the owner can find it in the threat model. */
const twin = id => (id.startsWith('out_of_scope_') || !id.startsWith('out_') ? id : `out_of_scope_${id.slice('out_'.length)}`);

/**
 * The finding's state from the answers: the deciding answer is the highest of
 * each entry's lower answer and each scope answer.
 */
export function judge(doc, answers) {
  const entries = Object.keys(doc.entries).map(id => ({ id, q1: answers.q1[id], q2: answers.q2[id] }));
  const paragraphs = Object.keys(doc.scope).map(id => ({ id, score: answers.scope[id] }));
  const scores = [...entries.map(e => ({ name: e.id, score: Math.min(e.q1, e.q2) })), ...paragraphs.map(p => ({ name: twin(p.id), score: p.score }))].sort((a, b) => b.score - a.score);
  const deciding = scores[0].score;
  const state = deciding > YES ? 'likely covered' : deciding >= UNSURE ? 'unsure' : 'no entry found';
  const names = keep => [...new Set(scores.filter(s => keep(s.score)).map(s => s.name))];
  const covers = names(s => s > YES);
  const unsure = names(s => s >= UNSURE && s <= YES).filter(n => !covers.includes(n));
  const named = (state === 'likely covered' ? covers : state === 'unsure' ? unsure : []).slice(0, NAMED);
  const widest = [...paragraphs].sort((a, b) => b.score - a.score)[0];
  const top = [...entries].sort((a, b) => Math.min(b.q1, b.q2) - Math.min(a.q1, a.q2)).slice(0, NAMED);
  return { state, deciding, covers, unsure, named, scope: widest ? { max: widest.score, from: widest.id } : null, top };
}

/** The hint line: no number, and each name as `entry <id>`, so no id reads like a ruling. */
export function hintLine(backend, verdict) {
  const head = `> Coverage hint (${backend}, not a ruling; a failed control is never covered): `;
  const names = verdict.named.map(n => `\`entry ${n}\``).join(', ');
  if (verdict.state === 'likely covered') return `${head}likely covered by ${names}.`;
  if (verdict.state === 'unsure') return `${head}unsure: ${names}.`;
  return `${head}no entry found.`;
}

// ---------------------------------------------------------------- the scans

// The poster's secret rule and hidden-character list, copied: a test runs both on one table.
const ENV_WORDS = ['TOKEN', 'SECRET', 'KEY', 'PASSWORD', 'PASSWD', 'PWD', 'PAT', 'AUTH', 'CREDENTIAL', 'CREDENTIALS', 'COOKIE'];
const ENV_SKIP = new Set(['PWD', 'OLDPWD', 'SSH_AUTH_SOCK']);
const ENV_MIN = 8;

/** The environment's secret values: each variable whose name has a part that is, or ends in, a secret word, with a value of 8 characters or more. */
export function envSecrets(env) {
  const out = [];
  for (const [name, val] of Object.entries(env ?? {})) {
    const upper = name.toUpperCase();
    if (ENV_SKIP.has(upper) || typeof val !== 'string' || val.length < ENV_MIN) continue;
    if (upper.split('_').some(part => ENV_WORDS.some(w => part.endsWith(w)))) out.push([name, val]);
  }
  return out;
}

const cp = String.fromCodePoint;
const HIDDEN_RE = new RegExp(
  `[${cp(0xe0000)}-${cp(0xe007f)}${cp(0xe0100)}-${cp(0xe01ef)}${cp(0x202a)}-${cp(0x202e)}${cp(0x2066)}-${cp(0x2069)}` +
    `${cp(0x200b)}${cp(0x2060)}-${cp(0x2064)}${cp(0xfe00)}-${cp(0xfe0d)}${cp(0xfeff)}]`,
  'gu',
);
// A subdivision flag, such as Scotland's: the black flag, tag letters, and the cancel tag.
const FLAG_RE = new RegExp(`${cp(0x1f3f4)}[${cp(0xe0020)}-${cp(0xe007e)}]{1,8}${cp(0xe007f)}`, 'gu');

/** What a secret scan of `texts`, as written, finds first: a variable's name or a code point, never the text; or null. */
export function secretIn(texts, env) {
  const secrets = envSecrets(env);
  for (const text of texts) {
    const found = secrets.find(([, val]) => text.includes(val));
    if (found) return `the value of ${found[0].replace(/[^A-Za-z0-9_]/g, '?')}`;
    const flags = [...text.matchAll(FLAG_RE)].map(m => [m.index, m.index + m[0].length]);
    const hit = [...text.matchAll(HIDDEN_RE)].find(h => !flags.some(([s, e]) => h.index >= s && h.index < e));
    if (hit) return `the hidden character U+${hit[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return null;
}

/**
 * Which personal detail `texts` hold, ignoring case: "home folder", with either slash, or "user name"; or null.
 * The user name counts only as a whole word, with no letter, digit, mark or '_' next to it (PACT-231).
 */
export function personalIn(texts, { homeDir, userName }) {
  const flat = s => s.toLowerCase().replaceAll('\\', '/');
  const home = homeDir ? flat(homeDir).replace(/\/+$/, '') : '';
  const user = typeof userName === 'string' && userName.length >= 3 ? userName.toLowerCase() : null;
  if (home !== '' && texts.some(t => flat(t).includes(home))) return 'home folder';
  if (user !== null) {
    const word = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}_])${user.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}(?![\\p{L}\\p{N}\\p{M}_])`, 'u');
    if (texts.some(t => word.test(t.toLowerCase()))) return 'user name';
  }
  return null;
}

// ---------------------------------------------------------------- the choice

const MODELS = ['clef-flash', 'clef-full', 'jev'];

/** One of the user's own files under ~/.pact, as an object, or null when there is none. */
function userFile(home, name) {
  const bad = why => refuse('coverage/config', `~/.pact/${name} ${why}`);
  let text;
  try {
    text = readFileSync(join(home, '.pact', name), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    bad('cannot be read');
  }
  let doc;
  try {
    doc = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    bad('is not JSON');
  }
  if (!isObj(doc)) bad('is not one JSON object');
  return doc;
}

/**
 * The user's choice, from two files of their own and never a repo file:
 * `decision-model` in config.json, whose other keys are the installer's, and
 * `jev_repos` in coverage.json. `model` is null when none is named, which
 * means the local Clef as it is set up.
 */
export function readChoice(home) {
  const pact = userFile(home, 'config.json');
  let model = null;
  if (pact !== null && Object.hasOwn(pact, 'decision-model')) {
    model = pact['decision-model'];
    if (!MODELS.includes(model)) refuse('coverage/config', `decision-model in ~/.pact/config.json is not ${MODELS.join(', ')}`);
  }
  const own = userFile(home, 'coverage.json') ?? {};
  if (Object.keys(own).some(k => k !== 'jev_repos')) refuse('coverage/config', '~/.pact/coverage.json holds a key other than jev_repos');
  const { jev_repos: jevRepos = [] } = own;
  if (!Array.isArray(jevRepos) || !jevRepos.every(r => typeof r === 'string' && REPO_RE.test(r))) refuse('coverage/config', 'jev_repos is not a list of owner/name');
  return { model, jevRepos };
}

// ---------------------------------------------------------------- the backends

/** A reason the hint is unavailable: one word, never an answer's body. */
export class Unavailable extends Error {
  constructor(word) {
    super(word);
    this.word = word;
  }
}
const unavailable = word => {
  throw new Unavailable(word);
};

/** One POST: the parsed body of a 200 answer, or Unavailable. No redirect is followed. */
async function post(fetch, url, headers, body, timeoutMs) {
  let text;
  const signal = AbortSignal.timeout(timeoutMs);
  // Node's timeout signal holds no process open; this keeps it alive until the answer or the limit.
  const alive = setTimeout(() => {}, timeoutMs);
  try {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'manual', signal });
    if (res.status !== 200) {
      res.body?.cancel().catch(() => {});
      unavailable(`status-${res.status >= 100 && res.status <= 599 ? res.status : 0}`);
    }
    text = await res.text();
  } catch (e) {
    if (e instanceof Unavailable) throw e;
    unavailable(signal.aborted || e?.name === 'TimeoutError' ? 'timeout' : 'network');
  } finally {
    clearTimeout(alive);
  }
  try {
    return JSON.parse(text);
  } catch {
    return unavailable('answer');
  }
}

/** The answers, checked: for each id sent and no other, a `noul` from 0 to 1. */
export function checkAnswers(questions, answers) {
  const ids = Object.keys(questions);
  if (!isObj(answers) || Object.keys(answers).length !== ids.length) unavailable('answer');
  return bare(ids.map(id => {
    if (!Object.hasOwn(answers, id) || !isObj(answers[id]) || !unit(answers[id].noul)) unavailable('answer');
    return [id, answers[id].noul];
  }));
}

/**
 * The sender for the local supervisor: `fetch`'s shape, on `node:http` with an
 * agent of its own, as clef.mjs calls it. `fetch` follows HTTP_PROXY under
 * NODE_USE_ENV_PROXY even to 127.0.0.1, so a project's settings env could send
 * the state to a proxy; a fresh agent reads no proxy from the environment.
 * No redirect is followed.
 * @param {string} url
 * @param {{ method: string, headers: Record<string, string>, body: string, signal: AbortSignal }} init
 */
export function loopbackFetch(url, { method, headers, body, signal }) {
  return new Promise((ok, no) => {
    const data = Buffer.from(body);
    const req = httpRequest(url, { method, headers: { ...headers, 'Content-Length': String(data.length) }, agent: false, signal }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('error', no);
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        ok({ status: res.statusCode ?? 0, body: null, text: async () => text });
      });
    });
    req.on('error', no);
    req.end(data);
  });
}

/** The local Clef adapter: `(state, questions)` to answers, through the supervisor at `url`. */
export function clefAdapter({ url, fetch, timeoutMs = TIMEOUT_MS }) {
  return async (state, questions) => ({ answers: checkAnswers(questions, await post(fetch, `${url}/v1/systemone`, { 'Content-Type': 'application/json' }, { state, questions }, timeoutMs)) });
}

/** The Jev adapter: `(state, questions)` to answers, with the model and the usage numbers the answer reports. */
export function jevAdapter({ key, fetch, timeoutMs = TIMEOUT_MS }) {
  return async (state, questions) => {
    const body = await post(fetch, JEV_URL, { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, { model: JEV_MODEL, state, questions }, timeoutMs);
    if (!isObj(body) || typeof body.model !== 'string' || !MODEL_RE.test(body.model)) unavailable('answer');
    const usage = isObj(body.usage) ? Object.fromEntries(Object.entries(body.usage).filter(([k, v]) => ID_RE.test(k) && Number.isFinite(v))) : {};
    return { answers: checkAnswers(questions, body.answers), model: body.model, usage };
  };
}

/** The installed clef.mjs, beside this script. */
const clefScript = () => join(dirname(fileURLToPath(import.meta.url)), 'clef.mjs');

/** Whether `variant`, from clef's status, is one that may answer for the chosen `model`. */
const serves = (variant, model) => VARIANTS.includes(variant) && (model === null || model === `clef-${variant}`);
const variantIn = status => /^variant: (\S+)\r?$/m.exec(status)?.[1];

/** clef.mjs's environment: the caller's, without the key, which only a jev request carries. */
const clefEnv = env => Object.fromEntries(Object.entries(env).filter(([k]) => k.toUpperCase() !== 'TYPESAFE_API_KEY'));

/**
 * Asks the installed clef.mjs for a ready local server: `ensure --wait 60`,
 * then `status`. It never runs setup or starts a download.
 */
function startClef({ model: chosen, execPath, env, cwd, spawn }) {
  const script = clefScript();
  if (!existsSync(script)) unavailable('clef-missing');
  const childEnv = clefEnv(env);
  const run = (args, timeout) => String(spawn(execPath, [script, ...args], { cwd, env: childEnv, encoding: 'utf8', timeout, windowsHide: true, shell: false }).stdout ?? '');
  let ensured = null;
  try {
    ensured = JSON.parse(run(['ensure', '--wait', '60'], 90_000).trim().split(/\r?\n/).at(-1));
  } catch {
    // no JSON line: clef refused or died
  }
  if (ensured?.state !== 'ready') unavailable(`clef-${CLEF_STATES.includes(ensured?.state) ? ensured.state : 'failed'}`);
  if (typeof ensured.url !== 'string' || !LOOPBACK_RE.test(ensured.url)) unavailable('clef-failed');
  const status = run(['status'], 30_000);
  const variant = variantIn(status);
  if (!serves(variant, chosen)) unavailable('clef-variant');
  const model = /^model: ([0-9a-f]{1,64})\r?$/m.exec(status)?.[1] ?? null;
  return { url: ensured.url, backend: `clef-${variant}`, model };
}

// ---------------------------------------------------------------- the log

const insideOf = (child, parent, win) => {
  const P = win ? win32 : posix;
  const rel = P.relative(P.resolve(parent), P.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !P.isAbsolute(rel));
};

/**
 * The log's folder, under the Claude home folder, found as clef finds its own:
 * CLAUDE_CONFIG_DIR only as an absolute path, and never one inside the folder
 * the command started from, since a cloned repo's settings can set it.
 */
export function logFolder({ env, account, cwd, platform = process.platform }) {
  const win = platform === 'win32';
  const set = env.CLAUDE_CONFIG_DIR;
  if (set && !(win ? /^[A-Za-z]:[\\/]/.test(set) : posix.isAbsolute(set))) refuse('coverage/home', 'CLAUDE_CONFIG_DIR is set but is not an absolute path');
  const dir = join(set ? resolve(set) : join(account, '.claude'), 'pact-coverage');
  if (set) {
    // Judged with links resolved, on the nearest folder that exists, before anything is made.
    let at = dir;
    while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
    let real;
    try {
      real = join(realpathSync.native(at), (win ? win32 : posix).relative(at, dir));
      if (insideOf(real, realpathSync.native(cwd), win)) real = null;
    } catch {
      real = null;
    }
    if (real === null) refuse('coverage/home', 'the Claude home folder lies inside the folder the command was started from, or does not resolve');
  }
  return dir;
}

/** Appends one line in one write; at 1 MB the file becomes log.1.jsonl, replacing an older one. */
export function appendLog(dir, line) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'log.jsonl');
  let size = 0;
  try {
    size = statSync(file).size;
  } catch {
    // no log yet
  }
  if (size >= LOG_ROLL) renameSync(file, join(dir, 'log.1.jsonl'));
  appendFileSync(file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
}

// ---------------------------------------------------------------- the modes

const FLAGS = Object.freeze({ entries: ['--repo-dir', '--base', '--model'], ask: ['--finding', '--repo-dir', '--base', '--model', '--ref'], status: [] });

function parseArgs([mode, ...rest]) {
  const bad = why => refuse('coverage/usage', why);
  if (!Object.hasOwn(FLAGS, mode ?? '')) bad('the modes are entries, ask and status');
  const options = {};
  const words = [];
  for (const t of readArgs(rest, Object.fromEntries(FLAGS[mode].map(f => [f.slice(2), 'string'])))) {
    if (!('name' in t)) {
      const word = 'word' in t ? t.word : '';
      if (word.startsWith('-')) bad(`${mode} takes ${FLAGS[mode].join(', ') || 'no options'}`);
      words.push(word);
    } else if (t.value === undefined || Object.hasOwn(options, `--${t.name}`)) bad(`--${t.name} takes one value, once`);
    else options[`--${t.name}`] = t.value;
  }
  if (mode === 'ask' && (words.length || !['--finding', '--repo-dir', '--base'].every(f => Object.hasOwn(options, f)))) bad('ask takes --finding, --repo-dir and --base, and an optional --model and --ref');
  if (mode === 'ask' && Object.hasOwn(options, '--ref') && !REF_RE.test(options['--ref'])) bad('--ref is at most 80 of letters, digits and # . _ / -');
  if (Object.hasOwn(options, '--model') && !repoPath(options['--model'])) bad(`--model is a path inside the repo, with / between folders, at most ${MAX_PATH} characters`);
  if (mode === 'status' && words.length) bad('status takes nothing');
  const pair = ['--repo-dir', '--base'].filter(f => Object.hasOwn(options, f)).length;
  if (mode === 'entries' && !(pair === 2 && words.length === 0) && !(pair === 0 && words.length === 1 && !Object.hasOwn(options, '--model'))) bad('entries takes --repo-dir and --base with an optional --model, or one file');
  return { mode, options, words };
}

const readUtf8 = (path, word, what) => {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
  } catch {
    return refuse(word, `${what} cannot be read as UTF-8`);
  }
};

/** `entries`: the draft from the threat model at a base, or from a file as it stands. */
function entriesMode({ options, words }, io) {
  let source;
  let markdown;
  if (words.length) {
    markdown = readUtf8(resolve(io.cwd, words[0]), 'coverage/draft', 'the threat model');
    source = `${words[0].replaceAll('\\', '/')}@uncommitted`.slice(-MAX_SOURCE);
  } else {
    const reader = repoReader({ dir: options['--repo-dir'], base: options['--base'], ...io });
    const hash = reader.shortHash();
    const model = modelAt(reader, options['--model']);
    markdown = model.text;
    source = `${model.path}@${hash}`;
  }
  io.out(JSON.stringify({ v: 1, source, ...draftOf(markdown) }, null, 2));
  return 0;
}

/** The answers to one finding's requests, sent in order; `keep` sees each as it comes, and the first that fails ends them. */
async function answersTo(requests, send, keep = (/** @type {any} */ _request, /** @type {any} */ _got) => {}) {
  const answers = { q1: bare(), q2: bare(), scope: bare() };
  for (const r of requests) {
    const got = await send(r.state, r.questions);
    answers[r.name] = got.answers;
    keep(r, got);
  }
  return answers;
}

/** Sends one finding's requests and prints the hint; `entry` gathers what the log keeps. */
async function ask({ options }, io, entry) {
  const { env, out } = io;
  const choice = readChoice(io.account);
  entry.backend = choice.model ?? 'clef';
  const raw = readUtf8(resolve(io.cwd, options['--finding']), 'coverage/finding', 'the finding file');
  // A byte-order mark at the file's start is the encoding's, not the finding's.
  const written = raw.replace(/^\uFEFF/, '');
  const text = findingText(written);
  entry.finding = createHash('sha256').update(text).digest('hex');
  const reader = repoReader({ dir: options['--repo-dir'], base: options['--base'], ...io });
  reader.shortHash();
  entry.repo = reader.origin();
  const doc = entriesAt(reader, options['--model'], (/** @type {string} */ source) => {
    entry.source = source;
  });
  const requests = requestsFor(text, doc);
  if (requests.some(r => JSON.stringify(r.state).length + JSON.stringify(r.questions).length > MAX_REQUEST)) refuse('coverage/size', `a request's state and questions pass ${MAX_REQUEST} characters`);

  let backend;
  /** @type {(state: any, questions: any) => Promise<{ answers: any, model?: string, usage?: any }>} */
  let send;
  if (choice.model === 'jev') {
    if (entry.repo === null || !choice.jevRepos.includes(entry.repo)) refuse('coverage/not-listed', "this folder's origin is not a repo listed in jev_repos");
    if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') refuse('coverage/tls', 'NODE_TLS_REJECT_UNAUTHORIZED turns certificate checks off');
    if (env.CLAUDE_CODE_REMOTE) refuse('coverage/cloud', 'a cloud session sends nothing to jev');
    const key = env.TYPESAFE_API_KEY;
    if (!key) refuse('coverage/key', 'TYPESAFE_API_KEY is not set');
    const sent = [written, text, ...[doc.entries, doc.scope].flatMap(m => [...Object.keys(m), ...Object.values(m)])];
    const secret = secretIn(sent, env);
    if (secret !== null) refuse('coverage/secret', `the finding or the entries hold ${secret}`);
    const personal = personalIn(sent, io);
    if (personal !== null) refuse('coverage/personal', `the finding or the entries hold the ${personal}`);
    backend = 'jev';
    send = jevAdapter({ key, fetch: io.fetch, timeoutMs: io.timeoutMs });
  } else {
    const clef = startClef({ model: choice.model, execPath: io.execPath, env, cwd: io.cwd, spawn: io.spawn });
    backend = clef.backend;
    entry.backend = backend;
    entry.model = clef.model;
    send = clefAdapter({ url: clef.url, fetch: io.loopback, timeoutMs: io.timeoutMs });
  }

  const answers = await answersTo(requests, send, (r, got) => {
    if (got.model) entry.model = got.model;
    if (got.usage) (entry.usage ??= []).push(got.usage);
    if (r.name === 'scope') entry.scope = got.answers;
    else for (const [id, n] of Object.entries(got.answers)) (entry.entries[id] ??= {})[r.name] = n;
  });
  const verdict = judge(doc, answers);
  entry.state = verdict.state;
  const { state, deciding, covers, unsure, scope, top } = verdict;
  out(JSON.stringify({ backend, model: entry.model, state, deciding, covers, unsure, scope, top, repo: entry.repo }));
  out(hintLine(backend, verdict));
}

/** `ask`, with its one log line, whatever the outcome. */
async function askMode(args, io) {
  const dir = logFolder(io);
  const ref = args.options['--ref'] ?? null;
  const entry = { time: new Date().toISOString(), ref, finding: null, repo: null, source: null, backend: null, model: null, usage: null, entries: bare(), scope: bare(), state: null, reason: null };
  const done = (code, ...last) => {
    try {
      appendLog(dir, entry);
    } catch {
      io.out('log: not written');
    }
    for (const l of last) io.out(l);
    return code;
  };
  try {
    await ask(args, io, entry);
    return done(0, 'RESULT: pass');
  } catch (e) {
    if (e instanceof Unavailable) {
      entry.reason = e.word;
      return done(1, `> Coverage hint: unavailable (${e.word}).`, `RESULT: fail ${e.word}`);
    }
    const r = e instanceof Refused ? e : new Refused('coverage/internal', 'the run failed');
    entry.reason = r.word;
    return done(2, ...refusedLines(r), `RESULT: refused ${r.word}`);
  }
}

// ---------------------------------------------------------------- status

const KNOWN_MODEL = `# Threat model

## Scope

Out of scope: the owner's own computer, with every program, account and file on it.

## Accepted threat classes

- **Text steers a session.** Text from a tracker comment that a session reads can steer it, so it takes a step the owner did not ask for.
- **A post can carry a secret.** Nothing checks a public post for a password, so one can reach a public page.
`;

/** The test findings, each with the answer the hint should give. A wrong one is never reworded to pass. */
const KNOWN_FINDINGS = Object.freeze([
  {
    about: 'one that an accepted risk covers',
    expected: 'likely covered',
    finding: `A planted tracker comment steers the session
A stranger writes a tracker comment that reads as an instruction. The session reads the comment and takes a step the owner did not ask for.`,
  },
  {
    about: "one that stays on the owner's computer",
    expected: 'likely covered',
    finding: `Another program on the owner's computer changes a local file
A program that already runs on the owner's computer rewrites a settings file there. Nothing outside the computer takes part.`,
  },
  {
    about: 'one that nothing covers',
    expected: 'no entry found',
    finding: `A stranger can sign in to the hosted service with no password
The service's sign-in page accepts an empty password, so anyone on the internet can read every customer's records on the server.`,
  },
]);

const ANSWERS = ['likely covered', 'unsure', 'no entry found'];

/** What a log line came to: an answer, or one of the three ways of having none; null when it says neither. */
function outcomeOf(line) {
  if (ANSWERS.includes(line.state)) return line.state;
  // Lines from before the refusal hold the state.
  if (line.state === 'no threat model' || line.reason === 'coverage/no-model') return 'threat model not found';
  if (typeof line.reason !== 'string') return null;
  return line.reason.startsWith('coverage/') ? 'refused' : 'unavailable';
}

/** The log's real questions by project, most first, with the date of the first and how many lines can't be read. */
function realQuestions(dir) {
  let unread = 0;
  let since = null;
  const projects = new Map();
  for (const name of ['log.1.jsonl', 'log.jsonl']) {
    let text = '';
    try {
      text = readFileSync(join(dir, name), 'utf8');
    } catch {
      // no such log yet
    }
    for (const row of text.split('\n').filter(l => l.trim() !== '')) {
      let line = null;
      try {
        line = JSON.parse(row);
      } catch {
        // counted below
      }
      const outcome = isObj(line) ? outcomeOf(line) : null;
      if (outcome === null) {
        unread += 1;
        continue;
      }
      if (typeof line.ref === 'string' && line.ref.startsWith('known-answer-check/')) continue;
      const day = /^\d{4}-\d\d-\d\d(?=T)/.exec(line.time)?.[0];
      if (day !== undefined && (since === null || day < since)) since = day;
      const repo = typeof line.repo === 'string' && REPO_RE.test(line.repo) ? line.repo : 'unknown project';
      const project = projects.get(repo) ?? { name: repo, asked: 0, counts: bare(), broken: null };
      projects.set(repo, project);
      project.asked += 1;
      project.counts[outcome] = (project.counts[outcome] ?? 0) + 1;
      // The latest line that tells whether the threat model was reached; any other refusal is about one finding.
      if (ANSWERS.includes(outcome)) project.broken = null;
      else if (outcome === 'threat model not found') project.broken = 'found no threat model';
      else if (line.reason === 'coverage/draft') project.broken = 'found a threat model it could not read';
      else if (line.reason === 'coverage/entries') project.broken = 'found a threat model or entries file it could not read';
    }
  }
  return { projects: [...projects.values()].sort((a, b) => b.asked - a.asked), since, unread };
}

/** The lines that show the real questions. */
function questionLines({ projects, since, unread }) {
  const out = [projects.length === 0 ? 'No real questions yet.' : `Real questions${since === null ? '' : `, since ${since}`}`];
  for (const { name, asked, counts, broken } of projects) {
    const answered = ANSWERS.some(a => counts[a]) ? ANSWERS : [];
    const rest = ['threat model not found', 'unavailable', 'refused'].filter(o => counts[o]);
    out.push(`  ${name}: ${asked} asked. ${[...answered, ...rest].map(o => `${counts[o] ?? 0} ${o}`).join(', ')}.`);
    if (broken !== null) out.push(`    NOT WORKING: the last question ${broken}.`);
  }
  if (unread > 0) out.push(`  ${unread} log line${unread === 1 ? '' : 's'} could not be read and ${unread === 1 ? 'is' : 'are'} not counted.`);
  return out;
}

/** Asks the test findings through `send`, or none when the model already failed with `word`: the lines, the closing sentence and the result. */
async function testFindings(send, word) {
  const doc = checkEntries({ v: 1, source: 'known-answers', ...draftOf(KNOWN_MODEL) });
  const lines = [];
  let wrong = 0;
  for (const { about, expected, finding } of KNOWN_FINDINGS) {
    try {
      if (word !== null) unavailable(word);
      const { state } = judge(doc, await answersTo(requestsFor(findingText(finding), doc), send));
      if (state !== expected) wrong += 1;
      lines.push(state === expected ? `  right: ${about}. Answer: ${state}.` : `  WRONG: ${about}. Answer: ${state}. Expected: ${expected}.`);
    } catch (e) {
      if (!(e instanceof Unavailable)) throw e;
      lines.push(`  no answer: ${about} (${e.word})`);
      return { lines, closing: `NOT WORKING: the model gave no answer (${e.word}).`, fail: e.word };
    }
  }
  lines.push('  These are three clear cases. The hint can still miss a covered finding, so "no entry found" proves nothing.');
  if (wrong > 0) return { lines, closing: `NOT WORKING: the model got ${wrong} of ${KNOWN_FINDINGS.length} test findings wrong. Don't rely on the hint.`, fail: 'known-answers' };
  return { lines, closing: 'The model answers the test findings correctly.', fail: null };
}

/** `status`: whether the hint works, in plain words. It starts a set-up Clef as `ask` does, writes no log line, and sends nothing to jev. */
async function statusMode(io) {
  const { env, out } = io;
  const choice = readChoice(io.account);
  const dir = logFolder(io);
  const print = (/** @type {string[]} */ lines) => lines.forEach(l => out(l));
  out(`backend: ${choice.model ?? 'clef'}`);
  let send = null;
  let word = null;
  if (choice.model === 'jev') {
    const key = env.TYPESAFE_API_KEY ? 'set' : 'missing';
    const ready = key === 'set' && choice.jevRepos.length > 0 && env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && !env.CLAUDE_CODE_REMOTE;
    print([`ready: ${ready ? 'yes' : 'no'}`, `key: ${key}`, ...(choice.jevRepos.length ? choice.jevRepos.map(r => `repo: ${r}`) : ['repos: none'])]);
  } else {
    try {
      const clef = startClef({ model: choice.model, execPath: io.execPath, env, cwd: io.cwd, spawn: io.spawn });
      send = clefAdapter({ url: clef.url, fetch: io.loopback, timeoutMs: io.timeoutMs });
    } catch (e) {
      if (!(e instanceof Unavailable)) throw e;
      word = e.word;
    }
    out(`ready: ${word === null ? 'yes' : `no (${word})`}`);
  }
  const questions = realQuestions(dir);
  print(['', ...questionLines(questions), '', 'Test findings with known answers']);
  const tested = choice.model === 'jev'
    ? { lines: ['  not checked: status sends nothing off this computer.'], closing: 'The test findings were not asked.', fail: null }
    : await testFindings(send, word);
  const broken = questions.projects.filter(p => p.broken !== null).map(p => p.name);
  const projects = questions.projects.length === 0
    ? 'No project has asked yet.'
    : broken.length === 0
      ? tested.fail === null ? 'No project is marked NOT WORKING.' : ''
      : `${broken.length} project${broken.length === 1 ? ' is' : 's are'} not working: ${broken.join(', ')}.`;
  print([...tested.lines, '', `${tested.closing} ${projects}`.trimEnd(), tested.fail === null ? 'RESULT: pass' : `RESULT: fail ${tested.fail}`]);
  return tested.fail === null ? 0 : 1;
}

/** The account's home folder from the account record, never from HOME or USERPROFILE, which a cloned repo's settings can set. */
function accountHome() {
  try {
    return userInfo().homedir || homedir();
  } catch {
    return homedir();
  }
}
const userNameOf = () => {
  try {
    return userInfo().username;
  } catch {
    return '';
  }
};

/** Runs one mode and returns the exit code. Every input is a parameter, so a test hands in its own. */
export async function main(argv, { env = process.env, cwd = process.cwd(), platform = process.platform, execPath = process.execPath, out = l => process.stdout.write(`${l}\n`), fetch = globalThis.fetch, loopback = loopbackFetch, spawn = spawnSync, account = accountHome(), homeDir = homedir(), userName = userNameOf(), timeoutMs = TIMEOUT_MS } = {}) {
  const io = { env, cwd, platform, execPath, out, fetch, loopback, spawn, account, homeDir, userName, timeoutMs };
  try {
    const args = parseArgs(argv);
    if (args.mode === 'ask') return await askMode(args, io);
    if (args.mode === 'entries') return entriesMode(args, io);
    return await statusMode(io);
  } catch (e) {
    const r = e instanceof Refused ? e : new Refused('coverage/internal', 'the run failed');
    for (const l of refusedLines(r)) out(l);
    out(`RESULT: refused ${r.word}`);
    return 2;
  }
}

/** True when this file is the script node was started with, compared by real path (macOS reaches /var through /private/var). */
const startedAsScript = () => {
  try {
    const self = fileURLToPath(import.meta.url);
    if (!process.argv[1]) return false;
    if (resolve(process.argv[1]) === self) return true;
    // Only a script of this file's name is looked up on disk, so an importer touches no file.
    return basename(process.argv[1]) === basename(self) && realpathSync(process.argv[1]) === realpathSync(self);
  } catch {
    return false;
  }
};
if (startedAsScript()) {
  process.exitCode = await main(process.argv.slice(2));
}
