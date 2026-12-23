// The gate's source pins: the only tests that read shipped code as text, each a copy that must agree with its source or a
// property the running code can't show. The hygiene guard allows a read of shipped code here and nowhere else, and refuses
// a pin here with no reason. The owner approves each pin at review (PACT-319, lead's decision 439).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as clef from '../../pact/tools/clef.mjs';
import { BOOT_AGAIN, BOOT_KEEP, BOOT_NPM_KEEP, BOOT_PARTIAL, BOOT_REFRESH_DROP, BOOT_REFRESH_RE, BOOT_STAGED, bootStaged } from './install-harness.mjs';
import { IDENTITY_STEP_RE } from '../install-core.mjs';
import { NPM_ENV_KEYS } from '../deps.mjs';
import { REPO } from './text.mjs';

const CLEF = readFileSync(join(REPO, 'pact', 'tools', 'clef.mjs'), 'utf8');

// Pin: a second row for one platform key in an object literal silently replaces the first, which no run can see.
test('source pin: the clef server pin table holds one row per platform key', () => {
  // The two Apple Silicon rows are built from one asset, not written as rows, so they are not listed here.
  const keys = ['win32-x64-cpu', 'win32-x64-vulkan', 'linux-x64-cpu', 'linux-x64-vulkan', 'linux-arm64-cpu', 'win32-arm64-cpu', 'darwin-x64-cpu'];
  for (const key of keys) assert.equal(CLEF.split(`'${key}': Object.freeze(`).length, 2, `one row for ${key}`);
});

// Pin: serve forks its keeper with options no caller can see, so its flags, its node and its environment are read here.
test('source pin: clef starts only its supervisor and server, forks its keeper from its own file with no node flags, and imports child_process once', () => {
  assert.equal(CLEF.split(/\bfork\(/).length - 1, 1, 'one fork');
  assert.match(CLEF, /\bfork\(scriptPath, \['keep'\], keeperOptions\)/);
  assert.ok(CLEF.includes('const scriptPath = fileURLToPath(import.meta.url);'), 'the keeper is this file, not the watched script');
  const options = CLEF.match(/const keeperOptions = \{[^\n]*\};/)?.[0] ?? '';
  assert.match(options, /\bexecArgv: \[\]/);
  assert.doesNotMatch(options, /execPath/);
  assert.match(options, /env: keeperEnv,/);
  assert.ok(CLEF.includes('const keeperEnv = serveEnv(env, platform, p.runtime);'), 'the keeper\'s environment starts from the named list');
  assert.ok(CLEF.includes("import { fork, spawn } from 'node:child_process';\n"), 'the one child_process import');
  assert.equal(CLEF.split('child_process').length - 1, 1, 'nothing else names child_process');
  assert.doesNotMatch(CLEF, /execFile|execSync|spawnSync|shell: true/, 'no shell and no helper program');
  assert.equal(CLEF.split('spawn(').length - 1, 2, 'the supervisor and the server are the only programs started');
});

// Pin: the binds, the environment read and the log calls are spread over clef's whole file, and no run reaches every one.
test('source pin: the clef supervisor: only the named routes, no shell, no wildcard bind, no token on a command line or in a log call', () => {
  assert.doesNotMatch(CLEF, /listen\(0, '0\.0\.0\.0'|listen\(0\)|listen\(0, '::/);
  assert.equal(CLEF.split("listen(0, '127.0.0.1'").length - 1, 2, 'the supervisor and the port probe bind loopback only');
  assert.doesNotMatch(CLEF, /process\.env\.(GGML|LLAMA|HF_|VK_)/);
  assert.doesNotMatch(CLEF, /logLine\([^)]*(token|serverKey|body)/i);
});

// Pin: the bootstrap runs its install when imported and may import only node: built-ins, so the in-process harness keeps a copy of its lists, filter and next steps, held to the source here.
test('source pin: the in-process harness\'s copy of the bootstrap\'s lists, filter and next steps matches gate/install.mjs', () => {
  const boot = readFileSync(join(REPO, 'gate', 'install.mjs'), 'utf8');
  const list = name => JSON.parse(new RegExp(`^const ${name} = (\\[[^\\]]*\\]);$`, 'm').exec(boot)[1].replace(/'/g, '"'));
  assert.deepEqual(BOOT_KEEP, list('KEEP'));
  assert.deepEqual(BOOT_NPM_KEEP, list('NPM_KEEP'));
  assert.ok(boot.includes(`const AGAIN = '${BOOT_AGAIN}';`));
  assert.ok(boot.includes(`const PARTIAL = '${BOOT_PARTIAL}';`));
  assert.ok(boot.includes(`const STAGED = '${BOOT_STAGED}';`));
  assert.ok(boot.includes(`const REFRESH_RE = ${BOOT_REFRESH_RE};`));
  assert.ok(boot.includes(`const REFRESH_DROP = ${BOOT_REFRESH_DROP};`));
  const filter = /if \(!\((e\.rel === 'AGENTS\.md'.+)\)\) continue;/.exec(boot)[1].replaceAll('e.rel', 'rel');
  assert.ok(bootStaged.toString().includes(filter), `bootstrap filter: ${filter}`);
  assert.ok(!bootStaged('familiars/x.md') && bootStaged('pact/x.md'), 'a retired folder is not staged');
});

// Pin: the bootstrap may import only node: built-ins, so it keeps its own copy of npm's keys and the identity step pattern.
test("source pin: the bootstrap's npm keys match NPM_ENV_KEYS, and its refresh pattern matches the install's identity step", () => {
  const src = readFileSync(join(REPO, 'gate', 'install.mjs'), 'utf8');
  assert.ok(src.includes(`const REFRESH_RE = ${IDENTITY_STEP_RE};`), 'the bootstrap reads the same pattern');
  const m = /^const NPM_KEEP = (\[[^\]]*\]);$/m.exec(src);
  assert.ok(m, 'install.mjs names NPM_KEEP on one line');
  assert.deepEqual(JSON.parse(m[1].replaceAll("'", '"')), [...NPM_ENV_KEYS]);
});
