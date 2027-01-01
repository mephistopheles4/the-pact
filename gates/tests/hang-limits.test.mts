// PACT-280 item 4: a synchronous child with no timeout of its own gets one, and one that runs out names itself.

import assert from 'node:assert/strict';
import { execFileSync, execSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { QUIET_MS, SPAWN_TIMEOUT_MS } from './hang-limits.mts';
import { nodeArgs, testEnv, TEST_TIMEOUT_MS } from './run.mjs';
import { tempDir } from './tree.mts';
import { alive, HANG_MS, until } from './wait.mts';

const PRELOAD = pathToFileURL(join(import.meta.dirname, 'hang-limits.mts')).href;
/** A child that runs 60 s, 200 times the limit it meets, so the limit, not a race, ends it; a child left behind by a killed shell on Windows still ends. */
const FOREVER = JSON.stringify([process.execPath, ['-e', 'setTimeout(() => {}, 60_000)']]);

/** Runs `body` in a node with the preload, with a short default unless `short` is false, and returns what it printed. */
function underPreload(body, short = true, more = {}) {
  const r = spawnSync(process.execPath, [`--import=${PRELOAD}`, '--input-type=module', '-e', `import * as cp from 'node:child_process';\nconst [cmd, args] = ${FOREVER};\n${body}`], {
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '', PACT_TEST_SPAWN_TIMEOUT_MS: short ? '300' : '', ...more },
    timeout: 120_000,
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('the runner gives node the preload and a per-test limit twice the slowest CI test, and the spawn default sits under it', () => {
  const args = nodeArgs(['a.test.mjs']);
  assert.ok(args.includes(`--test-timeout=${TEST_TIMEOUT_MS}`), args.join(' '));
  assert.ok(args.includes(`--import=${PRELOAD}`), args.join(' '));
  assert.ok(args.indexOf(`--import=${PRELOAD}`) < args.indexOf('--test'), 'the preload comes before the files are run');
  // PACT-517 C4: only a full run judges an idle line of the list of files that may start a program.
  assert.deepEqual(['full', 'fast', 'changed'].map(t => testEnv(t).PACT_TEST_FULL), ['1', '', '']);
  assert.equal(TEST_TIMEOUT_MS, 300_000);
  // This file runs with no PACT_TEST_SPAWN_TIMEOUT_MS of its own, so the preload holds its default.
  if (!process.env.PACT_TEST_SPAWN_TIMEOUT_MS) assert.equal(SPAWN_TIMEOUT_MS, 240_000);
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

/** Runs a test file holding `body` as the runner does, with a short quiet limit; `dir` is where it may leave files, and `firstArgs` are node options put before the watch's own `--import`. */
function watched(t, body, ext = 'mjs', firstArgs: string[] = []) {
  const dir = tempDir(t, 'pact-hang-watch-');
  const file = join(dir, `planted.test.${ext}`);
  writeFileSync(file, `import { spawn } from 'node:child_process';\nimport { writeFileSync } from 'node:fs';\nimport { test } from 'node:test';\nconst dir = ${JSON.stringify(dir)};\n${body}`);
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: '', PACT_TEST_QUIET_MS: '10000' };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [...firstArgs, `--import=${PRELOAD}`, '--test', '--test-reporter=spec', file], { encoding: 'utf8', env, timeout: 120_000 });
  return { code: r.status, out: r.stdout + r.stderr, dir };
}
/** A child that outlives the test that starts it, with its pid left in the folder; it ends itself after a minute. */
const LEAVE_CHILD = "const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { stdio: 'ignore' }); writeFileSync(dir + '/pid', String(c.pid));";
/** Blocks the planted file's thread, using no processor time, and only for so long, so a failed case leaves nothing running. */
const block = ms => `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${ms});`;

test('PACT-445: a test file whose process is blocked is ended and named, with its last test and its next step', t => {
  const r = watched(t, `test('fine', () => {});\ntest('blocks here', () => { ${block(180_000)} });`, 'mts');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /HUNG: planted\.test\.mts: /);
  assert.match(r.out, /last test event: started blocks here/);
  assert.match(r.out, /its processes: none/);
  assert.match(r.out, /NEXT: /);
});

test('PACT-445: a test file kept alive after its tests is ended and named, and the child it left is listed and ended', async t => {
  const r = watched(t, `test('leaves a child', () => { ${LEAVE_CHILD} });`);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /last test event: ended leaves a child/);
  assert.ok(existsSync(join(r.dir, 'pid')), r.out);
  const pid = Number(readFileSync(join(r.dir, 'pid'), 'utf8'));
  assert.match(r.out, new RegExp(`^\\W*${pid} \\(parent \\d+\\) `, 'm'));
  if (process.platform === 'darwin') assert.match(r.out, /stacks of \d+:\s+Analysis of sampling [^]*?Call graph:\n.*Thread_/);
  await until(() => !alive(pid), 'the left child to be ended');
});

/**
 * Loaded before the watch, it has the watch's thread hold every kill but its first until the file, finishing by itself, waits for
 * its own end. A file that doesn't wait is gone long before the hold gives up at HANG_MS, which only ends a hang.
 *
 * It loads first so that its 'exit' handler runs before the watch's: that handler wraps `Atomics.wait`, and the watch's own call to
 * it then releases the held kills. It says that a kill is held and that the file waits, so a test can tell that both happened.
 */
const HOLD_KILLS = `--import=data:text/javascript,${encodeURIComponent(`
import { writeSync } from 'node:fs';
import workers from 'node:worker_threads';
import { syncBuiltinESMExports } from 'node:module';
const inThread = 'data:text/javascript,' + encodeURIComponent(\`
import { writeSync } from 'node:fs';
import { workerData } from 'node:worker_threads';
const { kill } = process;
let kills = 0;
process.kill = (...args) => {
  if (kills++) {
    writeSync(2, 'a kill is held\\\\n');
    Atomics.wait(workerData.waits, 0, 0, ${HANG_MS});
  }
  return kill.apply(process, args);
};\`);
const { Worker } = workers;
if (workers.isMainThread) {
  const waits = new Int32Array(new SharedArrayBuffer(4));
  workers.Worker = class extends Worker {
    constructor(url, options) { super(url, { ...options, workerData: { ...options.workerData, waits }, execArgv: ['--import', inThread] }); }
  };
  syncBuiltinESMExports();
  process.on('exit', () => {
    const { wait } = Atomics;
    Atomics.wait = (...args) => {
      writeSync(2, 'the file waits for its end\\n');
      Atomics.store(waits, 0, 1);
      Atomics.notify(waits, 0);
      return wait(...args);
    };
  });
}`)}`;

// Done when a file that the watch ends always counts as failed, and its children are ended, on every platform.
test('PACT-467: a file that could finish by itself once the watch ends its first child still fails, and none of its children is left', async t => {
  // Whichever child is ended first, the file then has nothing left to hold it open. A child left
  // behind ends itself after 3 minutes, well past the last check, so it can't pass for one the watch ended.
  const child = "spawn(process.execPath, ['-e', 'setTimeout(() => {}, 180_000)'], { stdio: 'ignore' })";
  const r = watched(t, `test('leaves two', () => { const both = [${child}, ${child}]; writeFileSync(dir + '/pid', both.map(c => c.pid).join(' ')); for (const c of both) c.once('exit', () => both.forEach(one => one.unref())); });`, 'mjs', [HOLD_KILLS]);
  assert.match(r.out, /HUNG: planted\.test\.mjs: /);
  assert.match(r.out, /a kill is held/);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /the file waits for its end/);
  const pids = readFileSync(join(r.dir, 'pid'), 'utf8').split(' ').map(Number);
  await until(() => !pids.some(alive), 'the left children to be ended');
});

test('PACT-445: a healthy test file that runs past the quiet limit passes, and the limit sits past the runner\'s limit for one test', t => {
  // Six tests of 2.5 s: past the 10 s limit together, a quarter of it each.
  const r = watched(t, `for (let i = 0; i < 6; i++) test('fine ' + i, () => { ${block(2500)} });`);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /HUNG/);
  if (!process.env.PACT_TEST_QUIET_MS) assert.ok(QUIET_MS > TEST_TIMEOUT_MS);
});

test('PACT-445: a script that is no test file is not watched, so it may block past the quiet limit', () => {
  const r = underPreload(`${block(4000)} process.stdout.write('done');`, false, { PACT_TEST_QUIET_MS: '1000' });
  assert.deepEqual(r, { code: 0, out: 'done' });
});
