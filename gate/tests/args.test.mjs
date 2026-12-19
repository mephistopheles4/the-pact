// The tools' shared command-line reader (PACT-289): node:util parseArgs reads
// the words, and the reader hands them back as the tools have always read them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readArgs } from '../../pact/tools/args.mjs';

const types = { post: 'string', 'dry-run': 'boolean' };

test('readArgs: an option is --name as its own word, its value the next word, whatever that word starts with', () => {
  assert.deepEqual(readArgs(['--post', '--dry-run', '--dry-run'], types), [{ name: 'post', value: '--dry-run', inline: false, at: 0 }, { name: 'dry-run', value: undefined, inline: false, at: 2 }]);
  assert.deepEqual(readArgs(['--post'], types), [{ name: 'post', value: undefined, inline: false, at: 0 }]);
});

test('readArgs: a = form, a switch given a value, a short option, an unknown option and -- are plain words, once each', () => {
  assert.deepEqual(readArgs(['--post=f', '--dry-run=no', '-pd', '--bogus', 'x', '--', '--post'], types).map(w => ('word' in w ? w.word : w)), ['--post=f', '--dry-run=no', '-pd', '--bogus', 'x', '--', '--post']);
});

test('readArgs: a caller may take --name=value for a valued option, and the words after --', () => {
  assert.deepEqual(readArgs(['--post=f', '--dry-run=no'], types, { inline: true }), [{ name: 'post', value: 'f', inline: true, at: 0 }, { word: '--dry-run=no', at: 1 }]);
  assert.deepEqual(readArgs(['--post', 'f', '--', 'cmd', '--post'], types, { rest: true }).at(-1), { rest: ['cmd', '--post'], at: 2 });
});
