// A test of our own decision starts no program (PACT-517). hang-limits.mts loads this before every test file. In one that is
// not on gates/testlint/program-files.txt, each call that starts a program throws, whether the test made it or the code it calls. Our own
// code may catch that error, so the file also fails at its end.
//
// It sees what this process starts, and not what a started program starts in turn. A test file run without the runner does
// not load it. On a full run it prints how many programs each listed file started.

import { readFileSync, realpathSync, writeSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { allProblems, mayStart, parseProgramFiles, refusal } from '../testlint/program-files.mts';

const CALLS = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'];

/** The test file this process runs, or null: node loads the hook into its runner too, and a test may load it into a script. */
function testFile(): string | null {
  const script = process.argv[1];
  if (!script || process.execArgv.includes('--test') || !/\.test\.m[jt]s$/.test(script)) return null;
  const at = realpathSync.native(script);
  return dirname(at) === realpathSync.native(import.meta.dirname) ? basename(at) : null;
}

const file = testFile();
if (file !== null) {
  const childProcess = createRequire(import.meta.url)('node:child_process');
  const list = parseProgramFiles(readFileSync(join(import.meta.dirname, '..', 'testlint', 'program-files.txt'), 'utf8'));
  const { platform } = process;
  const allowed = mayStart(list, file, platform);
  const started: string[] = [];
  let ended = false;
  const refuse = (problem: string) => {
    writeSync(2, `REFUSED: ${problem}\n`);
    process.exitCode = 1;
  };
  const note = (command: unknown) => {
    const program = basename(String(command));
    started.push(program);
    if (allowed) return;
    // An exit handler of the test's own runs after the check at the end, and may catch this error too.
    if (ended) refuse(refusal(file, program));
    throw new Error(refusal(file, program));
  };
  // MEASUREMENT, out before review: how long this file's own process spends in each call.
  const spent: Record<string, [number, number]> = {};
  const timed = (name: string, fn: () => unknown) => {
    const from = performance.now();
    try {
      return fn();
    } finally {
      const at = (spent[name] ??= [0, 0]);
      at[0] += 1;
      at[1] += performance.now() - from;
    }
  };
  const nodeFs = createRequire(import.meta.url)('node:fs');
  for (const name of ['fsyncSync', 'cpSync', 'rmSync', 'writeFileSync', 'copyFileSync', 'readFileSync', 'renameSync', 'mkdirSync', 'openSync']) {
    const real = nodeFs[name];
    nodeFs[name] = function (this: unknown, ...args: unknown[]) {
      return timed(name, () => real.apply(this, args));
    };
  }
  for (const name of CALLS) {
    const real = childProcess[name];
    const held = function (this: unknown, ...args: unknown[]) {
      note(args[0]);
      return timed(name, () => real.apply(this, args));
    };
    const props = Object.getOwnPropertyDescriptors(real);
    // exec and execFile carry a promise form of their own, which calls the real one.
    const promised = real[promisify.custom];
    if (promised) Object.assign(props, { [promisify.custom]: { value: (...args: unknown[]) => (note(args[0]), promised(...args)) } });
    childProcess[name] = Object.defineProperties(held, props);
  }
  syncBuiltinESMExports();

  const full = process.env.PACT_TEST_FULL === '1';
  process.on('exit', () => {
    ended = true;
    if (full) writeSync(2, `SPENT ${file} ${Math.round(performance.now())} ${Object.entries(spent).map(([k, [n, ms]]) => `${k}:${n}:${Math.round(ms)}`).join(' ')}\n`);
    if (full && allowed) writeSync(2, `STARTS ${file} ${started.length}\n`);
    for (const problem of allProblems({ list, file, platform, full, started })) refuse(problem);
  });
}
