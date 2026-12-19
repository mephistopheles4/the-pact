// The gate's shared pieces (#91), imported by seam-a.mjs and pact-text.mjs:
// the strict JSON reader, the text scanner, the safe-path test, the name
// filter, the report and refusal types, the structure patterns and the marker
// parser. One copy, so every gate module reads a file the same way.
//
// Nothing here runs on import, and nothing here echoes a file's content.
// Node 24 or later, ESM. Imports node: built-ins, and loads the pact's npm
// packages (pact/deps, PACT-290) through depsRequire only.

import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const MAX_BYTES = 1024 * 1024;
const CHARACTER_HITS_MAX = 20;

// The pact's own commands (#203, PACT-141), each a file pact/commands/<name>.md
// that installs under commands/pact/<name>.md (or skills/pact-<name>/).
// DEFAULT_COMMANDS install on by default (disableable via commandsOff, except
// scriptorium); make-it-so stays opt-in via commands. Seam A and the renderer
// read this list; the install keeps an equal copy held by a test.
// Adding a name is a change to gate code, so it needs a bad case (AGENTS.md).
const DEFAULT_COMMANDS = Object.freeze(['help', 'scriptorium', 'scry', 'finis', 'decipher', 'trace', 'banish', 'chronicle', 'inscribe', 'winnow']);
const PACT_COMMANDS = Object.freeze([...DEFAULT_COMMANDS, 'make-it-so']);
// The pact's own tools (#280), each a file pact/tools/<name>.mjs that
// installs to pact/tools/<name>.mjs only when the configuration's tools list
// names it: off by default. Seam A and the renderer read this one list; the
// install keeps its own copy (install-core.mjs), held to this one by a test.
// Adding a name is a change to gate code, so it needs a bad case (AGENTS.md).
// linear-app is on the list too, and the tools list turns it on.
const PACT_TOOLS = Object.freeze(['poster', 'cleaner', 'clef', 'coverage', 'signet', 'linear-app']);
// The modules that pact tools load, each a file pact/tools/<name>.mjs
// that is never a tools-list name: it installs to .pact/tools/<name>.mjs
// whenever a tool named for it installs. The install keeps its own copy
// (install-core.mjs), held to this one by a test.
const PACT_MODULES = Object.freeze({ keystore: Object.freeze(['signet', 'linear-app']), args: Object.freeze(['poster', 'cleaner', 'coverage', 'signet', 'linear-app']) });
// The cleaner's deny rules (#438 S2.3), for the builder page to show (#464 T8).
// The install keeps its own copy (install-core.mjs), which it acts on, held to
// this one by a test.
const CLEANER_PATTERNS = ['git worktree remove *', 'git * worktree remove *', 'git branch -d *', 'git * branch -d *', 'git branch -D *', 'git * branch -D *', 'git branch --delete *', 'git * branch --delete *'];
const CLEANER_DENY = Object.freeze([...CLEANER_PATTERNS.map(p => `Bash(${p})`), ...CLEANER_PATTERNS.map(p => `PowerShell(${p})`)]);
// The cleaner's ask rules (#523 S3b), for the builder page to show: one pattern with a wildcard on every side,
// in its Bash and PowerShell forms. The install keeps its own copy (install-core.mjs), held to this one by a test.
const CLEANER_ASK_PATTERNS = ['*cleaner.mjs*remove*--override*'];
const CLEANER_ASK = Object.freeze([...CLEANER_ASK_PATTERNS.map(p => `Bash(${p})`), ...CLEANER_ASK_PATTERNS.map(p => `PowerShell(${p})`)]);
// The builder kit (#203 S6; #262): what the builder reads, installed under
// pact/builder/ in the repo's own layout whenever /scriptorium installs. Seam
// A reads this copy; the install keeps its own (install-core.mjs), held to
// this one by a test. The rules source is the staged, unrendered rules file,
// copied by the install; the agents and the presets go by pattern.
const BUILDER_KIT = Object.freeze(['builder/build.mjs', 'builder/default-config.mjs', 'builder/parts.mjs', 'builder/scriptorium.html', 'builder/scriptorium.mjs', 'pact/rules.source.md', 'docs/brand/scriptorium/scriptorium-mark.svg', 'examples/pact-config/builder.json', 'gate/harness-render.mjs', 'gate/harnesses.mjs', 'gate/install-core.mjs', 'gate/render-core.mjs', 'gate/render.mjs', 'gate/shared.mjs', 'harnesses/known.json', 'pact/deps-load.mjs', 'pact/guard/env-glob.mjs']);
const BUILDER_KIT_PATTERNS = Object.freeze([/^pact\/agents\/[^/]+\.md$/, /^pact\/commands\/[^/]+\.md$/, /^pact\/workflows\/[^/]+\.md$/, /^pact\/review\.md$/, /^pact\/settings\.overlay\.json$/, /^builder\/presets\/[^/]+\.json$/, /^builder\/default-config\/config\.json$/, /^builder\/default-config\/blocks\/[^/]+\.md$/]);
const inKit = rel => BUILDER_KIT.includes(rel) || BUILDER_KIT_PATTERNS.some(re => re.test(rel));
// The fixed blocks: marked parts of the rules file that no configuration edit
// can target, which the builder shows as locked clauses. Since #262 the gate
// no longer holds their words; the pact is vetted like a skill.
const PINNED = Object.freeze(['stop-and-escalate']);

