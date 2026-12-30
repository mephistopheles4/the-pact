// The gate's shared pieces (#91), imported by seam-a.mts and pact-text.mjs:
// the text scanner, the safe-path test, the name
// filter, the report and refusal types, the structure patterns and the marker
// parser. One copy, so every gate module reads a file the same way.
//
// The strict JSON reader is gates/strict-json.mts, so this module, which the
// Scriptorium page bundles, loads no package (PACT-320).
//
// Nothing here runs on import, and nothing here echoes a file's content.
// Node 24.15 or later, ESM, no imports.

// The lowest Node the pact takes. gates/install.mjs, which imports only node:
// built-ins, holds an equal copy, held to this one by package.test.mts.
const NODE_FLOOR = '24.15';
/** Whether a Node version, such as `24.3.0`, is below the floor. */
function nodeTooOld(version: string) {
  const [major, minor] = version.split('.').map(Number);
  const [least, leastMinor] = NODE_FLOOR.split('.').map(Number);
  return major < least || (major === least && minor < leastMinor);
}

const MAX_BYTES = 1024 * 1024;
const CHARACTER_HITS_MAX = 20;

// The pact's own commands (#203, PACT-141), each a file pact/commands/<name>.md
// that installs under commands/pact/<name>.md (or skills/pact-<name>/).
// DEFAULT_COMMANDS install on by default (disableable via commandsOff, except
// scriptorium); make-it-so stays opt-in via commands.
// Adding a name is a change to gate code, so it needs a bad case (AGENTS.md).
const DEFAULT_COMMANDS = Object.freeze(['help', 'scriptorium', 'scry', 'finis', 'decipher', 'trace', 'banish', 'chronicle', 'inscribe', 'winnow', 'augur']);
const PACT_COMMANDS = Object.freeze([...DEFAULT_COMMANDS, 'make-it-so']);
// The pact's own tools (#280), each a file pact/tools/<name>.mjs that
// installs to pact/tools/<name>.mjs only when the configuration's tools list
// names it: off by default.
// Adding a name is a change to gate code, so it needs a bad case (AGENTS.md).
// linear-app is on the list too, and the tools list turns it on.
const PACT_TOOLS = Object.freeze(['poster', 'cleaner', 'clef', 'signet', 'linear-app', 'athanor']);
// The modules that pact tools load, each a file pact/tools/<name>.mjs
// that is never a tools-list name: it installs to .pact/tools/<name>.mjs
// whenever a tool named for it installs.
const PACT_MODULES = Object.freeze({ keystore: Object.freeze(['signet', 'linear-app']), args: Object.freeze(['poster', 'cleaner', 'signet', 'linear-app']), program: Object.freeze(['cleaner', 'signet', 'linear-app']) });
// The files of Antigravity's search server (PACT-368): they install to .pact/tools/ while a harness takes the search part.
const SEARCH_FILES = Object.freeze(['search-mcp', 'program']);
// The pact's hook scripts (#482): exactly pact/hooks/<name>.mjs, which installs to .pact/hooks/<name>.mjs only while a
// switch of its own is on: compact-handoff with the auto-compact window, usage-pause with a usage line, athanor with the
// athanor tool, and run, the one script the entries start (PACT-361), with any of them.
const PACT_HOOKS = Object.freeze(['compact-handoff', 'usage-pause', 'athanor', 'run']);
const HOOK_SWITCH = Object.freeze({ 'compact-handoff': ['compact'], 'usage-pause': ['usage'], athanor: ['athanor'], run: ['compact', 'usage', 'athanor'] });
// The shared guard's files: exactly pact/guard/<name>.mjs, which installs to .pact/guard/<name>.mjs only when a harness
// takes the guard part. Those the athanor hook reads commands with install with the athanor tool too.
const GUARD_SCRIPTS = Object.freeze(['guard', 'env-glob', 'github-commands', 'claude', 'codex', 'antigravity']);
const ATHANOR_GUARD_SCRIPTS = Object.freeze(['guard', 'env-glob', 'github-commands']);
// The files that install by exact path, each to one fixed live path: the review procedure (#261), the diagram format it
// points to, the posting procedure and the tree check (PACT-335), and the work file (PACT-382), which the install
// renders from the rules source below its pact:work line, one for every harness.
const REVIEW_REL = 'pact/review.md';
const REVIEW_DEST = '.pact/review.md';
const REVIEW_DIAGRAMS_REL = 'pact/review-diagrams.md';
const REVIEW_DIAGRAMS_DEST = '.pact/review-diagrams.md';
const POSTING_REL = 'pact/posting.md';
const POSTING_DEST = '.pact/posting.md';
const TREE_CHECK_REL = 'pact/tree-check.md';
const TREE_CHECK_DEST = '.pact/tree-check.md';
const WORK_RENDER = 'rendered/work.md';
const WORK_DEST = '.pact/work.md';
// The form of a harness's id.
const HARNESS_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
// Settings that run a command, load code or reach a tool server. Seam A refuses each by name as an object key at any
// depth of the overlay, whatever the settings allow-list says. The install leaves one it finds in the live file and
// warns about it, but for LIVE_OWN_SETTINGS. Hard-coded here so an allow-list edit cannot unban one. `hooks` left this
// list in #482: the overlay carries the pact's own hooks block, which the allow-list holds exactly, tokens included.
const BANNED_SETTINGS = Object.freeze(['mcpServers', 'statusLine', 'fileSuggestion', 'apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'otelHeadersHelper', 'enabledPlugins', 'extraKnownMarketplaces', 'enableAllProjectMcpServers', 'enabledMcpjsonServers']);
// The agents the pact retired (#302). A setting that names one is refused with a message that says so, a block or a
// project qualities list that names one draws a warning, a live agent file named for one is reported and never deleted,
// and a saved builder file loses the name when it loads. Not install-core's RETIRED, the old builders a first install
// deletes. Only these constants are ever printed.
const RETIRED_AGENTS = Object.freeze(['good-enough-lens']);
// The agents a configuration may set, the eight lenses and scout (#262 S17), and the efforts it may give one.
// Adding an agent is a spec change (AGENTS.md, Reviewing a change here).
const AGENT_NAMES = Object.freeze(['adversarial-lens', 'behaviour-lens', 'conventions-lens', 'data-lens', 'executability-lens', 'integrity-lens', 'reader-lens', 'scout', 'unstated-lens']);
const AGENT_EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']);
// Any agent model: a Claude Code alias (opus, sonnet, haiku, fable, inherit) or a full or provider model ID. One word: no
// space or line break, at most 128 characters (#262).
const AGENT_MODEL_RE = /^\S{1,128}$/;
// Skill sources (#183 T4a): the form of a source's repo, commit and path segments, and how many paths a configuration may name.
const SKILL_REPO_RE = /^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.+$)(?![A-Za-z0-9._-]*\.[Gg][Ii][Tt]$)[A-Za-z0-9._-]+$/;
const SKILL_COMMIT_RE = /^[0-9a-f]{40}$/;
const SKILL_SEGMENT_RE = /^[A-Za-z0-9._][A-Za-z0-9._-]*$/;
const SKILL_PATHS_MAX = 100;
// The settings the pact retired (#564). A key naming one, in a user or a project file, is ignored when its value is true
// or false, and refused otherwise. Only these constants are ever printed.
const RETIRED_SETTINGS = Object.freeze(['checkpoint-stops', 'setup-offer']);
// The usage pause's default, a percentage.
const USAGE_PAUSE_DEFAULT = 75;
// The auto-compact window (#482), in tokens: its default, least, most and step.
const AUTO_COMPACT_DEFAULT = 400000;
const AUTO_COMPACT_MIN = 100000;
const AUTO_COMPACT_MAX = 1000000;
const AUTO_COMPACT_STEP = 10000;
// How many workflow playbooks a configuration may add.
const WORKFLOWS_MAX = 12;
// The builder kit (#203 S6; #262): what the builder reads, installed under
// pact/builder/ in the repo's own layout whenever /scriptorium installs. Its
// gate files are the only gate files that ever install. The rules source is the
// staged, unrendered rules file, copied by the install; the agents and the
// presets go by pattern.
const BUILDER_KIT = Object.freeze(['builder/build.mjs', 'builder/default-config.mjs', 'builder/parts.mjs', 'builder/save-core.mjs', 'builder/save.mjs', 'builder/scriptorium.html', 'builder/scriptorium.mjs', 'pact/rules.source.md', 'docs/brand/scriptorium/scriptorium-mark.svg', 'examples/pact-config/builder.json', 'gates/harness-render.mjs', 'gates/harnesses.mjs', 'gates/install-core.mjs', 'gates/render-core.mjs', 'gates/render.mjs', 'gates/shared.mjs', 'gates/strict-json.mjs', 'harnesses/known.json', 'pact/deps-load.mjs', 'pact/guard/github-commands.mjs']);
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
  declare lines: string[];
  declare failed: boolean;
  declare failedFiles: Set<string>;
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
  declare rule: string;
  declare reason: string;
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
 */
function parseChoice(text: unknown, efforts: readonly string[]): { model: string, effort: string, apps: [string, string][] } | null {
  const m = typeof text === 'string' ? CELL_RE.exec(text) : null;
  if (!m || !efforts.includes(m[2])) return null;
  const apps: [string, string][] = [];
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
 */
function sensitiveParagraph(setting: { items: readonly string[], tier: string }) {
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
 */
function fillSensitive(text: string, setting: { items: readonly string[], tier: string } | null = null, edit: { op: string, lines?: string[] } | null = null) {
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
  SENSITIVE_LEAD_RE,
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
  PACT_HOOKS,
  HOOK_SWITCH,
  GUARD_SCRIPTS,
  ATHANOR_GUARD_SCRIPTS,
  REVIEW_REL,
  REVIEW_DEST,
  REVIEW_DIAGRAMS_REL,
  REVIEW_DIAGRAMS_DEST,
  POSTING_REL,
  POSTING_DEST,
  TREE_CHECK_REL,
  TREE_CHECK_DEST,
  WORK_RENDER,
  WORK_DEST,
  HARNESS_ID_RE,
  BANNED_SETTINGS,
  RETIRED_AGENTS,
  AGENT_NAMES,
  AGENT_EFFORTS,
  AGENT_MODEL_RE,
  RETIRED_SETTINGS,
  USAGE_PAUSE_DEFAULT,
  AUTO_COMPACT_DEFAULT,
  AUTO_COMPACT_MIN,
  AUTO_COMPACT_MAX,
  AUTO_COMPACT_STEP,
  SKILL_REPO_RE,
  SKILL_COMMIT_RE,
  SKILL_SEGMENT_RE,
  SKILL_PATHS_MAX,
  WORKFLOWS_MAX,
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
