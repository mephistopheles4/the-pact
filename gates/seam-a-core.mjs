// seam-a-core.mjs (#155): the check itself, for seam A, the static check.
// seam-a.mjs is its command line: it calls check() with its arguments, prints
// the lines and sets the exit code. Importing this file does nothing: no file,
// process, environment or OS user read until check() is called, and check()
// never prints or exits.
//
// Seam A: the pact's own static check, run by the install (gates/install-run.mjs)
// on a staged copy of what it is about to install. One package, yaml, from
// pact/deps (PACT-290), loaded on first use beside this file's pact/deps.
//
//   node seam-a.mjs <stage root> --commands <none | name,name,...> --tools <none | name,...> --compact <on | off> --usage <on | off> --harness <none | id:parts,...>
//
// The stage root holds the files isStaged names (gates/install-core.mjs), as the
// commit has them, and the install's renders under rendered/. Seam A checks install mechanics only (#262, the pact is vetted like a
// skill): it decides what each file is and where it goes, reads each agent's
// frontmatter so the file still parses with a name that matches its stem, runs
// the text scanner on every installed text file, holds
// the settings overlay to its allow-list, and prints the exact copy set as
// INSTALL lines, one per (staged path, destination) pair. A destination is a
// path under the pact's home, .pact/..., or @<harness>/<part> for a file a
// harness reads, which the install maps through that harness's description.
// What a file says, and
// which tools an agent holds, is not its question. The install copies those
// files and nothing else, and refuses unless its own reading of the stage agrees.
//
// --commands names the pact commands the configuration turns on, as the
// renderer's COMMANDS line gives them (#203). It is required, exactly once;
// an unknown name, a repeat, and a name with no file in the stage refuse.
// Only a named command is listed for install.
// --tools does the same for the pact's tools (#280), pact/tools/<name>.mjs,
// each listed for install at .pact/tools/<name>.mjs only when named. It too is
// required exactly once, and the options may come in any order.
// --harness names the harnesses that are in, each id with the parts it takes:
// none, or rules, agents and commands joined by plus signs. Also exactly once.
// With none, nothing is listed for install.
// A harness whose render the install put under rendered/<id>/ takes its parts
// from there alone; any other takes them from pact/. The rendered skills,
// rendered/skills/<command>/, install to .pact/skills/ with their command.
// --compact (#482) and --usage are each on or off, also exactly
// once. A pact hook script is exactly pact/hooks/<name>.mjs for a name on
// PACT_HOOKS, and HOOK_SWITCH names the flags it follows: compact-handoff
// --compact, usage-pause --usage, and run, which starts whichever is on, either. With a flag of its own on it is listed for install at
// .pact/hooks/<name>.mjs and must be in the stage; with it off it is not
// listed.
// A lens reference is exactly pact/references/<topic>.md (PACT-330), listed
// for install at .pact/references/<topic>.md; more than REFERENCES_MAX fail.
// It also holds the settings overlay to gates/settings-allowlist.json, and
// prints its hash as one SETTINGS line, which the install's merge must match.
//
// Exit 0 and a last line "RESULT: pass", or exit 1 and "RESULT: fail". The
// output names files, rules and line numbers. It never echoes a file's
// content: no value, no key, no name. The only text it prints from the stage
// is a file's path, and only once the path is made of safe characters.
//
// The strict JSON reader, the text scanner, the safe-path test, the name
// filter and the report and refusal types live in shared.mjs (#91).
//
// Node 24.15 or later, ESM; packages load through pact/deps-load.mjs.

