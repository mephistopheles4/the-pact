// The example Scriptorium, built from this repository each time the site is built.
// The builder refuses to write under a .claude folder, where worktrees live, so it writes to a temporary one.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export function GET() {
  const repo = resolve(process.cwd(), '..');
  const dir = mkdtempSync(join(tmpdir(), 'pact-site-'));
  const out = join(dir, 'scriptorium.html');
  try {
    execFileSync(process.execPath, ['builder/build.mjs', '--builder', 'builder/presets/level-3-full.json', '--out', out], { cwd: repo, stdio: ['ignore', 'ignore', 'inherit'] });
    return new Response(readFileSync(out), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