const SEGMENT_RE = /^[A-Za-z0-9._-]+$/;
const JSON_DEPTH_MAX = 64;

// ---------------------------------------------------------------- output

/** A path from the stage, safe to print: anything outside the safe set becomes '?'. */
function shown(rel) {
  let s = '';
  for (const ch of rel.slice(0, 200)) s += /[A-Za-z0-9._/-]/.test(ch) ? ch : '?';
  return s;
}

class Report {
  constructor() {
    this.lines = [];
    this.failed = false;
    this.failedFiles = new Set();
  }
  fail(rule, file, line, reason) {
    this.failed = true;
    if (file) this.failedFiles.add(file);
    const where = file ? `${shown(file)}${line ? ` line ${line}` : ''}: ` : '';
    this.lines.push(`FAIL ${rule}: ${where}${reason}`);
  }
  note(rule, text) {
    this.lines.push(`NOTE ${rule}: ${text}`);
  }
  pass(rule, file) {
    this.lines.push(`PASS ${rule}: ${shown(file)}`);
  }
}

// ---------------------------------------------------------------- characters

const DEFAULT_IGNORABLE_RE = /^\p{Default_Ignorable_Code_Point}$/u;

/** Characters that change what a reader sees without being seen (as grimoire's isInvisible). */
function isInvisible(cp) {
  if (cp < 0xad) return false;
  return (
    (cp >= 0xe0000 && cp <= 0xe007f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    cp === 0x061c ||
    cp === 0x2060 ||
    cp === 0xfeff ||
    DEFAULT_IGNORABLE_RE.test(String.fromCodePoint(cp))
  );
}

/** Characters that read as a line break or a terminal command to some tool (as grimoire's isRefusedChar), and CR. */
function isRefused(cp) {
  return (cp < 0x20 && cp !== 9) || (cp >= 0x7f && cp <= 0x9f) || cp === 0x2028 || cp === 0x2029 || cp === 0xfffe || cp === 0xffff;
}

// ---------------------------------------------------------------- refusals

class Refused extends Error {
  constructor(rule, reason) {
    super(reason);
    this.rule = rule;
    this.reason = reason;
  }
}

// ---------------------------------------------------------------- the text scanner

/**
 * A checked file's text: at most 1 MiB, valid UTF-8, no byte-order mark, and
 * no control, line-separator or invisible character. Returns the text, or
 * null after recording every failure in `report`.
 */
function scanText(buf, file, report) {
  if (buf.length > MAX_BYTES) {
    report.fail('size', file, null, 'larger than 1 MiB');
    return null;
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
  } catch {
    report.fail('encoding', file, null, 'not valid UTF-8');
    return null;
  }
  if (text.charCodeAt(0) === 0xfeff) {
    report.fail('bom', file, 1, 'a byte-order mark');
    return null;
  }

  const lines = text.split('\n');
  let hits = 0;
  lines.forEach((line, i) => {
    for (const ch of line) {
      const cp = ch.codePointAt(0);
      let rule = null;
      if (isRefused(cp)) rule = ['characters', cp === 13 ? 'a carriage return' : 'a control or line-separator character'];
      else if (isInvisible(cp)) rule = ['invisible', 'an invisible or direction-changing character'];
      if (rule) {
        hits += 1;
        if (hits <= CHARACTER_HITS_MAX) report.fail(rule[0], file, i + 1, rule[1]);
        return;
      }
    }
  });
  if (hits > CHARACTER_HITS_MAX) report.fail('characters', file, null, `${hits - CHARACTER_HITS_MAX} more lines hold a refused character`);
  return hits > 0 ? null : text;
}

// ---------------------------------------------------------------- the pact's packages

// The pact's npm packages (PACT-290): Node's resolution, rooted at the first
// manifest found. In a clone or the install's stage that is pact/deps beside
// gate/; in the builder kit (~/.pact/builder/gate/) it is ~/.pact/deps, where
// the install puts them (PACT-294).
const DEPS_ROOTS = Object.freeze(['../pact/deps/package.json', '../../deps/package.json']);
const DEPS_NEXT = "NEXT: in a clone, run npm ci --prefix pact/deps --ignore-scripts --no-bin-links at the repo root; for the installed builder kit, run the pact's install dry run and apply it, which puts the packages in ~/.pact/deps. Then run again.";
/** @type {Map<string, any>} */
const depsLoaded = new Map();

/** A package would not load. Never a Refused, so no reader takes it for a fault in a file; `next` is its NEXT line. */
class DepsMissing extends Error {
  constructor(/** @type {string} */ why) {
    super(why);
    this.next = DEPS_NEXT;
  }
}

/**
 * One of the pact's npm packages, loaded once. Throws DepsMissing when no
 * manifest is found or the package won't load.
 * @param {string} name
 * @returns {any}
 */
function depsRequire(name) {
  if (depsLoaded.has(name)) return depsLoaded.get(name);
  const manifest = DEPS_ROOTS.map(rel => fileURLToPath(new URL(rel, import.meta.url))).find(f => existsSync(f));
  if (manifest === undefined) throw new DepsMissing("the pact's npm packages are not here: no pact/deps/package.json beside gate/, and no ~/.pact/deps/package.json");
  let lib;
  try {
    lib = createRequire(manifest)(name);
  } catch {
    throw new DepsMissing(`the pact's npm package ${name} would not load from the node_modules beside the manifest it found`);
  }
  depsLoaded.set(name, lib);
  return lib;
}

// ---------------------------------------------------------------- the strict JSON reader

/**
 * JSON read strictly, so every reader sees the same keys: no byte-order mark,
 * and no key twice in one object, compared after decoding its escapes and also
 * case-folded (PowerShell folds case; JSON.parse keeps the last). Throws
 * Refused with rule 'read' or 'duplicate'.
 */
function readStrictJson(buf) {
  if (buf.length > MAX_BYTES) throw new Refused('read', 'larger than 1 MiB');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
  } catch {
    throw new Refused('read', 'not valid UTF-8');
  }
  if (text.charCodeAt(0) === 0xfeff) throw new Refused('read', 'a byte-order mark');
  const notJson = () => new Refused('read', 'not valid JSON');
  // jsonc-parser walks the text as strict JSON: no comment, no trailing comma.
  // The walk holds the depth cap and the duplicate-key test; JSON.parse then
  // reads the value, the last word on numbers, strings and what follows.
  /** @type {Set<string>[]} */
  const seen = [];
  let depth = 0;
  const deeper = () => {
    if (depth > JSON_DEPTH_MAX) throw new Refused('read', 'nested too deeply');
  };
  depsRequire('jsonc-parser').visit(
    text,
    {
      onObjectBegin: () => {
        deeper();
        depth += 1;
        seen.push(new Set());
      },
      onObjectEnd: () => {
        depth -= 1;
        seen.pop();
      },
      onArrayBegin: () => {
        deeper();
        depth += 1;
      },
      onArrayEnd: () => {
        depth -= 1;
      },
      onLiteralValue: deeper,
      onObjectProperty: (/** @type {string} */ property) => {
        const k = property.toLowerCase();
        const keys = seen.at(-1);
        if (keys.has(k)) throw new Refused('duplicate', 'a key seen twice in one object (compared exactly and case-folded)');
        keys.add(k);
      },
      onComment: () => {
        throw notJson();
      },
      onError: () => {
        throw notJson();
      },
    },
    { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false },
  );
  try {
    return JSON.parse(text);
  } catch {
    throw notJson();
  }
}

