// The gate's source pins: the only tests that read shipped code as text, each a copy that must agree with its source or a
// property the running code can't show. The hygiene guard allows a read of shipped code here and nowhere else, and refuses
// a pin here with no reason. The owner approves each pin at review (PACT-319, lead's decision 439).

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import * as clef from '../../pact/tools/clef.mts';
import { BOOT_AGAIN, BOOT_KEEP, BOOT_NPM_KEEP, BOOT_PARTIAL, BOOT_REFRESH_DROP, BOOT_REFRESH_RE, BOOT_STAGED, bootStaged } from './install-harness.mts';
import { IDENTITY_STEP_RE } from '../install-identity-core.mts';
import { NPM_ENV_KEYS } from '../deps.mts';
import { PUBLIC_WAITS, REPO, WAIT_RULE, waitProblems } from './text.mts';
import { read } from './tree.mts';

const CLEF = readFileSync(join(REPO, 'pact', 'tools', 'clef.mts'), 'utf8');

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
  const options = CLEF.match(/const keeperOptions(?:: [^=\n]*)? = \{[^\n]*\};/)?.[0] ?? '';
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
  assert.deepEqual(CLEF.match(/\blisten\([^,)]*(?:,[^,)]*)?/g), ["listen(port, '127.0.0.1'", "listen(0, '127.0.0.1'"], 'the port probe and the supervisor bind loopback only');
  assert.doesNotMatch(CLEF, /process\.env\.(GGML|LLAMA|HF_|VK_)/);
  assert.doesNotMatch(CLEF, /logLine\([^)]*(token|serverKey|body)/i);
});

// Pin: the bootstrap runs its install when imported and may import only node: built-ins, so the in-process harness keeps a copy of its lists, filter and next steps, held to the source here.
test('source pin: the in-process harness\'s copy of the bootstrap\'s lists, filter and next steps matches gates/install.mjs', () => {
  const boot = readFileSync(join(REPO, 'gates', 'install.mjs'), 'utf8');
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
});

// Pin: the bootstrap may import only node: built-ins, so it keeps its own copy of npm's keys and the identity step pattern.
test("source pin: the bootstrap's npm keys match NPM_ENV_KEYS, and its refresh pattern matches the install's identity step", () => {
  const src = readFileSync(join(REPO, 'gates', 'install.mjs'), 'utf8');
  assert.ok(src.includes(`const REFRESH_RE = ${IDENTITY_STEP_RE};`), 'the bootstrap reads the same pattern');
  const m = /^const NPM_KEEP = (\[[^\]]*\]);$/m.exec(src);
  assert.ok(m, 'install.mjs names NPM_KEEP on one line');
  assert.deepEqual(JSON.parse(m[1].replaceAll("'", '"')), [...NPM_ENV_KEYS]);
});

// A public text's right uses of that wording: the file, the exact words, and why they are right.
const RIGHT_USES = [
  ['site/src/pages/workflows.astro', 'the change waits for your next install', 'an edit to a workflow, not a checkpoint'],
  ['docs/install.md', 'Read it before you decide', 'whether to install'],
];
const ADD = 'if it is not about a checkpoint, add its exact words to RIGHT_USES';

/** The public texts that speak of checkpoints, by repo path. The built Scriptorium page holds the rules file, so its sources stand for it. */
function publicTexts() {
  const under = (dir, ext, recursive = false) => readdirSync(join(REPO, dir), { recursive, withFileTypes: true })
    .filter(e => e.isFile() && ext.test(e.name))
    .map(e => relative(REPO, join(e.parentPath, e.name)).replaceAll('\\', '/'));
  const paths = [
    'README.md', 'docs/install.md', 'builder/scriptorium.mjs', 'builder/parts.mjs', 'bin/pact.mjs',
    ...under('docs/img', /\.svg$/), ...under('site/src', /\.(?:astro|js|css)$/, true), ...under('builder/presets', /\.json$/),
    ...under('gates', /\.m[jt]s$/), ...under('pact/hooks', /\.mts$/),
  ];
  return new Map(paths.map(p => [p, read(join(REPO, p))]));
}

/**
 * What is wrong in the public texts: a checkpoint worded as a wait outside RIGHT_USES, and a right use no text holds.
 * Each text is read as written, then without its tags, so an `alt` and a phrase split by markup both count.
 * A figure's words are labels on drawn letters, one per line, so the labels stay when the tags go.
 */