import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { depsRequire } from '../pact/deps-load.mjs';
import { BUILDER_KIT, PACT_COMMANDS, PACT_MODULES, PACT_TOOLS, SEARCH_FILES, Refused, Report, inKit, safePath, scanText, shown } from './shared.mjs';
import { readStrictJson } from './strict-json.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SETTINGS_ALLOWLIST = join(HERE, 'settings-allowlist.json');
const OVERLAY = 'pact/settings.overlay.json';
// The review procedure file (#261): one file, by exact path, to one fixed live path.
const REVIEW_FILE = 'pact/review.md';
const REVIEW_DEST = '.pact/review.md';
const REVIEW_DIAGRAMS_FILE = 'pact/review-diagrams.md';
const REVIEW_DIAGRAMS_DEST = '.pact/review-diagrams.md';
// The posting procedure (PACT-335): one file, by exact path, beside the review file.
const POSTING_FILE = 'pact/posting.md';
const POSTING_DEST = '.pact/posting.md';
const TREE_CHECK_FILE = 'pact/tree-check.md';
const TREE_CHECK_DEST = '.pact/tree-check.md';
const WORK_RENDER = 'rendered/work.md';
const WORK_DEST = '.pact/work.md';
// Multi-workflow playbooks (PACT-142): pact/workflows/<id>.md installs to .pact/workflows/<id>.md.
const WORKFLOW_DEFAULT_FILE = 'pact/workflows/software-delivery.md';
const WORKFLOW_STEM_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
// Lens references (PACT-330).
const REFERENCES_MAX = 24;
// The pact's hook scripts (#482): exactly pact/hooks/<name>.mjs, installed to .pact/hooks/<name>.mjs only with one of its HOOK_SWITCH flags on.
export const PACT_HOOKS = Object.freeze(['compact-handoff', 'usage-pause', 'run']);
const HOOK_SWITCH = Object.freeze({ 'compact-handoff': ['compact'], 'usage-pause': ['usage'], run: ['compact', 'usage'] });
// The parts a harness may take, and the form of its id.
const HARNESS_PARTS = Object.freeze(['rules', 'agents', 'commands', 'search', 'guard']);
// The shared guard: exactly pact/guard/<name>.mjs, installed to .pact/guard/<name>.mjs only when a harness takes the guard part.
const GUARD_SCRIPTS = Object.freeze(['guard', 'env-glob', 'github-commands', 'claude', 'codex', 'antigravity']);
const HARNESS_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
// Settings that run a command, load code or reach a tool server. Refused by
// name as an object key at any depth of the overlay, whatever the settings
// allow-list says. Hard-coded here so an allow-list edit cannot unban one.
// `hooks` left this list in #482: the overlay carries the pact's own hooks
// block, which the allow-list holds exactly, tokens included. `statusLine`
// stays on it, but passes at the overlay's top level when it is exactly
// PACT_STATUS_LINE: the pact's own snapshot command, its script
// path a token the install fills. Any other value, or one nested deeper,
// refuses.
const BANNED_SETTINGS = Object.freeze([
  'mcpServers',
  'statusLine',
  'fileSuggestion',
  'apiKeyHelper',
  'awsAuthRefresh',
  'awsCredentialExport',
  'otelHeadersHelper',
  'enabledPlugins',
  'extraKnownMarketplaces',
  'enableAllProjectMcpServers',
  'enabledMcpjsonServers',
]);
const BANNED_SETTINGS_SET = new Set(BANNED_SETTINGS);
const PACT_STATUS_LINE = Object.freeze({ type: 'command', command: 'node __PACT_USAGE_SCRIPT__ snapshot claude' });
// The only permission mode the overlay may set, whatever the allow-list says.
const SETTINGS_MODE = 'auto';
// The two overlay keys whose children are key paths of their own.
const SETTINGS_CONTAINERS = new Set(['env', 'permissions']);
// Permission lists are sets of rules: each entry must be allowed, none twice.
const SETTINGS_SETS = new Set(['permissions.allow', 'permissions.deny', 'permissions.ask']);
// Paths the overlay must set. A set must hold every allowed entry. Since
// #265 the overlay sets no ask rules: the allow-list holds no ask list, so an
// overlay that sets one fails as unlisted.
const SETTINGS_REQUIRED = Object.freeze(['permissions.defaultMode']);
const TOP_KEY_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;
const META_KEY_RE = /^[a-z][a-z0-9-]*$/;
const SETTINGS_KEY_RE = /^[A-Za-z0-9_]+$/;
const SETTINGS_PATH_RE = /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)?$/;
// A flow-list item YAML reads as plain text: a letter first, then no flow
// punctuation, quote or comment sign.
const TOOL_ITEM_RE = /^[A-Za-z][^,[\]{}#'"&!|>%@`]*$/;
// An agent's name: letters and digits in hyphen-joined runs, as the files use.
// The pact's npm packages (PACT-290): pact/deps/ holds exactly these files; npm's node_modules beside them is never walked.
const DEPS_INSTALLED = ['package.json', 'package-lock.json'];
const DEPS_KEPT = ['audit-ignore.json'];
const DEPS_TREE = 'pact/deps/node_modules';
const AGENT_NAME_RE = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
const NAME_MAX = 64;

// ---------------------------------------------------------------- values

// A plain value YAML reads as null, a boolean, a number or a date (grimoire's
// rule, which refuses the whole class rather than guess a loader's reading).
// The yaml package reads it under YAML 1.2's core schema and 1.1's, as given and
// lower-cased with its underscores dropped (so Off, _1 and 0o7_7 count, as
// loaders differ on case and underscores). Two cases no yaml schema types also
// count: y and n, which some 1.1 loaders read as booleans, and a date followed
// by more text, which some read as a time.
const YAML_DATE_RE = /^[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:$|[Tt \u{9}])/u;
const YAML_SCHEMAS = ['core', 'yaml-1.1'];
const PLAIN_BAD_START = '{}[]&*!|>%@`#,\'"';

// PACT-290, PACT-297: the yaml package, through the pact's one loader beside pact/deps.
const yaml = () => depsRequire('yaml');

/** True when a YAML loader may read `v` as anything but text. */
export function yamlReadsAsNonText(/** @type {string} */ v) {
  if (v === 'y' || v === 'n' || v === 'Y' || v === 'N' || YAML_DATE_RE.test(v)) return true;
  // A missing package throws here, before the try, so it is never read as a refused value.
  const lib = yaml();
  // As the hand-written rules did: a word in any case, and a number with its
  // sign kept and its underscores dropped, in any case (1_000, 0X1F, .NaN).
  const sign = v[0] === '-' || v[0] === '+' ? v[0] : '';
  const lower = v.toLowerCase();
  const bare = sign + lower.slice(sign.length).replaceAll('_', '');
  return reads(lib, v, SCALAR) || reads(lib, lower, SCALAR) || (/^[0-9.]/.test(bare.slice(sign.length)) && reads(lib, bare, ['number']));
}

const SCALAR = ['object', 'boolean', 'number'];

/**
 * True when the yaml package reads `form`, as the value of a key on its own line, as one of
 * `kinds` or a date under either schema. Null counts under the core schema only: the 1.1
 * schema's float rule reads `.` and `e3` as null, which no loader the harness uses does.
 * A value that isn't one scalar there is left to seam A's line rules.
 */
function reads(/** @type {any} */ lib, /** @type {string} */ form, /** @type {string[]} */ kinds) {
  return YAML_SCHEMAS.some(schema => {
    let got;
    try {
      got = lib.parse(`k: ${form}`, { schema, strict: true, prettyErrors: false });
    } catch {
      return false;
    }
    if (got === null || typeof got !== 'object' || Object.keys(got).length !== 1 || !('k' in got)) return false;
    const k = got.k;
    if (k instanceof Date) return true;
    if (k === null) return schema === 'core' && kinds.includes('object') && form.trim() !== '';
    // The 1.1 float rule also takes `e3` and `.`, as NaN; a written .nan is one, and so is an
    // empty base number such as `0x_`, which the 1.1 int rule takes.
    if (typeof k === 'number' && Number.isNaN(k) && !/nan|^[-+]?0[xbo]/i.test(form)) return false;
    return typeof k !== 'object' && kinds.includes(typeof k);
  });
}

function parseQuoted(raw) {
  const q = raw[0];
  let out = '';
  let i = 1;
  for (;;) {
    if (i >= raw.length) throw new Refused('value', 'a quoted value that does not close on its line');
    const ch = raw[i];
    if (q === '"' && ch === '\\') {
      const next = raw[i + 1];
      if (next !== '"' && next !== '\\') throw new Refused('value', 'a backslash escape other than \\" or \\\\');
      out += next;
      i += 2;
    } else if (q === "'" && ch === "'" && raw[i + 1] === "'") {
      out += "'";
      i += 2;
    } else if (ch === q) {
      i += 1;
      break;
    } else {
      out += ch;
      i += 1;
    }
  }
  if (i !== raw.length) throw new Refused('value', 'text after a closing quote');
  return out;
}

function parsePlain(v) {
  if (v === '') throw new Refused('value', 'an empty value');
  if (v !== v.trimEnd()) throw new Refused('value', 'trailing spaces after a value');
  if (PLAIN_BAD_START.includes(v[0])) throw new Refused('value', 'a value starting with a flow, anchor, alias, tag, block or quote character');
  if (v === '-' || v === '?' || v === ':' || v.startsWith('- ') || v.startsWith('? ') || v.startsWith(': ')) {
    throw new Refused('value', 'a value that starts a list item or a complex key');
  }
  if (v.includes(': ') || v.endsWith(':')) throw new Refused('value', 'a colon followed by a space inside an unquoted value');
  if (v.includes(' #') || v.includes('\t#')) throw new Refused('value', 'a trailing comment after a value');
  if (v === '=' || v === '<<') throw new Refused('value', 'an unquoted = or <<');
  if (yamlReadsAsNonText(v)) throw new Refused('value', 'an unquoted value YAML reads as null, a boolean, a number or a date');
  return v;
}

/**
 * `[A, B]`: the tool names, in order. Which tools an agent holds, and how the
 * list is written (`A, B` or `[A, B]`, as Claude Code takes either), is not
 * the gate's question (#262): only that the line reads as plain text.
 */
function parseFlow(raw) {
  if (!raw.endsWith(']')) throw new Refused('value', 'a flow list that does not close on its line');
  const inner = raw.slice(1, -1);
  if (inner.trim() === '') return [];
  return inner.split(',').map(part => {
    const item = part.trim();
    if (!TOOL_ITEM_RE.test(item) || yamlReadsAsNonText(item)) {
      throw new Refused('value', 'a flow list item that is not a plain tool name');
    }
    return item;
  });
}

/** One value after "key: ". Returns { kind: 'text' | 'flow' | 'true', value?, items? }. */
function parseValue(raw, key) {
  if (raw.startsWith(' ')) throw new Refused('value', 'more than one space after the colon');
  if (raw[0] === '"' || raw[0] === "'") {
    return { kind: 'text', value: parseQuoted(raw) };
  }
  if (raw[0] === '[') {
    if (key !== 'tools') throw new Refused('value', 'a flow list for a key that takes text');
    return { kind: 'flow', items: parseFlow(raw) };
  }
  return { kind: 'text', value: parsePlain(raw) };
}

// ---------------------------------------------------------------- the strict reader

/**
 * Read an agent file's frontmatter with a strict subset reader. Records every
 * failure in `report` and returns { top, metadata } or null. `top` maps key ->
 * { line, kind, value?, items? }. A file must mean the same thing to this
 * reader and to Claude Code, so anything outside the subset fails.
 */
function readAgent(buf, file, report) {
  const text = scanText(buf, file, report);
  if (text === null) return null;
  return readFrontmatter(text, file, report);
}

// The one bare boolean an agent file may hold: `inheritMcp: false` in a rendered
// agent, which takes an Antigravity agent's call_mcp_tool away (PACT-348).
// Antigravity reads it as the boolean; a quoted "false" was never probed. Any
// harness folder, not only antigravity's: a harness the owner describes in the
// antigravity-md format renders under its own id, and the line only takes away.
const RENDERED_AGENT_RE = /^rendered\/[^/]+\/agents\/[^/]+\.md$/;
// The one nested block an agent file may hold, in a rendered agent alone: the
// pact's search server (PACT-368), started by a Node with one argument, its
// installed path, both as JSON strings, which YAML reads the same. Any other
// server, key, order or argument fails as an indented line does.
const SEARCH_BLOCK = Object.freeze([
  /^ {2}- name: pact-search$/,
  /^ {4}command: "(?:[^"]*(?:\/|\\\\))?node(?:\.exe)?"$/i,
  /^ {4}args: \["(?:[a-z]:)?\/(?:[^"\\]*\/)?\.pact\/tools\/search-mcp\.mjs"\]$/i,
]);

