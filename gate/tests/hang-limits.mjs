// A hang ends and names itself (PACT-280 item 4, GRIM-527 lessons 12 and 13). run.mjs loads this before the test files, with
// --import, and passes --test-timeout as well.
//
// The test runner's timeout cannot stop a synchronous child: spawnSync, execFileSync and execSync block the event loop it
// needs. So each of the three gets SPAWN_TIMEOUT_MS when its caller gave no timeout, short of run.mjs's TEST_TIMEOUT_MS,
// and a spawnSync that runs out of that default throws an error that names the command, in place of a result a test would
// misread; one that runs out of its caller's own timeout returns its result as before, for the caller to handle. The
// gate's own code that a test calls in-process is held the same way, as it uses the same module.
//
// Both limits only end a hang and claim nothing. They are about 10 times the slowest test measured on CI, 35 s on the Windows
// job (run 50348198660, main at 864255b1).

import { createRequire, syncBuiltinESMExports } from 'node:module';

/**
 * A synchronous child's limit when its caller set none: a minute under run.mjs's TEST_TIMEOUT_MS, so the child's own error
 * names it first, and still past the slowest whole test measured on CI (109 s), so no healthy child meets it.
 */
export const SPAWN_TIMEOUT_MS = Number(process.env.PACT_TEST_SPAWN_TIMEOUT_MS) || 180_000;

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
