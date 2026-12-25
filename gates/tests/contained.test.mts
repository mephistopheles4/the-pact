// The project install's write function (#95) and its read: gates/contained.mts.
import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { readContained, writeContained } from '../contained.mts';
import { tempDir } from './tree.mts';

/** A folder to write into and a folder outside it, each new. */
function folders(t) {
  const root = tempDir(t);
  const dir = join(root, 'rules');
  const outside = join(root, 'outside');
  mkdirSync(dir);
  mkdirSync(outside);
  return { root, dir, outside };
}

/** The write function's refusal reason, or null when it wrote. */
function refusal(fn) {
  try {
    fn();
    return null;
  } catch (e) {
    assert.equal(e.rule, 'project-write', `not a refusal: ${e.stack}`);
    return e.reason;
  }
}

/** Plant a file link, or skip when this system can't make one. */
function fileLink(t, target, at) {
  try {
    symlinkSync(target, at, 'file');
    return true;
  } catch {
    t.skip('cannot create a file link here (not run)');
    return false;
  }
}

test('the write function writes the bytes under the final name and leaves no temp file', t => {
  const { dir } = folders(t);
  writeContained(dir, 'pact-project.md', Buffer.from('one\n'));
  assert.equal(readFileSync(join(dir, 'pact-project.md'), 'utf8'), 'one\n');
  assert.deepEqual(readdirSync(dir), ['pact-project.md']);
  assert.ok(lstatSync(join(dir, 'pact-project.md')).isFile());
});

test('bad case: a final name holding a separator, or a dot name, refuses before anything is created', t => {
  const { dir } = folders(t);
  for (const name of ['sub/x.md', 'sub\\x.md', '..', '.', 'x.']) {
    assert.ok(refusal(() => writeContained(dir, name, Buffer.from('x\n'))), name);
  }
  assert.deepEqual(readdirSync(dir), []);
});

test('bad case: a target that is already a link refuses, and the file it names is unchanged', t => {
  const { dir, outside } = folders(t);
  const target = join(outside, 'victim.txt');
  writeFileSync(target, 'theirs\n');
  if (!fileLink(t, target, join(dir, 'pact-project.md'))) return;
  assert.match(refusal(() => writeContained(dir, 'pact-project.md', Buffer.from('ours\n'))) ?? 'wrote', /is a link/);
  assert.equal(readFileSync(target, 'utf8'), 'theirs\n');
  assert.deepEqual(readdirSync(outside), ['victim.txt']);
  assert.ok(lstatSync(join(dir, 'pact-project.md')).isSymbolicLink(), 'the link is untouched');
  assert.deepEqual(readdirSync(dir), ['pact-project.md'], 'no temp file left');
});

test('readContained reads a plain file once, and refuses a link', t => {
  const { dir, outside } = folders(t);
  writeFileSync(join(dir, 'a.json'), '{}\n');
  assert.equal(readContained(dir, 'a.json', 64).buf.toString(), '{}\n');
  assert.equal(readContained(dir, 'none.json', 64), null);
  writeFileSync(join(outside, 'b.json'), '{}\n');
  if (!fileLink(t, join(outside, 'b.json'), join(dir, 'b.json'))) return;
  assert.throws(() => readContained(dir, 'b.json', 64), (e: any) => e.rule === 'project-file' && /a link/.test(e.reason));
});

test('bad case: readContained refuses a file over its cap', t => {
  const { dir } = folders(t);
  writeFileSync(join(dir, 'big.json'), 'x'.repeat(65));
  assert.throws(() => readContained(dir, 'big.json', 64), (e: any) => e.rule === 'project-file' && /larger than/.test(e.reason));
});
