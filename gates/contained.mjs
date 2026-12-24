// The project install's one write function, and the read it and the verify
// use. A library: nothing here runs on import.
//
// writeContained(dir, finalName, bytes) writes `bytes` into `dir` under
// `finalName` through write-file-atomic, whose temp file sits beside the
// target as `<finalName>.<n>`, which no .md rule loads. A link, or anything
// but a regular file, at the target refuses first: a cloned repo can commit
// one, and write-file-atomic would write through it to the file outside. Any
// failure throws Refused with rule 'project-write'.
//
// readContained(dir, name, cap) reads one file in `dir`: null when it does not
// exist; else it must be a regular file that is not a link, and is read with
// its cap enforced during the read. Any other outcome throws Refused with rule
// 'project-file'. The project is a cloned repo, whose committed files can hold
// a link, so this one look at what is there stays.
//
// Messages name only the caller's fixed file names, never a path or content.
// Node 24.15 or later, ESM.

import { closeSync, constants, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { depsRequire } from '../pact/deps-load.mjs';
import { Refused, SEGMENT_RE } from './shared.mjs';

const plainName = n => typeof n === 'string' && SEGMENT_RE.test(n) && n !== '.' && n !== '..' && !n.endsWith('.');

function writeContained(dir, finalName, bytes) {
  const refuse = reason => new Refused('project-write', reason);
  if (!plainName(finalName)) throw refuse('the final name is not a plain file name');
  const target = join(dir, finalName);
  let st = null;
  try {
    st = lstatSync(target);
  } catch (e) {
    if (e?.code !== 'ENOENT') throw refuse(`${finalName} could not be checked`);
  }
  if (st && (st.isSymbolicLink() || !st.isFile())) throw refuse(`${finalName} is a link or not a regular file`);
  try {
    depsRequire('write-file-atomic').sync(target, bytes, { mode: 0o644 });
  } catch {
    throw refuse(`${finalName} could not be put in place`);
  }
}

function readContained(dir, name, cap) {
  const refuse = reason => new Refused('project-file', `${name} ${reason}`);
  const p = join(dir, name);
  let st;
  try {
    st = lstatSync(p);
  } catch (e) {
    if (e && e.code === 'ENOENT') return null;
    throw refuse('could not be read');
  }
  if (st.isSymbolicLink()) throw refuse('is a link');
  if (!st.isFile()) throw refuse('is not a regular file');
  let fd;
  try {
    fd = openSync(p, constants.O_RDONLY);
  } catch {
    throw refuse('could not be opened');
  }
  try {
    const buf = Buffer.alloc(cap + 1);
    let n = 0;
    for (;;) {
      const got = readSync(fd, buf, n, buf.length - n, null);
      if (got === 0) break;
      n += got;
      if (n > cap) throw refuse(`is larger than ${cap} bytes`);
    }
    return { buf: buf.subarray(0, n) };
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw refuse('could not be read');
  } finally {
    closeSync(fd);
  }
}

export { writeContained, readContained };
