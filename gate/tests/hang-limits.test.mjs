// PACT-280 item 4: a synchronous child with no timeout of its own gets one, and one that runs out names itself.

import assert from 'node:assert/strict';
import { execFileSync, execSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { SPAWN_TIMEOUT_MS } from './hang-limits.mjs';
import { nodeArgs, TEST_TIMEOUT_MS } from './run.mjs';

const PRELOAD = pathToFileURL(join(import.meta.dirname, 'hang-limits.mjs')).href;
/** A child that runs 60 s, 200 times the limit it meets, so the limit, not a race, ends it; a child left behind by a killed shell on Windows still ends. */
const FOREVER = JSON.stringify([process.execPath, ['-e', 'setTimeout(() => {}, 60_000)']]);

/** Runs `body` in a node with the preload, with a short default unless `short` is false, and returns what it printed. */
function underPreload(body, short = true) {
  const r = spawnSync(process.execPath, [`--import=${PRELOAD}`, '--input-type=module', '-e', `import * as cp from 'node:child_process';\nconst [cmd, args] = ${FOREVER};\n${body}`], {
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '', PACT_TEST_SPAWN_TIMEOUT_MS: short ? '300' : '' },
    timeout: 120_000,
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('the runner gives node the preload and a per-test limit about 10 times the slowest CI test, and the spawn default sits under it', () => {
  const args = nodeArgs(['a.test.mjs']);
  assert.ok(args.includes(`--test-timeout=${TEST_TIMEOUT_MS}`), args.join(' '));
  assert.ok(args.includes(`--import=${PRELOAD}`), args.join(' '));
  assert.ok(args.indexOf(`--import=${PRELOAD}`) < args.indexOf('--test'), 'the preload comes before the files are run');
  assert.equal(TEST_TIMEOUT_MS, 360_000);
  // This file runs with no PACT_TEST_SPAWN_TIMEOUT_MS of its own, so the preload holds its default.
  if (!process.env.PACT_TEST_SPAWN_TIMEOUT_MS) assert.equal(SPAWN_TIMEOUT_MS, 300_000);
  assert.ok(SPAWN_TIMEOUT_MS < TEST_TIMEOUT_MS, 'a hung child is named by its own error before the runner ends the test');
});

test('the runner loads the preload into each test file: this file\'s spawnSync, execFileSync and execSync are held', () => {
  assert.deepEqual([spawnSync.name, execFileSync.name, execSync.name], ['heldSpawnSync', 'heldExecFileSync', 'heldExecSync']);
});

test('a spawnSync given no timeout is ended at the default, and throws an error naming the command and its next step', () => {
  const r = underPreload('cp.spawnSync(cmd, args, { stdio: "ignore" });');
  assert.notEqual(r.code, 0);
  assert.match(r.out, /spawnSync .*node.* ran past 300 ms and was ended\r?\nNEXT: /); // Windows prints the child's line ends as \r\n
});

test('a spawnSync with no options at all is ended at the default; one with its own timeout is ended by it and gets its result back, as before', () => {
  assert.match(underPreload('cp.spawnSync(cmd, args);').out, /ran past 300 ms/);
  // The default is set far past the caller's, so only the caller's own 200 ms can have ended it.
  const own = underPreload('const r = cp.spawnSync(cmd, args, { timeout: 200 }); process.stdout.write(`${r.status} ${r.error?.code}`);', false);
  assert.equal(own.out, 'null ETIMEDOUT');
});

test('execFileSync and execSync given no timeout are ended at the default too, with options and without', () => {
  const line = JSON.stringify(`"${process.execPath}" -e "setTimeout(() => {}, 60_000)"`);
  for (const body of ['cp.execFileSync(cmd, args, { stdio: "ignore" });', 'cp.execFileSync(cmd, args);', `cp.execFileSync(${line}, { shell: true, stdio: "ignore" });`, `cp.execSync(${line}, { stdio: "ignore" });`, `cp.execSync(${line});`]) {
    const r = underPreload(body);
    assert.notEqual(r.code, 0, body);
    assert.match(r.out, /ETIMEDOUT/, body);
  }
});

test('a child that ends in time gives its result as before', () => {
  const r = underPreload('const x = cp.spawnSync(process.execPath, ["-e", "process.stdout.write(String(6 * 7))"], { encoding: "utf8" }); process.stdout.write(`${x.status} ${x.stdout}`);', false);
  assert.equal(r.out, '0 42');
});
