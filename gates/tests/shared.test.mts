// The shared gate module (#91): the strict JSON reader, the text scanner, the
// safe-path test, the name filter, the report and refusal types and the marker
// pattern live in gates/shared.mts, the strict JSON reader in
// gates/strict-json.mts (PACT-320), and seam A and the renderer hold no copy of
// their own. So do the lists the installer and the builder share with them (PACT-450).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import * as shared from '../shared.mts';
import * as strictJson from '../strict-json.mts';
import { moduleFiles } from './gate-files.mts';
import { GATE, REPO } from './text.mts';

const SHARED = join(GATE, 'shared.mts');
const STRICT_JSON = join(GATE, 'strict-json.mts');
// What gates/strict-json.mts holds; the rest of MOVED is gates/shared.mts's.
const IN_STRICT_JSON = ['readStrictJson'];
const USERS = ['seam-a.mts', 'render.mts'];

// Every piece that moved, by its declared name.
const MOVED = [
  // the text scanner
  'MAX_BYTES',
  'CHARACTER_HITS_MAX',
  'DEFAULT_IGNORABLE_RE',
  'isInvisible',
  'isRefused',
  'scanText',
  // the strict JSON reader
  'JSON_DEPTH_MAX',
  'readStrictJson',
  // the safe-path test and the name filter
  'SEGMENT_RE',
  'safePath',
  'shown',
  // the report and refusal types
  'Report',
  'Refused',
  // the marker pattern
  'MARKER_RE',
];
// The lists, values and patterns the installer, seam A, the renderer and the builder share (PACT-450).
const LISTS = [
  'DEFAULT_COMMANDS',
  'PACT_COMMANDS',
  'PACT_TOOLS',
  'PACT_MODULES',
  'SEARCH_FILES',
  'PACT_HOOKS',
  'HOOK_SWITCH',
  'GUARD_SCRIPTS',
  'REVIEW_REL',
  'REVIEW_DEST',
  'REVIEW_DIAGRAMS_REL',
  'REVIEW_DIAGRAMS_DEST',
  'POSTING_REL',
  'POSTING_DEST',
  'TREE_CHECK_REL',
  'TREE_CHECK_DEST',
  'WORK_RENDER',
  'WORK_DEST',
  'HARNESS_ID_RE',
  'BANNED_SETTINGS',
  'RETIRED_AGENTS',
  'AGENT_NAMES',
  'AGENT_EFFORTS',
  'AGENT_MODEL_RE',
  'RETIRED_SETTINGS',
  'USAGE_PAUSE_DEFAULT',
  'AUTO_COMPACT_DEFAULT',
  'AUTO_COMPACT_MIN',
  'AUTO_COMPACT_MAX',
  'AUTO_COMPACT_STEP',
  'SKILL_REPO_RE',
  'SKILL_COMMIT_RE',
  'SKILL_SEGMENT_RE',
  'SKILL_PATHS_MAX',
  'WORKFLOWS_MAX',
  'BUILDER_KIT',
  'BUILDER_KIT_PATTERNS',
  'inKit',
];
MOVED.push(...LISTS);
// What the renderer declares and the page's build imports from it.
const RENDERER_LISTS = ['OPEN_MARKS', 'EDITABLE', 'MARK_ALIASES', 'SETTINGS', 'MANAGER_LABELS', 'TOOL_PARTS', 'IDENTITY_PART', 'USAGE_TEMPLATE', 'SESSION_TEMPLATE'];
// The names looked for in the scripts below. SEGMENT_RE is left out, since harnesses.mts has its own.
const SHARER_NAMES = [...LISTS, 'JSON_DEPTH_MAX', 'PINNED', 'SENSITIVE_OWN'];
// The other scripts that use the lists.
const SHARERS = [...moduleFiles(GATE, 'install').map(p => `gates/${basename(p)}`), 'gates/harnesses.mts', 'gates/harness-render.mts', 'builder/build.mts', 'builder/parts.mjs', 'builder/scriptorium.mjs'];

/** The names among `names` that `text` declares at its top level: its own copies. */
function ownCopies(text, names = MOVED) {
  return names.filter(name => new RegExp(`^(?:export\\s+)?(?:async\\s+)?(?:function\\*?|class|const|let|var)\\s+${name}\\b`, 'm').test(text));
}

test('the shared module exports every moved piece', () => {
  for (const name of MOVED) assert.ok(Object.hasOwn(IN_STRICT_JSON.includes(name) ? strictJson : shared, name), `${name} is not exported`);
});

test('the shared module and the strict JSON reader declare every moved piece themselves', () => {
  assert.deepEqual(ownCopies(readFileSync(SHARED, 'utf8')), MOVED.filter(n => !IN_STRICT_JSON.includes(n)));
  assert.deepEqual(ownCopies(readFileSync(STRICT_JSON, 'utf8')), IN_STRICT_JSON);
});

// A user's own files: the module, and its core once it has one (#155).
const own = file => moduleFiles(GATE, file.slice(0, -'.mjs'.length));

for (const file of USERS) {
  test(`${file} holds no copy of a moved piece`, () => {
    for (const p of own(file)) assert.deepEqual(ownCopies(readFileSync(p, 'utf8')), [], p);
  });
}