// ---------------------------------------------------------------- the safe-path test

function safePath(rel) {
  return rel.split('/').every(s => SEGMENT_RE.test(s) && s !== '.' && s !== '..' && !s.endsWith('.'));
}

// ---------------------------------------------------------------- markers

const MARKER_RE = /^ *<!-- pact:(begin|end) ([a-z][a-z0-9-]*) -->$/;

// ---------------------------------------------------------------- the sensitive part

/** "a", "a and b", "a, b and c". */
function listJoin(xs) {
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** Prose wrapped at 77 columns, as the rules file is: words kept whole, single spaces. */
function wrap(text, width = 77) {
  const out = [];
  let line = '';
  for (const w of text.split(' ')) {
    if (line && line.length + 1 + w.length > width) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out.join('\n');
}

/**
 * The sensitive part's text with a person's choices in it (PACT-155), or null
 * when `text` no longer holds the pact's own choices exactly once each.
 * `setting` is config.json's `sensitive` key: { items, tier, plan, build, stage? }.
 * The renderer, the builder and its page all fill the part with this;
 * build.mjs copies it and the two helpers above into the page by their source.
 */
function fillSensitive(text, setting) {
  // "planning model, high" reads as "the planning model at high"; "my-model, high" as "my-model at high".
  const on = m => `${/^(?:planning|executor|light) model, /.test(m) ? 'the ' : ''}${m.replace(', ', ' at ')}`;
  const phrases = s => [
    `once more at ${s.stage ?? 'Test'}`,
    `${listJoin(s.items)}: ${s.tier.toLowerCase()}, ${s.plan === s.build ? `planned and built on ${on(s.plan)}` : `planned on ${on(s.plan)} and built on ${on(s.build)}`}`,
  ];
  // The choices pact/rules.md itself words.
  const own = phrases({ items: ['auth', 'crypto', 'data migrations'], tier: 'Thorough', plan: 'planning model, high', build: 'executor model, medium' });
  const mine = phrases(setting);
  let prose = text.split('\n').join(' ');
  if (own.some(o => prose.split(o).length !== 2)) return null;
  own.forEach((o, i) => (prose = prose.split(o).join(mine[i])));
  return wrap(prose);
}

export {
  fillSensitive,
  listJoin,
  wrap,
  DEFAULT_COMMANDS,
  PACT_COMMANDS,
  PACT_TOOLS,
  PACT_MODULES,
  CLEANER_ASK,
  CLEANER_DENY,
  BUILDER_KIT,
  BUILDER_KIT_PATTERNS,
  inKit,
  PINNED,
  MAX_BYTES,
  CHARACTER_HITS_MAX,
  DEFAULT_IGNORABLE_RE,
  isInvisible,
  isRefused,
  scanText,
  DEPS_NEXT,
  DEPS_ROOTS,
  DepsMissing,
  depsRequire,
  JSON_DEPTH_MAX,
  readStrictJson,
  SEGMENT_RE,
  safePath,
  shown,
  Report,
  Refused,
  MARKER_RE,
};