/** The frontmatter of scanned `text`, as readAgent reads it. */
function readFrontmatter(text, file, report) {
  const lines = text.split('\n');

  if (lines[0] !== '---') {
    report.fail('frontmatter', file, 1, 'the first line must be ---');
    return null;
  }
  const close = lines.indexOf('---', 1);
  if (close < 0) {
    report.fail('frontmatter', file, null, 'no closing --- line');
    return null;
  }

  const top = new Map();
  const metadata = new Map();
  let inMetadata = false;
  let ok = true;
  const bad = (rule, ln, reason) => {
    ok = false;
    report.fail(rule, file, ln, reason);
  };

  for (let i = 1; i < close; i += 1) {
    const line = lines[i];
    const ln = i + 1;
    if (line.trim() === '') {
      bad('blank', ln, 'a blank line in the frontmatter');
      continue;
    }
    if (line.includes('---')) {
      bad('delimiter', ln, 'three dashes inside a frontmatter line');
      continue;
    }
    if (line[0] === ' ' || line[0] === '\t') {
      const child = inMetadata && line.startsWith('  ') && line[2] !== ' ' && line[2] !== '\t';
      if (!child) {
        bad('indented', ln, 'an indented line (a continuation, a nested map or a list)');
        continue;
      }
      const body = line.slice(2);
      if (body.includes('\t')) {
        // A tab can start a comment YAML drops and this reader would keep.
        bad('value', ln, 'a tab in a metadata line');
        continue;
      }
      if (body[0] === '#') {
        bad('comment', ln, 'a comment');
        continue;
      }
      if (body === '-' || body.startsWith('- ')) {
        bad('block-list', ln, 'a list item');
        continue;
      }
      const colon = body.indexOf(':');
      const key = colon > 0 ? body.slice(0, colon) : '';
      if (!META_KEY_RE.test(key) || body[colon + 1] !== ' ') {
        bad('syntax', ln, 'a metadata line that is not "key: value"');
        continue;
      }
      if (metadata.has(key)) {
        bad('duplicate-key', ln, 'a metadata key seen twice');
        continue;
      }
      try {
        const v = parseValue(body.slice(colon + 2), null);
        metadata.set(key, { line: ln, ...v });
      } catch (e) {
        if (!(e instanceof Refused)) throw e;
        bad(e.rule, ln, e.reason);
      }
      continue;
    }
    inMetadata = false;
    if (line[0] === '#') {
      bad('comment', ln, 'a comment');
      continue;
    }
    if (line === '-' || line.startsWith('- ')) {
      bad('block-list', ln, 'a list item');
      continue;
    }
    const colon = line.indexOf(':');
    const key = colon > 0 ? line.slice(0, colon) : '';
    if (!TOP_KEY_RE.test(key)) {
      bad('syntax', ln, 'a line that is not "key: value"');
      continue;
    }
    if (top.has(key)) {
      bad('duplicate-key', ln, 'a key seen twice');
      continue;
    }
    const rest = line.slice(colon + 1);
    if (rest === '') {
      if (key === 'mcpServers' && RENDERED_AGENT_RE.test(file) && i + SEARCH_BLOCK.length < close && SEARCH_BLOCK.every((re, n) => re.test(lines[i + 1 + n]))) {
        top.set(key, { line: ln, kind: 'search' });
        i += SEARCH_BLOCK.length;
        continue;
      }
      if (key === 'metadata') {
        top.set(key, { line: ln, kind: 'map' });
        inMetadata = true;
      } else {
        top.set(key, { line: ln, kind: 'none' });
        bad('block-list', ln, 'a key with no value on its line (a block list or a nested map)');
      }
      continue;
    }
    if (rest.includes('\t')) {
      top.set(key, { line: ln, kind: 'none' });
      bad('value', ln, 'a tab in a value');
      continue;
    }
    if (rest[0] !== ' ') {
      bad('syntax', ln, 'a key not followed by ": "');
      continue;
    }
    if (key === 'inheritMcp' && rest === ' false' && RENDERED_AGENT_RE.test(file)) {
      top.set(key, { line: ln, kind: 'false' });
      continue;
    }
    try {
      top.set(key, { line: ln, ...parseValue(rest.slice(1), key) });
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      top.set(key, { line: ln, kind: 'none' });
      bad(e.rule, ln, e.reason);
    }
  }
  return ok ? { top, metadata } : { top, metadata, partial: true };
}

