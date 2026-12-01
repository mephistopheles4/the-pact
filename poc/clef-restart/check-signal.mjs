import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPaths, sweepServer } from '../../claude/tools/clef.mjs';

const trials = 20;
const fixtureKey = 'a'.repeat(64);
const parent = mkdtempSync(join(tmpdir(), 'clef-signal-'));
const observations = {};

function processState(pid) {
  if (process.platform === 'linux') {
    try {
      const stat = readFileSync('/proc/' + pid + '/stat', 'utf8');
      const state = stat[stat.lastIndexOf(')') + 2];
      return state === 'Z' || state === 'X' ? 'exited, awaiting reap' : 'not yet exited';
    } catch (error) {
      if (error.code === 'ENOENT') return 'PID gone';
      throw error;
    }
  }
  try {
    process.kill(pid, 0);
    return 'PID still visible, exit unknown';
  } catch (error) {
    if (error.code === 'ESRCH') return 'PID gone';
    throw error;
  }
}

try {
  for (let trial = 0; trial < trials; trial += 1) {
    const dir = join(parent, String(trial));
    mkdirSync(dir);
    const run = runPaths(dir);
    const child = spawn(process.execPath, ['-e', 'console.log("ready"); setInterval(() => {}, 1000)'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const exited = once(child, 'exit');
    try {
      await Promise.race([
        once(child.stdout, 'data'),
        exited.then(() => assert.fail('Disposable process exited before it was ready')),
      ]);
      writeFileSync(run.server, JSON.stringify({
        run: 'old', pid: child.pid, port: 1, started: new Date().toISOString(),
      }));
      writeFileSync(run.key, fixtureKey);
      const swept = await sweepServer({
        dir, boundMs: 0, probe: async ({ key }) => key === fixtureKey ? 200 : 401,
      });
      assert.deepEqual(swept, { result: 'ended', pid: child.pid });
      const state = processState(child.pid);
      observations[state] = (observations[state] ?? 0) + 1;
      const [, signal] = await exited;
      assert.equal(signal, 'SIGKILL');
    } finally {
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      if (child.pid) await exited;
    }
  }
  console.log(process.platform + ': ' + trials + ' sweeps; state when each sweep returned');
  console.log(observations);
} finally {
  rmSync(parent, { recursive: true, force: true });
}
