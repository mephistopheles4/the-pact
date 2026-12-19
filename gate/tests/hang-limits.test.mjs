// PACT-280 item 4: a synchronous child with no timeout of its own gets one, and one that runs out names itself.

import assert from 'node:assert/strict';
import { execFileSync, execSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const PRELOAD = pathToFileURL(join(import.meta.dirname, 'hang-limits.mjs')).href;
/** A child that never ends by itself, so the limit, not a race with it, is what ends it. */
const FOREVER = JSON.stringify([process.execPath, ['-e', 'setInterval(() => {}, 1 << 30)']]);

/** Runs `body` in a node with the preload, with a short default unless `short` is false, and returns what it printed. */
function underPreload(body, short = true) {
  const r = spawnSync(process.execPath, [`--import=${PRELOAD}`, '--input-type=module', '-e', `import * as cp from 'node:child_process';\nconst [cmd, args] = ${FOREVER};\n${body}`], {
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '', PACT_TEST_SPAWN_TIMEOUT_MS: short ? '300' : '' },
    timeout: 120_000,
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('the runner loads the preload into each test file: this file\'s spawnSync, execFileSync and execSync are held', () => {
  assert.deepEqual([spawnSync.name, execFileSync.name, execSync.name], ['heldSpawnSync', 'heldExecFileSync', 'heldExecSync']);
});

test('a spawnSync given no timeout is ended at the default, and throws an error naming the command and its next step', () => {
  const r = underPreload('cp.spawnSync(cmd, args, { stdio: "ignore" });');
  assert.notEqual(r.code, 0);
  assert.match(r.out, /spawnSync .*node.* ran past 300 ms and was ended\nNEXT: /);
});

test('a spawnSync with no options at all, and one with its own timeout, are each ended by theirs', () => {
  assert.match(underPreload('cp.spawnSync(cmd, args);').out, /ran past 300 ms/);
  assert.match(underPreload('cp.spawnSync(cmd, args, { timeout: 200 });').out, /ran past 200 ms/);
});

test('execFileSync and execSync given no timeout are ended at the default too', () => {
  for (const body of ['cp.execFileSync(cmd, args, { stdio: "ignore" });', `cp.execSync(${JSON.stringify(`"${process.execPath}" -e "setInterval(() => {}, 1 << 30)"`)}, { stdio: "ignore" });`]) {
    const r = underPreload(body);
    assert.notEqual(r.code, 0, body);
    assert.match(r.out, /ETIMEDOUT/, body);
  }
});

test('a child that ends in time gives its result as before', () => {
  const r = underPreload('const x = cp.spawnSync(process.execPath, ["-e", "process.stdout.write(String(6 * 7))"], { encoding: "utf8" }); process.stdout.write(`${x.status} ${x.stdout}`);', false);
  assert.equal(r.out, '0 42');
});