// ---------------------------------------------------------------- the gate's own files

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

// ---------------------------------------------------------------- settings

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isStringSet(v) {
  return Array.isArray(v) && v.every(x => typeof x === 'string') && new Set(v).size === v.length;
}

/** Equal as JSON: lists in order, objects by their own keys. */
function sameJson(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  }
  if (isObject(a) || isObject(b)) {
    if (!isObject(a) || !isObject(b)) return false;
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every(k => Object.hasOwn(b, k) && sameJson(a[k], b[k]));
  }
  return a === b;
}

/** The settings allow-list, as a Map from key path to its one allowed value. */
function loadSettingsAllowlist(report) {
  const fail = reason => {
    report.fail('settings-allowlist', null, null, reason);
    return null;
  };
  let doc;
  try {
    doc = readStrictJson(readFileSync(SETTINGS_ALLOWLIST));
  } catch (e) {
    return fail(e instanceof Refused ? `the settings allow-list: ${e.reason}` : 'the settings allow-list is missing');
  }
  if (!isObject(doc)) return fail('the settings allow-list must be an object of key path to value');
  const map = new Map();
  for (const path of Object.keys(doc)) {
    const segs = path.split('.');
    const valid =
      SETTINGS_PATH_RE.test(path) &&
      SETTINGS_CONTAINERS.has(segs[0]) === (segs.length === 2) &&
      !segs.some(s => BANNED_SETTINGS_SET.has(s)) &&
      (!SETTINGS_SETS.has(path) || isStringSet(doc[path]));
    if (!valid) return fail('a settings allow-list entry is not an allowed key path with its value');
    map.set(path, doc[path]);
  }
  return map;
}

/** Call `visit` with every object key at any depth. */
function eachKey(v, visit) {
  if (Array.isArray(v)) for (const x of v) eachKey(x, visit);
  else if (isObject(v)) {
    for (const k of Object.keys(v)) {
      visit(k);
      eachKey(v[k], visit);
    }
  }
}

/**
 * Hold the settings overlay to the allow-list: exact key paths, exact values,
 * banned names and the permission mode hard-coded. Returns the overlay's
 * sha256 when it passes, else null. Prints no key or value from the overlay;
 * a banned name it prints is this file's own constant.
 */
function checkSettings(root, present, allow, report) {
  if (!present) {
    report.fail('settings-read', OVERLAY, null, 'the settings overlay is missing');
    return null;
  }
  const buf = readFileSync(join(root, ...OVERLAY.split('/')));
  let doc;
  try {
    doc = readStrictJson(buf);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    report.fail(`settings-${e.rule}`, OVERLAY, null, e.reason);
    return null;
  }
  if (!isObject(doc)) {
    report.fail('settings-read', OVERLAY, null, 'the root is not an object');
    return null;
  }
  let ok = true;
  const fail = (rule, reason) => {
    ok = false;
    report.fail(rule, OVERLAY, null, reason);
  };

  const banned = new Set();
  // The pact's own status line, exactly, at the top level: checked here, then out of the key walk below.
  const ownStatusLine = Object.hasOwn(doc, 'statusLine') && sameJson(doc.statusLine, PACT_STATUS_LINE);
  const walked = { ...doc };
  if (ownStatusLine) delete walked.statusLine;
  eachKey(walked, k => BANNED_SETTINGS_SET.has(k) && banned.add(k));
  for (const k of BANNED_SETTINGS) if (banned.has(k)) fail('settings-banned', `a command-running setting (${k})`);

  const perms = doc.permissions;
  if (isObject(perms) && Object.hasOwn(perms, 'defaultMode') && perms.defaultMode !== SETTINGS_MODE) {
    fail('settings-mode', 'permissions.defaultMode may only be auto');
  }

  // Default-deny: every key path, top level and inside env and permissions.
  const leaves = new Map();
  const leaf = (path, key, v) => {
    if (BANNED_SETTINGS_SET.has(key)) return;
    if (!SETTINGS_KEY_RE.test(key)) fail('settings-key', "a key with characters outside letters, digits and '_'");
    else leaves.set(path, v);
  };
  for (const top of Object.keys(doc)) {
    if (!SETTINGS_CONTAINERS.has(top)) {
      leaf(top, top, doc[top]);
      continue;
    }
    if (!isObject(doc[top])) {
      fail('settings-value', 'env and permissions must be objects');
      continue;
    }
    for (const k of Object.keys(doc[top])) leaf(`${top}.${k}`, k, doc[top][k]);
  }
  if (!allow) return null;
  for (const [path, v] of leaves) {
    if (!allow.has(path)) {
      fail('settings-unlisted', 'a key path outside the settings allow-list');
      continue;
    }
    if (path === 'permissions.defaultMode') continue;
    const want = allow.get(path);
    if (SETTINGS_SETS.has(path)) {
      if (!isStringSet(v) || !v.every(x => want.includes(x))) fail('settings-value', 'a rule list outside the settings allow-list');
    } else if (!sameJson(v, want)) fail('settings-value', 'a value outside the settings allow-list');
  }
  for (const path of SETTINGS_REQUIRED) {
    const v = leaves.get(path);
    const whole = SETTINGS_SETS.has(path) ? Array.isArray(v) && allow.has(path) && allow.get(path).every(x => v.includes(x)) : v !== undefined;
    if (!whole) fail('settings-required', `the overlay must set ${path}, in full`);
  }
  if (!ok) return null;
  report.pass('settings', OVERLAY);
  return sha256(buf);
}

