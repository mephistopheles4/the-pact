#!/usr/bin/env node
// Builds the config builder page (#53, slice 7) from the pact and a builder file.
//
//   node builder/build.mts                                 rebuild builder/scriptorium.html from the example builder file
//   node builder/build.mts --check                         check the example builder file, and that the page is up to date
//   node builder/build.mts --builder <file> --check        check a builder file: refusals and findings
//   node builder/build.mts --builder <file> --out <page>   check it, then write a page from it, to a new file outside any repo, Claude folder and pact folder
//   node builder/build.mts --builder <file>                check it, then write the page to ~/.pact/scriptorium.html, replacing the last one
//   node builder/build.mts --builder <file> --texts        check it, then print each part it changes as the page saves it
//   node builder/build.mts --overview <page>               write the setup the install would write now, across harnesses, to a new page
//
// The page's own script is builder/scriptorium.mjs (PACT-153), which the type
// check reads; the build puts it into the page from its 'use strict' line on.
// The page runs from disk with no network, so everything it shows is carried
// inside it, as one JSON object in its script between the pact-data marks.
// That object has two sources, and they never mix:
//
//   - The pact itself, always from this clone: its parts and locked clauses
//     (pact/rules.md), the renderer's lists (gates/render-core.mjs) and the
//     fixed blocks (gates/shared.mts), both read as text, never run as
//     modules, and the pact's agents (pact/agents/). A builder file cannot
//     change any of it.
//   - A builder file (schema below): the person's own parts, models, skills,
//     commands and agents. The /scriptorium command writes one from
//     the person's own workflow and revises it over time;
//     examples/pact-config/builder.json is the shipped one.
//
// The builder file:
//   { "schema": 1, "title": <text, optional>,
//     "yours": { "skills" | "commands" | "agents": [ { "name", "description" } ] },
//     "base": "default": with it, a part the file leaves out comes from the
//       default configuration's preset, not the pact text; optional (PACT-169).
//       The page always writes it, and saves only the parts that differ from
//       the default, here and in config.json,
//     "moves", "tiers", "sensitive", "workflowGraph", "lenses", "qualities", "costLimits": the
//       parts Scriptorium builds, each optional, in the shapes builder/parts.mjs
//       describes (#262),
//     "models": [<model>]: the models the page offers beside its own, optional (#262 S19),
//     "agentFiles": { <agent name>: <the whole agent file> }: the agent files
//       written or edited on the page, optional (#262 addendum 4),
//     "skills": [ { "repo", "commit", "paths" } ]: the skill sources, which
//       nothing fetches, each repo at a full commit, optional (#183 T4a); a save
//       writes them into config.json as they stand,
//     "settings": { <a retired setting>: <true or false> }: the only settings a file
//       may still hold (#564); each is dropped when the file loads, with a note,
//       and a save never writes it }
// A builder file is also a preset: a saved result, shipped in builder/presets/
// or shared, that the page loads after the person ticks what to take.
// Skills bind to the workflow's stages as skill nodes, never to a move: the
// moves are upheld at all times (#262).
//
// A check refuses what the page could not use (exit 1) and reports findings,
// which never refuse (exit 0): a finding is answered by fixing the file or by
// saying why it is meant. Each changed part is run through the installer's
// own renderer, so a part the install would refuse never reaches a page.
// The page's own checks are for usability only; the installer stays the
// authority on what the page saves.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CONFIG_REL, DEFAULT_COMMANDS, DEFAULT_CONFIG_DIR, PACT_COMMANDS, RECORD_REL, Refusal, parseRecord } from '../gates/install-core.mts';
import { KNOWN_REL, chooseHarnesses, configHarnesses, parseKnown, resolveHarnesses } from '../gates/harnesses.mts';
import { renderHarnesses, tierRows } from '../gates/harness-render.mts';
import { CLEANER_ASK, CLEANER_DENY, isInvisible, isRefused, NODE_FLOOR, nodeTooOld, Refused, Report, scanText } from '../gates/shared.mts';
import { readStrictJson } from '../gates/strict-json.mts';
import { DEPS_NEXT, DepsMissing, depsRequire } from '../pact/deps-load.mts';
import { GH_FORM } from '../pact/guard/github-commands.mts';
import { DEFAULT_PARTS, PART_MARKS, acrossColumn, acrossRows, compileParts, compilePlaybook, compilePlaybooks, copyParts, installedPlaybook, modelsProblems, partsProblems, partsTexts, unknownInCells, dropRetired, reconcileTiers, RETIRED_AGENTS, sensitiveChanged, sensitiveSetting, skillsProblems, upgradeParts } from './parts.mjs';

export const PAGE_REL = 'builder/scriptorium.html';
export const EXAMPLE_BUILDER_REL = 'examples/pact-config/builder.json';
// The presets the pact ships (#262 addendum 4): builder files, each checked as any is.
export const PRESETS_REL = 'builder/presets';
// The rules source: pact/rules.md in a clone, pact/rules.source.md in the
// installed builder kit, which holds no file named CLAUDE.md (#203, S6).
export const RULES_REL = 'pact/rules.md';
export const KIT_RULES_REL = 'pact/rules.source.md';

/** Whether `root` is the installed builder kit rather than a clone. */
export function isKit(root) {
  return existsSync(join(root, KIT_RULES_REL));
}

/** The ending of a moved script under `root`: a clone's is TypeScript, and the installed kit holds the plain copy the install writes. */
const ending = (root: string) => (isKit(root) ? '.mjs' : '.mts');
const gateScript = (root: string, name: string) => join(root, 'gates', `${name}${ending(root)}`);

/** The rules source under `root`; refused when it holds both or neither. */
export function rulesPath(root) {
  const clone = existsSync(join(root, RULES_REL));
  const kit = isKit(root);
  if (clone === kit) fail(clone ? `both ${RULES_REL} and ${KIT_RULES_REL} are here: a kit holds only the second` : `neither ${RULES_REL} nor ${KIT_RULES_REL} is here`);
  return join(root, kit ? KIT_RULES_REL : RULES_REL);
}

