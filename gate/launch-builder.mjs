// What the launcher (bin/pact.mjs) runs in its clone on the Scriptorium choice:
//   node gate/launch-builder.mjs [--fetch] [--home <path>]
// A fresh clone holds no npm packages and the builder needs them, so this puts
// them in the clone's pact/deps as the install does, from npm's cache only
// unless --fetch, then runs the builder, which writes the page under the home
// folder. It installs nothing under ~/.pact. The launcher on npm changes
// rarely, so what this choice does lives here, where a release can change it.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { nextFor } from './install-core.mjs';
import { installPackages } from './install-io.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const { values } = parseArgs({ options: { fetch: { type: 'boolean', default: false }, home: { type: 'string' } } });
const home = values.home ?? homedir();
const say = (/** @type {string} */ line) => process.stdout.write(`${line}\n`);

/** The step after a refusal: the install's own, with the command this choice came from in place of the dry run. */
const next = (/** @type {string} */ rule) => rule === 'deps-not-cached'
  ? "NEXT: npm's cache lacks a package the builder needs. Read the registry line above; if it is the registry you mean to fetch from, run the same command again with --builder and --fetch."
  : (nextFor(rule) ?? '').replaceAll('run the dry run again', 'run the command again');

const dir = join(ROOT, 'pact', 'deps');
// An earlier run's packages: npm ci replaces them anyway, and a run that was stopped may have left half of them.
rmSync(join(dir, 'node_modules'), { recursive: true, force: true });
// The person's own environment, --home or not, so npm reads their cache and registry.
const packages = installPackages({ dir, env: process.env, fetch: values.fetch, execPath: process.execPath, say });
if ('rule' in packages) {
  say(`REFUSED: ${packages.why} [${packages.rule}]`);
  say(next(packages.rule));
  process.exitCode = 1;
} else {
  const own = join(home, '.pact', 'builder.json');
  const file = existsSync(own) ? own : join(ROOT, 'examples', 'pact-config', 'builder.json');
  const built = spawnSync(process.execPath, [join(ROOT, 'builder', 'build.mjs'), '--builder', file], { cwd: home, env: { ...process.env, HOME: home, USERPROFILE: home }, stdio: 'inherit', windowsHide: true, shell: false });
  process.exitCode = built.status ?? 1;
}
