// The install's plain copy (PACT-210): a script's types out, its loads pointed at the installed .mjs, and each refusal.
// The install as a whole is in plain-copy-install.test.mts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Refusal } from '../install-core.mts';
import { plainFile, plainFiles } from '../plain-copy.mts';

const plain = (rel: string, text: string) => {
  const r = plainFile(rel, Buffer.from(text));
  return [r.rel, r.bytes.toString('utf8')];
};
const stopsWith = (rule: string, run: () => unknown) => assert.throws(run, (e: unknown) => e instanceof Refusal && e.rule === rule);

test('a .mts script comes back as .mjs with its types blanked out in place; every other file comes back as it was', () => {
  assert.deepEqual(plain('pact/tools/a.mts', 'type A = 1;\nexport const f = (a: string): string => a;\n'), ['pact/tools/a.mjs', '           \nexport const f = (a        )         => a;\n']);
  const same = Buffer.from([0xff, 0x00, 0x41]);
  assert.deepEqual(plainFile('pact/x.bin', same), { rel: 'pact/x.bin', bytes: same });
  assert.deepEqual(plain('pact/x.md', "import './a.mts'\n"), ['pact/x.md', "import './a.mts'\n"]);
});

test('each form of load is pointed at .mjs, in a script of either ending', () => {
  for (const rel of ['pact/tools/a.mts', 'pact/tools/a.mjs']) {
    for (const load of [
      "import { b } from './b.mts';",
      "import {\n  b,\n} from '../x/b.mts';",
      "import './b.mts';",
      'export * from "./b.mts";',
      "const b = await import('./b.mts');",
      "const b = createRequire(import.meta.url)('./b.mts');",
    ]) assert.deepEqual(plain(rel, `${load}\n`), ['pact/tools/a.mjs', `${load.replace('.mts', '.mjs')}\n`], load);
  }
});

test('a .mts name in an ordinary string, a comment or a package stays as written', () => {
  for (const line of ["const at = './b.mts';", "const files = ['a.mts', '../b.mts'];", "read(join(dir, 'b.mts'));", "read('./b.mts');", '// see ./b.mts', "import x from 'pkg/b.mts';"]) {
    assert.deepEqual(plain('gates/a.mjs', `${line}\n`), ['gates/a.mjs', `${line}\n`], line);
  }
});

test('bad case: a load left ending .mts in each form the copy knows, types that cannot be blanked out, bytes that are not text, and two files with one name each refuse', () => {
  for (const load of [
    'const b = await import(`./b.mts`);',
    "const b = await import(/* why */ './b.mts');",
    "const b = await import( // why\n  './b.mts');",
    "const b = await import(('./b.mts'));",
    "import { b } from /* why */ './b.mts';",
    "import /* why */ './b.mts';",
    "const b = require('./b.mts');",
    "const at = require.resolve('./b.mts');",
    "const at = import.meta.resolve('./b.mts');",
    "const at = new URL('./b.mts', import.meta.url);",
    'const b = createRequire(import.meta.url)(`./b.mts`);',
    "const load = createRequire(import.meta.url);\nconst b = load('./b.mts');",
  ]) stopsWith('plain-load', () => plain('pact/a.mts', `${load}\n`));
  for (const text of ['enum A { B }\n', 'const a: = 1;\n']) stopsWith('plain-strip', () => plain('pact/a.mts', text));
  stopsWith('plain-strip', () => plainFile('pact/a.mts', Buffer.from([0xff, 0xfe])));
  const one = Buffer.from('export {};\n');
  stopsWith('plain-twice', () => plainFiles([['pact/a.mjs', one], ['pact/a.mts', one]]));
  stopsWith('plain-twice', () => plainFiles([['pact/A.mts', one], ['pact/a.mjs', one]]));
  assert.deepEqual([...plainFiles([['pact/a.mts', one], ['pact/b.mjs', one]]).keys()], ['pact/a.mjs', 'pact/b.mjs']);
});
