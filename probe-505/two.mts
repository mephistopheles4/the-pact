// node two.mts <variant> <seconds>: node's own ways of sending the call.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardCommand } from '../gates/install-guard.mts';
const [variant, secs] = process.argv.slice(2);
const until = Date.now() + Number(secs) * 1000;
const script = join(mkdtempSync(join(tmpdir(), 'p505-')), 'antigravity.mjs');
writeFileSync(script, 'process.exit(1);');
const hook = guardCommand({ script, platform: 'darwin', systemRoot: undefined });
if (variant === 'print') { console.log(hook); process.exit(0); }
// `plain` has no hook and no node: a program that starts reading a little late.
const command = variant === 'plain' ? 'sleep 0.04; cat >/dev/null # antigravity.mjs' : hook;
const input = JSON.stringify({ x: 'x'.repeat(1024 * 1024) });
let runs = 0, stuck = 0;
while (Date.now() < until) {
  runs++;
  if (variant === 'async') {
    await new Promise<void>(done => {
      const c = spawn('/bin/sh', ['-c', command], { stdio: ['pipe', 'pipe', 'pipe'] });
      const t = setTimeout(() => { stuck++; console.log(`STUCK async, stdin finished ${c.stdin.writableFinished}`); c.kill('SIGKILL'); }, 15_000);
      c.stdout.resume(); c.stderr.resume(); c.stdin.on('error', e => console.log('stdin error', e.message));
      c.on('exit', () => { clearTimeout(t); done(); });
      c.stdin.end(input);
    });
  } else if (spawnSync('/bin/sh', ['-c', command], { input, timeout: 15_000 }).error) { stuck++; console.log(`STUCK ${variant}`); }
}
console.log(`TALLY ${JSON.stringify({ [variant]: { runs, stuck, other: 0 } })}`);
