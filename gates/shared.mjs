// The gate's shared pieces (#91), imported by seam-a.mjs and pact-text.mjs:
// the text scanner, the safe-path test, the name
// filter, the report and refusal types, the structure patterns and the marker
// parser. One copy, so every gate module reads a file the same way.
//
// The strict JSON reader is gates/strict-json.mjs, so this module, which the
// Scriptorium page bundles, loads no package (PACT-320).
//
// Nothing here runs on import, and nothing here echoes a file's content.
// Node 24.15 or later, ESM, no imports.

// The lowest Node the pact takes. gates/install.mjs, which imports only node:
// built-ins, holds an equal copy, held to this one by package.test.mts.
const NODE_FLOOR = '24.15';
/** Whether a Node version, such as `24.3.0`, is below the floor. @param {string} version */
function nodeTooOld(version) {
  const [major, minor] = version.split('.').map(Number);
  const [least, leastMinor] = NODE_FLOOR.split('.').map(Number);
  return major < least || (major === least && minor < leastMinor);
}

const MAX_BYTES = 1024 * 1024;
const CHARACTER_HITS_MAX = 20;

// The pact's own commands (#203, PACT-141), each a file pact/commands/<name>.md
// that installs under commands/pact/<name>.md (or skills/pact-<name>/).
// DEFAULT_COMMANDS install on by default (disableable via commandsOff, except
// scriptorium); make-it-so stays opt-in via commands. Seam A and the renderer
// read this list; the install keeps an equal copy held by a test.
// Adding a name is a change to gate code, so it needs a bad case (AGENTS.md).
const DEFAULT_COMMANDS = Object.freeze(['help', 'scriptorium', 'scry', 'finis', 'decipher', 'trace', 'banish', 'chronicle', 'inscribe', 'winnow', 'augur']);
const PACT_COMMANDS = Object.freeze([...DEFAULT_COMMANDS, 'make-it-so']);
// The pact's own tools (#280), each a file pact/tools/<name>.mjs that
// installs to pact/tools/<name>.mjs only when the configuration's tools list
// names it: off by default. Seam A and the renderer read this one list; the
// install keeps its own copy (install-core.mjs), held to this one by a test.
// Adding a name is a change to gate code, so it needs a bad case (AGENTS.md).
// linear-app is on the list too, and the tools list turns it on.
const PACT_TOOLS = Object.freeze(['poster', 'cleaner', 'clef', 'signet', 'linear-app']);
// The modules that pact tools load, each a file pact/tools/<name>.mjs
// that is never a tools-list name: it installs to .pact/tools/<name>.mjs
// whenever a tool named for it installs. The install keeps its own copy
// (install-core.mjs), held to this one by a test.
const PACT_MODULES = Object.freeze({ keystore: Object.freeze(['signet', 'linear-app']), args: Object.freeze(['poster', 'cleaner', 'signet', 'linear-app']), program: Object.freeze(['cleaner', 'signet', 'linear-app']) });
// The files of Antigravity's search server (PACT-368): they install to .pact/tools/ while a harness takes the search part.
// The install keeps its own copy (install-core.mjs), held to this one by a test.
const SEARCH_FILES = Object.freeze(['search-mcp', 'program']);
// The cleaner's deny rules (#438 S2.3), for the builder page to show (#464 T8).
// The install keeps its own copy (install-core.mjs), which it acts on, held to
// this one by a test.
const CLEANER_PATTERNS = ['git worktree remove *', 'git * worktree remove *', 'git branch -d *', 'git * branch -d *', 'git branch -D *', 'git * branch -D *', 'git branch --delete *', 'git * branch --delete *'];
const CLEANER_DENY = Object.freeze([...CLEANER_PATTERNS.map(p => `Bash(${p})`), ...CLEANER_PATTERNS.map(p => `PowerShell(${p})`)]);
// The cleaner's ask rules (#523 S3b), for the builder page to show: one pattern for each ending the tool can have,
// with a wildcard on every side, in its Bash and PowerShell forms. The install keeps its own copy (install-core.mjs), held to this one by a test.
const CLEANER_ASK_PATTERNS = ['*cleaner.mjs*remove*--override*', '*cleaner.mts*remove*--override*'];
const CLEANER_ASK = Object.freeze([...CLEANER_ASK_PATTERNS.map(p => `Bash(${p})`), ...CLEANER_ASK_PATTERNS.map(p => `PowerShell(${p})`)]);
// The builder kit (#203 S6; #262): what the builder reads, installed under
// pact/builder/ in the repo's own layout whenever /scriptorium installs. Seam
// A reads this copy; the install keeps its own (install-core.mjs), held to
// this one by a test. The rules source is the staged, unrendered rules file,
// copied by the install; the agents and the presets go by pattern.
const BUILDER_KIT = Object.freeze(['builder/build.mjs', 'builder/default-config.mjs', 'builder/parts.mjs', 'builder/scriptorium.html', 'builder/scriptorium.mjs', 'pact/rules.source.md', 'docs/brand/scriptorium/scriptorium-mark.svg', 'examples/pact-config/builder.json', 'gates/harness-render.mjs', 'gates/harnesses.mjs', 'gates/install-core.mjs', 'gates/render-core.mjs', 'gates/render.mjs', 'gates/shared.mjs', 'gates/strict-json.mjs', 'harnesses/known.json', 'pact/deps-load.mjs', 'pact/guard/env-glob.mjs', 'pact/guard/github-commands.mjs']);
const BUILDER_KIT_PATTERNS = Object.freeze([/^pact\/agents\/[^/]+\.md$/, /^pact\/commands\/[^/]+\.md$/, /^pact\/workflows\/[^/]+\.md$/, /^pact\/review\.md$/, /^pact\/posting\.md$/,/^pact\/settings\.overlay\.json$/, /^builder\/presets\/[^/]+\.json$/, /^builder\/default-config\/config\.json$/, /^builder\/default-config\/blocks\/[^/]+\.md$/]);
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

