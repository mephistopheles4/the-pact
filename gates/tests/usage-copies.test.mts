// Which copies of a program the usage hook's background check asks, and how long it may look for the running session's own. Nothing here
// starts a program: the system's answer is a stand-in. usage-hook.test.mts holds the real look-up.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copiesToAsk } from '../../pact/hooks/usage-pause.mts';

// PACT-523: a look-up that was given up after 10 s left a check with no other copy to ask without figures.
test("PACT-523: a slow look-up of the running session's program costs the check its figures only when another copy can give them", () => {
  const left = 50_000;
  /** A system that takes `ms` to name the program, and is stopped at the limit it is given. */
  const takes = ms => (pid, limit) => (pid === 7 && ms <= limit ? 'own' : null);
  assert.deepEqual(copiesToAsk(7, [], left, takes(12_000)), ['own']);
  assert.deepEqual(copiesToAsk(7, [], left, takes(60_000)), []);
  assert.deepEqual(copiesToAsk(7, ['usual', 'own'], left, takes(10_001)), ['usual', 'own']);
  assert.deepEqual(copiesToAsk(7, ['usual', 'own'], left, takes(10_000)), ['own', 'usual'], "the running session's comes first, and once");
  assert.deepEqual(copiesToAsk(7, ['usual'], 500, takes(1_000)), ['usual'], 'no longer than the check has left');
  assert.deepEqual(copiesToAsk(null, ['usual'], left, () => assert.fail('looked up with no session')), ['usual']);
});
