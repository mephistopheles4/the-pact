// Test helpers that read the gate's own files (#151): a gate module's text,
// a plant into it, and a copy of the gate. They read the gate, never the
// payload. Importing this file touches nothing.
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GATE } from './text.mjs';

// ------------------------------------------------------------ a gate module's own text (#155)

/**
 * The files of gate module `name` (`render`, `seam-a`, `project` or `review`)
 * in `gateDir`: `<name>.mjs`, and `<name>-core.mjs` when it exists. A test that
 * reads or plants a module's text looks in both, so moving code between the
 * two can't leave it reading, or planting into, a file that no longer holds it.
 */
export function moduleFiles(gateDir, name) {
  const files = [join(gateDir, `${name}.mjs`)];
  const core = join(gateDir, `${name}-core.mjs`);
  if (existsSync(core)) files.push(core);
  return files;
}

/** The one file of module `name` that holds `text`; fails unless `text` occurs exactly once across the module's files. */
export function moduleFileHolding(gateDir, name, text) {
  const hits = moduleFiles(gateDir, name).flatMap(p => Array(readFileSync(p, 'utf8').split(text).length - 1).fill(p));
  assert.equal(hits.length, 1, `expected exactly one ${JSON.stringify(text)} in gate module ${name}, found ${hits.length}`);
  return hits[0];
}

/** The one match of `re` across module `name`'s files; fails unless there is exactly one. */
export function moduleMatch(gateDir, name, re) {
  const all = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  const hits = moduleFiles(gateDir, name).flatMap(p => [...readFileSync(p, 'utf8').matchAll(all)]);
  assert.equal(hits.length, 1, `expected exactly one match of ${re} in gate module ${name}, found ${hits.length}`);
  return hits[0];
}

/** Plant into module `name` in `gateDir`: replace its one `from` with `to`. Returns the planted file. */
export function plantModule(gateDir, name, from, to) {
  const p = moduleFileHolding(gateDir, name, from);
  writeFileSync(p, readFileSync(p, 'utf8').replace(from, () => to));
  return p;
}

// In the gate folder but never staged: its tests, and CI's three checks with their packages (PACT-395).
const NOT_STAGED = ['tests', 'eslint', 'mdlint', 'typecheck', 'node_modules', 'package.json', 'package-lock.json'].map(n => join(GATE, n));
/** A cpSync filter over the gate folder that takes what the install stages. */
export const gateCode = src => !NOT_STAGED.includes(src);

/**
 * A copy of every file in the gate folder outside its tests, under
 * `<dest>/gate`, as the install stages it, with the pact's packages beside it
 * in `<dest>/pact/deps` (PACT-290) and their loader at `<dest>/pact/deps-load.mjs`
 * (PACT-297), and the taught commands the renderer reads (PACT-378). Returns the copy's gate folder.
 */
export function copyGate(dest) {
  cpSync(GATE, join(dest, 'gates'), { recursive: true, filter: gateCode });
  cpSync(join(GATE, '..', 'pact', 'deps'), join(dest, 'pact', 'deps'), { recursive: true });
  cpSync(join(GATE, '..', 'pact', 'deps-load.mjs'), join(dest, 'pact', 'deps-load.mjs'));
  cpSync(join(GATE, '..', 'pact', 'guard', 'github-commands.mjs'), join(dest, 'pact', 'guard', 'github-commands.mjs'));
  return join(dest, 'gates');
}

/**
 * Plant into the renderer in `gateDir` a version that never reads the pact's
 * default (#183 T4a), so a home with no configuration renders CONFIG none:
 * how a bad case reaches the install's no-configuration checks on a home install.
 */
export function plantNoDefault(gateDir) {
  return plantModule(gateDir, 'render', 'const [source, out, home, defaultDir = null] = argv;', 'const [source, out, home] = argv;\n  const defaultDir = null;');
}