function publicProblems(texts) {
  const problems = [];
  const left = new Map([...texts].map(([p, text]) => [p, text.replace(/\s+/g, ' ')]));
  for (const [path, words] of RIGHT_USES) {
    const text = left.get(path) ?? '';
    if (!text.includes(words)) problems.push(`${path} no longer says "${words}": take it out of RIGHT_USES`);
    left.set(path, text.replace(words, ''));
  }
  const bare = new Map([...left].map(([p, text]) => [p, text.replace(/<path aria-label="([^"]*)"[^<>]*>/g, '$1').replace(/<\/?[a-z][^<>]*>/gi, '')]));
  const waits = [...waitProblems(left, PUBLIC_WAITS), ...waitProblems(bare, PUBLIC_WAITS)].map(p => `${p}; ${ADD}`);
  return [...new Set([...problems, ...waits])];
}

// Pin: the messages are spread over scripts that no run prints whole, so their wording, and the public pages', is read here.
// #PACT-386 C3
test('source pin: no public text words a checkpoint as a wait', () => {
  const texts = publicTexts();
  for (const p of ['site/src/pages/moves.astro', 'site/src/components/Talk.astro', 'gates/install-renders.mts', 'pact/hooks/usage-pause.mts', 'docs/img/path.svg', 'builder/parts.mjs', 'bin/pact.mjs', 'builder/presets/level-3-full.json']) assert.ok(texts.has(p), `${p} is read`);
  assert.deepEqual(publicProblems(texts), []);
});

// #PACT-386 C3
test('bad case: each old sentence put back in its public text is named, with the rule to match', () => {
  const old = [
    ['site/src/pages/moves.astro', 'No checkpoint waits for you; Claude Code’s own permission prompts and blocks are what stop a session.', 'checkpoint waits'],
    ['gates/install-renders.mts', "NOTE: checkpoints never wait; each is the session's own logged pick (ADR 0157).", 'checkpoints never wait'],
    ['README.md', 'the human decides at every seam', 'decides at every seam'],
    ['README.md', 'past that another pair waits as a trade-off for me', 'waits as'],
    ['README.md', '<img alt="Sensitive work, when I choose it">', 'when I choose it'],
    ['builder/scriptorium.mjs', 'gives the session figure before anything expensive and waits above this line', 'waits above'],
    ['site/src/pages/tools.astro', 'it doesn’t <em>wait</em> for you', 'doesn’t wait for you'],
    ['site/src/pages/tiers.astro', 'A match never forces the route. You take it or not.', 'You take it or not'],
    ['site/src/pages/moves.astro', 'Checkpoints do not wait', 'Checkpoints do not wait'],
    ['docs/img/path.svg', '<path aria-label="It waits for" d="M0 0Z"/>\n<path aria-label="your yes." d="M1 1Z"/>', 'waits for your'],
    ['builder/scriptorium.mjs', String.raw`it doesn\'t wait for you`, String.raw`doesn\'t wait for you`],
  ];
  for (const [path, sentence, phrase] of old) {
    const texts = publicTexts();
    assert.ok(texts.has(path), `${path} is read`);
    texts.set(path, `${texts.get(path)}\n${sentence}\n`);
    assert.deepEqual(publicProblems(texts), [`${path} says "${phrase}": match ${WAIT_RULE}, or cut it; ${ADD}`]);
  }
});

// #PACT-386 C4
test('bad case: a right use counts once, in its own file, and one no text holds is named', () => {
  const [path, words] = RIGHT_USES[0];
  const planted = (at, change) => {
    const texts = publicTexts();
    texts.set(at, change(texts.get(at)));
    return publicProblems(texts);
  };
  const add = text => `${text}\n${words}\n`;
  assert.deepEqual(planted(path, add), [`${path} says "waits for your": match ${WAIT_RULE}, or cut it; ${ADD}`], 'a second use');
  assert.deepEqual(planted('README.md', add), [`README.md says "waits for your": match ${WAIT_RULE}, or cut it; ${ADD}`], 'another file');
  assert.deepEqual(planted(path, text => text.replace(words, '')), [`${path} no longer says "${words}": take it out of RIGHT_USES`]);
});
