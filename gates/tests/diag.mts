// DIAGNOSIS for PACT-517, never for merging: what each test file's process starts, by kind, and a CPU profile of guard-install.
import { writeSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { Session } from 'node:inspector';
import { basename } from 'node:path';

const script = basename(process.argv[1] ?? '');
if (/\.test\.m[jt]s$/.test(script) && !process.execArgv.includes('--test')) {
  const cp = createRequire(import.meta.url)('node:child_process');
  const spent: Record<string, [number, number]> = {};
  const words = (s: unknown) => String(s).replace(/\s+/g, '_').slice(0, 40);
  const kind = (cmd: unknown, args: unknown) => {
    const prog = basename(String(cmd)).replace(/\.exe$/i, '').split(' ')[0].toLowerCase();
    const a = Array.isArray(args) ? args.map(String) : [];
    if (prog === 'git') {
      let i = 0;
      while (i < a.length && a[i].startsWith('-')) i += a[i] === '-C' || a[i] === '-c' ? 2 : 1;
      return `git/${words(a[i] ?? '')}`;
    }
    if (String(cmd) === process.execPath || prog === 'node') {
      const at = a.findIndex(x => /\.(mjs|mts|cjs|js|ts)$/.test(x) && !x.startsWith('-') && !x.startsWith('file:'));
      return `node/${at < 0 ? words(a.find(x => x.startsWith('-')) ?? '') : words(basename(a[at]))}`;
    }
    return prog;
  };
  const add = (k: string, ms: number) => {
    const at = (spent[k] ??= [0, 0]);
    at[0] += 1;
    at[1] += ms;
  };
  for (const name of ['spawnSync', 'execFileSync', 'execSync', 'spawn', 'execFile', 'fork']) {
    const real = cp[name];
    const held = function (this: unknown, ...args: unknown[]) {
      const k = name === 'fork' ? `node/${words(basename(String(args[0])))}` : kind(args[0], args[1]);
      const from = performance.now();
      if (name.endsWith('Sync')) {
        try {
          return real.apply(this, args);
        } finally {
          add(k, performance.now() - from);
        }
      }
      const c = real.apply(this, args);
      c.once?.('exit', () => add(`async:${k}`, performance.now() - from));
      return c;
    };
    cp[name] = Object.defineProperties(held, Object.getOwnPropertyDescriptors(real));
  }
  syncBuiltinESMExports();
  (globalThis as any).__diag = add;
  const profiled = script === 'guard-install.test.mts';
  const session = new Session();
  if (profiled) {
    session.connect();
    session.post('Profiler.enable');
    session.post('Profiler.setSamplingInterval', { interval: 1000 });
    session.post('Profiler.start');
  }
  process.on('exit', () => {
    const out = (s: string) => writeSync(2, `${s}\n`);
    out(`KINDS ${script} ${Math.round(performance.now())} ${Object.entries(spent).map(([k, [n, ms]]) => `${k}=${n}=${Math.round(ms)}`).join(' ')}`);
    if (!profiled) return;
    session.post('Profiler.stop', (e, r: any) => {
      if (e) return out(`PROF error ${e.message}`);
      const p = r.profile;
      const nodes = new Map<number, any>(p.nodes.map((n: any) => [n.id, n]));
      const parent = new Map<number, number>();
      for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
      const nm = (n: any) => `${n.callFrame.functionName || '(anon)'}@${n.callFrame.url.split(/[\\/]/).slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`;
      const self: Record<string, number> = {};
      const total: Record<string, number> = {};
      p.samples.forEach((id: number, i: number) => {
        const ms = p.timeDeltas[i] / 1000;
        const s = nm(nodes.get(id));
        self[s] = (self[s] ?? 0) + ms;
        const seen = new Set<string>();
        for (let x: number | undefined = id; x; x = parent.get(x)) {
          const k = nm(nodes.get(x));
          if (!seen.has(k)) {
            seen.add(k);
            total[k] = (total[k] ?? 0) + ms;
          }
        }
      });
      for (const [t, o, n] of [['SELF', self, 40], ['TOTAL', total, 90]] as const) for (const [k, v] of Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n)) out(`PROF ${t} ${Math.round(v)} ${k}`);
    });
  });
}
