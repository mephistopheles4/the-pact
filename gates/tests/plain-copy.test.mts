// The install's plain copy (PACT-210): a script's types out, its loads pointed at the installed .mjs, and each refusal.
// The install as a whole is in plain-copy-install.test.mts.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Refusal } from '../install-core.mjs';
import { plainFile, plainFiles } from '../plain-copy.mts';
import { REPO } from './text.mts';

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
  for (const line of ["const at = './b.mts';", "const files = ['a.mts', '../b.mts'];", "read(join(dir, 'b.mts'));", '// see ./b.mts', "import x from 'pkg/b.mts';"]) {
    assert.deepEqual(plain('gates/a.mjs', `${line}\n`), ['gates/a.mjs', `${line}\n`], line);
  }
});

test('bad case: a load left ending .mts, types that cannot be blanked out, bytes that are not text, and two files with one name each refuse', () => {
  for (const load of [
    'const b = await import(`./b.mts`);',
    "const b = await import(/* why */ './b.mts');",
    "const need = createRequire(import.meta.url);\nconst b = require('./b.mts');",
  ]) stopsWith('plain-load', () => plain('pact/a.mts', `${load}\n`));
  for (const text of ['enum A { B }\n', 'const a: = 1;\n']) stopsWith('plain-strip', () => plain('pact/a.mts', text));
  stopsWith('plain-strip', () => plainFile('pact/a.mts', Buffer.from([0xff, 0xfe])));
  const one = Buffer.from('export {};\n');
  stopsWith('plain-twice', () => plainFiles([['pact/a.mjs', one], ['pact/a.mts', one]]));
  stopsWith('plain-twice', () => plainFiles([['pact/A.mts', one], ['pact/a.mjs', one]]));
  assert.deepEqual([...plainFiles([['pact/a.mts', one], ['pact/b.mjs', one]]).keys()], ['pact/a.mjs', 'pact/b.mjs']);
});

test("every script the pact ships comes through, and no load in it ends .mts", () => {
  const rels = ['pact', 'gates', 'builder'].flatMap(dir => readdirSync(join(REPO, dir), { recursive: true }).map(f => `${dir}/${String(f).replaceAll('\\', '/')}`))
    .filter(rel => /\.m[jt]s$/.test(rel) && !/node_modules\/|^gates\/(?:tests|eslint|mdlint|typecheck)\//.test(rel));
  assert.ok(rels.some(rel => rel.endsWith('.mts')), 'the control: a .mts script ships');
  const out = plainFiles(rels.map(rel => [rel, readFileSync(join(REPO, ...rel.split('/')))]));
  assert.equal(out.size, rels.length);
  assert.ok([...out.keys()].every(rel => rel.endsWith('.mjs')));
});