// ---------------------------------------------------------------- the stage

/** Every entry under root/<top>, as '/'-joined paths. Links and other non-files fail. */
function walk(root, top, report) {
  const abs = join(root, ...top.split('/'));
  let st;
  try {
    st = lstatSync(abs);
  } catch {
    return [];
  }
  // npm's own tree, which the install checks by its lockfile and tree hash, never file by file.
  if (top === DEPS_TREE) return [];
  if (st.isSymbolicLink()) return (report.fail('path', top, null, 'a link in the stage'), []);
  if (st.isFile()) return [top];
  if (!st.isDirectory()) return (report.fail('path', top, null, 'not a regular file'), []);
  /** @type {{ rel: string, why: string | null }[]} */
  const seen = [];
  const relOf = (/** @type {string} */ p) => `${top}/${relative(abs, p).split(sep).join('/')}`;
  // fdir walks; its listings go through `listed`, which sees each entry's type, so a link or a
  // non-file is never entered and fails below.
  const listed = (/** @type {string} */ dir, /** @type {{ withFileTypes: true }} */ opts) => {
    const list = readdirSync(dir, opts);
    for (const e of list) {
      const rel = relOf(join(dir, e.name));
      // npm's tree is skipped whatever it is, before its type is looked at, as it always was.
      if (rel === DEPS_TREE) continue;
      if (e.isSymbolicLink()) seen.push({ rel, why: 'a link in the stage' });
      else if (e.isFile()) seen.push({ rel, why: null });
      else if (!e.isDirectory()) seen.push({ rel, why: 'not a regular file' });
    }
    return list;
  };
  const { fdir } = depsRequire('fdir');
  new fdir({ fs: { ...nodeFs, readdirSync: listed } }).withErrors().exclude((_, dir) => relOf(dir) === DEPS_TREE).crawl(abs).sync();
  // Depth first with each folder's names sorted, the order the files and failures have always come in.
  const byPart = (/** @type {{ rel: string }} */ a, /** @type {{ rel: string }} */ b) => {
    const x = a.rel.split('/');
    const y = b.rel.split('/');
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return x.length - y.length;
  };
  const files = [];
  for (const { rel, why } of seen.sort(byPart)) {
    if (why) report.fail('path', rel, null, why);
    else files.push(rel);
  }
  return files;
}

/**
 * One staged file: where it comes from (`file`) and where it installs (`dest`),
 * with what classify() and the agent check learn of it.
 * @typedef {{ file: string, dest: string, part?: string, stem?: string, harness?: string, review?: boolean, workflow?: string, reference?: boolean, name?: string }} StagedFile
 */

/**
 * What each staged file is. Returns { agents, installs } where each agent is
 * { file, stem, dest } and each install is { file, dest }. Matching
 * is exact and case-sensitive.
 */
