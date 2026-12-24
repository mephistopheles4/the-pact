// PACT-210 C5: the comparison each step of the move to TypeScript is reviewed by.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { differences, pairsOf, stop } from '../typecheck/same-code.mts';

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
