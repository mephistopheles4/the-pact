// PACT-210 C7: the comparison each step of the move to TypeScript is reviewed by.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { differences, stop } from '../typecheck/same-code.mts';

after(stop);

const BEFORE = `// A comment.
import { a, unused } from './a.mjs';
import { createRequire } from 'node:module';
/** @type {number} */
const n = /** @type {any} */ (a).size + 1;
const lazy = () => import('./b.mjs');
const c = createRequire(import.meta.url)('./c.mjs');
const planted = "import x from './d.mjs'";
export { n, lazy, c, planted };
`;
const AFTER = `import { a, unused, type T } from './a.mts';
import type { U } from './u.mts';
import { createRequire } from 'node:module';
const n: number = (a as any).size + 1;
const lazy = (): Promise<U> => import('./b.mts');
const c = createRequire(import.meta.url)('./c.mts') as T;
const planted = "import x from './d.mjs'";
export { n, lazy, c, planted };
`;
const compare = (after: string) => differences({ path: 'x.mjs', text: BEFORE }, { path: 'x.mts', text: after });

test('same-code: types, comments and the endings of loads are not a difference', async () => {
  assert.deepEqual(await compare(AFTER), []);
});

test('bad case: same-code names each line whose code changed', async () => {
  for (const [from, to, says] of [
    ['.size + 1', '.size - 1', '+ const n = a.size - 1;'],
    ['a, unused, type T', 'a, type T', '+ import { a } from "./a.mjs";'],
    ["import('./b.mts')", "import('./other.mts')", '+ const lazy = () => import("./other.mjs");'],
    // A load inside a string is data, so its ending counts.
    ["from './d.mjs'", "from './d.mts'", `+ const planted = "import x from './d.mts'";`],
  ]) {
    const planted = AFTER.replace(from, to);
    assert.notEqual(planted, AFTER, 'the plant changed the file');
    assert.deepEqual((await compare(planted)).filter(l => l.startsWith('+')), [says]);
  }
});
