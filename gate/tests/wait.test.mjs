// PACT-223 C2: the shared wait takes no time of its own, and goes on in real time under a mocked clock.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { until } from './wait.mjs';

test('until refuses a time from its caller', async () => {
  await assert.rejects(until(() => true, 'a check', 5000), /until takes no time of its own: a check\nNEXT: /);
});

test('until counts a throw as not yet, and returns the first truthy value', async () => {
  let calls = 0;
  const value = await until(() => {
    calls++;
    if (calls < 3) throw new Error('not written yet');
    return { calls };
  }, 'the third call');
  assert.deepEqual(value, { calls: 3 });
});

test('until goes on in real time while the test has mocked the clock', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  // Under the mocked setTimeout, a wait that used it would never come back, as nothing ticks the clock.
  assert.equal(await until(() => ++calls >= 2 && 'done', 'the second call'), 'done');
});
