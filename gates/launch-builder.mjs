// What the launcher (bin/pact.mjs) runs in its clone on the Scriptorium choice:
//   node gates/launch-builder.mjs [--fetch] [--home <path>]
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

const FLOOR = '24.15'; // equal to gates/shared.mts's NODE_FLOOR, which a Node too old to run TypeScript can't load
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const { values } = parseArgs({ options: { fetch: { type: 'boolean', default: false }, home: { type: 'string' } } });
const home = values.home ?? homedir();
const say = (/** @type {string} */ line) => process.stdout.write(`${line}\n`);

const dir = join(ROOT, 'pact', 'deps');
// A Node below the floor stops here, before npm runs. An earlier run's packages: npm ci replaces them anyway, and a run that was stopped may have left half of them.
const [major, minor] = process.versions.node.split('.').map(Number);
const [least, leastMinor] = FLOOR.split('.').map(Number);
if (major < least || (major === least && minor < leastMinor)) {
  say(`REFUSED: the builder needs Node ${FLOOR} or later; this is Node ${process.versions.node}. [node-old]`);
  say(`NEXT: update Node to ${FLOOR} or later, then run the same command again.`);
  say('RESULT: refused');
  process.exit(1);
}
// Loaded only now: an older Node can't run these.
const { nextForBuilder } = await import('./install-core.mts');
const { installPackages } = await import('./install-io.mts');
/** @type {any} */
let packages;
try {
  rmSync(join(dir, 'node_modules'), { recursive: true, force: true });
} catch {
  packages = { rule: 'deps-busy', why: "the packages an earlier run left in the launcher's clone could not be deleted: a program holds a file there open." };
}
// The person's own environment, --home or not, so npm reads their cache and registry.
packages ??= installPackages({ dir, env: process.env, fetch: values.fetch, execPath: process.execPath, say });
if ('rule' in packages) {
  say(`REFUSED: ${packages.why} [${packages.rule}]`);
  say(nextForBuilder(packages.rule));
  say('RESULT: refused');
  process.exitCode = 1;
} else {
  const own = join(home, '.pact', 'builder.json');
  const file = existsSync(own) ? own : join(ROOT, 'examples', 'pact-config', 'builder.json');
  const built = spawnSync(process.execPath, [join(ROOT, 'builder', 'build.mts'), '--builder', file], { cwd: home, env: { ...process.env, HOME: home, USERPROFILE: home }, stdio: 'inherit', windowsHide: true, shell: false });
  process.exitCode = built.status ?? 1;
  if (built.status === 0) {
    // The page's own command starts at $HOME, which isn't the folder --home names.
    say('Press Send to your agent on that page. Your agent saves the setup it is given to a file, then runs, with NODE_OPTIONS cleared and that file\'s path in place of <setup file>:');
    say(`  node "${join(ROOT, 'builder', 'save.mts')}" <setup file>${values.home === undefined ? '' : ` --home "${home}"`}`);
  }
}
