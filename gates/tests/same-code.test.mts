// PACT-210 C5: the comparison each step of the move to TypeScript is reviewed by.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { asCore, differences, movedDifferences, pairsOf, stop } from '../typecheck/same-code.mts';

after(stop);

const BEFORE = `// A comment.
import { a, unused } from './a.mjs';
import { createRequire } from 'node:module';
/** @type {number} */
const n = /** @type {any} */ (a).size + 1;
const lazy = () => import('./b.mjs');
const c = createRequire(import.meta.url)('./c.mjs');
const planted = ["import x from './d.mjs'", 'import("./e.mjs")', \`import"./f.mjs";\`];
export { n, lazy, c, planted };
`;
const AFTER = `import { a, unused, type T } from './a.mts';
import type { U } from './u.mts';
import { createRequire } from 'node:module';
const n: number = (a as any).size + 1;
const lazy = (): Promise<U> => import('./b.mts');
const c = createRequire(import.meta.url)('./c.mts') as T;
const planted = ["import x from './d.mjs'", 'import("./e.mjs")', \`import"./f.mjs";\`];
export { n, lazy, c, planted };
`;
const compare = (after: string) => differences({ path: 'x.mjs', text: BEFORE }, { path: 'x.mts', text: after });

test('same-code: types, comments and the endings of loads are not a difference', async () => {
  assert.deepEqual(await compare(AFTER), []);
  assert.deepEqual(await differences({ path: 'x.d.ts', text: '' }, { path: 'x.d.ts', text: "declare module 'x' {}" }), []);
});

test('bad case: same-code names each line whose code changed', async () => {
  for (const [from, to, says] of [
    ['.size + 1', '.size - 1', '+ const n = a.size - 1;'],
    ['a, unused, type T', 'a, type T', '+ import { a } from "./a.mjs";'],
    ["import('./b.mts')", "import('./other.mts')", '+ const lazy = () => import("./other.mjs");'],
    // A load inside a string is data, so its ending counts.
    ["from './d.mjs'", "from './d.mts'", `+ const planted = ["import x from './d.mts'", 'import("./e.mjs")', \`import"./f.mjs";\`];`],
    ['import("./e.mjs")', 'import("./e.mts")', `+ const planted = ["import x from './d.mjs'", 'import("./e.mts")', \`import"./f.mjs";\`];`],
    ['import"./f.mjs"', 'import"./f.mts"', `+ const planted = ["import x from './d.mjs'", 'import("./e.mjs")', \`import"./f.mts";\`];`],
  ]) {
    const planted = AFTER.replace(from, to);
    assert.notEqual(planted, AFTER, 'the plant changed the file');
    assert.deepEqual((await compare(planted)).filter(l => l.startsWith('+')), [says]);
  }
  assert.deepEqual(await compare(AFTER.replace('.size + 1', '.size - 1')), ['- const n = a.size + 1;', '+ const n = a.size - 1;']);
});

test('same-code pairs a renamed or edited script, and names each one it does not compare', () => {
  const status = (...fields: string[]) => pairsOf(fields.map(f => `${f}\0`).join(''));
  assert.deepEqual(status('D', 'a.mjs', 'A', 'a.mts', 'D', 'q.cjs', 'A', 'q.mts', 'M', 'b.js', 'A', 'new.mts', 'M', 'docs/x.md', 'M', 'site/x.js'), {
    pairs: [['a.mjs', 'a.mts'], ['q.cjs', 'q.mts'], ['b.js', 'b.js']],
    added: ['new.mts'],
    unpaired: [],
  });
  // A rename to another ending or another name, and a script that became a link.
  assert.deepEqual(status('D', 'c.mjs', 'A', 'c.ts', 'D', 'd.mjs', 'A', 'd2.mts', 'T', 'e.mjs'), { pairs: [], added: ['c.ts', 'd2.mts'], unpaired: ['D c.mjs', 'D d.mjs', 'T e.mjs'] });
});

// PACT-451 C5: the installer's split, compared as one file against many.
const WHOLE = `import { list, other } from './shared.mts';
const SMALL = 1;
/** Doubles. */
const twice = (n: number) => n * 2;
export function use(n) {
  return \`\${twice(n) + SMALL}
const text\`;
}
export const all = list.map(use);
export const local = twice => twice + 1;
`;
const CORE = `import { list } from './shared.mts';
import { use } from './install-a.mts';
export const SMALL = 1;
export const all = list.map(use);
export const local = twice => twice + 1;
`;
const PART = `import { SMALL } from './install-core.mts';
const twice = n => n * 2;
export function use(n) {
  return \`\${twice(n) + SMALL}
const text\`;
}
`;
const cut = (core: string, part: string) => movedDifferences({ path: 'gates/install-core.mts', text: WHOLE }, [{ path: 'gates/install-core.mts', text: core }, { path: 'gates/install-a.mts', text: part }]);

test('PACT-451: a file cut into modules is the same code, and each declaration that gained export is named', async () => {
  const { lines, exported } = await cut(CORE, PART);
  assert.deepEqual(lines, []);
  assert.deepEqual(exported, ['SMALL']);
});

test('bad case: PACT-451: a declaration changed, lost, copied or unexported, or a name imported from elsewhere, is named', async () => {
  for (const [core, part, says] of [
    [CORE, PART.replace('n * 2', 'n * 3'), ['not found: twice', 'new in gates/install-a.mts: twice']],
    [CORE, PART.replace(/^const twice.*\n/m, ''), ['not found: twice']],
    [`${CORE}const twice = n => n * 2;\n`, PART, ['2 times: twice']],
    [CORE, PART.replace('export function', 'function'), ['no longer exported: use']],
    [CORE.replace('./shared.mts', './strict-json.mts'), PART, ['imported in gates/install-core.mts, but not as before: list from ./strict-json.mjs']],
    [CORE.replace('{ list }', '{ other as list }'), PART, ['imported in gates/install-core.mts, but not as before: import { other as list } from "./shared.mjs";']],
  ] as [string, string, string[]][]) assert.deepEqual((await cut(core, part)).lines, says);
});

test('PACT-451: a runner that reads the new modules is the same code once each is read as core, and one changed call is not', async () => {
  const before = { path: 'r.mts', text: "import * as core from './install-core.mts';\ncore.a(core.b);\n" };
  const after = { path: 'r.mts', text: "import * as core from './install-core.mts';\nimport * as filesPart from './install-files.mts';\nfilesPart.a(core.b);\n" };
  assert.deepEqual(await differences(before, asCore(after)), []);
  assert.deepEqual(await differences(before, asCore({ ...after, text: after.text.replace('filesPart.a', 'filesPart.c') })), ['- core.a(core.b);', '+ core.c(core.b);']);
});
