// The wait the gate's tests share (PACT-223, PACT-280). A test that sleeps a fixed time and then checks passes or fails by how
// busy the runner is; one that waits for the thing it needs does not. Import this rather than write a loop of sleeps.
//
// No wait here for a test takes a time from its caller. HANG_MS only ends a hang, and claims nothing: no test passes or fails by how long a
// thing took, only by whether it came.

import { readFileSync } from 'node:fs';

// Taken before any test can mock the clock, so that the wait goes on in real time under t.mock.timers.
const { setTimeout: realSetTimeout } = globalThis;

/**
 * The one deadline of every wait a test makes (PACT-328): a 30 s floor. The slowest wait measured on CI took 0.97 s (the install printing
 * BACKUP STARTED, macOS, PR #938's run of all four jobs), and twice that is mostly process start, which a busy runner can
 * stretch many times over; the floor ends a hang well inside run.mjs's TEST_TIMEOUT_MS without failing a slow start.
 */
export const HANG_MS = 30_000;
const EVERY_MS = 10;

/**
 * Calls `check` until it returns a truthy value, and returns that value. `check` may be async; a throw counts as not yet. At
 * the deadline it fails with `what` and the last error, if there was one.
 */
export async function until(check, what, ...more) {
  if (more.length > 0) throw new Error(`until takes no time of its own: ${what}\nNEXT: drop the time; until waits for the check up to HANG_MS, which only ends a hang`);
  const end = performance.now() + HANG_MS;
  let failed;
  for (;;) {
    const last = performance.now() >= end;
    try {
      const value = await check();
      if (value) return value;
    } catch (e) {
      failed = e;
    }
    if (last) throw new Error(`not within ${HANG_MS} ms: ${what}${failed ? ` (last error: ${failed.message})` : ''}`, { cause: failed });
    await new Promise(done => realSetTimeout(done, EVERY_MS));
  }
}

/**
 * The timers a page or program under test runs on, read when it is called: a test that mocks the clock with t.mock.timers
 * first hands its code the mocked ones. This module is the one place a test names a timer.
 */
export const timersNow = () => ({ setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });

/** Whether the process still runs. */
export const alive = pid => {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  // A process that was killed and has no parent left to reap it stays as a zombie in a container without an init.
  try {
    return !/^\d+ \(.*\) Z /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return true;
  }
};

/**
 * Resolves after every immediate queued before it has run: an order, not a time. For code that starts on its next immediate,
 * such as a prompt that drops keys sent sooner, this waits for that start and for nothing else.
 */
export const afterImmediates = () => new Promise(done => setImmediate(done));

/**
 * Returns once the shared count in `ticks[0]` has stood still for `quietMs`, blocking its thread: for hang-watch.mts alone,
 * whose thread must notice when the test file's own thread can't run. It takes its time from hang-limits.mts, which states what
 * the time is measured from; like HANG_MS it only ends a hang.
 */
export function untilStill(ticks, quietMs) {
  let seen = Atomics.load(ticks, 0);
  while (Atomics.wait(ticks, 0, seen, quietMs) !== 'timed-out') seen = Atomics.load(ticks, 0);
}

/**
 * How long a test file that hang-watch.mts is ending waits for its own end. The thread only has its report to print and its
 * kills to make, so this only ends a hang. Past it the file still fails, but a child not ended by then is left.
 */
const END_MS = 60_000;

/** Blocks a test file that is finishing by itself until hang-watch.mts ends it: for hang-limits.mts alone. Nothing wakes it. */
export function awaitOwnEnd(ticks) {
  Atomics.wait(ticks, 2, 1, END_MS);
}

/** One pass over the input that copies each character: work that grows in step with its length, whatever the characters. */
const linearPass = input => {
  const parts = [];
  for (let i = 0; i < input.length; i++) parts.push(input[i]);
  return parts.join('').length;
};

/**
 * How many times longer `run` takes on `input` than a linear pass does on the same input, in the same process (PACT-223),
 * for code whose own work can't be counted from outside, such as a native regular expression, and that a product time limit
 * bounds, such as the guard hook's timeout. On a slow runner both sides are slow alike, so the ratio holds where a fixed limit
 * in ms did not. Noise only ever adds time, so each side counts its least time: the linear pass over five passes always, and
 * `run` over up to `tries`, measured again only while its ratio is at `limit`. This is the one stopwatch the gate's tests
 * use, kept here with the shared waits so the hygiene guard holds every test file to none (PACT-319).
 */
export function ratioToLinear(run, input, limit, tries = 3) {
  const time = f => {
    const started = performance.now();
    f(input);
    return performance.now() - started;
  };
  let linearMs = Infinity;
  for (let i = 0; i < 5; i++) linearMs = Math.min(linearMs, time(linearPass));
  let ms = Infinity;
  for (let i = 0; i < tries && ms / linearMs >= limit; i++) ms = Math.min(ms, time(run));
  return { ratio: ms / linearMs, ms, linearMs };
}
