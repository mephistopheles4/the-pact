// PACT-210 C1: a new script is TypeScript, and old-scripts.txt, the list of those that are not yet, only shrinks.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO } from './text.mjs';
import { read } from './tree.mjs';

const LIST = 'gates/tests/old-scripts.txt';

/** Where git's tracked files and the list differ, each with what to do about it. */
function problems(tracked: string[], listed: string[]): string[] {
  const old = tracked.filter(p => /\.[cm]?js$/.test(p) && !p.startsWith('site/'));
  return [
    ...old.filter(p => !listed.includes(p)).map(p => `${p} is a new script in the old format. NEXT: name it .mts and write its types; if it can't be TypeScript, add it to ${LIST} and give the reason in the pull request.`),
    ...listed.filter(p => !old.includes(p)).map(p => `${p} is on the list and gone. NEXT: take its line off ${LIST}.`),
  ];
}

const list = () => read(join(REPO, LIST)).split(/\r?\n/).filter((l: string) => l && !l.startsWith('#'));

test('every script in the old format is on the list, and every script on the list is there', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'utf8' }).split('\0');
  assert.deepEqual(problems(tracked, list()), []);
});

test('bad case: a new .mjs and a listed script that is gone are each named, and a .mts and the website are not', () => {
  const found = problems(['gates/new.mjs', 'gates/new.mts', 'site/x.js', 'bin/kept.mjs'], ['bin/kept.mjs', 'gates/gone.mjs']);
  assert.deepEqual(found.map(p => p.split(' ')[0]), ['gates/new.mjs', 'gates/gone.mjs']);
  for (const p of found) assert.match(p, /NEXT: \S/);
});
