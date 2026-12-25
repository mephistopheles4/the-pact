// The tools' shared command-line reader (PACT-289): node:util parseArgs reads
// the words, and the reader hands them back as the tools have always read them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readArgs } from '../../pact/tools/args.mts';

const types: Record<string, 'string' | 'boolean'> = { post: 'string', 'dry-run': 'boolean' };

test('readArgs: an option is --name as its own word, its value the next word, whatever that word starts with unless the caller says', () => {
  assert.deepEqual(readArgs(['--post', '--dry-run', '--dry-run'], types), [{ name: 'post', value: '--dry-run', inline: false, at: 0 }, { name: 'dry-run', value: undefined, inline: false, at: 2 }]);
  assert.deepEqual(readArgs(['--post'], types), [{ name: 'post', value: undefined, inline: false, at: 0 }]);
  // With dashValue false, a word starting -- is no value: the option has none, and that word is read next.
  assert.deepEqual(readArgs(['--post', '--dry-run', '--post', '-p'], types, { dashValue: false }), [{ name: 'post', value: undefined, inline: false, at: 0 }, { name: 'dry-run', value: undefined, inline: false, at: 1 }, { name: 'post', value: '-p', inline: false, at: 2 }]);
});

test('readArgs: a = form, a switch given a value, a short option, an unknown option and -- are plain words, once each, and options after -- are still read', () => {
  assert.deepEqual(readArgs(['--post=f', '--dry-run=no', '-pd', '--bogus', 'x', '--', '--post', 'f'], types).map(w => ('word' in w ? w.word : w)), ['--post=f', '--dry-run=no', '-pd', '--bogus', 'x', '--', { name: 'post', value: 'f', inline: false, at: 6 }]);
});

test('readArgs: a caller may take --name=value for a valued option, and the words after --', () => {
  assert.deepEqual(readArgs(['--post=f', '--dry-run=no'], types, { inline: true }), [{ name: 'post', value: 'f', inline: true, at: 0 }, { word: '--dry-run=no', at: 1 }]);
  assert.deepEqual(readArgs(['--post', 'f', '--', 'cmd', '--post'], types, { rest: true }).at(-1), { rest: ['cmd', '--post'], at: 2 });
});
