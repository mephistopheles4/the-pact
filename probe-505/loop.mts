// Runs the hook's exact command as guard.test.mts does, over and over, and counts what sticks.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { guardCommand } from '../gates/install-guard.mts';
const until = Date.now() + Number(process.argv[2]) * 1000;
const home = join(mkdtempSync(join(tmpdir(), 'p505-')), "o'x (b) hom\u00e9");
mkdirSync(home);
const BIG = JSON.stringify({ x: 'x'.repeat(1024 * 1024) });
const ENDINGS = { exit1: 'process.exit(1);', kill: "process.kill(process.pid, 'SIGKILL');", answer1: "process.stdout.write('{}'); process.exitCode = 1;", reads: 'for await (const c of process.stdin);' };
const env = { ...process.env, PATH: [dirname(process.execPath), process.env.PATH].join(delimiter) };
const tally = {};
while (Date.now() < until) {
  for (const [name, text] of Object.entries(ENDINGS)) {
    for (const [size, input] of Object.entries({ big: BIG, small: '{}' })) {
      const dir = join(home, name);
      mkdirSync(dir, { recursive: true });
      const script = join(dir, 'antigravity.mjs');
      writeFileSync(script, text);
      const t = performance.now();
      const r = spawnSync('/bin/sh', ['-c', guardCommand({ script, platform: process.platform, systemRoot: undefined })], { cwd: home, input, encoding: 'utf8', env, timeout: 25_000 });
      const ms = Math.round(performance.now() - t);
      const k = tally[`${name}/${size}`] ??= { runs: 0, stuck: 0, other: 0, max: 0 };
      k.runs++;
      k.max = Math.max(k.max, ms);
      if (r.error?.code === 'ETIMEDOUT') { k.stuck++; console.log(`STUCK ${name}/${size} at ${new Date().toISOString()} after ${ms} ms, stdout ${JSON.stringify(r.stdout).slice(0, 80)}`); }
      else if (r.error || r.status !== 0) { k.other++; console.log(`OTHER ${name}/${size} ${r.error?.code} ${r.status}`); }
    }
  }
}
console.log(`TALLY ${JSON.stringify(tally)}`);