const MARK_RE = /^( *)<!-- pact:(begin|end) ([a-z][a-z0-9-]*) -->$/;
const DATA_RE = /\/\* pact-data:begin \*\/[\s\S]*?\/\* pact-data:end \*\//;
// The Scriptorium mark (#275), copied into the page's head as plain markup.
const MARK_REL = 'docs/brand/scriptorium/scriptorium-mark.svg';
const MARK_SLOT_RE = /(<span class="brand-mark" aria-hidden="true">)[\s\S]*?(<\/span>)/;
const MARK_TAGS = new Set(['svg', 'g', 'rect', 'line', 'path']);
const MARK_ATTRS = new Set(['viewBox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'd', 'fill', 'stroke', 'stroke-width']);
/**
 * The mark as markup the page may carry: its namespace attribute dropped (the
 * HTML parser puts an svg element in its namespace), and every element and
 * attribute on a short list, so it holds no script, link, style or address.
 */
function markMarkup(root) {
  const svg = readFileSync(join(root, MARK_REL), 'utf8').replace(/ xmlns="[^"]*"/, '').trim();
  for (const m of svg.matchAll(/<\/?([a-zA-Z][\w-]*)([^>]*)>/g)) {
    if (!MARK_TAGS.has(m[1])) fail(`${MARK_REL} holds a ${m[1]} element the page does not carry`);
    const attrs = m[2].replace(/\/$/, '').trim();
    if (!attrs) continue;
    for (const a of attrs.matchAll(/([^\s=]+)="([^"]*)"/g)) {
      if (!MARK_ATTRS.has(a[1])) fail(`${MARK_REL} holds a ${a[1]} attribute the page does not carry`);
      if (/[<>:()]/.test(a[2])) fail(`${MARK_REL} holds an attribute value the page does not carry`);
    }
    if (attrs.replace(/([^\s=]+)="([^"]*)"/g, '').trim()) fail(`${MARK_REL} holds an attribute the page cannot read`);
  }
  return svg.replace(/ width="24" height="24"/, ' width="34" height="34"');
}

const DATA_SLOT = '__pact_data__';
// The page script's inputs: the kit's folders, and the files outside them
// it may take, which import nothing (PACT-320; decision 428, on PACT-320; PACT-378).
// A package is never one, though CI's checks fetch theirs to gates/node_modules (PACT-395).
const PAGE_INPUT_DIRS = Object.freeze(['builder/', 'gates/', 'harnesses/']);
// esbuild takes a .mts input's types out, so the page holds plain JavaScript from either root.
const pageInputFiles = (root: string) => ['env-glob', 'github-commands'].map(name => `pact/guard/${name}${ending(root)}`);

/** A refusal of the page's own script, which the command line prints with NEXT_FOR.pageScript. */
export class PageRefused extends Error {}
const refusePage = msg => {
  throw new PageRefused(`builder: ${msg}`);
};

/**
 * Where an esbuild message points, said without text from outside the root:
 * the message's own text and place for a file inside the root, else a fixed
 * sentence naming the file.
 */
function bundleError(root: string, m: { text?: string, location?: { file?: string, line?: number } | null } | undefined) {
  const file = m?.location?.file;
  if (!file) return m?.text ?? 'esbuild failed';
  const rel = relative(root, resolve(root, file)).replaceAll('\\', '/');
  if (rel.startsWith('../') || rel === '..' || isAbsolute(rel)) return `a file outside the root, ${rel}, would not load`;
  return `${m.text} at ${rel}:${m.location.line}`;
}

/**
 * `fn` run with the bundler's environment, which is put back after, whether
 * `fn` returns or throws. esbuild-wasm starts bare `node` from the working
 * folder, so Node's own folder goes first on PATH and the root becomes the
 * working folder. ESBUILD_WORKER_THREADS=0, read when the package loads, makes
 * each build one synchronous `node` run that ends with it: no service lives on
 * between builds to hold a file's old text or the caller's output pipes
 * (decision 440).
 */
function inBundlerEnv<T>(root: string, fn: () => T): T {
  const was = { PATH: process.env.PATH, ESBUILD_WORKER_THREADS: process.env.ESBUILD_WORKER_THREADS };
  const cwd = process.cwd();
  try {
    process.env.PATH = [dirname(process.execPath), was.PATH].filter(Boolean).join(delimiter);
    process.env.ESBUILD_WORKER_THREADS = '0';
    process.chdir(root);
    return fn();
  } finally {
    for (const [k, v] of Object.entries(was)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    process.chdir(cwd);
  }
}

/**
 * builder/scriptorium.mjs (its text in `text`) and every module it imports,
 * bundled by esbuild-wasm into one plain script with a slot where the data
 * goes. Nothing is fetched and no file is written. A module that would not
 * bundle, an export the page could not carry, an input from outside the kit's
 * folders or a slot not there exactly once is refused.
 * It runs inside inBundlerEnv.
 * @param root the clone or kit to build from
 * @param text the page module's text
 */
export function pageCode(root: string, text: string) {
  root = resolve(root);
  // A page script already built from this root and text is reused only while
  // every input file still holds the same bytes: the key is their contents,
  // never the path or the process alone (PACT-320, decision 440).
  const key = sha256hex(`${root}\0${text}`);
  const kept = BUILT.get(key);
  if (kept && sameFiles(kept.inputs)) return kept.code;
  const r = inBundlerEnv(root, () => {
    const { buildSync } = depsRequire('esbuild-wasm');
    try {
      return buildSync({
        stdin: { contents: text, resolveDir: join(root, 'builder'), sourcefile: 'scriptorium.mjs' },
        absWorkingDir: root, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', banner: { js: "'use strict';" },
        legalComments: 'none', charset: 'utf8', write: false, metafile: true, logLevel: 'silent', tsconfigRaw: '{}',
        pure: ['Object.freeze'], define: { 'globalThis.PACT_DATA': JSON.stringify(DATA_SLOT) },
      });
    } catch (e) {
      if (!Array.isArray(e?.errors)) throw e;
      throw new PageRefused(`builder: builder/scriptorium.mjs would not bundle: ${bundleError(root, e.errors[0])}`);
    }
  });
  const files = pageInputFiles(root);
  const outside = Object.keys(r.metafile.inputs).filter(k => !files.includes(k) && (k.split('/').includes('node_modules') || !PAGE_INPUT_DIRS.some(d => k.startsWith(d))));
  if (outside.length) refusePage(`the page's script took ${outside[0]}, which lies outside ${[...PAGE_INPUT_DIRS, ...files].join(', ')} in the root`);
  if (Object.values<any>(r.metafile.outputs).some(o => o.exports.length)) refusePage('builder/scriptorium.mjs exports, which the page cannot carry');
  const code = r.outputFiles[0].text;
  if (code.split(JSON.stringify(DATA_SLOT)).length !== 2) refusePage('the bundled page script does not hold the data slot exactly once');
  const inputs = new Map(Object.keys(r.metafile.inputs).map(k => {
    const file = join(root, ...k.split('/'));
    return [file, fileHash(file)];
  }));
  BUILT.set(key, { inputs, code });
  return code;
}

/** Page scripts built in this process: { inputs: Map(file → content hash), code }, by root and module text. */
const BUILT = new Map();
const sha256hex = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
/** A file's content hash, or '' for a file that is gone. */
function fileHash(file: string) {
  try {
    return sha256hex(readFileSync(file));
  } catch {
    return '';
  }
}
/** Whether every file still hashes as it did. */
const sameFiles = (files: Map<string, string>) => [...files].every(([file, hash]) => fileHash(file) === hash);

const SCRIPT_RE = /<script>([\s\S]*?)<\/script\s*>/gi;
const STYLE_RE = /<style>([\s\S]*?)<\/style\s*>/i;

/**
 * The Vellum design system's code the page carries inline, held here
 * in reviewed code rather than in a vendored copy:
 * - full, commit: the full commit of vellum the two dist files come from, and its short form the marks name;
 * - bundle, behaviours: the sha256 (base64) of dist/vellum.bundle.css and dist/vellum.behaviours.js, as pinned between their marks;
 * - prepaint: the pre-paint snippet's text between its script tags, as the policy hashes it;
 * - urls: for each pinned block, the URL-shaped text the page checks may find in it, with its count (empty for Vellum).
 * A re-pin changes every constant here and is reviewed like any change to this repo.
 */
const VELLUM_FULL_COMMIT = '8b576145523931ae47dbf3e59cf937fb5a0963e0';
export const VELLUM_PIN = Object.freeze({
  full: VELLUM_FULL_COMMIT,
  commit: VELLUM_FULL_COMMIT.slice(0, 7),
  bundle: 'Whjz3EY4FmnYTEz1YPEW0b3dRgApcLsCuikZxJ7eZRE=',
  behaviours: 'VzdQe9TjfLWhMxiI4N69e3lVXg3Rc43YujxaOZmd72Q=',
  prepaint: "try{if(localStorage.getItem('vellum-scheme')==='dark')document.documentElement.setAttribute('data-vl-scheme','dark')}catch(e){}",
  urls: Object.freeze({
    bundle: Object.freeze([]),
    behaviours: Object.freeze([]),
  }),
});

/**
 * The pinned text of the `name` block in `text` (the style for the bundle, the second script for the behaviours).
 * Each mark appears exactly once there, names the pin's commit, and stands in
 * order; only whitespace comes before the begin mark, and for a script after
 * the end mark too; and the text hashes to its constant.
 */
function pinnedBlock(text, name, whole) {
  const begin = `/* vellum-${name}:begin ${VELLUM_PIN.commit} */\n`;
  const end = `/* vellum-${name}:end */`;
  const count = piece => text.split(piece).length - 1;
  if (count(`vellum-${name}:begin`) !== 1 || count(`vellum-${name}:end`) !== 1) fail(`the design-system pin: the ${name} marks must each appear exactly once, inside the ${name === 'bundle' ? 'style' : 'second script'}`);
  if (count(begin) !== 1) fail(`the design-system pin: the ${name} begin mark must name commit ${VELLUM_PIN.commit}`);
  const i = text.indexOf(begin);
  const j = text.indexOf(end);
  if (j < i + begin.length) fail(`the design-system pin: the ${name} end mark comes before its begin mark`);
  if (text.slice(0, i).trim() || (whole && text.slice(j + end.length).trim())) fail(`the design-system pin: the ${name} block must ${whole ? 'be the whole script' : 'open the style'}`);
  const block = text.slice(i + begin.length, j);
  if (sha256b64(block) !== VELLUM_PIN[name]) fail(`the design-system pin: the ${name} text does not hash to the pinned constant for commit ${VELLUM_PIN.commit}`);
  return block;
}
const CSP_RE = /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(">)/;

const fail = msg => {
  throw new Error(`builder: ${msg}`);
};

/** A quoted list declared in a gate file's text, such as OPEN_MARKS in gates/render-core.mjs. */
function listFrom(src, name, file = 'gates/render-core.mjs') {
  const m = new RegExp(`const ${name} = Object\\.freeze\\(\\[([^\\]]*)\\]\\)`).exec(src);
  if (!m) fail(`${file} no longer declares ${name} as a frozen list`);
  return [...m[1].matchAll(/'([^']*)'/g)].map(x => x[1]);
}

/**
 * An open mark's older names, each to the mark it became, from MARK_ALIASES in gates/render-core.mjs's text (PACT-287
 * S3.D13): a rules file or a fill that names the older mark reads as the newer.
 */
function aliasesFrom(src): Record<string, string> {
  const m = /const MARK_ALIASES = Object\.freeze\(\{([^}]*)\}\)/.exec(src);
  if (!m) fail('gates/render-core.mjs no longer declares MARK_ALIASES as a frozen object');
  return Object.fromEntries([...m[1].matchAll(/'([^']*)': '([^']*)'/g)].map(x => [x[1], x[2]]));
}

/** The usage-pause setting's range, default and off value (false, #501), read from gates/render-core.mjs's text. */
function settingFrom(renderSrc): { name: string, min: number, max: number, def: number, off: boolean, text?: string } {
  const m = /\['usage-pause', Object\.freeze\(\{ mark: 'usage-pause', min: (\d+), max: (\d+), def: (\d+), off: false,/.exec(renderSrc);
  if (!m) fail('gates/render-core.mjs no longer declares the usage-pause setting in the expected form');
  return { name: 'usage-pause', min: Number(m[1]), max: Number(m[2]), def: Number(m[3]), off: false };
}

/** The session limit's range (#142): a setting with no default, read from gates/render-core.mjs's text. */
function sessionFrom(renderSrc) {
  const m = /\['usage-pause-session', Object\.freeze\(\{ mark: 'usage-pause-session', min: (\d+), max: (\d+), def: null,/.exec(renderSrc);
  if (!m) fail('gates/render-core.mjs no longer declares the usage-pause-session setting in the expected form');
  return { name: 'usage-pause-session', min: Number(m[1]), max: Number(m[2]) };
}

/** The auto-compact window's range, step, off value and default (#482), read from gates/render-core.mjs's text. */
function compactFrom(renderSrc) {
  const m = /\['auto-compact-window', Object\.freeze\(\{ mark: null, min: (\d+), max: (\d+), step: (\d+), off: (\d+), def: (\d+),/.exec(renderSrc);
  if (!m) fail('gates/render-core.mjs no longer declares the auto-compact-window setting in the expected form');
  return { name: 'auto-compact-window', min: Number(m[1]), max: Number(m[2]), step: Number(m[3]), off: Number(m[4]), def: Number(m[5]) };
}

/** A switch's name and default (agent-identity #603), read from gates/render-core.mjs's text. */
function switchFrom(renderSrc, name) {
  const m = new RegExp(`\\['(${name})', Object\\.freeze\\(\\{ kind: 'switch', mark: null, def: (true|false),`).exec(renderSrc);
  if (!m) fail(`gates/render-core.mjs no longer declares the ${name} setting in the expected form`);
  return { name: m[1], def: m[2] === 'true' };
}

/** The password-manager choice: its name, choices, default and each choice's label, read from gates/render-core.mjs's text. */
function choiceFrom(renderSrc, name) {
  const m = new RegExp(`\\['(${name})', Object\\.freeze\\(\\{ kind: 'choice', choices: Object\\.freeze\\(\\[((?:'[a-z0-9-]+'(?:, )?)+)\\]\\), mark: null, def: '([a-z0-9-]+)',`).exec(renderSrc);
  const l = /const MANAGER_LABELS = Object\.freeze\(\{ ([^}]*) \}\);/.exec(renderSrc);
  if (!m || !l) fail(`gates/render-core.mjs no longer declares the ${name} setting in the expected form`);
  const labels = Object.fromEntries([...l[1].matchAll(/'([a-z0-9-]+)': '([^']+)'/g)].map(x => [x[1], x[2]]));
  const choices = [...m[2].matchAll(/'([a-z0-9-]+)'/g)].map(x => x[1]);
  if (choices.some(c => !labels[c]) || !choices.includes(m[3])) fail(`gates/render-core.mjs gives the ${name} setting a choice with no label`);
  return { name: m[1], choices, def: m[3], labels };
}

/** The settings the pact retired (#564), read from RETIRED_SETTINGS in gates/render-core.mjs's text. */
function retiredSettingsFrom(renderSrc) {
  const m = /const RETIRED_SETTINGS = Object\.freeze\(\[((?:'[a-z-]+'(?:, )?)+)\]\);/.exec(renderSrc);
  if (!m) fail('gates/render-core.mjs no longer declares RETIRED_SETTINGS in the expected form');
  return [...m[1].matchAll(/'([a-z-]+)'/g)].map(x => x[1]);
}

/** The source's marked parts (name -> dedented text) and its sequence of lead-ins and marks. */
function parseSource(src) {
  const parts = new Map();
  const seq = [];
  let cur = null;
  for (const line of src.split('\n')) {
    const m = MARK_RE.exec(line);
    if (m) {
      if (m[2] === 'begin') {
        if (cur) fail(`${m[3]} opens inside ${cur.name}`);
        cur = { name: m[3], indent: m[1].length, lines: [] };
      } else {
        if (!cur || cur.name !== m[3]) fail(`an end of ${m[3]} with no begin`);
        parts.set(cur.name, cur.lines.map(l => l.slice(Math.min(cur.indent, /^ */.exec(l)[0].length))).join('\n'));
        seq.push({ mark: cur.name });
        cur = null;
      }
      continue;
    }
    if (cur) {
      cur.lines.push(line);
      continue;
    }
    seq.push({ text: true });
  }
  if (cur) fail(`${cur.name} never closes`);
  return { parts, seq };
}

const codeSpans = text => [...text.matchAll(/`([^`\n]+)`/g)].map(m => m[1]);

/** The quoted lines of a template in gates/render-core.mjs's text, a setting's number shown as `number` and the gh form filled in. */
function templateLines(renderSrc, re, name, number = 'N') {
  const body = re.exec(renderSrc)?.[1];
  if (!body) fail(`gates/render-core.mjs no longer declares ${name} in the expected form`);
  const fills = { n: number, GH_FORM };
  for (const [, slot] of body.matchAll(/\$\{([^}]*)\}/g)) if (!Object.hasOwn(fills, slot)) fail(`gates/render-core.mjs's ${name} holds \${${slot}}, which the page can't fill\nNEXT: add the name to fills in builder/build.mts's templateLines, or take it out of the template, then run the builder again.`);
  // A string may hold an escaped quote (signet\'s), which stays in its string and reads as the quote.
  return [...body.matchAll(/'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map(m => (m[1] ?? m[2]).replace(/\\(.)/g, '$1').replaceAll('${n}', number).replaceAll('${GH_FORM}', GH_FORM));
}

/**
 * The rules file as the page shows it: the source without its mark comments.
 * A configurable part keeps its source text between two labels, and a rule
 * that renders only when something is on, or only in some harnesses,
 * stands at its place under a label saying what.
 */
function rulesText(src, renderSrc) {
  const aliases = aliasesFrom(renderSrc);
  // Reads a fixed-template part's lines from the renderer: a pact tool's.
  const toolLines = mark => templateLines(renderSrc, new RegExp(`mark: '${mark}',\\s*template: Object\\.freeze\\(\\[([\\s\\S]*?)\\]\\)`), mark);
  const before = {
    'tool-poster': ['[Only while the poster is on, under Settings:]', ...toolLines('tool-poster')],
    'tool-cleaner': ['[Only while the cleaner is on, under Settings:]', ...toolLines('tool-cleaner')],
    'tool-agent-identity': ['[Only while agent-identity is on, under Settings:]', ...toolLines('tool-agent-identity')],
    'tool-signet': ['[Only while signet is on, under Settings:]', ...toolLines('tool-signet')],
    'usage-pause': ['[The percentage is yours to set or turn off, under Settings:]'],
    'usage-pause-session': ['[Only when you set this line, under Settings:]', ...templateLines(renderSrc, /const SESSION_TEMPLATE = n => \[([\s\S]*?)\];/, 'SESSION_TEMPLATE')],
  };
  for (const m of PART_MARKS) before[m] = [m === 'workflow' ? '[Editable on the canvas; the routing index points to ~/.pact/workflows/<id>.md playbooks:]' : '[Editable on this page, apart from its fixed sentences:]'];
  return src.split('\n').flatMap(line => {
    const harness = /^<!-- pact:(if|unless) ([a-z-]+) -->$/.exec(line.trim());
    if (harness) return [`[Only in a harness ${harness[1] === 'if' ? 'with' : 'without'} the ${harness[2]} capability:]`];
    if (line.trim() === '<!-- pact:end -->') return ['[End of that part.]'];
    if (line.trim() === '<!-- pact:models -->') return ["[Each harness's own models are named here.]"];
    if (line.trim() === '<!-- pact:work -->') return ['[Everything below installs as ~/.pact/work.md.]'];
    const m = MARK_RE.exec(line);
    if (!m) return [line];
    const mark = aliases[m[3]] ?? m[3];
    if (m[2] === 'begin') return before[mark] ?? [];
    return PART_MARKS.includes(mark) ? ['[End of the editable part.]'] : [];
  }).join('\n');
}

/** The pact's own text for the page's read-only dialog (#464 T8), byte for byte from the files under `root`. */
function pactText(root, src, renderSrc) {
  const read = rel => readFileSync(join(root, ...rel.split('/')), 'utf8');
  const commands = readdirSync(join(root, 'pact', 'commands')).filter(f => f.endsWith('.md')).sort();
  return {
    rules: rulesText(src, renderSrc),
    review: read('pact/review.md'),
    posting: read('pact/posting.md'),
    commands: commands.map(f => ({ name: f.slice(0, -3), text: read(`pact/commands/${f}`) })),
    settings: read('pact/settings.overlay.json'),
    cleanerDeny: CLEANER_DENY.join('\n'),
    cleanerAsk: CLEANER_ASK.join('\n'),
  };
}

/** The commit's known harness descriptions, as written. */
const knownHarnesses = root => parseKnown(readFileSync(join(root, ...KNOWN_REL.split('/')), 'utf8'));

/**
 * What the page needs to say what each harness receives: the
 * descriptions, the pact's command files, the rules source and its open marks,
 * and the lines a configuration adds to it, read from gates/render-core.mjs.
 */
function harnessData(root, src, renderSrc) {
  const tool = mark => templateLines(renderSrc, new RegExp(`mark: '${mark}',\\s*template: Object\\.freeze\\(\\[([\\s\\S]*?)\\]\\)`), mark);
  // The number's place stays as the template writes it; the page fills it.
  const setting = name => templateLines(renderSrc, new RegExp(`const ${name} = n => \\[([\\s\\S]*?)\\];`), name, '${n}');
  const read = rel => readFileSync(join(root, ...rel.split('/')), 'utf8');
  return {
    known: knownHarnesses(root),
    commandNames: [...PACT_COMMANDS],
    defaultCommands: [...DEFAULT_COMMANDS],
    rules: src,
    open: listFrom(renderSrc, 'OPEN_MARKS'),
    aliases: aliasesFrom(renderSrc),
    templates: { 'usage-pause': setting('USAGE_TEMPLATE'), 'usage-pause-session': setting('SESSION_TEMPLATE'), 'tool-poster': tool('tool-poster'), 'tool-cleaner': tool('tool-cleaner'), 'tool-agent-identity': tool('tool-agent-identity'), 'tool-signet': tool('tool-signet') },
    commands: Object.fromEntries(readdirSync(join(root, 'pact', 'commands')).filter(f => f.endsWith('.md')).sort().map(f => [f.slice(0, -3), read(`pact/commands/${f}`)])),
  };
}

/**
 * What this machine's pact folder says, read only for the page
 * at its fixed path: the config's harnesses, agents, settings, commands and tools, and the rows
 * the install dry run would list. Returns { data, findings }; what the
 * installer would refuse is a finding naming no text from the file, and the
 * page is written without it.
 */
export function machineData(home = homedir(), root = join(dirname(fileURLToPath(import.meta.url)), '..')) {
  const findings = [];
  const at = rel => join(home, ...rel.split('/'));
  const readOr = rel => {
    try {
      return readFileSync(at(rel), 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') findings.push(`harnesses: ${rel} could not be read`);
      return null;
    }
  };
  const isFolder = rel => {
    try {
      return statSync(at(rel)).isDirectory();
    } catch {
      return false;
    }
  };
  const known = knownHarnesses(root);
  let configText = readOr(CONFIG_REL)?.replace(/^\ufeff/, '') ?? null;
  let config = null;
  if (configText !== null) {
    try {
      config = JSON.parse(configText);
    } catch {
      findings.push(`harnesses: ${CONFIG_REL} is not readable JSON; the page starts without it`);
      configText = null;
    }
  }
  let recorded = [];
  const recordText = readOr(RECORD_REL);
  if (recordText !== null) {
    try {
      recorded = [...new Set(parseRecord(recordText).harnesses.map(h => h.id))];
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      findings.push(`harnesses: ${RECORD_REL} could not be read as an install record; its harnesses are not listed`);
    }
  }
  const rowsFor = ({ install, own }, listed) => {
    const harnesses = resolveHarnesses({ known, own, home, platform: process.platform, inWorkTree: null });
    const detected = new Set(harnesses.filter(h => isFolder(h.detect)).map(h => h.id));
    return chooseHarnesses({ harnesses, install, detected, recorded: listed }).rows;
  };
  let described = { install: null, own: [] };
  let rows;
  try {
    described = configHarnesses(configText);
    rows = rowsFor(described, recorded);
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    // The rule id alone: the sentence can hold text from the file.
    findings.push(`harnesses: the install would refuse the harnesses in ${CONFIG_REL} or ${RECORD_REL} (${e.rule}); the page lists the known ones only`);
    described = { install: null, own: [] };
    rows = rowsFor(described, []);
  }
  const strings = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string') : null);
  // A full path under the home folder holds the account's name, and the page cannot resolve it: each goes in as ~/ and a path.
  const homed = entry => {
    const h = resolveHarnesses({ known, own: [entry], home, platform: process.platform, inWorkTree: null }).find(x => x.id === entry.id);
    const out = structuredClone(entry);
    if (out.detect !== undefined) out.detect = `~/${h.detect}`;
    for (const [part, key] of [['rules', 'path'], ['agents', 'dir'], ['skills', 'dir'], ['commands', 'dir'], ['hooks', 'file']]) if (out[part]) out[part][key] = `~/${h[part][key]}`;
    return out;
  };
  const own = described.own.map(homed);
  const object = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  // Each agent's configured model and effort, so the page starts at them and can change them.
  const agents = object(config?.agents)
    ? Object.fromEntries(Object.entries(config.agents).filter(([, set]) => object(set)).map(([name, set]) => [name, Object.fromEntries(['model', 'effort'].filter(f => typeof set[f] === 'string').map(f => [f, set[f]]))]))
    : null;
  return {
    data: {
      harnesses: { ...(described.install ? { install: described.install } : {}), ...(own.length ? { own } : {}) },
      agents,
      // Single values only: the page takes each it knows, and only in the shape the installer takes.
      settings: object(config?.settings) ? Object.fromEntries(Object.entries(config.settings).filter(([, v]) => ['number', 'boolean', 'string'].includes(typeof v))) : null,
      commands: strings(config?.commands),
      commandsOff: strings(config?.commandsOff),
      tools: strings(config?.tools),
      decisionModel: typeof config?.['decision-model'] === 'string' ? config['decision-model'] : null,
      rows: rows.filter(r => r.harness).map(r => ({ id: r.id, in: r.in, detected: r.detected })),
    },
    findings,
  };
}

/** The pact's half of the page data, always from the clone at `root`: the parts, locked clauses, the usage setting and the pact's agents. */
export function pactData(root) {
  const src = readFileSync(rulesPath(root), 'utf8');
  const renderSrc = readFileSync(join(root, 'gates', 'render-core.mjs'), 'utf8');
  const open = listFrom(renderSrc, 'OPEN_MARKS');
  const editable = listFrom(renderSrc, 'EDITABLE');
  const gated = listFrom(readFileSync(gateScript(root, 'shared'), 'utf8'), 'PINNED', 'gates/shared.mts');
  const agentFiles = readdirSync(join(root, 'pact', 'agents'))
    .filter(f => f.endsWith('.md'))
    .sort();
  const agents = agentFiles.map(f => f.slice(0, -3));
  const { parts, seq } = parseSource(src);

  // Every editable part is one Scriptorium builds (#262): the moves are one of them.
  for (const m of editable) if (!PART_MARKS.includes(m)) fail(`the editable part ${m} is not a part Scriptorium builds`);
  for (const m of open) if (parts.get(m) === undefined) fail(`pact/rules.md has no ${m} part`);
  const partText: Record<string, string> = {};
  for (const m of PART_MARKS) {
    if (m === 'sensitive') continue; // in the workflow files, below
    if (!editable.includes(m) || parts.get(m) === undefined) fail(`pact/rules.md has no editable ${m} part`);
    partText[m] = parts.get(m);
  }
  const compiled = compileParts(DEFAULT_PARTS);
  partText.sensitive = compiled.sensitive;
  // The playbook check below holds the sensitive one.
  for (const m of PART_MARKS) if (m !== 'sensitive' && compiled[m] !== partText[m]) fail(`builder/parts.mjs's default ${m} no longer compiles to the ${m} part in pact/rules.md`);
  const wfDir = join(root, 'pact', 'workflows');
  const workflows = {};
  if (existsSync(wfDir)) {
    for (const f of readdirSync(wfDir).filter(n => n.endsWith('.md')).sort()) workflows[f.slice(0, -3)] = readFileSync(join(wfDir, f), 'utf8');
  }
  for (const pb of DEFAULT_PARTS.playbooks) {
    if (workflows[pb.id] !== installedPlaybook(compilePlaybook(pb, DEFAULT_PARTS), DEFAULT_PARTS)) fail(`builder/parts.mjs's default playbook ${pb.id} no longer compiles to pact/workflows/${pb.id}.md`);
  }

  for (const s of seq) if (s.mark && !open.includes(s.mark) && !gated.includes(s.mark)) fail(`${s.mark} is neither an open nor a fixed mark`);
  const always = seq.filter(s => s.mark && gated.includes(s.mark)).map(s => ({ mark: s.mark, text: parts.get(s.mark) }));

  const setting = settingFrom(renderSrc);
  const usage = parts.get(setting.name);
  if (usage === undefined) fail(`pact/rules.md has no ${setting.name} part`);
  if (usage.split(`above ${setting.def}%`).length !== 2) fail(`the ${setting.name} part does not say "above ${setting.def}%" exactly once`);
  setting.text = usage;

  // Each installed agent, its model and effort as its file sets them, and
  // every part of the pact that names it: shown, never changed, by the page.
  const named = (text, a) => codeSpans(text).includes(a);
  const workflowTexts = [partText.workflow, ...Object.values(workflows)].join('\n');
  // The agents a configuration may set, and to what: the renderer's own lists.
  const configurable = listFrom(renderSrc, 'CONFIGURABLE_AGENTS');
  // The efforts are the renderer's; a model is any the person's Models list holds (#262 S16, S19).
  const agentChoices = { efforts: listFrom(renderSrc, 'AGENT_EFFORTS') };
  const info = (rel, name) => {
    const file = readFileSync(join(root, rel), 'utf8');
    const head = /^---\n([\s\S]*?)\n---\n/.exec(file);
    if (!head) fail(`${rel} has no frontmatter`);
    const field = k => (new RegExp(`^${k}:[ \\t]*([A-Za-z0-9._-]+)[ \\t]*$`, 'm').exec(head[1]) ?? [])[1] ?? null;
    const runs = [
      ...always.filter(a => named(a.text, name)).map(a => ({ mark: a.mark, kind: 'gated' })),
      // #262 S8: its offers in the workflow/playbooks and its row in the roster.
      ...['moves', 'workflow', 'lenses'].filter(m => named(m === 'workflow' ? workflowTexts : partText[m], name)).map(m => ({ mark: m, kind: 'part' })),
    ];
    // #262 addendum 3: the whole file, the default the page's prompt editor starts from.
    return { name, model: field('model'), effort: field('effort'), runs, configurable: configurable.includes(name), file };
  };
  const classes = agentClassesThroughRenderer(root, agentFiles.map(f => info(join('pact', 'agents', f), f.slice(0, -3))).filter(a => a.configurable));
  const agentInfo = agentFiles.map(f => ({ ...info(join('pact', 'agents', f), f.slice(0, -3)), ...(classes[f.slice(0, -3)] ?? { security: null, egress: null }) }));

  const session = sessionFrom(renderSrc);
  const compact = compactFrom(renderSrc);
  const identitySwitch = switchFrom(renderSrc, 'agent-identity');
  const managerChoice = choiceFrom(renderSrc, 'password-manager');
  const retiredSettings = retiredSettingsFrom(renderSrc);
  const data = { always, editable, setting, session, compact, identitySwitch, managerChoice, retiredSettings, workflows, parts: { marks: [...PART_MARKS], text: partText, defaults: DEFAULT_PARTS }, agents: agentInfo, agentChoices, pactText: pactText(root, src, renderSrc), harness: harnessData(root, src, renderSrc) };
  // PACT-169: the page saves against the pact's default configuration, and a builder file with base fills its parts from it.
  return { ...data, defaultConfig: defaultConfigData(root, data) };
}

// ------------------------------------------------------------ the builder file

const BUILDER_MAX = 1024 * 1024;
// The one finding a good preset's `yours` can draw; a person's own presets drop it, since it says nothing about what a preset carries.
const YOURS_NONE = 'yours lists no skills, commands or agents; the page\'s "Yours" section will say so';
const SKILL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,79}$/;
const AGENT_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const LINE_RE = /^[^\n\r]{0,300}$/;
const YOURS_RE = { skills: SKILL_NAME_RE, commands: SKILL_NAME_RE, agents: AGENT_NAME_RE };
const YOURS_MAX = 2000;
// The builder file's keys for the parts (#262), in PART_MARKS order: workflowGraph holds the workflow part's graph.
const AGENT_FILES_MAX = 32;
const AGENT_FILE_MAX = 65536;
const PART_KEYS = Object.freeze(['moves', 'tiers', 'sensitive', 'workflowGraph', 'playbooks', 'lenses', 'qualities', 'costLimits']);
// The preset the pact's default configuration is written from (#183 T4a); builder/default-config.mts takes it from here.
export const DEFAULT_PRESET_REL = 'builder/presets/level-3-full.json';

/**
 * The pact's default configuration as the page compares with it (PACT-169): the
 * text of each block it edits a part with, by mark, without the block's last
 * line break; its sensitive key or null; each workflow's text by id; and the
 * parts its preset gives, as a builder file with base fills them in. `pact`
 * is the pact data without this half.
 */
function defaultConfigData(root, pact) {
  const dir = join(root, DEFAULT_CONFIG_DIR);
  const config = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'));
  const blocks = {};
  for (const e of config.edits ?? []) {
    if (e.op !== 'replace') fail(`${DEFAULT_CONFIG_DIR}/config.json edits ${e.mark} with ${e.op}; the page compares only replace edits`);
    blocks[e.mark] = readFileSync(join(dir, 'blocks', e.file), 'utf8').replace(/\n$/, '');
  }
  const workflows = {};
  for (const w of config.workflows ?? []) workflows[w.id] = readFileSync(join(dir, 'blocks', w.file), 'utf8');
  const r = loadBuilder(join(root, DEFAULT_PRESET_REL), pact);
  if (!r.builder) fail(`the default configuration's preset is refused: ${r.refusals.join('; ')}`);
  return { blocks, sensitive: config.sensitive ?? null, workflows, parts: r.builder.ownParts };
}

/** Whether `v` holds a __proto__ key as its own, at any depth. */
function holdsProtoKey(v) {
  if (Array.isArray(v)) return v.some(holdsProtoKey);
  if (!isObject(v)) return false;
  return Object.keys(v).some(k => k === '__proto__' || holdsProtoKey(v[k]));
}

function holdsEscapedChar(v) {
  const bad = s => [...s].some(ch => { const cp = ch.codePointAt(0); return cp !== 10 && (isRefused(cp) || isInvisible(cp) || (cp >= 0xd800 && cp <= 0xdfff)); });
  if (typeof v === 'string') return bad(v);
  if (Array.isArray(v)) return v.some(holdsEscapedChar);
  if (!isObject(v)) return false;
  return Object.keys(v).some(k => bad(k) || holdsEscapedChar(v[k]));
}

const isObject = v => typeof v === 'object' && v !== null && !Array.isArray(v);
const keysOnly = (o, allowed) => Object.keys(o).every(k => allowed.includes(k));

/**
 * Read and check a builder file against the pact data `pact`. Returns
 * { builder, refusals, findings, givenParts }: `givenParts` is the part keys
 * the file holds, beside `builder`, never inside it; `builder` is the page's half of the data
 * when there are no refusals, else null. Messages name ids and fields, never
 * text taken from the file beyond an id that passed its pattern.
 */
export function loadBuilder(file, pact) {
  const refusals = [];
  const findings = [];
  const refuse = m => refusals.push(m);
  let buf;
  try {
    const st = lstatSync(file);
    if (!st.isFile()) return { builder: null, refusals: ['the builder file is not a regular file'], findings };
    if (st.size > BUILDER_MAX) return { builder: null, refusals: ['the builder file is larger than 1 MiB'], findings };
    buf = readFileSync(file);
  } catch {
    return { builder: null, refusals: ['the builder file could not be read'], findings };
  }
  // The file may have grown between the lstat and the read.
  if (buf.length > BUILDER_MAX) return { builder: null, refusals: ['the builder file is larger than 1 MiB'], findings };
  const report = new Report();
  if (scanText(buf, 'builder', report) === null) return { builder: null, refusals: ['the builder file is not clean UTF-8 text: no byte-order mark, carriage return, control or invisible character'], findings };
  let doc;
  try {
    doc = readStrictJson(buf);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    return { builder: null, refusals: [`the builder file is not strict JSON: ${e.reason}`], findings };
  }
  if (!isObject(doc)) return { builder: null, refusals: ['the builder file is not a JSON object'], findings };
  // The page binds its data as an object literal, where a __proto__ key would set an object's prototype.
  if (holdsProtoKey(doc)) return { builder: null, refusals: ['the builder file holds a __proto__ key, which the page cannot carry'], findings };
  // The scan above reads the raw bytes, where a JSON escape hides the character it decodes to, or a lone surrogate the bytes can't hold (#327).
  if (holdsEscapedChar(doc)) return { builder: null, refusals: ['the builder file holds an escaped invisible, direction-changing or control character in a key or string'], findings };
  const givenParts = PART_KEYS.filter(k => Object.hasOwn(doc, k));
  if (Object.hasOwn(doc, 'presets') || Object.hasOwn(doc, 'workflows')) refuse('presets and workflows left the builder (#262): bind a skill to a stage as a skill node in workflowGraph instead');
  else if (!keysOnly(doc, ['schema', 'title', 'yours', 'base', ...PART_KEYS, 'models', 'agentFiles', 'skills', 'settings'])) refuse(`a top-level key that is not schema, title, yours, base, ${PART_KEYS.join(', ')}, models, agentFiles, skills or settings; the pact's own text is never part of a builder file`);
  // PACT-169: with base, a part the file leaves out is the pact's default configuration's, not the pact text's.
  if (Object.hasOwn(doc, 'base') && doc.base !== 'default') refuse('base must be "default"');
  const base = doc.base === 'default';
  if (base && !pact.defaultConfig) refuse("base names the pact's default configuration, which this kit has not read");
  if (doc.schema !== 1) refuse('schema must be 1');
  if (Object.hasOwn(doc, 'title') && (typeof doc.title !== 'string' || !LINE_RE.test(doc.title) || doc.title.length > 80)) refuse('title must be one line of at most 80 characters');

  const yours = { skills: [], commands: [], agents: [] };
  if (Object.hasOwn(doc, 'yours')) {
    if (!isObject(doc.yours) || !keysOnly(doc.yours, ['skills', 'commands', 'agents'])) refuse('yours must be an object with only skills, commands and agents');
    else
      for (const kind of ['skills', 'commands', 'agents']) {
        if (!Object.hasOwn(doc.yours, kind)) continue;
        const items = doc.yours[kind];
        if (!Array.isArray(items) || items.length > YOURS_MAX) {
          refuse(`yours.${kind} must be a list of at most ${YOURS_MAX}`);
          continue;
        }
        const seen = new Set();
        items.forEach((x, i) => {
          const at = `yours.${kind} ${i + 1}`;
          if (!isObject(x) || !keysOnly(x, ['name', 'description']) || typeof x.name !== 'string' || !YOURS_RE[kind].test(x.name)) return refuse(`${at}: needs a name of ${kind === 'agents' ? 'lowercase letters, digits and hyphens' : "letters, digits, '.', '_', '-' or ':'"}, and nothing but a description beside it`);
          if (Object.hasOwn(x, 'description') && (typeof x.description !== 'string' || !LINE_RE.test(x.description))) return refuse(`${at}: description must be one line of at most 300 characters`);
          if (kind === 'agents' && pact.agents.some(a => a.name === x.name)) return refuse(`${at}: ${x.name} is one of the pact's own agents`);
          if (seen.has(x.name)) return;
          seen.add(x.name);
          yours[kind].push({ name: x.name, description: x.description ?? '' });
        });
      }
  }

  // The four parts (#262): a key the file leaves out keeps the pact's default, or with base the default configuration's (PACT-169).
  let parts = null;
  let droppedRetired = false;
  const fromBase = base && pact.defaultConfig;
  if (PART_KEYS.some(k => Object.hasOwn(doc, k)) || fromBase) {
    // The default's playbooks stand unless the file gives a workflow of its own.
    const hasPlaybooks = Object.hasOwn(doc, 'playbooks') || (fromBase && !Object.hasOwn(doc, 'workflowGraph'));
    parts = copyParts(fromBase ? pact.defaultConfig.parts : DEFAULT_PARTS);
    for (const k of PART_KEYS) if (Object.hasOwn(doc, k)) parts[k] = doc[k];
    upgradeParts(parts, { hasPlaybooks });
    // A retired agent's name goes, with a finding and a note on the page (#302).
    if (dropRetired(parts)) droppedRetired = true;
    // Tiers from the file meet the pact's workflow when it gives none, as on the page.
    reconcileTiers(parts);
    for (const f of partsProblems(parts)) (f.level === 'error' ? refusals : findings).push(`${f.part}: ${f.text}`);
    // Only a finding: a builder file never says which harnesses the person described themselves.
    if (!refusals.length) for (const [part, id] of unknownInCells(parts, pact.harness.known.map(h => h.id))) findings.push(`${part}: a cell gives ${id} its own effort, and the pact knows no harness with that id; fix the name, unless it is one of your own (harnesses.own)`);
  }
  // The Models list (#262 S19): each entry one model of the gate's shape.
  const models = Object.hasOwn(doc, 'models') ? doc.models : null;
  if (models !== null) for (const p of modelsProblems(models)) refusals.push(`models: ${p}`);

  // The skill sources (#183 T4a): the renderer's own checks, from builder/parts.mjs.
  const skills = Object.hasOwn(doc, 'skills') ? doc.skills : null;
  if (skills !== null) for (const p of skillsProblems(skills)) refusals.push(p);

  // The settings (#564): a retired setting, as a boolean, is dropped with a finding and a page note that name it; any other key or value is refused.
  let droppedRetiredSetting = '';
  if (Object.hasOwn(doc, 'settings')) {
    const retiredList = pact.retiredSettings.join(', ');
    if (!isObject(doc.settings) || !keysOnly(doc.settings, pact.retiredSettings)) refuse(`settings may hold only ${retiredList}, which the pact retired`);
    else for (const name of pact.retiredSettings) {
      if (!Object.hasOwn(doc.settings, name)) continue;
      if (typeof doc.settings[name] !== 'boolean') refuse(`settings ${name} must be true or false`);
      else droppedRetiredSetting += `${droppedRetiredSetting && ', '}${name}`;
    }
    if (droppedRetiredSetting) findings.push(`sets ${droppedRetiredSetting}, which the pact retired; the page drops it and says so`);
  }

  // The agent files (#262 addendum 4): by name, each the whole file as text.
  const agentFiles = Object.hasOwn(doc, 'agentFiles') ? doc.agentFiles : null;
  if (agentFiles !== null) {
    if (!isObject(agentFiles) || Object.keys(agentFiles).length > AGENT_FILES_MAX) refuse(`agentFiles must map at most ${AGENT_FILES_MAX} agent names to their files`);
    else
      for (const [i, [name, text]] of Object.entries(agentFiles).entries()) {
        if (!AGENT_NAME_RE.test(name)) refuse(`agentFiles entry ${i + 1} is not an agent name of lowercase letters, digits and hyphens`);
        else if (typeof text !== 'string' || !text.trim() || text.length > AGENT_FILE_MAX) refuse(`agentFiles ${name}: the file must be text of 1 to ${AGENT_FILE_MAX} characters`);
      }
  }

  // Text the page's content-policy test refuses never reaches a page.
  const POLICY_RE = /[a-z][a-z0-9+.-]*:\/\/|\bfetch\s*\(|\bimport\s*\(|\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\bdocument\s*\.\s*write/i;
  const texts = [
    ...(parts ? partsTexts(parts).map(([where, text]) => [where, '', text]) : []),
    ...(Array.isArray(models) ? models.filter(m => typeof m === 'string').map(m => ['models', '', m]) : []),
    ...['skills', 'commands', 'agents'].flatMap(k => yours[k].map(x => [`yours.${k}`, x.name, x.description])),
    ['title', '', typeof doc.title === 'string' ? doc.title : ''],
    ...(isObject(agentFiles) ? Object.entries(agentFiles).filter(([n, t]) => typeof t === 'string' && AGENT_NAME_RE.test(n)).map(([n, t]) => ['agentFiles', n, t]) : []),
  ];
  for (const [kind, id, text] of texts) if (POLICY_RE.test(text)) refuse(`${kind}${id ? ` ${id}` : ''}: holds text the page's content policy refuses (a URL, fetch(, import(, innerHTML or a document write)`);
  // In a part or an agent file, an @ followed by a path is a file import to Claude Code, which pulls that file into every session. The gate no longer refuses one (ADR 0069), so it is a finding here, never a refusal.
  const IMPORT_RE = /(^|\s)@[^\s@]/;
  for (const [kind, id, text] of texts) if (!kind.startsWith('yours') && kind !== 'models' && kind !== 'title' && IMPORT_RE.test(text)) findings.push(`${kind}${id ? ` ${id}` : ''}: holds an @ followed by a path, which Claude Code reads as a file import and loads into every session; make sure that is meant`);
  if (isObject(agentFiles) && Object.keys(agentFiles).some(n => RETIRED_AGENTS.includes(n))) {
    for (const n of RETIRED_AGENTS) delete agentFiles[n];
    droppedRetired = true;
  }
  if (droppedRetired) findings.push('names an agent the pact retired; the page takes the name out of the lens offers, lens rows, qualities and agent files, and says so');
  const listed = yours.skills.length + yours.commands.length + yours.agents.length;
  if (!listed) findings.push(YOURS_NONE);

  if (refusals.length) return { builder: null, refusals, findings, givenParts };
  return { givenParts, builder: { title: typeof doc.title === 'string' ? doc.title : '', yours, ...(parts ? { ownParts: parts } : {}), ...(models ? { ownModels: [...models] } : {}), ...(agentFiles ? { ownAgentFiles: { ...agentFiles } } : {}), ...(skills ? { ownSkills: structuredClone(skills) } : {}), ...(droppedRetired ? { droppedRetired: true } : {}), ...(droppedRetiredSetting ? { droppedRetiredSetting } : {}) }, refusals, findings };
}

/**
 * Run each part and playbook a builder file changes through the installer's
 * renderer, as replace edits or workflow playbooks, in a throwaway home folder.
 * Returns one refusal per item the renderer refuses, carrying its FAIL lines.
 */
export function partsThroughRenderer(root, parts) {
  // This trial render doesn't know the person's own harnesses, so it passes every id a cell names as one; loadBuilder reports an unknown id.
  const own = parts ? unknownInCells(parts, []).map(([, id]) => ({ id })) : [];
  return [
    ...renderThrough(root, changedParts(root, parts).map(([m, text]) => ({ id: m, mark: m, op: 'replace', text })), e => (e.mark === 'sensitive' ? { cfg: { schema: 1, sensitive: sensitiveSetting(parts), harnesses: { own } }, blocks: [] } : { cfg: { schema: 1, edits: [{ mark: e.mark, op: e.op, file: 'b.md' }] }, blocks: [['b.md', `${e.text}\n`]] }), 'part'),
    ...renderThrough(root, changedPlaybooks(root, parts), w => ({ cfg: { schema: 1, workflows: [{ id: w.id, file: w.file }] }, blocks: [[w.file, w.text]] }), 'playbook'),
  ];
}

/** Each part `parts` changes from the pact's text, as [mark, its compiled text]: a save writes each as a replace edit, and the sensitive one as the `sensitive` key. */
export function changedParts(root, parts) {
  if (!parts) return [];
  const pact = readFileSync(rulesPath(root), 'utf8');
  const compiled = compileParts(parts);
  return PART_MARKS.filter(m => m === 'sensitive' ? sensitiveChanged(parts) : !pact.includes(`<!-- pact:begin ${m} -->\n${compiled[m]}\n<!-- pact:end ${m} -->`)).map(m => [m, compiled[m]]);
}

/** Each playbook `parts` changes or adds relative to `pact/workflows/*.md`, as [{ id, file, text }]. */
export function changedPlaybooks(root, parts) {
  if (!parts) return [];
  const dir = join(root, 'pact', 'workflows');
  const shipped = new Map();
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter(n => n.endsWith('.md')).sort()) shipped.set(f.slice(0, -3), readFileSync(join(dir, f), 'utf8'));
  }
  return compilePlaybooks(parts)
    .filter(b => shipped.get(b.id) !== installedPlaybook(b.text, DEFAULT_PARTS))
    .map(b => ({ id: b.id, file: `workflow-${b.id}.md`, text: b.text }));
}

function renderThrough(root, items, makeCase, kindLabel) {
  if (!items.length) return [];
  const out = [];
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  for (const item of items) {
    const home = mkdtempSync(join(tmpdir(), 'scriptorium-check-'));
    const dest = mkdtempSync(join(tmpdir(), 'scriptorium-out-'));
    try {
      mkdirSync(join(home, '.pact', 'blocks'), { recursive: true });
      const { cfg, blocks } = makeCase(item);
      writeFileSync(join(home, '.pact', 'config.json'), `${JSON.stringify(cfg)}\n`);
      for (const [name, content] of blocks) writeFileSync(join(home, '.pact', 'blocks', name), content);
      const r = spawnSync(process.execPath, [gateScript(root, 'render'), rulesPath(root), dest, home], { encoding: 'utf8', env });
      if (r.status !== 0) {
        const fails = (r.stdout || '').split('\n').filter(l => l.startsWith('FAIL '));
        out.push(`${item.id}: the installer's renderer refuses the compiled ${kindLabel}${fails.length ? ` (${fails.join('; ')})` : ''}`);
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(dest, { recursive: true, force: true });
    }
  }
  return out;
}

/**
 * Each configurable agent's class, as the installer's renderer reports it:
 * { <name>: { security, egress } }. One render sets every one of them off its
 * file's model, and reads the AGENT lines' words.
 */
function agentClassesThroughRenderer(root, agents) {
  if (!agents.length) return {};
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const home = mkdtempSync(join(tmpdir(), 'scriptorium-agents-'));
  const dest = mkdtempSync(join(tmpdir(), 'scriptorium-out-'));
  try {
    mkdirSync(join(home, '.pact'), { recursive: true });
    const set = Object.fromEntries(agents.map(a => [a.name, { model: a.model === 'opus' ? 'sonnet' : 'opus' }]));
    writeFileSync(join(home, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, agents: set })}\n`);
    const r = spawnSync(process.execPath, [gateScript(root, 'render'), rulesPath(root), dest, home], { encoding: 'utf8', env });
    if (r.status !== 0) fail(`the installer's renderer refuses to set the configurable agents (${(r.stdout || '').split('\n').filter(l => l.startsWith('FAIL ')).join('; ')})`);
    const out = {};
    for (const m of (r.stdout || '').matchAll(/^AGENT ([a-z-]+) \S+ \S+ [0-9a-f]{64} (plain|security-set) override (local|egress)$/gm)) out[m[1]] = { security: m[2] === 'security-set', egress: m[3] === 'egress' };
    for (const a of agents) if (!out[a.name]) fail(`the installer's renderer did not report ${a.name}'s class`);
    return out;
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(dest, { recursive: true, force: true });
  }
}

/** Check a builder file fully: its own rules, then every changed part through the renderer. */
export function checkBuilder(root, file) {
  const pact = pactData(root);
  const r = loadBuilder(file, pact);
  if (r.builder) r.refusals.push(...partsThroughRenderer(root, r.builder.ownParts));
  if (r.refusals.length) r.builder = null;
  return { ...r, pact };
}

const sha256b64 = s => createHash('sha256').update(s, 'utf8').digest('base64');
const ESC_LT = `${String.fromCharCode(92)}u003c`;

/**
 * The shipped presets, by file name: each checked as a builder file, and
 * carried with only what it holds: the parts it gives, its models and its
 * agent files. The page lists what each carries before anything is taken.
 */
export function shippedPresets(root, pact, dir = join(root, PRESETS_REL)) {
  let names;
  try {
    names = readdirSync(dir).filter(n => n.endsWith('.json')).sort();
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  return names.map(name => {
    const file = join(dir, name);
    const { builder, refusals, givenParts } = loadBuilder(file, pact);
    if (!builder) fail(`the preset ${name} is refused: ${refusals.join('; ')}`);
    const parts = Object.fromEntries(givenParts.map(k => [k, builder.ownParts[k]]));
    return { id: name.slice(0, -'.json'.length), title: builder.title || name, parts, ...(builder.droppedRetiredSetting ? { droppedRetiredSetting: builder.droppedRetiredSetting } : {}), ...(builder.ownModels ? { models: builder.ownModels } : {}), ...(builder.ownAgentFiles ? { agentFiles: builder.ownAgentFiles } : {}), ...(builder.ownSkills ? { skills: builder.ownSkills } : {}) };
  });
}

// A person's own presets (#283): one fixed folder beside the kit, read only by the installed kit.
export const OWN_PRESETS_MAX = 16;
const OWN_PRESET_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.json$/;

/** `~/.pact/presets`, beside the kit, when `root` is the installed kit, else null: a clone reads no personal folder. */
export function personalPresetsDir(root) {
  return isKit(root) ? join(root, '..', 'presets') : null;
}

/**
 * A person's own presets: { presets, findings }. Each *.json in the folder is
 * checked as a builder file is, and carried with only its parts, models and
 * agent files; one that fails is left out with a finding. Never throws, and no
 * finding quotes text from inside a file; a checked file name is the one piece
 * of file-chosen text a finding carries. "Personal" and "own" name the same presets.
 */
export function personalPresets(root, pact, dir = personalPresetsDir(root)) {
  const presets = [];
  const findings = [];
  if (dir === null) return { presets, findings };
  let names;
  try {
    // A link or junction at the folder is not followed.
    if (!lstatSync(dir).isDirectory()) throw Object.assign(new Error('not a folder'), { code: 'ENOTDIR' });
    names = readdirSync(dir).filter(n => n.endsWith('.json')).sort();
  } catch (e) {
    if (e.code !== 'ENOENT') findings.push('presets: your presets folder could not be read; no presets were listed');
    return { presets, findings };
  }
  const fit = names.filter(n => OWN_PRESET_NAME_RE.test(n));
  if (fit.length !== names.length) findings.push("presets: a file in your presets folder has a name the page can't carry; it is left out");
  for (const name of fit.slice(0, OWN_PRESETS_MAX)) {
    const at = `presets/${name}`;
    let r;
    try {
      r = loadBuilder(join(dir, name), pact);
      if (r.builder) r.refusals.push(...partsThroughRenderer(root, r.builder.ownParts));
    } catch {
      findings.push(`${at}: left out: it could not be checked`);
      continue;
    }
    if (r.refusals.length) {
      findings.push(`${at}: left out: ${r.refusals.map(m => m.replace(/^the builder file /, 'the file ')).join('; ')}`);
      continue;
    }
    const b = r.builder;
    if (!r.givenParts.length && !b.ownModels && !b.ownAgentFiles && !b.ownSkills) {
      findings.push(`${at}: left out: it gives no part, models, agent files or skill sources${b.droppedRetiredSetting ? ` (its only content was ${b.droppedRetiredSetting}, which the pact retired)` : ''}`);
      continue;
    }
    for (const f of r.findings) if (f !== YOURS_NONE) findings.push(`${at}: ${f}`);
    const id = name.slice(0, -'.json'.length);
    presets.push({ id, title: b.title || id, parts: Object.fromEntries(r.givenParts.map(k => [k, b.ownParts[k]])), ...(b.droppedRetiredSetting ? { droppedRetiredSetting: b.droppedRetiredSetting } : {}), ...(b.ownModels ? { models: b.ownModels } : {}), ...(b.ownAgentFiles ? { agentFiles: b.ownAgentFiles } : {}), ...(b.ownSkills ? { skills: b.ownSkills } : {}), ...(b.droppedRetired ? { droppedRetired: true } : {}) });
  }
  const past = fit.length - OWN_PRESETS_MAX;
  if (past > 0) findings.push(`presets: ${past} more file${past === 1 ? '' : 's'} in your presets folder ${past === 1 ? 'is' : 'are'} past the limit of ${OWN_PRESETS_MAX} and ${past === 1 ? 'is' : 'are'} left out`);
  return { presets, findings };
}

/**
 * The page `html` with its own script taken from `code`, the text of
 * builder/scriptorium.mjs, its data object rebuilt from the pact and the
 * builder file, and its policy hashes recomputed.
 */
export function buildPage(root, html, builderFile = join(root, EXAMPLE_BUILDER_REL), ownPresets = [], machine = null, code = readFileSync(join(root, 'builder', 'scriptorium.mjs'), 'utf8')) {
  if (!DATA_RE.test(html)) fail('the page has no pact-data marks');
  // The page's own script is the one holding the data marks; the page script esbuild writes takes its place whole.
  const holders = [...html.matchAll(SCRIPT_RE)].filter(m => DATA_RE.test(m[1]));
  if (holders.length !== 1) fail('the page has the pact-data marks in more than one script, or outside a script');
  const [{ index, 0: whole }] = holders;
  const slot = JSON.stringify(DATA_SLOT);
  if (html.slice(0, index).includes(slot) || html.slice(index + whole.length).includes(slot)) refusePage(`the page holds the data slot ${slot} outside its own script`);
  html = `${html.slice(0, index)}<script>\n${pageCode(root, code)}</script>${html.slice(index + whole.length)}`;
  const pact = pactData(root);
  const { builder, refusals } = loadBuilder(builderFile, pact);
  if (!builder) fail(`the builder file is refused: ${refusals.join('; ')}`);
  const presets = shippedPresets(root, pact);
  // JSON inside a script: "<" is escaped, so no text can close the script or open a comment.
  const json = JSON.stringify({ ...pact, presets, ownPresets, ...builder, machine }, null, 1).replaceAll('<', ESC_LT);
  let out = html.replace(slot, () => `/* pact-data:begin */ ${json} /* pact-data:end */`);
  if (!MARK_SLOT_RE.test(out)) fail('the page has no brand-mark slot');
  out = out.replace(MARK_SLOT_RE, (_, a, b) => `${a}${markMarkup(root)}${b}`);
  // The pins are read from the template `html`, before the data went in: a builder file or preset holding mark text can't make or break a mark.
  const scripts = [...html.matchAll(SCRIPT_RE)];
  const style = STYLE_RE.exec(html);
  if (scripts.length !== 3 || !style || !CSP_RE.test(html) || (html.replace(SCRIPT_RE, '<script></script>').match(/<script\b/gi) ?? []).length !== 3) fail('the page has no pre-paint script, behaviours script, own script, style and policy meta tag, or has another script');
  if (scripts[0][1] !== VELLUM_PIN.prepaint) fail('the design-system pin: the first script must be the pre-paint snippet, exactly');
  if (scripts[0].index > html.search(/<style\b/i)) fail('the design-system pin: the pre-paint script must come before the style');
  pinnedBlock(style[1], 'bundle', false);
  pinnedBlock(scripts[1][1], 'behaviours', true);
  // The page's own script is the third, read from the built page, where the data is in.
  const own = [...out.matchAll(SCRIPT_RE)][2];
  const csp = [
    "default-src 'none'",
    `script-src ${[scripts[0][1], scripts[1][1], own[1]].map(t => `'sha256-${sha256b64(t)}'`).join(' ')}`,
    `style-src 'sha256-${sha256b64(style[1])}'`,
    "connect-src 'none'",
    "img-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  out = out.replace(CSP_RE, (_, a, __, c) => `${a}${csp}${c}`);
  return out;
}

const OVERVIEW_STYLE = 'body{font:14px/1.5 system-ui,sans-serif;margin:16px;background:#fff;color:#111}div{overflow-x:auto}table{border-collapse:collapse}th,td{border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top}td{min-width:12em;overflow-wrap:anywhere}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}}';
const escapeHtml = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/**
 * What the install would write for each harness from the configuration under
 * `home` now: { columns: [{ id, heading, ... }], names } from the
 * installer's own renderer, or { refusals }, its lines.
 */
export function overviewData(root, home = homedir()) {
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const out = mkdtempSync(join(tmpdir(), 'scriptorium-overview-'));
  try {
    const r = spawnSync(process.execPath, [gateScript(root, 'render'), rulesPath(root), out, home, join(root, ...DEFAULT_CONFIG_DIR.split('/'))], { encoding: 'utf8', env });
    if (r.status !== 0) {
      const fails = (r.stdout || '').split('\n').filter(l => l.startsWith('FAIL '));
      return { refusals: fails.length ? fails : ["the installer's renderer could not run"] };
    }
    const texts = dir => new Map(readdirSync(join(root, 'pact', dir)).filter(f => f.endsWith('.md')).sort().map(f => [f.slice(0, -3), readFileSync(join(root, 'pact', dir, f), 'utf8')]));
    const agents = texts('agents');
    // An agent the configuration sets is the renderer's own file.
    for (const name of agents.keys()) {
      const made = join(out, `agent-${name}.md`);
      if (existsSync(made)) agents.set(name, readFileSync(made, 'utf8'));
    }
    let configText = null;
    try {
      configText = readFileSync(join(home, ...CONFIG_REL.split('/')), 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') return { refusals: [`${CONFIG_REL} could not be read`] };
    }
    const known = knownHarnesses(root);
    let harnesses;
    try {
      harnesses = resolveHarnesses({ known, own: configHarnesses(configText).own, home, platform: process.platform, inWorkTree: null });
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      // The rule id alone: the sentence can hold text from the file.
      return { refusals: [`the install would refuse the harnesses in ${CONFIG_REL} (${e.rule})`] };
    }
    const workflows = texts('workflows');
    for (const f of readdirSync(out)) if (f.startsWith('workflow-')) workflows.set(f.slice('workflow-'.length, -3), readFileSync(join(out, f), 'utf8'));
    const input = { rules: readFileSync(join(out, 'CLAUDE.md'), 'utf8'), agents, commands: texts('commands'), workflows: [...workflows.values()] };
    const lib = { renderHarnesses, tierRows, Refusal };
    // A known harness goes by its known name and an own one by its id: a configured name can hold anything.
    const columns = harnesses.map(h => ({ ...acrossColumn(lib, input, h), heading: known.find(k => k.id === h.id)?.name ?? h.id }));
    return { columns, names: [...agents.keys()] };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** The across-harnesses table as a page of its own: no script, nothing loaded, and no text but models, efforts, and tier, agent and harness names. */
export function overviewPage({ columns, names }) {
  const cells = (tag, list) => list.map(c => `<${tag}>${escapeHtml(c)}</${tag}>`).join('');
  const rows = acrossRows(columns, names).map(r => `<tr><th scope="row">${escapeHtml(r.label)}</th>${cells('td', r.cells)}</tr>`);
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${sha256b64(OVERVIEW_STYLE)}'; base-uri 'none'; form-action 'none'">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>The pact across harnesses</title>',
    `<style>${OVERVIEW_STYLE}</style>`,
    '</head>',
    '<body>',
    '<h1>The pact across harnesses</h1>',
    '<p>What the install would write for each harness from this configuration.</p>',
    '<div><table>',
    `<tr><th scope="col">Setting</th>${cells('th', columns.map(c => c.heading))}</tr>`,
    ...rows,
    '</table></div>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

const FOLD = process.platform === 'win32' || process.platform === 'darwin';
/** A path's canonical form: its folder's real path joined with its name, case-folded where the file system folds case. */
function canonical(p) {
  const abs = resolve(p);
  let real;
  try {
    real = join(realpathSync.native(dirname(abs)), abs.slice(dirname(abs).length + 1));
  } catch {
    real = abs;
  }
  return FOLD ? real.toLowerCase() : real;
}

/**
 * Why a page may not be written at `out`, or null. A page carries the person's
 * own parts and lists, so it is never written inside this clone, where a
 * commit would publish it, and never over the builder file. `builder` is null
 * for --overview, which has no builder file to compare. Paths compare in
 * canonical form, so a different spelling of the same file is caught.
 * `fixed` is true only for the default path (PACT-96, ADR 0171): no --out was
 * given, so the page goes to ~/.pact/scriptorium.html. That one path is let
 * past the Claude-folder, pact-folder and new-file refusals, and
 * must be a plain file when it is there: a link, a folder or anything else is
 * refused. Every other refusal holds for it, and every refusal holds for --out.
 */
export function outProblem(root, out, builder, fixed = false) {
  const o = canonical(out);
  if (builder !== null && o === canonical(builder)) return 'must not be the builder file';
  const r = canonical(join(root, 'x')).slice(0, -1);
  if (o.startsWith(r)) return isKit(root) ? 'must be outside the builder kit' : 'must be outside this clone: a page carries your own parts and lists, so keep it out of any repo';
  // The Claude home folder, as each of its spellings, the pact folder, and any
  // .claude or .pact folder (#203, S6).
  const homes = [process.env.CLAUDE_CONFIG_DIR, join(homedir(), '.claude'), join(homedir(), '.pact'), ...(isKit(root) ? [join(root, '..')] : [])].filter(Boolean).map(h => canonical(join(h, 'x')).slice(0, -1));
  const sep = r.slice(-1);
  if (!fixed && (homes.some(h => o.startsWith(h)) || o.split(sep).slice(0, -1).some(seg => seg === '.claude' || seg === '.pact'))) return 'must be outside the Claude home folder and any .claude or .pact folder';
  // A git work tree: the page's folder, or one above it, holds a .git entry. Walked from the real path, so a link into a repo is caught.
  for (let d = dirname(o); ; d = dirname(d)) {
    if (existsSync(join(d, '.git'))) return 'must be outside any git work tree: a page carries your own parts and lists, so keep it out of any repo';
    if (dirname(d) === d) break;
  }
  if (fixed) {
    // lstat, so a link is seen as a link: the page is only ever replaced where a plain file stands.
    let st = null;
    try {
      st = lstatSync(out);
    } catch (e) {
      if (e.code !== 'ENOENT') return `cannot be read (${e.code || 'error'})`;
    }
    return st && !st.isFile() ? 'is not a plain file (a link, a folder or something else stands there): move it away' : null;
  }
  if (existsSync(out)) return 'must be a new file: the page is never written over an existing one';
  return null;
}

/** The fixed path of the page a run with no --out writes: ~/.pact/scriptorium.html (PACT-96, ADR 0171). No environment variable moves it. */
export const defaultOut = () => join(homedir(), '.pact', 'scriptorium.html');

/**
 * Writes `text` at `out`, replacing a page already there: to a temporary file in
 * the same folder first, then renamed over it, so a failed write leaves the old
 * page whole and a link planted after the check is replaced, never followed.
 */
function replaceFile(out, text) {
  mkdirSync(dirname(out), { recursive: true });
  const tmp = join(dirname(out), `.scriptorium-${process.pid}-${createHash('sha256').update(`${Date.now()}${Math.random()}`).digest('hex').slice(0, 12)}.tmp`);
  try {
    writeFileSync(tmp, text, { flag: 'wx' });
    renameSync(tmp, out);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

// The next steps the builder's refusals name (PACT-209): fixed words on a NEXT: line after the REFUSE lines.
export const NEXT_FOR = Object.freeze({
  check: 'NEXT: fix each thing the REFUSE lines name in the builder file or preset, then run the check again.',
  path: 'NEXT: give a page path the REFUSE line allows (a new file outside the repository, in a folder that exists), then run again.',
  write: "NEXT: check that the page's folder may be written and has room, then run again.",
  node: `NEXT: update Node to ${NODE_FLOOR} or later and run the builder again.`,
  deps: DEPS_NEXT,
  pageScript: 'NEXT: fix what the REFUSE line names in builder/scriptorium.mjs or a module it imports, then run the builder again.',
});

function printCheck(name, r) {
  for (const m of r.refusals) process.stdout.write(`REFUSE ${m}\n`);
  for (const m of r.findings) process.stdout.write(`FINDING ${m}\n`);
  if (r.refusals.length) process.stdout.write(`${NEXT_FOR.check}\n`);
  process.stdout.write(`RESULT: ${r.refusals.length ? 'refused' : 'pass'} (${name}: ${r.refusals.length} refusal${r.refusals.length === 1 ? '' : 's'}, ${r.findings.length} finding${r.findings.length === 1 ? '' : 's'})\n`);
}

/** `--overview <file>`: the across-harnesses page for this machine's configuration. It installs nothing. */
function writeOverview(root, file) {
  const refuse = (why: string, next: string = NEXT_FOR.check) => {
    process.stdout.write(`REFUSE ${why}\n${next}\n`);
    process.exitCode = 1;
  };
  const why = outProblem(root, file, null);
  if (why) return refuse(`--overview ${why}`, NEXT_FOR.path);
  const data = overviewData(root);
  if (data.refusals) return data.refusals.forEach(r => refuse(r));
  try {
    // Past the refusals above, data holds the columns.
    writeFileSync(resolve(file), overviewPage(data as { columns: any, names: string[] }), { flag: 'wx' });
  } catch (e) {
    return refuse(`the page could not be written (${e.code || 'error'})`, NEXT_FOR.write);
  }
  process.stdout.write(`WROTE ${resolve(file)}\n`);
  process.stdout.write('NOTE the page holds your model names and tier names in plain text: you may delete the file when you are done with it\n');
}

function main(argv) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const page = join(root, PAGE_REL);
  const usage = () => {
    process.stdout.write(`usage: node builder/${basename(fileURLToPath(import.meta.url))} [--check] | --builder <file> [--check | --out <page> | --texts] | --overview <page>\nNEXT: run it again with the options the usage line shows.\n`);
    process.exitCode = 2;
  };
  if (nodeTooOld(process.versions.node)) {
    process.stdout.write(`REFUSE this is Node ${process.versions.node}; the builder needs Node ${NODE_FLOOR} or later\n${NEXT_FOR.node}\n`);
    process.exitCode = 1;
    return;
  }
  // The strict JSON reader and the renderer's diff load these (PACT-294): a kit without them stops here, with the step that installs them.
  for (const name of ['jsonc-parser', 'diff']) depsRequire(name);
  inBundlerEnv(root, () => depsRequire('esbuild-wasm'));
  const opts = { check: false, builder: null, out: null, texts: false, overview: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--check') opts.check = true;
    else if (argv[i] === '--texts') opts.texts = true;
    else if (argv[i] === '--builder' && argv[i + 1]) opts.builder = argv[(i += 1)];
    else if (argv[i] === '--out' && argv[i + 1]) opts.out = argv[(i += 1)];
    else if (argv[i] === '--overview' && argv[i + 1]) opts.overview = argv[(i += 1)];
    else return usage();
  }
  if (opts.overview !== null) return opts.check || opts.builder || opts.out || opts.texts ? usage() : writeOverview(root, opts.overview);

  if (!opts.builder) {
    if (opts.out || opts.texts) return usage();
    if (isKit(root)) {
      process.stdout.write('REFUSE the builder kit never rebuilds its own page\nNEXT: give --builder <file>, with --check or --out <page>, and run again.\n');
      process.exitCode = 1;
      return;
    }
    const r = checkBuilder(root, join(root, EXAMPLE_BUILDER_REL));
    if (opts.check) printCheck(EXAMPLE_BUILDER_REL, r);
    if (!r.builder) {
      if (!opts.check) printCheck(EXAMPLE_BUILDER_REL, r);
      process.exitCode = 1;
      return;
    }
    const now = readFileSync(page, 'utf8');
    const next = buildPage(root, now);
    if (opts.check) {
      if (next !== now) {
        process.stdout.write(`${PAGE_REL} is out of date: run node builder/build.mts\n`);
        process.exitCode = 1;
      } else process.stdout.write(`${PAGE_REL} is up to date\n`);
      return;
    }
    if (next !== now) writeFileSync(page, next);
    process.stdout.write(next !== now ? `${PAGE_REL} rebuilt\n` : `${PAGE_REL} already up to date\n`);
    return;
  }

  if ([opts.check, opts.out, opts.texts].filter(Boolean).length > 1) return usage();
  // With no --out, the page goes to its fixed path, replacing the last one (PACT-96, ADR 0171).
  const fixed = !opts.check && !opts.out && !opts.texts;
  if (fixed) opts.out = defaultOut();
  const r = checkBuilder(root, opts.builder);
  // A person's own presets are read once per run, and never by --texts (#283).
  const own = r.builder && !opts.texts ? personalPresets(root, r.pact) : { presets: [], findings: [] };
  r.findings.push(...own.findings);
  printCheck('builder file and presets', r);
  // One plain line per preset the page carries, so a session can match what it read against what was written.
  for (const p of own.presets) process.stdout.write(`LISTED presets/${p.id}.json\n`);
  if (!r.builder) {
    process.exitCode = 1;
    return;
  }
  if (opts.check) return;
  // Each part the file changes, as the page saves it: the block a save writes is this text and a line break (#203, S6).
  if (opts.texts) {
    const changed = changedParts(root, r.builder.ownParts);
    const playbooks = changedPlaybooks(root, r.builder.ownParts);
    if (!changed.length && !playbooks.length) process.stdout.write('TEXTS none: the file changes no part\n');
    for (const [m, text] of changed) process.stdout.write(`TEXT ${m}\n${text}\nEND ${m}\n`);
    for (const w of playbooks) {
      const body = w.text.endsWith('\n') ? w.text.slice(0, -1) : w.text;
      process.stdout.write(`TEXT workflow-${w.id}\n${body}\nEND workflow-${w.id}\n`);
    }
    return;
  }
  const why = outProblem(root, opts.out, opts.builder, fixed);
  if (why) {
    process.stdout.write(`REFUSE ${fixed ? 'the page path' : '--out'} ${why}\n${NEXT_FOR.path}\n`);
    process.exitCode = 1;
    return;
  }
  // Only the page at its fixed path is the person's own, so only writing it reads their pact folder.
  const machine = fixed ? machineData(homedir(), root) : null;
  for (const m of machine?.findings ?? []) process.stdout.write(`FINDING ${m}\n`);
  const html = buildPage(root, readFileSync(page, 'utf8'), opts.builder, own.presets, machine?.data ?? null);
  try {
    if (fixed) replaceFile(resolve(opts.out), html);
    else writeFileSync(resolve(opts.out), html, { flag: 'wx' });
  } catch (e) {
    process.stdout.write(`REFUSE the page could not be written (${e.code || 'error'})\n${NEXT_FOR.write}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`WROTE ${resolve(opts.out)}\n`);
  process.stdout.write(fixed
    ? 'NOTE the page sits in your pact folder, beside your builder file, and holds the same lists in plain text, with every preset listed from your presets folder and any agent files, your agent and harness settings and which harness folders were found: you may delete the file when you are done with it\n'
    : 'NOTE the page holds your lists, every preset listed from your presets folder and any agent files in plain text: you may delete the file when you are done with it\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    // A package the strict JSON reader needs would not load (PACT-294): say so and how to install it.
    if (e instanceof PageRefused) process.stdout.write(`REFUSE ${e.message}\n${NEXT_FOR.pageScript}\n`);
    else if (e instanceof DepsMissing) process.stdout.write(`REFUSE ${e.message}\n${NEXT_FOR.deps}\n`);
    else throw e;
    process.exitCode = 1;
  }
}
