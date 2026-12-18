// The test runner's command line (PACT-289 C5): Node's parseArgs reads the
// words, and the runner keeps the refusals that protect something.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseArgs } from './run.mjs';

test('the runner refuses a switch given a value, and --host-fallback as two words', () => {
  // --list=no would read as on.
  assert.match(parseArgs(['fast', '--list=no']).error, /^unknown option --list=no$/);
  // The athanor hook frees a host run by the one --host-fallback=<reason> token (#383).
  assert.match(parseArgs(['fast', '--host-fallback', 'no athanor']).error, /takes its reason after =/);
  assert.equal(parseArgs(['fast', '--host-fallback=no athanor', '--list']).opts?.hostFallback, 'no athanor');
});
