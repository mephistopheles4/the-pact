// The wait the gate's tests share (PACT-223, PACT-280). A test that sleeps a fixed time and then checks passes or fails by how
// busy the runner is; one that waits for the thing it needs does not. Import this rather than write a loop of sleeps.
//
// No wait here takes a time from its caller. HANG_MS only ends a hang, and claims nothing: no test passes or fails by how long a
// thing took, only by whether it came.

// Taken before any test can mock the clock, so that the wait goes on in real time under t.mock.timers.
const { setTimeout: realSetTimeout } = globalThis;

/** The one deadline of every wait: far past anything a busy runner takes, short of CI's job limit. */
export const HANG_MS = 90_000;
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
