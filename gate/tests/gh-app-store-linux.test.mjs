// The GitHub App helper's Secret Service store for real (PACT-37, spec 0024
// S6.3), on Linux: a throwaway gnome-keyring in a temp home, and a machine
// with no session bus. It needs secret-tool, dbus-run-session and
// gnome-keyring-daemon. Where they are missing it skips, unless
// PACT_KEYRING_TESTS=required, which the athanor image and CI's gate job set,
// and which makes it fail instead. Nothing here reaches the network or a real
// keyring: each case has its own temp HOME and XDG folders.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Refusal, main, realIo, refusalLines } from '../../pact/tools/gh-app.mjs';
import { tempDir } from './tree.mjs';

/** What a refusal prints on stderr (PACT-209): its reason line, then its NEXT line. */
const said = id => refusalLines(id).map(l => `${l}\n`).join('');

const PROGRAMS = ['/usr/bin/secret-tool', '/usr/bin/dbus-run-session', '/usr/bin/gnome-keyring-daemon'];
const CHILD = fileURLToPath(new URL('./fixtures/gh-app-keyring-child.mjs', import.meta.url));
const required = process.env.PACT_KEYRING_TESTS === 'required';
const missing = process.platform !== 'linux' ? ['Linux'] : PROGRAMS.filter(p => !existsSync(p));
const skip = missing.length && !required ? `needs ${missing.join(', ')}; PACT_KEYRING_TESTS=required fails instead` : false;

/** A temp home with its own XDG folders, and an environment with no session bus and no display. */
function home(t) {
  const dir = tempDir(t, 'pact-keyring-home-');
  const run = join(dir, 'run');
  mkdirSync(run, { mode: 0o700 });
  const env = { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: dir, XDG_RUNTIME_DIR: run, XDG_DATA_HOME: join(dir, 'data'), XDG_CONFIG_HOME: join(dir, 'config'), LANG: 'C.UTF-8' };
  return { dir, env };
}

// PACT-37 C2, C9: the real store in a throwaway keyring, its first assertion a real write.
test('the Secret Service for real: write, read, list, delete and nothing stored, in a throwaway gnome-keyring', { skip }, t => {
  assert.deepEqual(missing, [], 'PACT_KEYRING_TESTS=required, and a program is missing');
  const { env } = home(t);
  const r = spawnSync('/usr/bin/dbus-run-session', ['--', process.execPath, CHILD], { env, encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, `the child failed:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /^keyring cases: pass$/m);
});

// PACT-37 C3, C9: with no session bus the store refuses, and setup stops before GitHub or gh.
test('with no session bus, the Secret Service refuses store, and setup refuses store/none before any request or gh call', { skip }, async t => {
  assert.deepEqual(missing, [], 'PACT_KEYRING_TESTS=required, and a program is missing');
  const { dir, env } = home(t);
  const fetches = [];
  const spawns = [];
  const err = [];
  const io = realIo({
    platform: 'linux',
    env,
    home: dir,
    fetch: async (...a) => {
      fetches.push(a);
      throw new Error('no network in this case');
    },
    spawn: (file, args, opts) => {
      spawns.push(file);
      return spawnSync(file, args, opts);
    },
    out: () => {},
    err: s => err.push(s),
  });
  assert.equal(io.credStore.kind, 'secret-service');
  assert.throws(() => io.credStore.read('the-pact/gh-app/claude/key'), e => e instanceof Refusal && e.id === 'store');
  assert.equal(await main(['setup', '--provider', 'claude', '--app-id', '1', '--key', join(dir, 'download.pem')], io), 1);
  assert.equal(err.join(''), said('store/none'));
  assert.equal(fetches.length, 0);
  assert.deepEqual([...new Set(spawns)], ['/usr/bin/secret-tool']);
});
