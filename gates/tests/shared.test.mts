// The shared gate module (#91): the strict JSON reader, the text scanner, the
// safe-path test, the name filter, the report and refusal types and the marker
// pattern live in gates/shared.mjs, the strict JSON reader in
// gates/strict-json.mjs (PACT-320), and seam A and the renderer hold no copy of
// their own.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as shared from '../shared.mjs';
import * as strictJson from '../strict-json.mjs';
import { moduleFiles } from './gate-files.mjs';
import { GATE } from './text.mjs';

const SHARED = join(GATE, 'shared.mjs');
const STRICT_JSON = join(GATE, 'strict-json.mjs');
// What gates/strict-json.mjs holds; the rest of MOVED is gates/shared.mjs's.
const IN_STRICT_JSON = ['readStrictJson'];
const USERS = ['seam-a.mjs', 'render.mjs'];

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

/** The moved names `text` declares at its top level: its own copies. */
function ownCopies(text) {
  return MOVED.filter(name => new RegExp(`^(?:export\\s+)?(?:async\\s+)?(?:function\\*?|class|const|let|var)\\s+${name}\\b`, 'm').test(text));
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

test('bad case: a copy planted back into seam A is caught', () => {
  const planted = `${readFileSync(join(GATE, 'seam-a.mjs'), 'utf8')}\nfunction scanText(buf) {\n  return buf;\n}\nconst MAX_BYTES = 1;\n`;
  assert.deepEqual(ownCopies(planted), ['MAX_BYTES', 'scanText']);
});

const importLines = file => readFileSync(file, 'utf8')
  .split('\n')
  .filter(l => /^\s*import\b/.test(l) || /\bimport\s*\(|\brequire\s*\(/.test(l));

// PACT-320: the Scriptorium page bundles gates/shared.mjs, so it loads nothing.
test('the shared module loads nothing', () => {
  assert.deepEqual(importLines(SHARED), []);
});

test("the strict JSON reader loads only the pact's package loader and the shared module", () => {
  for (const line of importLines(STRICT_JSON)) assert.match(line, /^import \{[A-Za-z0-9_, ]+\} from '(?:\.\.\/pact\/deps-load\.mjs|\.\/shared\.mjs)';$/, line);
});
