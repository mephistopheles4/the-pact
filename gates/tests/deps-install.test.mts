// The packages' swap at install level (PACT-453): a program that still holds an old native module open, which on
// Windows can be moved but not deleted, neither stops an apply nor the ones after it. And what the install says when
// the packages can't be moved, or are all that would change (PACT-455): a step the reader can take without the owner.
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs, { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import * as core from '../install-core.mts';
import { applyBoundInProcess, home, installInProcess, passed, sharedRepo, WIN } from './install-harness.mts';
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

const LIVE = join('.pact', 'deps', 'node_modules');

/** Runs `fn` while each rename that `stops` picks fails as Windows fails it when a program holds the folder. */
async function withStuck<T>(stops: (from: string, to: string) => boolean, fn: () => Promise<T>) {
  const real = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (stops(String(from), String(to))) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
    real(from, to);
  };
  syncBuiltinESMExports();
  try {
    return await fn();
  } finally {
    fs.renameSync = real;
    syncBuiltinESMExports();
  }
}

const intoPlace = (_: string, to: string) => to.endsWith(LIVE);
for (const [label, stops, had, says, holds] of [
  ["the old packages can't be moved aside", from => from.endsWith(LIVE), true, /^REFUSED: ~\/\.pact\/deps\/node_modules could not be moved aside: .* It was left as it was\. /m, 'node_modules'],
  ["the new packages can't be moved in and the old ones are put back", (from, to) => from.includes('.deps-next') && intoPlace(from, to), true, /^REFUSED: the new packages .*; the old ones were put back\. /m, 'node_modules'],
  ["neither the new packages nor the old ones can be moved in", intoPlace, true, /^REFUSED: .* ~\/\.pact\/deps\/node_modules is missing now, and the old packages are in ~\/\.pact\/deps\/\.deps-old\. .* outside Codex\. /m, '.deps-old'],
  ["the new packages can't be moved in and there were no old ones", intoPlace, false, /^REFUSED: .* ~\/\.pact\/deps\/node_modules is missing now, and there were no old packages to put back\. .* outside Codex\. /m, null],
] as [string, (from: string, to: string) => boolean, boolean, RegExp, string | null][]) {
  test(`PACT-455: when ${label}, the apply stops, says how the packages stand and gives the step that works, and that step finishes the install`, async t => {
    const repo = sharedRepo();
    const h = home(t);
    const depsHome = join(h, '.pact', 'deps');
    if (had) {
      mkdirSync(join(h, LIVE), { recursive: true });
      writeFileSync(join(h, LIVE, 'old'), '');
    }
    const cut = await withStuck(stops, () => applyBoundInProcess(repo, h));
    assert.notEqual(cut.code, 0, cut.out);
    assert.match(cut.stdout, says);
    assert.deepEqual(['node_modules', '.deps-old'].filter(n => existsSync(join(depsHome, n, 'old'))), holds === null ? [] : [holds], cut.out);
    assert.equal(existsSync(join(h, LIVE)), holds === 'node_modules', cut.out);
    const end = cut.stdout.slice(cut.stdout.search(/^REFUSED: /m));
    assert.equal(end.split(/\r?\n/)[1], core.nextFor('deps-busy'), end);
    assert.match(end, /^NEXT: .*run the dry run again and apply .*If it stops here again, /m, end);
    assert.doesNotMatch(end, /tell the owner/, end);
    const done = await applyBoundInProcess(repo, h, { fresh: true });
    passed(done);
    assert.match(done.stdout, /^installed ~\/\.pact\/deps\/node_modules/m, done.out);
  });
}

test('PACT-455: a dry run where only the packages would change says so, and not that there is nothing to do', async t => {
  const repo = sharedRepo();
  const h = home(t);
  passed(await applyBoundInProcess(repo, h));
  const dry = async () => {
    const r = await installInProcess(repo, h);
    passed(r);
    return [/^Packages: \S+ will be installed/m, /^Nothing to do\./m, /^Prompt: skip \(nothing;/m].map(re => re.test(r.stdout));
  };
  assert.deepEqual(await dry(), [false, true, true]);
  rmSync(join(h, LIVE), { recursive: true });
  assert.deepEqual(await dry(), [true, false, false]);
});
