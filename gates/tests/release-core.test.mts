// PACT-105 C32 and C22, PACT-117 C1 and C7, and PACT-238 C6 and C7: what the install decides about a release: the option
// that names it, the apply line it prints, the record that holds it, the
// warning that it is behind the last install, and the fixed Prompt: line. Decisions only; no install runs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { core } from './install-modules.mts';

const ID = c => c.repeat(40);
const refusal = fn => {
  try {
    fn();
  } catch (e) {
    return e.rule;
  }
  return null;
};

// PACT-238 C7
test('release: the option takes only a stable semver tag vX.Y.Z with major >= 1', () => {
  assert.equal(core.parseArgs(['--release', 'v1.12.0'], 'linux').release, 'v1.12.0');
  assert.equal(core.parseArgs(['--release', 'v1.12.1'], 'linux').release, 'v1.12.1');
  assert.equal(core.parseArgs(['--release', 'v2.0.0'], 'linux').release, 'v2.0.0');
  assert.equal(core.parseArgs([], 'linux').release, null);
  for (const bad of ['v0.1.0', 'v1.12', 'v1.012.0', 'v1.1.01', 'v1.12.0-rc.3', 'v1.12.0-beta.3', 'v1.1.0-alpha.1', "v1.1.0' x", '1.1.0']) assert.equal(refusal(() => core.parseArgs(['--release', bad], 'linux')), 'args-release', bad);
});

test('release: the apply line names the clone\'s own script by its full path, quoted for the shell, with the release', () => {
  const from = { release: 'v1.3.0', script: "/home/o'a b/.pact/source/x/gates/install.mjs" };
  assert.equal(core.applyLine([], ID('a'), null, 'linux', from), `env -u NODE_OPTIONS node '/home/o'\\''a b/.pact/source/x/gates/install.mjs' --release v1.3.0 --apply --commit ${ID('a')}`);
  assert.equal(
    core.applyLine([['--home', 'C:\\t']], ID('a'), ID('b') + 'c'.repeat(24), 'win32', { release: 'v1.3.0', script: "C:\\o'a\\gates\\install.mjs" }),
    `$env:NODE_OPTIONS = $null; node 'C:\\o''a\\gates\\install.mjs' --home 'C:\\t' --release v1.3.0 --apply --commit ${ID('a')} --rendered-hash ${ID('b')}${'c'.repeat(24)}`,
  );
});

// PACT-238 C7
test('release: the record holds the release of the last apply, legacy -beta/-rc included, and none after a checkout', () => {
  const base = { commit: ID('a'), digest: null, harnesses: [], userHash: null, blockHashes: new Map(), files: new Map(), entries: [], gateNow: new Map() };
  assert.equal(core.parseRecord(core.recordText({ ...base, release: 'v1.4.2' })).release, 'v1.4.2');
  assert.equal(core.parseRecord(core.recordText({ ...base, release: 'v2.0.0' })).release, 'v2.0.0');
  assert.equal(core.parseRecord(core.recordText({ ...base, release: 'v1.4.0-beta.2' })).release, 'v1.4.0-beta.2');
  // A record an earlier install wrote under the legacy name still loads.
  assert.equal(core.parseRecord(core.recordText({ ...base, release: 'v1.4.0-rc.2' })).release, 'v1.4.0-rc.2');
  assert.equal(core.parseRecord(core.recordText(base)).release, null);
  assert.equal(Object.hasOwn(JSON.parse(core.recordText(base)), 'release'), false);
  assert.equal(core.parseRecord(core.recordText({ ...base, release: 'anything\u001b[2J' })).release, null);
});

const behind = (last, now) => core.behindLine(last.commit ?? null, ID('a'), new Set([ID('a')]), now, last.release ?? null);

test('release: a release lower than the recorded one warns "behind the last install", by number', () => {
  assert.match(behind({ commit: ID('b'), release: 'v1.10.0' }, 'v1.9.0'), /^WARN: .*v1\.9\.0.*v1\.10\.0.*behind the last install/);
  assert.match(behind({ commit: ID('b'), release: 'v1.10.1' }, 'v1.10.0'), /^WARN: .*v1\.10\.0.*v1\.10\.1.*behind the last install/);
  assert.match(behind({ commit: ID('b'), release: 'v2.0.0' }, 'v1.99.9'), /^WARN: .*v1\.99\.9.*v2\.0\.0.*behind the last install/);
});

// PACT-117 C1, PACT-238 C7
test('release: within one kind, a higher k ranks higher by number', () => {
  assert.match(behind({ commit: ID('b'), release: 'v1.10.0-beta.10' }, 'v1.10.0-beta.2'), /behind the last install/);
  assert.equal(behind({ commit: ID('b'), release: 'v1.10.0-beta.2' }, 'v1.10.0-beta.10'), null);
});

// The pact's own order within a minor, not semver's: every -rc, then every -beta, then the stable release.
const ORDER = ['v1.1.0-rc.1', 'v1.1.0-rc.3', 'v1.1.0-beta.1', 'v1.1.0-beta.2', 'v1.1.0', 'v1.1.1', 'v1.2.0-rc.9', 'v1.2.0-beta.1', 'v2.0.0'];

// PACT-117 C1, PACT-238 C7
test('release: behind ranks -rc below -beta below the stable release, by major, minor, then patch', () => {
  for (const [i, lower] of ORDER.entries()) {
    for (const higher of ORDER.slice(i + 1)) {
      assert.match(behind({ commit: ID('b'), release: higher }, lower) ?? '', /behind the last install/, `${lower} under ${higher}`);
      assert.equal(behind({ commit: ID('b'), release: lower }, higher), null, `${higher} over ${lower}`);
    }
  }
});

test('release: a higher or equal release does not warn, though a shallow clone holds no history', () => {
  assert.equal(behind({ commit: ID('b'), release: 'v1.9.0' }, 'v1.10.0'), null);
  assert.equal(behind({ commit: ID('a'), release: 'v1.9.0' }, 'v1.9.0'), null);
  assert.equal(behind({}, 'v1.1.0'), null);
});

test('release: after a checkout install at another commit, a release says it cannot tell which is older', () => {
  assert.match(behind({ commit: ID('b') }, 'v1.9.0'), /^WARN: the last install came from a checkout .*can't tell/);
  assert.equal(behind({ commit: ID('a') }, 'v1.9.0'), null);
});

test('release: a checkout without the recorded release\'s commit in its history warns as before', () => {
  assert.match(behind({ commit: ID('b'), release: 'v1.9.0' }, null), /is not in this checkout's history/);
  assert.equal(behind({ commit: ID('a'), release: 'v1.9.0' }, null), null);
});

// PACT-238 C6
test('release: dryRunPromptLine emits exact ready and sorted skip grammar', () => {
  assert.equal(
    core.dryRunPromptLine({ stops: [], warnings: 0, securityDefaults: false, identity: false }),
    'Prompt: ready (warnings: 0, security-defaults: no, identity: no)',
  );
  assert.equal(
    core.dryRunPromptLine({ stops: [], warnings: 3, securityDefaults: true, identity: true }),
    'Prompt: ready (warnings: 3, security-defaults: yes, identity: yes)',
  );
  assert.equal(
    core.dryRunPromptLine({ stops: ['nothing', 'drift', 'drift', 'behind'], warnings: 2, securityDefaults: true, identity: false }),
    'Prompt: skip (behind, drift, nothing; warnings: 2, security-defaults: yes, identity: no)',
  );
});
