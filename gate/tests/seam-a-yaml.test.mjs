// PACT-290: seam A's value typing moved from hand-written YAML 1.1 rules to the
// yaml package. This holds the swap to the spec's "keeps every refusal": over a
// corpus of plain values, every value the old rules refused is still refused,
// and the values only the new reading refuses are listed, so a loosening or a
// new tightening shows here first.
import assert from 'node:assert/strict';
import test from 'node:test';
import { yamlReadsAsNonText } from '../seam-a-core.mjs';

// The rules seam A used before the swap, kept as the reference.
const YAML_WORDS = new Set(['~', 'null', 'true', 'false', 'yes', 'no', 'on', 'off', 'y', 'n']);
const YAML_NUMBER_RES = [/^\.[0-9]+$/, /^\.[0-9]+[eE][-+]?[0-9]+$/, /^[0-9][0-9_]*$/, /^[0-9][0-9_]*\.[0-9]*$/, /^[0-9][0-9_]*[eE][-+]?[0-9]+$/, /^[0-9][0-9_]*\.[0-9]*[eE][-+]?[0-9]+$/, /^0x[0-9A-Fa-f_]+$/, /^0b[01_]+$/, /^0o[0-7_]+$/];
const BASE_PREFIX_UNDERSCORES_RE = /^0[xXbBoO]_+$/;
const YAML_DATE_RE = /^[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:$|[Tt \u{9}])/u;
const yamlBase60 = unsigned => {
  const parts = unsigned.split(':');
  if (parts.length < 2 || !/^[0-9][0-9_]*$/.test(parts[0])) return false;
  for (let i = 1; i < parts.length - 1; i += 1) if (!/^[0-5]?[0-9]$/.test(parts[i])) return false;
  const last = parts[parts.length - 1];
  return /^[0-5]?[0-9]$/.test(last) || /^[0-5]?[0-9]\.[0-9_]*$/.test(last);
};
const before = v => {
  if (YAML_WORDS.has(v.toLowerCase()) || YAML_DATE_RE.test(v)) return true;
  const unsigned = v[0] === '-' || v[0] === '+' ? v.slice(1) : v;
  if (BASE_PREFIX_UNDERSCORES_RE.test(unsigned)) return true;
  const bare = unsigned.toLowerCase().replaceAll('_', '');
  if (bare === '.inf' || bare === '.nan') return true;
  if (YAML_NUMBER_RES.some(re => re.test(bare))) return true;
  return yamlBase60(bare);
};

// Plain values as an agent's frontmatter may hold them: tool and model names, and every class the rules type.
const CORPUS = ['Read', 'Glob', 'Grep', 'Bash', 'WebFetch', 'opus', 'sonnet', 'haiku', 'inherit', 'v1.2', '1.2.3', 'x12', 'ok', 'Yes!', 'yes.', 'NaN', 'Infinity', '2024/01/01', '20240101', '1,000', '0o', '0x', '0b', '0x1g', '0b2', '12e', '1:60', '+', '=', '<<', '..',
  'yes', 'No', 'ON', 'off', 'oFF', 'On', 'y', 'n', 'Y', 'N', '~', 'null', 'Null', 'NULL', 'true', 'True', 'TRUE', 'false',
  '12', '1_000', '_1', '1_', '1__0', '0x1F', '0xFF_FF', '0b101', '0b1_0', '0o17', '0o7_7', '017', '0', '00', '-0', '-1', '+1', '+0x1', '-0b1', '0x_', '0_',
  '1.5', '.5', '+.5', '1.', '0.', '1e3', '1.2e+3', '1_0.5', '.inf', '-.inf', '+.inf', '.Inf', '.INF', '.NaN', '.nan',
  '12:30', '1:20:30', '190:20:30.15', '1:5', '1:05', '24:00', '1:2:3:4', '1:2.5', '+12:30', '-12:30',
  '2024-01-01', '2024-1-1', '2024-13-40', '2024-01-01T10:00:00Z', '2024-01-01 10:00', '2024-01-01 foo'];
// Values the yaml package reads differently from the old rules unless seam A folds them as
// those rules did: its 1.1 float rule (`.`, `e3`), document markers, and a stray underscore or sign.
const EDGES = ['.', 'e3', 'E3', '.e3', '-e5', 'e+92', '+.', '-.', '+.E1', '---', '...', '-', 'NULL_', '_', '_+8', 'e_7', 'aa:', 'n:', '7:', 'a: b', 'a:b', '? a'];

test('PACT-290: seam A refuses a plain value exactly when the old YAML rules did', () => {
  const differs = [...CORPUS, ...EDGES].filter(v => before(v) !== yamlReadsAsNonText(v));
  assert.deepEqual(differs, []);
});