// ---------------------------------------------------------------- the safe-path test

function safePath(rel) {
  return rel.split('/').every(s => SEGMENT_RE.test(s) && s !== '.' && s !== '..' && !s.endsWith('.'));
}

// ---------------------------------------------------------------- markers

const MARKER_RE = /^ *<!-- pact:(begin|end) ([a-z][a-z0-9-]*) -->$/;

// ---------------------------------------------------------------- a table cell's model and effort

const CELL_RE = /^([^,]+), ([a-z]+)(?: *\(([^()]*)\))?$/;
const CELL_APP_RE = /^ *([a-z][a-z0-9-]{0,31}) *: *([a-z]+) *$/;

/**
 * A cell holding `<model>, <effort>`, with any harness's own effort in brackets
 * after it (PACT-376): `executor model, medium (claude: low)`. `apps` is
 * [[harness id, effort], ...] as written. Null for any other text, an effort
 * outside `efforts` or an id given twice. The model is the caller's to check.
 * @param {unknown} text
 * @param {readonly string[]} efforts
 * @returns {{ model: string, effort: string, apps: [string, string][] } | null}
 */
function parseChoice(text, efforts) {
  const m = typeof text === 'string' ? CELL_RE.exec(text) : null;
  if (!m || !efforts.includes(m[2])) return null;
  /** @type {[string, string][]} */
  const apps = [];
  for (const entry of m[3] === undefined ? [] : m[3].split(',')) {
    const a = CELL_APP_RE.exec(entry);
    if (!a || !efforts.includes(a[2]) || apps.some(([id]) => id === a[1])) return null;
    apps.push([a[1], a[2]]);
  }
  return { model: m[1], effort: m[2], apps };
}

/** Writes a cell from { model, effort, apps }; `parseChoice` reads it back. */
function choiceText({ model, effort, apps }) {
  return `${model}, ${effort}${apps.length ? ` (${apps.map(([id, e]) => `${id}: ${e}`).join(', ')})` : ''}`;
}

// ---------------------------------------------------------------- the sensitive-work list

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

/** The pact's own sensitive list and route, as config.json's `sensitive` key holds them (PACT-155). */
const SENSITIVE_OWN = Object.freeze({ items: Object.freeze(['auth', 'crypto', 'data migrations']), tier: 'Thorough', plan: 'planning model, high', build: 'executor model, medium', stage: 'Test' });
const SENSITIVE_LEAD = '**Sensitive work:**';
// Stays under a saved edit that replaces or removes the paragraph, so none drops a project's labels.
const SENSITIVE_PROJECT_LINE = 'Labels under "Sensitive work" in the project\'s instructions count as sensitive work.';

/**
 * The sensitive work paragraph a workflow file carries above its stage table
 * (PACT-374): one line, and the one home of its wording. Software Delivery's
 * table shows the route's models and the stage of the later offer.
 * @param {{ items: readonly string[], tier: string }} setting
 */