function classify(root, report) {
  /** @type {StagedFile[]} */
  const agents = [];
  const commands = [];
  const tools = [];
  const modules = [];
  const hooks = [];
  const guards = [];
  /** @type {StagedFile[]} */
  const installs = [];
  const kit = [];
  const skills = [];
  const rendered = new Set();
  let overlay = false;
  for (const rel of walk(root, 'rendered', report)) {
    if (!safePath(rel)) {
      report.fail('path', rel, null, "a path with characters outside letters, digits, '.', '_' and '-'");
      continue;
    }
    const skill = /^rendered\/skills\/pact-([^/]+)\/(SKILL\.md|agents\/openai\.yaml)$/.exec(rel);
    const own = /^rendered\/([^/]+)\/(?:(rules)\.md|(agents)\/(([^/]+)\.(?:md|toml))|(commands)\/pact\/([^/]+)\.md)$/.exec(rel);
    if (rel === WORK_RENDER) installs.push({ file: rel, dest: WORK_DEST });
    else if (skill && PACT_COMMANDS.some(c => c === skill[1])) skills.push({ file: rel, stem: skill[1], dest: `.pact/skills/pact-${skill[1]}/${skill[2]}` });
    else if (own && own[1] !== 'skills' && HARNESS_ID_RE.test(own[1])) {
      const [, harness, rules, agentsPart, agentFile, agentStem, commandsPart, command] = own;
      rendered.add(harness);
      if (rules) installs.push({ file: rel, harness, part: 'rules', dest: 'rules' });
      else if (agentsPart) {
        const a = { file: rel, harness, stem: agentStem, part: 'agents', dest: `agents/${agentFile}` };
        if (agentFile.endsWith('.md')) agents.push(a);
        installs.push(a);
      } else if (commandsPart && PACT_COMMANDS.some(c => c === command)) commands.push({ file: rel, harness, stem: command, part: 'commands', dest: `commands/pact/${command}.md` });
      else report.fail('command-file-name', rel, null, 'a rendered command that is not a pact command; the gate lists them');
    } else report.fail('unclassified', rel, null, 'a rendered file of no known kind');
  }
  const files = walk(root, 'pact', report);
  // The builder kit (#203 S6): builder/ whole, and the kit's files elsewhere, each installed under .pact/builder/ with /scriptorium.
  for (const rel of [...walk(root, 'builder', report), ...BUILDER_KIT.filter(rel => !/^(builder|pact)\//.test(rel)).flatMap(rel => walk(root, rel, report))]) {
    if (!safePath(rel)) report.fail('path', rel, null, "a path with characters outside letters, digits, '.', '_' and '-'");
    else if (!inKit(rel)) report.fail('unclassified', rel, null, 'a builder file the builder kit does not list');
    else kit.push({ file: rel, dest: `.pact/builder/${rel}` });
  }
  for (const rel of files) {
    if (!safePath(rel)) {
      report.fail('path', rel, null, "a path with characters outside letters, digits, '.', '_' and '-'");
      continue;
    }
    const seg = rel.split('/');
    if (inKit(rel)) kit.push({ file: rel, dest: `.pact/builder/${rel}` });
    if (rel === 'pact/rules.md') {
      installs.push({ file: rel, part: 'rules', dest: 'rules' });
    } else if (rel === 'pact/rules.source.md') {
      // The unrendered rules, copied by the install for the builder kit only.
    } else if (rel === REVIEW_FILE) {
      installs.push({ file: rel, dest: REVIEW_DEST, review: true });
    } else if (rel === REVIEW_DIAGRAMS_FILE) {
      installs.push({ file: rel, dest: REVIEW_DIAGRAMS_DEST });
    } else if (rel === POSTING_FILE) {
      installs.push({ file: rel, dest: POSTING_DEST });
    } else if (rel === TREE_CHECK_FILE) {
      installs.push({ file: rel, dest: TREE_CHECK_DEST });
    } else if (rel === 'pact/deps-load.mjs') {
      // The one loader for the pact's npm packages (PACT-297): beside .pact/deps/, always installed with them.
      installs.push({ file: rel, dest: '.pact/deps-load.mjs' });
    } else if (rel === OVERLAY) {
      overlay = true;
    } else if (seg.length === 3 && seg[1] === 'agents' && seg[2].endsWith('.md')) {
      const a = { file: rel, stem: seg[2].slice(0, -3), part: 'agents', dest: `agents/${seg[2]}` };
      agents.push(a);
      installs.push(a);
    } else if (seg[1] === 'commands') {
      // A pact command (#203): exactly pact/commands/<name>.md, the name on PACT_COMMANDS.
      const stem = seg.length === 3 && seg[2].endsWith('.md') ? seg[2].slice(0, -3) : null;
      if (seg.length !== 3) report.fail('command-path', rel, null, 'a subfolder in pact/commands; a command is pact/commands/<name>.md');
      else if (!PACT_COMMANDS.some(c => c === stem)) report.fail('command-file-name', rel, null, 'a file in pact/commands that is not a pact command; the gate lists them');
      else commands.push({ file: rel, stem, part: 'commands', dest: `commands/pact/${seg[2]}` });
    } else if (seg[1] === 'workflows') {
      // A workflow playbook (PACT-142): exactly pact/workflows/<id>.md, id lowercase/digits/hyphens and non-reserved.
      const stem = seg.length === 3 && seg[2].endsWith('.md') ? seg[2].slice(0, -3) : null;
      if (seg.length !== 3) report.fail('workflow-path', rel, null, 'a subfolder in pact/workflows; a playbook is pact/workflows/<id>.md');
      else if (stem === null || !WORKFLOW_STEM_RE.test(stem) || WINDOWS_RESERVED_RE.test(stem)) report.fail('workflow-file-name', rel, null, 'a playbook filename outside lowercase letters, digits and hyphens, 1-64 long, or a reserved Windows device name');
      else installs.push({ file: rel, stem, dest: `.pact/workflows/${seg[2]}`, workflow: stem });
    } else if (seg[1] === 'references') {
      const stem = seg.length === 3 && seg[2].endsWith('.md') ? seg[2].slice(0, -3) : null;
      if (seg.length !== 3) report.fail('reference-path', rel, null, 'a subfolder in pact/references; a reference is pact/references/<topic>.md');
      else if (stem === null || !WORKFLOW_STEM_RE.test(stem) || WINDOWS_RESERVED_RE.test(stem)) report.fail('reference-file-name', rel, null, 'a reference filename outside lowercase letters, digits and hyphens, 1-64 long, or a reserved Windows device name');
      else if (installs.filter(i => i.reference).length >= REFERENCES_MAX) report.fail('reference-count', rel, null, `more than ${REFERENCES_MAX} files in pact/references`);
      else installs.push({ file: rel, dest: `.pact/references/${seg[2]}`, reference: true });
    } else if (seg[1] === 'tools') {
      // A pact tool (#280): exactly pact/tools/<name>.mjs, the name on PACT_TOOLS.
      const stem = seg.length === 3 && seg[2].endsWith('.mjs') ? seg[2].slice(0, -4) : null;
      if (seg.length !== 3) report.fail('tool-path', rel, null, 'a subfolder in pact/tools; a tool is pact/tools/<name>.mjs');
      // A module a tool imports: recorded apart from the tools, never a --tools name.
      else if (Object.hasOwn(PACT_MODULES, stem) || SEARCH_FILES.includes(stem)) modules.push({ file: rel, stem, dest: `.pact/tools/${seg[2]}` });
      else if (!PACT_TOOLS.some(c => c === stem)) report.fail('tool-file-name', rel, null, 'a file in pact/tools that is not a pact tool or module; the gate lists them');
      else tools.push({ file: rel, stem, dest: `.pact/tools/${seg[2]}` });
    } else if (seg[1] === 'hooks') {
      // A pact hook (#482): exactly pact/hooks/<name>.mjs, the name on PACT_HOOKS.
      const stem = seg.length === 3 && seg[2].endsWith('.mjs') ? seg[2].slice(0, -4) : null;
      if (seg.length !== 3) report.fail('hook-path', rel, null, 'a subfolder in pact/hooks; a hook is pact/hooks/<name>.mjs');
      else if (!PACT_HOOKS.some(c => c === stem)) report.fail('hook-file-name', rel, null, 'a file in pact/hooks that is not a pact hook; the gate lists them');
      else hooks.push({ file: rel, stem, dest: `.pact/hooks/${seg[2]}` });
    } else if (seg[1] === 'guard') {
      // The shared guard: exactly pact/guard/<name>.mjs, the name on GUARD_SCRIPTS. rules.json is the install's own, never in a commit.
      const stem = seg.length === 3 && seg[2].endsWith('.mjs') ? seg[2].slice(0, -4) : null;
      if (seg.length !== 3) report.fail('guard-path', rel, null, 'a subfolder in pact/guard; a guard file is pact/guard/<name>.mjs');
      else if (!GUARD_SCRIPTS.some(c => c === stem)) report.fail('guard-file-name', rel, null, 'a file in pact/guard that is not part of the guard; the gate lists them');
      else guards.push({ file: rel, stem, dest: `.pact/guard/${seg[2]}` });
    } else if (seg[1] === 'deps') {
      // The pact's npm packages (PACT-290): the manifest and lockfile install to .pact/deps/; the audit gate's exceptions stay in the repo.
      if (seg.length === 3 && DEPS_INSTALLED.includes(seg[2])) installs.push({ file: rel, dest: `.pact/deps/${seg[2]}` });
      else if (seg.length !== 3 || !DEPS_KEPT.includes(seg[2])) report.fail('deps-file', rel, null, 'a file in pact/deps other than package.json, package-lock.json and audit-ignore.json');
    } else report.fail('unclassified', rel, null, 'a payload file of no known kind');
  }
  if (!installs.some(i => i.review)) report.fail('review-file', REVIEW_FILE, null, 'the review procedure file is missing');
  if (!installs.some(i => i.workflow === 'software-delivery')) report.fail('workflow-file', WORKFLOW_DEFAULT_FILE, null, 'the default playbook file is missing');
  return { agents, commands, tools, modules, hooks, guards, installs, kit, skills, rendered, overlay };
}

// ---------------------------------------------------------------- the rules

function checkAgent(a, parsed, report) {
  const { top } = parsed;
  const name = top.get('name');
  if (!name) report.fail('name', a.file, null, 'no name');
  else if (name.kind === 'text') {
    if (name.value.length > NAME_MAX || !AGENT_NAME_RE.test(name.value)) report.fail('name', a.file, name.line, 'a name outside letters, digits and single hyphens, 1-64 long');
    if (name.value !== a.stem) report.fail('name-stem', a.file, name.line, 'the name differs from the file stem');
    a.name = name.value;
  }
  const desc = top.get('description');
  if (!desc) report.fail('description', a.file, null, 'no description');
  else if (desc.kind === 'text' && desc.value.trim() === '') report.fail('description', a.file, desc.line, 'an empty description');
}

/** Each install's destinations: a harness's part once per harness that takes it, from its own render when it has one; the rest once; nothing with no harness in. */
function expand(installs, harnesses, rendered) {
  if (!harnesses.length) return [];
  const takes = (i, h) => h.parts.includes(i.part) && (i.harness === undefined ? !rendered.has(h.id) : i.harness === h.id);
  return installs.flatMap(i => (i.part ? harnesses.filter(h => takes(i, h)).map(h => ({ file: i.file, dest: `@${h.id}/${i.dest}` })) : [i]));
}

function run(root, listed, listedTools, switches, harnesses, report) {
  // @@TEST-CRASH-HOOK@@
  const settingsAllow = loadSettingsAllowlist(report);
  const { agents, commands, tools, modules, hooks, guards, installs, kit, skills, rendered, overlay } = classify(root, report);
  let settingsHash = checkSettings(root, overlay, settingsAllow, report);

  for (const a of agents) {
    const parsed = readAgent(readFileSync(join(root, ...a.file.split('/'))), a.file, report);
    if (parsed) checkAgent(a, parsed, report);
  }

  // Only those --commands names are installed, and the builder kit with /scriptorium.
  for (const c of commands) if (listed.includes(c.stem)) installs.push(c);
  if (listed.includes('scriptorium')) installs.push(...kit);
  for (const c of skills) if (listed.includes(c.stem)) installs.push(c);
  // Only those --tools names are installed (#280); a tool is off by default.
  for (const c of tools) if (listedTools.includes(c.stem)) installs.push(c);
  // A module installs whenever a tool that imports it does; the search server's files, whenever a harness takes it.
  const searching = harnesses.some(h => h.parts.includes('search'));
  for (const m of modules) if ((searching && SEARCH_FILES.includes(m.stem)) || PACT_MODULES[m.stem]?.some(t => listedTools.includes(t))) installs.push(m);
  if (searching) for (const name of SEARCH_FILES) if (!modules.some(m => m.stem === name)) report.fail('search-not-in-pact', null, null, `--harness takes the search server, but the stage holds no pact/tools/${name}.mjs: it is not in this pact`);
  // Each hook script installs only with a flag of its own on (#482).
  for (const name of PACT_HOOKS) {
    const flag = HOOK_SWITCH[name].find(f => switches[f]);
    if (flag === undefined) continue;
    const h = hooks.find(x => x.stem === name);
    if (h) installs.push(h);
    else report.fail('hooks-not-in-pact', null, null, `--${flag} on, but the stage holds no pact/hooks/${name}.mjs: it is not in this pact`);
  }
  // The guard installs only when a harness takes it, and then whole.
  if (harnesses.some(h => h.parts.includes('guard'))) {
    for (const name of GUARD_SCRIPTS) if (!guards.some(g => g.stem === name)) report.fail('guard-not-in-pact', null, null, `--harness takes the guard, but the stage holds no pact/guard/${name}.mjs: it is not in this pact`);
    installs.push(...guards);
  }
  // Every other installed text file passes the text scanner: valid UTF-8, no
  // hidden or control characters, so what a reader sees is what the model reads.
  for (const file of new Set([...installs, ...commands, ...tools, ...modules, ...hooks, ...guards, ...kit, ...skills].map(i => i.file))) if (!agents.some(a => a.file === file)) scanText(readFileSync(join(root, ...file.split('/'))), file, report);
  for (const name of listed) {
    if (!commands.some(c => c.stem === name)) report.fail('commands-not-in-pact', null, null, `--commands names ${name}, but the stage holds no pact/commands/${name}.md: it is not in this pact`);
  }
  for (const name of listedTools) {
    if (!tools.some(c => c.stem === name)) report.fail('tools-not-in-pact', null, null, `--tools names ${name}, but the stage holds no pact/tools/${name}.mjs: it is not in this pact`);
  }

  const names = new Map();
  // A rendered agent repeats its source's name by design; only the sources share one name space.
  for (const a of agents) {
    if (a.name === undefined || a.harness !== undefined) continue;
    const k = a.name.toLowerCase();
    if (names.has(k)) report.fail('name-duplicate', a.file, null, `shares its name with ${shown(names.get(k))}`);
    else names.set(k, a.file);
  }
  const dests = new Map();
  for (const i of installs) {
    const k = `${i.harness ?? ''} ${i.dest}`.toLowerCase();
    if (dests.has(k)) report.fail('destination-duplicate', i.file, null, `installs to the same live path as ${shown(dests.get(k))}`);
    else dests.set(k, i.file);
  }

  for (const a of agents) if (!report.failedFiles.has(a.file)) report.pass('agent', a.file);

  // The copy set is printed only for a stage that passed, so nothing can be
  // read as approved for install from a failed run.
  if (report.failed) return;
  const sorted = expand(installs, harnesses, rendered)
    .filter(i => safePath(i.file))
    .map(i => ({ ...i, hash: sha256(readFileSync(join(root, ...i.file.split('/')))) }))
    .sort((x, y) => (x.dest < y.dest ? -1 : x.dest > y.dest ? 1 : 0));
  for (const { file, dest, hash } of sorted) {
    // @@TEST-INSTALL-HOOK@@
    report.lines.push(`INSTALL ${hash} ${file} ${dest}`);
  }
  // The overlay is merged, not copied. Its hash binds the merge to the bytes checked here.
  // @@TEST-SETTINGS-HOOK@@
  report.lines.push(`SETTINGS ${settingsHash} ${OVERLAY}`);
}

/**
 * The command line: the stage root, then --commands and --tools, each exactly
 * once and in either order, each with none or names joined by commas, each
 * name once, --compact and --usage on or off, once each, and --harness, once.
 * Returns { root, commands, tools, compact, usage, harnesses }, or undefined after recording
 * every refusal. A name it prints is its list's own constant, never the
 * argument's text.
 */
function parseArgs(argv, report) {
  const usage = () => report.fail('usage', null, null, 'usage: node seam-a.mjs <stage root> --commands <none | name,name,...> --tools <none | name,...> --compact <on | off> --usage <on | off> --harness <none | id:parts,...>');
  if (argv.length === 0 || argv[0] === '' || argv[0].startsWith('-')) return usage();
  const given = { '--commands': [], '--tools': [], '--compact': [], '--usage': [], '--harness': [] };
  for (let i = 1; i < argv.length; i += 2) {
    if (!Object.hasOwn(given, argv[i])) return usage();
    given[argv[i]].push(argv[i + 1]);
  }
  // One list's option: its names, or undefined after recording the refusal.
  const list = (flag, names, rules, what, plural) => {
    const values = given[flag];
    if (values.length !== 1) return report.fail(rules.arg, null, null, values.length ? `${flag} is given more than once` : `no ${flag}: give none, or the pact ${plural} to install`);
    const value = values[0];
    if (value === undefined) return report.fail(rules.arg, null, null, `${flag} needs a value: none, or pact ${what} names joined by commas`);
    if (value === 'none') return [];
    const out = value.split(',');
    if (out.some(n => !names.some(c => c === n))) return report.fail(rules.name, null, null, `${flag} names something that is not a pact ${what}; only ${names.join(', ')} ${names.length === 1 ? 'is' : 'are'}`);
    if (new Set(out).size !== out.length) return report.fail(rules.repeat, null, null, `${flag} names one ${what} twice`);
    return out;
  };
  const commands = list('--commands', PACT_COMMANDS, { arg: 'commands-arg', name: 'commands-name', repeat: 'commands-repeat' }, 'command', 'commands');
  const tools = list('--tools', PACT_TOOLS, { arg: 'tools-arg', name: 'tools-name', repeat: 'tools-repeat' }, 'tool', 'tools');
  // --compact (#482) and --usage: each exactly once, on or off.
  for (const [flag, rule] of [['--compact', 'compact-arg'], ['--usage', 'usage-arg']]) {
    const values = given[flag];
    if (values.length !== 1) return report.fail(rule, null, null, values.length ? `${flag} is given more than once` : `no ${flag}: give on or off`);
    if (values[0] !== 'on' && values[0] !== 'off') return report.fail(rule, null, null, `${flag} takes on or off`);
  }
  const harnesses = harnessList(given['--harness']);
  if (harnesses === null) return report.fail('harness-arg', null, null, '--harness takes, once, none or harness ids each once, each followed by a colon and none or its parts (rules, agents, commands, search, guard) joined by plus signs');
  if (commands === undefined || tools === undefined) return undefined;
  return { root: argv[0], commands, tools, compact: given['--compact'][0] === 'on', usage: given['--usage'][0] === 'on', harnesses };
}

/** --harness's values as [{ id, parts }], or null when it is not in its form. */
function harnessList(values) {
  if (values.length !== 1 || typeof values[0] !== 'string') return null;
  if (values[0] === 'none') return [];
  const out = [];
  for (const item of values[0].split(',')) {
    const [id, parts, ...rest] = item.split(':');
    if (rest.length || parts === undefined || !HARNESS_ID_RE.test(id) || out.some(h => h.id === id)) return null;
    const list = parts === 'none' ? [] : parts.split('+');
    if (list.some(p => !HARNESS_PARTS.includes(p)) || new Set(list).size !== list.length) return null;
    out.push({ id, parts: list });
  }
  return out;
}

/**
 * Run the check on `argv`. Returns the report's lines, with the RESULT line
 * last, and whether it failed. Any throw is an `internal` failure, never a pass.
 */
export function check(argv) {
  const report = new Report();
  try {
    const args = parseArgs(argv, report);
    if (args) run(args.root, args.commands, args.tools, { compact: args.compact, usage: args.usage }, args.harnesses, report);
  } catch {
    // Never a pass, and never the error's text: it can quote a file.
    report.fail('internal', null, null, 'the check itself failed');
  }
  report.lines.push(`RESULT: ${report.failed ? 'fail' : 'pass'}`);
  return { lines: report.lines, failed: report.failed };
}
