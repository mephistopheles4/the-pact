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
    ...tracked.filter(p => /\.([cm]?ts|[jt]sx)$/.test(p) && !/\.(mts|d\.ts)$/.test(p) && !p.startsWith('site/')).map(p => `${p} has an ending the checks do not read. NEXT: name it .mts.`),
    ...listed.filter(p => !old.includes(p)).map(p => `${p} is on the list and gone. NEXT: take its line off ${LIST}.`),
  ];
}

const list = () => read(join(REPO, LIST)).split(/\r?\n/).filter((l: string) => l && !l.startsWith('#'));

test('every script in the old format is on the list, and every script on the list is there', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'utf8' }).split('\0');
  assert.deepEqual(problems(tracked, list()), []);
});

test('bad case: a new script that is not .mts and a listed script that is gone are each named, and a .mts, a .d.ts and the website are not', () => {
  const found = problems(['gates/new.mjs', 'gates/new.cjs', 'gates/new.js', 'gates/new.ts', 'gates/new.cts', 'gates/new.mts', 'gates/new.d.ts', 'site/x.js', 'site/x.ts', 'bin/kept.mjs'], ['bin/kept.mjs', 'gates/gone.mjs']);
  assert.deepEqual(found.map(p => p.split(' ')[0]), ['gates/new.mjs', 'gates/new.cjs', 'gates/new.js', 'gates/new.ts', 'gates/new.cts', 'gates/gone.mjs']);
  for (const p of found) assert.match(p, /NEXT: \S/);
});
