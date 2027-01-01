// A hang ends and names itself (PACT-280 item 4, GRIM-527 lessons 12 and 13). run.mjs loads this before the test files, with
// --import, and passes --test-timeout as well.
//
// The test runner's timeout cannot stop a synchronous child: spawnSync, execFileSync and execSync block the event loop it
// needs. So each of the three gets SPAWN_TIMEOUT_MS when its caller gave no timeout, short of run.mjs's TEST_TIMEOUT_MS,
// and a spawnSync that runs out of that default throws an error that names the command, in place of a result a test would
// misread; one that runs out of its caller's own timeout returns its result as before, for the caller to handle. The
// gate's own code that a test calls in-process is held the same way, as it uses the same module.
//
// Neither limit reaches a file whose process is blocked for good, or stays alive after its tests: the runner prints nothing for
// it and waits. So each test file also gets a thread that ends it once no test has started or ended for QUIET_MS (hang-watch.mts).
//
// One hang is not covered: a process that a test's own child left behind, and that still holds this file's output. The file
// ends, its thread with it, and the runner waits for that output to close. A gap in how an ended file is counted is named at
// the 'exit' handler below.
//
// All three limits only end a hang and claim nothing. Each states beside it what it was measured from (PACT-328).

import { createRequire, syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
import { Worker } from 'node:worker_threads';
// First, so that the limits below wrap its functions: it refuses a program a test file may not start (PACT-517).
import './program-starts.mts';
import { awaitOwnEnd } from './wait.mts';

/**
 * A synchronous child's limit when its caller set none: a minute under run.mjs's TEST_TIMEOUT_MS, so the child's own error
 * names it first, and still past the slowest whole test measured on CI (131 s), so no healthy child meets it.
 */
export const SPAWN_TIMEOUT_MS = Number(process.env.PACT_TEST_SPAWN_TIMEOUT_MS) || 240_000;

const childProcess = createRequire(import.meta.url)('node:child_process');
const { spawnSync, execFileSync, execSync } = childProcess;
const isOptions = v => v !== null && typeof v === 'object' && !Array.isArray(v);
/** The options with a timeout: the caller's own, else SPAWN_TIMEOUT_MS. A timeout of 0, which means none, gets one too. */
const held = options => (options?.timeout ? options : { ...options, timeout: SPAWN_TIMEOUT_MS });
/** The arguments with the options last held: a call may leave out the argument list, the options, or both. */
function withTimeout(args, at) {
  const out = [...args];
  if (Array.isArray(out[at - 1]) || out[at - 1] === undefined || out[at - 1] === null) out[at] = held(isOptions(out[at]) ? out[at] : undefined);
  else if (isOptions(out[at - 1])) out[at - 1] = held(out[at - 1]);
  return out;
}

/** The timeout a call's own options set, if any. */
const ownTimeout = args => [args[1], args[2]].find(isOptions)?.timeout;
childProcess.spawnSync = function heldSpawnSync(...args) {
  const result = spawnSync.apply(this, withTimeout(args, 2));
  // A timeout the caller set is the caller's to handle, as gate code does with its own refusals: only the preload's throws.
  if (result.error?.code === 'ETIMEDOUT' && !ownTimeout(args)) {
    throw new Error(`spawnSync ${String(args[0])} ran past ${SPAWN_TIMEOUT_MS} ms and was ended\nNEXT: find what that command waits on; give the call its own timeout only if it does real work that long`, { cause: result.error });
  }
  return result;
};
childProcess.execFileSync = function heldExecFileSync(...args) {
  return execFileSync.apply(this, withTimeout(args, 2));
};
childProcess.execSync = function heldExecSync(command, options) {
  return execSync.call(this, command, held(isOptions(options) ? options : undefined));
};
// The ESM named exports (`import { spawnSync } from 'node:child_process'`) take the new functions too.
syncBuiltinESMExports();

/**
 * How long a test file may go with no test starting or ending: half a minute past run.mjs's TEST_TIMEOUT_MS, by which a test
 * that can be ended has been ended and named, so no healthy file meets it.
 */
export const QUIET_MS = Number(process.env.PACT_TEST_QUIET_MS) || 330_000;
const NAME_BYTES = 400;

/** Starts the thread that watches this file, and tells it of each test's start and end. */
async function watchFile(file: string) {
  const { afterEach, beforeEach } = await import('node:test');
  // Three numbers (how many events, the length of the last one's text, and 1 once the thread is ending the file), then that text.
  const shared = new SharedArrayBuffer(12 + NAME_BYTES);
  const ticks = new Int32Array(shared, 0, 3);
  const name = new Uint8Array(shared, 12);
  const tick = (event: string, test: string) => {
    // encodeInto stops at the last whole character that fits.
    const text = Buffer.alloc(NAME_BYTES);
    const { written } = new TextEncoder().encodeInto(`${event} ${test}`, text);
    name.set(text);
    Atomics.store(ticks, 1, written);
    Atomics.add(ticks, 0, 1);
    Atomics.notify(ticks, 0);
  };
  beforeEach(t => tick('started', t.name));
  afterEach(t => tick('ended', t.name));
  // The thread ends the file's children before the file. Without the child that held it open, the file could then finish by
  // itself, counted as passed, and take the thread with it before the rest is ended (PACT-467). So it waits here to be ended,
  // and has a failing exit code should that wait run out.
  // Not covered: a file whose own 'exit' handlers were already running when the thread began to end it, or end the process
  // before this one runs.
  process.on('exit', () => {
    if (!Atomics.load(ticks, 2)) return;
    process.exitCode = 1;
    awaitOwnEnd(ticks);
  });
  // No execArgv: the thread must not load this preload again. Unref'd, so it never keeps a finished file alive.
  new Worker(new URL('./hang-watch.mts', import.meta.url), { workerData: { shared, file, quietMs: QUIET_MS }, execArgv: [] }).unref();
}

// Only in a test file's own process: node loads the preload into the runner too, and a test may load it into a script.
const script = basename(process.argv[1] ?? '');
if (/\.test\.m[jt]s$/.test(script)) await watchFile(script);

// TRIAL, never for merging: each test file's start and end, written outside the repo.
const { appendFileSync } = createRequire(import.meta.url)('node:fs');
const note = what => appendFileSync(new URL('../../../hang-files.log', import.meta.url), `${new Date().toISOString()} ${what} ${process.pid} ${basename(process.argv[1] ?? 'runner')}\n`);
note('start');
process.on('exit', () => note('end'));