function sensitiveParagraph(setting) {
  return `${SENSITIVE_LEAD} ${listJoin(setting.items)}, and any label under "Sensitive work" in the project's instructions. It means work directly on them, not work that only touches them. When the work matches, say which label and why in the tier proposal, and recommend the sensitive route, at the ${setting.tier} tier.`;
}

// The owner's own paragraph may be a list item, or hold its colon outside the bold.
const SENSITIVE_LEAD_RE = /^\s*(?:[-*+]\s+)?\*\*Sensitive work(?::\*\*|\*\*:)/;
const TABLE_RULE_RE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** The numbers of the lines in a closed code fence. An approximation: a fence on a list marker's own line is missed. */
function fencedLines(lines) {
  const fenced = new Set();
  for (let i = 0; i < lines.length; i++) {
    const mark = /^\s*(`{3,}(?=[^`]*$)|~{3,})/.exec(lines[i])?.[1];
    if (!mark) continue;
    const end = lines.findIndex((l, j) => j > i && l.trim().length >= mark.length && [...l.trim()].every(c => c === mark[0]));
    if (end < 0) continue;
    for (; i < end; i++) fenced.add(i);
    fenced.add(end);
  }
  return fenced;
}

/**
 * Where the stage table starts: the first table with a `Sensitive route`
 * column, one outside a code fence before any other; -1 without one. A fenced
 * table still counts when it is all there is, so a misread fence never costs a
 * file its list.
 */
function routeTableAt(lines, fenced = fencedLines(lines)) {
  const tables = [...lines.keys()].filter(i => lines[i].includes('|') && lines[i].split('|').some(c => c.trim().toLowerCase() === 'sensitive route') && TABLE_RULE_RE.test(lines[i + 1] ?? ''));
  return tables.find(i => !fenced.has(i)) ?? tables[0] ?? -1;
}

/**
 * A workflow's text with the sensitive work paragraph above its stage table
 * (`routeTableAt`). Without one, the text is returned as it is. The pact's own
 * paragraph is filled with `setting`, a missing one is added, and one the owner
 * typed stays: `kept` says so.
 * `edit` is a saved edit of the `sensitive` part, which applies to the
 * paragraph. The renderer, the builder and its page share this.
 * @param {string} text
 * @param {{ items: readonly string[], tier: string } | null} [setting]
 * @param {{ op: string, lines?: string[] } | null} [edit]
 */
function fillSensitive(text, setting = null, edit = null) {
  const lines = text.split('\n');
  const fenced = fencedLines(lines);
  const table = routeTableAt(lines, fenced);
  if (table < 0) return { text, kept: false };
  // Beside a table that looks fenced, the paragraph may look fenced too.
  const at = lines.findIndex((l, i) => (fenced.has(table) || !fenced.has(i)) && SENSITIVE_LEAD_RE.test(l));
  if (at >= 0 && lines[at] !== sensitiveParagraph(SENSITIVE_OWN)) return { text, kept: true };
  const paragraph = sensitiveParagraph(setting ?? SENSITIVE_OWN);
  const block = edit?.lines ?? [];
  const want = !edit ? [paragraph] : edit.op === 'add-after' ? [paragraph, '', ...block] : edit.op === 'replace' ? [...block, '', SENSITIVE_PROJECT_LINE] : [SENSITIVE_PROJECT_LINE];
  if (at >= 0) lines.splice(at, 1, ...want);
  else lines.splice(table, 0, ...(table > 0 && lines[table - 1].trim() ? [''] : []), ...want, '');
  return { text: lines.join('\n'), kept: false };
}

/**
 * A file's bytes with each CRLF read as LF. A git clone can convert the line
 * endings of a file the pact wrote (core.autocrlf), and that is no edit
 * (PACT-446): the install compares files with their line endings set alike.
 * A carriage return anywhere else still counts.
 */
const lineFeeds = bytes => Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');

export {
  NODE_FLOOR,
  nodeTooOld,
  lineFeeds,
  parseChoice,
  choiceText,
  SENSITIVE_OWN,
  fillSensitive,
  routeTableAt,
  sensitiveParagraph,
  listJoin,
  wrap,
  DEFAULT_COMMANDS,
  PACT_COMMANDS,
  PACT_TOOLS,
  PACT_MODULES,
  SEARCH_FILES,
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
  JSON_DEPTH_MAX,
  SEGMENT_RE,
  safePath,
  shown,
  Report,
  Refused,
  MARKER_RE,
};