/** What `text` passes on from another script: each `export ... from`, whatever it names, and each listed name an `export { ... }` holds. */
function passedOn(text) {
  const names = [...text.matchAll(/^export\s*\{([^}]*)\}/gm)].flatMap(m => m[1].split(',').map(n => n.trim().split(/\s+/)[0]));
  const listed = [...MOVED, ...SHARER_NAMES, ...RENDERER_LISTS];
  return [...names.filter(n => listed.includes(n)), ...(text.match(/^export\s*(?:\*|\{[^}]*\}\s*from\b)/gm) ?? [])];
}

test('the installer and the builder hold no copy of a shared list, and no script passes one on', () => {
  const read = rel => readFileSync(join(REPO, rel), 'utf8');
  for (const rel of SHARERS) assert.deepEqual(ownCopies(read(rel), SHARER_NAMES), [], rel);
  for (const rel of [...SHARERS, 'gates/seam-a-core.mts', 'gates/render-core.mjs']) assert.deepEqual(passedOn(read(rel)), [], rel);
  assert.deepEqual(ownCopies(read('builder/build.mts'), RENDERER_LISTS), []);
  // Bad cases: a copy planted back into the install, and a list passed on.
  const core = read('gates/install-core.mts');
  assert.deepEqual(ownCopies(`${core}\nexport const PACT_TOOLS = Object.freeze(['poster']);\n`, SHARER_NAMES), ['PACT_TOOLS']);
  for (const line of ['export { PACT_TOOLS };', 'export { PACT_TOOLS as tools };', 'export { SETTINGS };', "export { SETTINGS } from './render-core.mjs';", "export { RETIRED } from './harnesses.mts';", "export * from './shared.mts';", "export * as shared from './shared.mts';"]) assert.notDeepEqual(passedOn(`${core}\n${line}\n`), [], line);
});

test('bad case: a copy planted back into seam A is caught', () => {
  const planted = `${readFileSync(join(GATE, 'seam-a.mts'), 'utf8')}\nfunction scanText(buf) {\n  return buf;\n}\nconst MAX_BYTES = 1;\n`;
  assert.deepEqual(ownCopies(planted), ['MAX_BYTES', 'scanText']);
});

// PACT-450: the values that no other test here holds, written out.
test('the shared values with no other check are the fixed ones', () => {
  assert.deepEqual(shared.PACT_MODULES, { keystore: ['signet', 'linear-app'], args: ['poster', 'cleaner', 'signet', 'linear-app'], program: ['cleaner', 'signet', 'linear-app'] });
  assert.deepEqual(shared.SEARCH_FILES, ['search-mcp', 'program']);
  assert.equal(shared.WORK_DEST, '.pact/work.md');
  assert.equal(shared.WORKFLOWS_MAX, 12);
  assert.match('m'.repeat(128), shared.AGENT_MODEL_RE);
  assert.deepEqual(shared.BUILDER_KIT, ['builder/build.mjs', 'builder/default-config.mjs', 'builder/parts.mjs', 'builder/save-core.mjs', 'builder/save.mjs', 'builder/scriptorium.html', 'builder/scriptorium.mjs', 'pact/rules.source.md', 'docs/brand/scriptorium/scriptorium-mark.svg', 'examples/pact-config/builder.json', 'gates/harness-render.mjs', 'gates/harnesses.mjs', 'gates/install-core.mjs', 'gates/render-core.mjs', 'gates/render.mjs', 'gates/shared.mjs', 'gates/strict-json.mjs', 'harnesses/known.json', 'pact/deps-load.mjs', 'pact/guard/env-glob.mjs', 'pact/guard/github-commands.mjs']);
  assert.equal(shared.BUILDER_KIT_PATTERNS.length, 9, 'NEXT: give a new pattern a path it takes and one it refuses, below.');
  assert.ok(Object.isFrozen(shared.BUILDER_KIT) && Object.isFrozen(shared.BUILDER_KIT_PATTERNS));
  for (const id of ['claude', 'a', 'a-1', 'a'.repeat(32)]) assert.match(id, shared.HARNESS_ID_RE);
  for (const id of ['', '1a', '-a', 'A', 'a.b', 'a/b', 'a_b', 'a'.repeat(33), 'a\n']) assert.doesNotMatch(id, shared.HARNESS_ID_RE);
  for (const rel of ['pact/agents/a.md', 'pact/commands/a.md', 'pact/workflows/a.md', 'pact/review.md', 'pact/posting.md', 'pact/settings.overlay.json', 'builder/presets/a.json', 'builder/default-config/config.json', 'builder/default-config/blocks/a.md']) assert.ok(shared.inKit(rel), rel);
  for (const rel of ['pact/agents/a/b.md', 'pact/commands/a/b.md', 'pact/workflows/a/b.md', 'builder/presets/a/b.json', 'builder/default-config/blocks/a/b.md', 'pact/tree-check.md', 'pact/tools/a.mjs', 'gates/install.mjs', 'builder/default-config/a.json']) assert.ok(!shared.inKit(rel), rel);
});

const importLines = file => readFileSync(file, 'utf8')
  .split('\n')
  .filter(l => /^\s*import\b/.test(l) || /\bimport\s*\(|\brequire\s*\(/.test(l));

// PACT-320: the Scriptorium page bundles gates/shared.mts, so it loads nothing.
test('the shared module loads nothing', () => {
  assert.deepEqual(importLines(SHARED), []);
});

test("the strict JSON reader loads only the pact's package loader and the shared module", () => {
  for (const line of importLines(STRICT_JSON)) assert.match(line, /^import \{[A-Za-z0-9_, ]+\} from '(?:\.\.\/pact\/deps-load\.mts|\.\/shared\.mts)';$/, line);
});
