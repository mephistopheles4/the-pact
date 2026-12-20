// program.test.mjs (PACT-293 C1, C2): pact/tools/program.mjs finds a program
// only in PATH's absolute entries, and runs npm's .cmd on Windows with its
// arguments intact.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findProgram, runProgram } from '../../pact/tools/program.mjs';
import { tempDir } from './tree.mjs';

const WIN = process.platform === 'win32';
const sep = WIN ? ';' : ':';
const exe = name => (WIN ? `${name}.exe` : name);

test('PACT-293 C1: a program is found in an absolute PATH entry only, never in the working folder or a relative entry; .exe before .cmd', { timeout: 120_000 }, t => {
  const root = tempDir(t, 'pact-program-');
  const [a, b, here] = ['a', 'b', 'here'].map(d => join(root, d));
  for (const d of [a, b, here]) mkdirSync(d);
  writeFileSync(join(here, exe('tool')), '', { mode: 0o755 });
  // The working folder holds one, and PATH names it only by a relative entry: not found. The test leaves the
  // folder before its cleanup removes it, which Windows refuses while it is the working folder.
  const prev = process.cwd();
  process.chdir(here);
  try {
    assert.equal(findProgram('tool', { env: { PATH: ['.', 'here', ''].join(sep) } }), null);
  } finally {
    process.chdir(prev);
  }
  // A file that can't run is passed over (POSIX), and the first absolute entry holding one wins.
  writeFileSync(join(a, exe('tool')), '', { mode: 0o644 });
  writeFileSync(join(b, exe('tool')), '', { mode: 0o755 });
  assert.equal(findProgram('tool', { env: { PATH: ['.', a, b].join(sep) } }), join(WIN ? a : b, exe('tool')));
  if (!WIN) return;
  // On Windows, with .cmd taken too, an .exe on any entry comes before a .cmd on an earlier one.
  writeFileSync(join(a, 'npmtool.cmd'), '');
  writeFileSync(join(b, 'npmtool.exe'), '');
  assert.equal(findProgram('npmtool', { env: { Path: [a, b].join(sep) }, exts: ['.EXE', '.CMD'] }), join(b, 'npmtool.exe'));
  assert.equal(findProgram('npmtool', { env: { Path: a }, exts: ['.EXE', '.CMD'] }), join(a, 'npmtool.cmd'));
  assert.equal(findProgram('npmtool', { env: { Path: a } }), null, '.EXE alone by default');
});

test('PACT-293 C2: npm\'s .cmd runs by its absolute path with an mcp add-json argument intact, & % ^ in its paths included', { timeout: 120_000 }, t => {
  const root = tempDir(t, 'pact-program-');
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const echo = join(root, 'echo.js');
  writeFileSync(echo, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
  const shim = WIN ? join(bin, 'claude.cmd') : join(bin, 'claude');
  writeFileSync(shim, WIN ? `@"${process.execPath}" "${echo}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${echo}" "$@"\n`, { mode: 0o755 });
  const home = String.raw`C:\Users\a&b %USERNAME% ^x (y) !z!`;
  const json = JSON.stringify({ command: join(home, 'node.exe'), args: [join(home, '.pact', 'tools', 'linear-app.mjs'), 'serve'], env: { Q: 'say "hi"' } });
  const args = ['mcp', 'add-json', '--scope', 'user', 'linear-homunculus', json];
  const found = findProgram('claude', { env: { PATH: bin }, exts: ['.EXE', '.CMD'] });
  assert.equal(found, shim);
  const r = runProgram(found, args, { encoding: 'utf8', cwd: root, timeout: 60_000, windowsHide: true });
  assert.equal(r.error, undefined, String(r.error));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), args);
  // An argument cmd.exe can't carry comes back as the result's error, as a failed spawn does; nothing runs.
  if (!WIN) return;
  const bad = runProgram(found, ['a\nb'], { encoding: 'utf8', cwd: root, timeout: 60_000 });
  assert.equal(bad.status, null);
  assert.equal(/** @type {{ code?: string }} */ (bad.error)?.code, 'ERR_INVALID_ARG_VALUE');
});
