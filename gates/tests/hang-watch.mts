// The thread hang-limits.mts starts beside each test file (PACT-445). It ends a file the runner's own limits can't: one whose
// process is blocked, or whose tests are over while the process stays alive. The runner holds back such a file's results and
// prints nothing, so CI's job used to run into its time limit with no file named.
//
// The file's thread counts each test's start and end in `ticks`. When the count stands still for quietMs, this thread names the
// file and its last test, lists the file's processes, and ends them all, the file's own last. Its text reaches the log
// because the file then ends.

import { spawnSync } from 'node:child_process';
import { writeSync } from 'node:fs';
import { workerData } from 'node:worker_threads';
import { descendants, type Row } from './process-tree.mts';
import { untilStill } from './wait.mts';

const { shared, file, quietMs } = workerData as { shared: SharedArrayBuffer; file: string; quietMs: number };
const ticks = new Int32Array(shared, 0, 3);
const name = new Uint8Array(shared, 12);
const WINDOWS = process.platform === 'win32';

/** Runs a system command; its text is empty if it fails or takes too long, since the report and the kill go on without it. */
function ask(cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 60_000, windowsHide: true });
  return { pid: r.pid, text: r.stdout ?? '' };
}

/** Every process under this file's own, parents first, but the one that lists them: process-tree.mts says what counts. */
function children(): Row[] {
  const { pid: lister, text } = WINDOWS
    ? ask('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { $at = if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { -1 }; "$($_.ProcessId) $($_.ParentProcessId) $at $($_.CommandLine)" }'])
    : ask('ps', ['-Ao', 'pid=,ppid=,args=']);
  const rows = text.split('\n').flatMap(line => {
    const m = (WINDOWS ? /^\s*(\d+)\s+(\d+)\s+(-?\d+)\s*(.*?)\s*$/ : /^\s*(\d+)\s+(\d+)()\s*(.*?)\s*$/).exec(line);
    return m ? [{ pid: Number(m[1]), parent: Number(m[2]), started: Number(m[3]), command: m[4] }] : [];
  });
  return descendants(rows, process.pid, lister);
}

untilStill(ticks, quietMs);

const last = Buffer.from(name.slice(0, Atomics.load(ticks, 1))).toString('utf8') || 'none had started';
const found = children();
const lines = [
  `HUNG: ${file}: no test started or ended for ${quietMs} ms, so the file and its processes are ended`,
  `last test event: ${last}`,
  `its processes: ${found.length === 0 ? 'none' : ''}`,
  ...found.map(c => `  ${c.pid} (parent ${c.parent}) ${c.command.slice(0, 300)}`),
];
// macOS names the call each thread is stuck in; the other two have no such tool on every machine.
if (process.platform === 'darwin') {
  for (const pid of [process.pid, ...found.slice(0, 3).map(c => c.pid)]) lines.push(`stacks of ${pid}:`, ...ask('sample', [String(pid), '1', '-mayDie']).text.split('\n').slice(0, 60));
}
lines.push('NEXT: find what the last test, or the code after it, waits on; a process listed above was still running');
// From here on, a file that finishes by itself fails, and waits to be ended (hang-limits.mts).
Atomics.store(ticks, 2, 1);
writeSync(2, `${lines.join('\n')}\n`);
for (const pid of [...found.map(c => c.pid).reverse(), process.pid]) {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // gone already
  }
}
