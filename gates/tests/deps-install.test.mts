// The packages' swap at install level (PACT-453): a program that still holds an old native module open, which on
// Windows can be moved but not deleted, neither stops an apply nor the ones after it.
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { applyBoundInProcess, home, passed, sharedRepo, WIN } from './install-harness.mts';
import { REPO } from './text.mts';

/** This platform's keyring binary, as npm installed it in the checkout. */
function nativeModule() {
  const scope = join(REPO, 'pact', 'deps', 'node_modules', '@napi-rs');
  for (const d of readdirSync(scope)) for (const f of readdirSync(join(scope, d))) if (f.endsWith('.node')) return join(scope, d, f);
  return assert.fail('pact/deps/node_modules holds no keyring binary');
}

/** A program running in `cwd` that has loaded each native module, and runs until its stdin ends. */
async function holder(cwd: string, files: string[]) {
  const child = spawn(process.execPath, ['-e', "for (const f of process.argv.slice(1)) process.dlopen({ exports: {} }, f); process.stdin.resume(); console.log('held');", ...files], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  const [first] = await Promise.race([once(child.stdout, 'data'), once(child, 'exit')]);
  assert.match(String(first), /^held/, 'the program loaded the modules');
  return child;
}
async function close(child: ChildProcess) {
  if (child.exitCode !== null) return;
  const gone = once(child, 'exit');
  child.stdin?.end();
  await gone;
}

test('PACT-453: with a program holding old native modules open, an update of the packages finishes for all three apps and names what it left, so does the next one, and the first after it closes clears them', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const depsHome = join(h, '.pact', 'deps');
  const plant = (rel: string) => {
    const p = join(depsHome, ...rel.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    copyFileSync(nativeModule(), p);
    return p;
  };
  const left = () => readdirSync(depsHome).filter(n => n.startsWith('.deps-')).sort();
  const warned = (out: string) => [...out.matchAll(/^WARN: ~\/\.pact\/deps\/(\S+) could not be deleted/gm)].map(m => m[1]).sort();
  mkdirSync(join(h, '.pact'), { recursive: true });
  writeFileSync(join(h, '.pact', 'config.json'), JSON.stringify({ schema: 1, commands: [], harnesses: { install: ['claude', 'codex', 'antigravity'] } }));
  // Windows alone keeps a loaded file on disk.
  const stuck = WIN ? ['.deps-next', '.deps-old'] : [];
  // A folder an older install left, which each apply removes once it is empty.
  const shim = join(h, '.pact', 'gh-shim');
  mkdirSync(shim);
  const shimState = (out: string) => [existsSync(shim), /^WARN: ~\/\.pact\/gh-shim could not be checked or removed/m.test(out)];
  const child = await holder(shim, [plant('node_modules/held/a.node'), plant('.deps-next/held/b.node')]);
  try {
    const first = await applyBoundInProcess(repo, h);
    passed(first);
    for (const f of ['settings.json', '.codex/hooks.json', '.gemini/config/hooks.json']) assert.match(first.stdout, new RegExp(`^merged ${f.replaceAll('.', '\\.')}`, 'm'), first.out);
    assert.deepEqual([left(), warned(first.stdout)], [stuck, stuck], first.out);
    assert.deepEqual(shimState(first.stdout), [WIN, WIN], first.out);
    writeFileSync(join(depsHome, 'node_modules', 'changed'), '');
    const second = await applyBoundInProcess(repo, h, { fresh: true });
    passed(second);
    assert.match(second.stdout, /^installed ~\/\.pact\/deps\/node_modules/m, second.out);
    assert.deepEqual([left(), warned(second.stdout)], [stuck, stuck], second.out);
  } finally {
    await close(child);
  }
  const last = await applyBoundInProcess(repo, h, { fresh: true });
  passed(last);
  assert.doesNotMatch(last.stdout, /^installed ~\/\.pact\/deps\/node_modules/m, last.out);
  assert.deepEqual([left(), warned(last.stdout)], [[], []], last.out);
  assert.deepEqual(shimState(last.stdout), [false, false], last.out);
});
