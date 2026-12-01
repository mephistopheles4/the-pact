import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as clef from '../../claude/tools/clef.mjs';

// Exercise ensure and its real sweep with a simulated PID, listener and signal.
const dir = mkdtempSync(join(tmpdir(), 'clef-order-'));
try {
  const paths = clef.paths(dir);
  const run = clef.runPaths(dir);
  const [platform] = Object.keys(clef.SERVER.archives);
  const archive = clef.SERVER.archives[platform];
  mkdirSync(paths.runtime, { recursive: true });
  mkdirSync(paths.models, { recursive: true });
  writeFileSync(join(paths.runtime, clef.destName(archive.exe, archive.exe)), 'placeholder');
  writeFileSync(paths.model, 'placeholder');
  writeFileSync(paths.setup, JSON.stringify({
    platform, tag: clef.SERVER.tag, model: clef.MODEL.sha256, backend: 'cpu', node: process.execPath,
  }));

  const now = Date.now();
  const pid = 12345;
  const fixtureKey = 'a'.repeat(64);
  writeFileSync(run.server, JSON.stringify({ run: 'old', pid, port: 1, started: new Date(now).toISOString() }));
  writeFileSync(run.key, fixtureKey);
  const events = [];
  const alive = candidate => candidate === pid;

  await clef.ensure({
    dir, platform: 'darwin', line: 'keeper', liveCheck: async () => null,
    sweep: options => clef.sweepServer({
      ...options,
      now: () => now,
      uptime: () => 60,
      alive,
      probe: async ({ key }) => key === fixtureKey ? 200 : 401,
      kill: candidate => {
        assert.equal(candidate, pid);
        events.push('signal sent');
        // Model a signal that was accepted while exit is still pending.
      },
    }),
    supervisorCommand: () => {
      events.push({
        action: 'replacement selected',
        oldPidAlive: alive(pid),
        oldRecordPresent: existsSync(run.server),
      });
      throw new Error('Stop this experiment before spawning a process');
    },
  });

  assert.deepEqual(events, [
    'signal sent',
    { action: 'replacement selected', oldPidAlive: true, oldRecordPresent: false },
  ]);
  console.log('Observed: signal sent, old record dropped, replacement selected before old PID exit.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
