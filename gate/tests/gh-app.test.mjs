// The GitHub App helper (#599, T1): #602 C1 setup and forget, #602 C2 mintToken, #602 C3 no
// secret in any output. Every case runs in-process against a fake GitHub, a
// fake Credential Manager and fake gh and git (the fake world helper), so no case
// needs Windows, the network or a real key, and the suite runs on both CI
// jobs. Keys and tokens are built at run time; no key is committed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, createPrivateKey, createPublicKey, createHash } from 'node:crypto';
import { chmodSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { test } from 'node:test';
import { answerCall } from '../../pact/guard/guard.mjs';
import { FALLBACK_ENV, NONE_TTL_MS, OWNER_MARKER, PROVIDERS, REASONS, Refusal, SETS, SHIM_MARKER, findGit, gitconfigText, main, makeCredStore, mintToken, originRepo, parseArgs, parseRepo, pemToDer, refusalLines, shimText } from '../../pact/tools/gh-app.mjs';
import { PS_ENCODED, PS_SCRIPT } from '../../pact/tools/keystore.mjs';
import { guardRules } from '../install-core.mjs';
import { APP_PERMISSIONS, BOT, IDS, NODE, OWNER, SLUG, derOf, keys, leakSurface, printed, readBack, world, writeGhPath, writePem, writePin } from './gh-app-world.mjs';
import { tempDir } from './tree.mjs';

/** What a refusal prints on stderr (PACT-209): its reason line, then its NEXT line. */
const said = id => refusalLines(id).map(l => `${l}\n`).join('');

const REPO = `${OWNER}/sandbox`;
const mint = (w, set = 'git', repo = REPO, provider = 'claude') => mintToken({ provider, repo, set }, w.io);
const refusesWith = (p, id) => assert.rejects(p, e => e instanceof Refusal && e.id === id, `refuses with ${id}`);
const readPinFile = w => JSON.parse(readFileSync(join(w.home, '.pact', 'github.json'), 'utf8'));
const gitconfigFile = w => join(w.home, '.pact', 'gh-app-claude.gitconfig');

// ---------------------------------------------------------------- C2: mintToken

// #602 C2: the request is narrowed to one repo and the set's permissions, and the JWT is the spec's.
test('mintToken asks for one repo and the set\'s permissions, signed as the app with the stored key', async t => {
  // PACT-301: the gh set is the installation's own grant, which the fake's installation holds as APP_PERMISSIONS.
  for (const set of ['git', 'post', 'gh']) {
    const w = world(t);
    const token = await mint(w, set);
    assert.match(token, /^ghs_[0-9a-f]{48}$/);
    const post = w.spy.fetches.find(f => f.method === 'POST');
    assert.equal(new URL(post.url).pathname, `/app/installations/${IDS.inst}/access_tokens`);
    assert.deepEqual(post.body, { repositories: ['sandbox'], permissions: set === 'gh' ? { ...APP_PERMISSIONS } : SETS[set] });
    const { iat, exp, iss } = post.jwt;
    assert.equal(iss, IDS.app);
    assert.equal(iat, Math.floor(w.state.now / 1000) - 60);
    assert.equal(exp, Math.floor(w.state.now / 1000) + 540);
    assert.ok(w.spy.fetches.every(f => f.host === 'api.github.com'), 'the only host is api.github.com');
  }
  assert.deepEqual({ ...SETS.git }, { contents: 'write', workflows: 'write' });
  assert.deepEqual({ ...SETS.post }, { issues: 'write', pull_requests: 'write' });
});

// PACT-225 C1: the owner's own change to the app's permissions passes the pin check, and the mint still asks for the set's own permissions.
// A lost permission is minted with a set that doesn't ask for it: GitHub refuses a set that asks for one the app lacks, which the fake doesn't model.
test('mintToken mints after the owner changes the app\'s permissions, asking only for the set\'s own', async t => {
  const changes = [
    ['lowered actions to read', 'git', p => { p.actions = 'read'; }],
    ['gained administration write', 'post', p => { p.administration = 'write'; }],
    ['lost checks', 'git', p => { delete p.checks; }],
  ];
  for (const [what, set, change] of changes) {
    const w = world(t);
    change(w.state.app.permissions);
    assert.match(await mint(w, set), /^ghs_/, what);
    assert.deepEqual(w.spy.fetches.find(f => f.method === 'POST').body.permissions, SETS[set], what);
  }
});

// #602 C2: each refusal, as its own case, with nothing minted.
{
  const rows = [
    // #PACT-125 C2: only a 404 means "not installed": any other answer to the lookup is a failed call.
    { id: 'installation-lookup-fails', reason: 'net', setup: w => { w.state.lookupStatus = 500; }, run: w => mint(w) },
    { id: 'installation-lookup-unauthorised', reason: 'net', setup: w => { w.state.lookupStatus = 401; }, run: w => mint(w) },
    { id: 'repo-not-owner-name', reason: 'repo/shape', run: w => mint(w, 'git', 'sandbox') },
    { id: 'repo-extra-segment', reason: 'repo/shape', run: w => mint(w, 'git', `${OWNER}/a/b`) },
    { id: 'repo-object-with-a-path-in-its-name', reason: 'repo/shape', run: w => mint(w, 'git', { owner: OWNER, name: '../orgs' }) },
    { id: 'repo-is-neither-text-nor-an-object', reason: 'repo/shape', run: w => mint(w, 'git', null) },
    { id: 'installation-of-another-app', reason: 'install/owner', setup: w => { w.state.installation.app_id = 77; }, run: w => mint(w) },
    { id: 'unpinned-provider', reason: 'pin/unpinned', run: w => mint(w, 'git', REPO, 'codex') },
    { id: 'unknown-provider', reason: 'provider', run: w => mint(w, 'git', REPO, 'gemini') },
    { id: 'unknown-set', reason: 'usage', run: w => mint(w, 'admin') },
    { id: 'no-key', reason: 'key/missing', world: { key: false }, run: w => mint(w) },
    { id: 'no-pin-file', reason: 'pin/missing', world: { pin: false }, run: w => mint(w) },
    { id: 'tls-off', reason: 'tls', world: { env: { NODE_TLS_REJECT_UNAUTHORIZED: '0' } }, run: w => mint(w) },
    { id: 'tls-off-lowercase-name', reason: 'tls', world: { env: { node_tls_reject_unauthorized: '0' } }, run: w => mint(w) },
    { id: 'another-platform', reason: 'platform', world: { platform: 'freebsd' }, run: w => mint(w) },
    // S4's check: each field of GitHub's own record.
    { id: 'pin-app-id-differs', reason: 'pin/check', setup: w => { w.state.app.id = 5; }, run: w => mint(w) },
    { id: 'pin-app-owner-differs', reason: 'pin/check', setup: w => { w.state.app.owner.id = 5; }, run: w => mint(w) },
    { id: 'pin-app-subscribes-an-event', reason: 'pin/check', setup: w => { w.state.app.events = ['push']; }, run: w => mint(w) },
    { id: 'pin-bot-id-differs', reason: 'pin/check', setup: w => { w.state.bot.id = 5; }, run: w => mint(w) },
    { id: 'pin-bot-is-a-user', reason: 'pin/check', setup: w => { w.state.bot.type = 'User'; }, run: w => mint(w) },
    { id: 'pin-owner-login-differs', reason: 'pin/check', setup: w => { w.state.me.login = 'intruder'; }, run: w => mint(w) },
    { id: 'pin-owner-id-differs', reason: 'pin/check', setup: w => { w.state.me.id = 5; }, run: w => mint(w) },
    // A check that can't run stops the mint; it never falls back to the owner.
    { id: 'pin-read-cannot-run', reason: 'pin/unavailable', setup: w => { w.state.ghReadFails.add('user'); }, run: w => mint(w) },
    { id: 'pin-app-read-cannot-run', reason: 'pin/unavailable', setup: w => { w.state.ghReadFails.add(`apps/${SLUG}`); }, run: w => mint(w) },
    { id: 'github-refuses-the-mint', reason: 'net', setup: w => { w.state.mintStatus = 403; }, run: w => mint(w) },
    { id: 'mint-answer-names-more-repos', reason: 'shape', setup: w => { w.state.mintOverride = { token: `ghs_${'a'.repeat(30)}`, expires_at: new Date(w.state.now + 3.6e6).toISOString(), repositories: [{ name: 'sandbox' }, { name: 'other' }] }; }, run: w => mint(w) },
    { id: 'mint-answer-has-no-token', reason: 'shape', setup: w => { w.state.mintOverride = { expires_at: new Date(w.state.now + 3.6e6).toISOString() }; }, run: w => mint(w) },
    { id: 'mint-answer-is-not-json', reason: 'shape', setup: w => { w.state.mintOverride = 'not json at all'; }, run: w => mint(w) },
  ];
  for (const r of rows) {
    // #602 C2: each refusal in the table above mints nothing.
    test(`mintToken refuses: ${r.id}`, async t => {
      const w = world(t, r.world);
      r.setup?.(w);
      await refusesWith(r.run(w), r.reason);
      assert.equal(w.store.has(`the-pact/gh-app/claude/token/${OWNER}/sandbox/git`), false, 'nothing cached');
      assert.equal(w.store.has(`the-pact/gh-app/claude/token/${OWNER}/sandbox/none`), false, 'no "not installed" remembered');
    });
  }
}

// #PACT-125 C1: a repo another account owns mints where an installation of the app covers it, narrowed to that repo.
test('mintToken mints for a repo another account owns when the app is installed there', async t => {
  const w = world(t);
  w.state.installation.account.id = 99;
  assert.match(await mint(w, 'git', 'someone-else/sandbox'), /^ghs_/);
  assert.ok(w.spy.fetches.some(f => f.method === 'GET' && new URL(f.url).pathname === '/repos/someone-else/sandbox/installation'), 'found through the repo, not the owner');
  assert.deepEqual(w.spy.fetches.find(f => f.method === 'POST').body, { repositories: ['sandbox'], permissions: SETS.git });
});

// #PACT-125 C2: "not installed" is remembered for ten minutes: no request and no spawn on a repeat, and a fresh look after.
test('mintToken remembers a repo the app is not installed on for ten minutes, then looks again', async t => {
  assert.equal(NONE_TTL_MS, 10 * 60 * 1000);
  const w = world(t);
  w.state.notInstalled.add('someone-else/sandbox');
  await refusesWith(mint(w, 'git', 'someone-else/sandbox'), 'install/none');
  const [calls, spawns] = [w.spy.fetches.length, w.spy.spawns.length];
  await refusesWith(mint(w, 'gh', 'someone-else/sandbox'), 'install/none');
  assert.equal(w.spy.fetches.length, calls, 'no request on a remembered miss');
  assert.equal(w.spy.spawns.length, spawns, 'no pin check on a remembered miss');
  w.state.notInstalled.clear();
  w.state.now += NONE_TTL_MS + 1000;
  assert.match(await mint(w, 'git', 'someone-else/sandbox'), /^ghs_/, 'installed since: found on the next look');
});

// #PACT-125 C2: a "not installed" entry that claims to last longer than ten minutes is not taken.
test('mintToken ignores a remembered miss that runs past ten minutes', async t => {
  const w = world(t);
  w.store.set(`the-pact/gh-app/claude/token/${OWNER}/sandbox/none`, Buffer.from(JSON.stringify({ none: true, until: new Date(w.state.now + NONE_TTL_MS * 10).toISOString() })));
  assert.match(await mint(w), /^ghs_/);
});

// #602 C2: the control for the table above: the same world, unchanged, mints; and the owner name matches without regard to case.
test('mintToken: the same world with nothing planted mints, owner matched case-insensitively', async t => {
  const w = world(t);
  assert.match(await mint(w, 'git', `${OWNER.toUpperCase()}/Sandbox`), /^ghs_/);
});

// GitHub's stateless installation tokens (ghs_APPID_JWT) are about 520 characters with dots: they are opaque to the helper.
// #602 C2 and C1: mintToken and setup work with the stateless token format GitHub now issues.
test('a stateless installation token is minted, cached, reused, handed to git and revoked by setup', async t => {
  const w = world(t);
  w.state.stateless = true;
  const token = await mint(w);
  assert.ok(token.length > 500 && token.includes('.'), 'the fake issues the long dotted format');
  const calls = w.spy.fetches.length;
  assert.equal(await mint(w), token, 'reused from the cache');
  assert.equal(w.spy.fetches.length, calls, 'no call on a cache hit');
  const v = world(t);
  v.state.stateless = true;
  assert.equal(await ask(v, GOOD_ASK), 0);
  assert.match(printed(v).out, /^username=x-access-token\npassword=ghs_\d+_\S{500,}\n$/);
  const s = fresh(t);
  s.state.stateless = true;
  assert.equal(await main(setupArgs(s), s.io), 0, printed(s).err);
  assert.equal(s.state.revoked.length, 1, 'the test token was revoked');
});

// #602 C2 (r3 U-F12): the pin is checked on a miss only, so a cached token costs no API call.
test('mintToken reuses a cached token until five minutes before it expires, with no call at all', async t => {
  const w = world(t);
  const first = await mint(w);
  const reads = w.spy.spawns.length;
  const calls = w.spy.fetches.length;
  assert.equal(await mint(w), first);
  assert.equal(w.spy.spawns.length, reads, 'no gh read on a hit');
  assert.equal(w.spy.fetches.length, calls, 'no request on a hit');
  w.state.now += 3600e3 - 5 * 60e3 - 1000;
  assert.equal(await mint(w), first, 'still good just before the margin');
  w.state.now += 2000;
  const second = await mint(w);
  assert.notEqual(second, first, 'five minutes before expiry it mints again');
  assert.ok(w.spy.spawns.length > reads, 'a miss checks the pin');
});

// #602 C2: a cached token is for one repo and one set, so a narrower token is never reused for a wider ask.
test('mintToken keeps one cache entry per repo and set', async t => {
  const w = world(t);
  const a = await mint(w, 'git', REPO);
  const b = await mint(w, 'post', REPO);
  const c = await mint(w, 'git', `${OWNER}/other`);
  assert.equal(new Set([a, b, c]).size, 3);
  assert.deepEqual([...w.store.keys()].filter(k => k.includes('/token/')).sort(), ['git', 'post'].map(s => `the-pact/gh-app/claude/token/${OWNER}/sandbox/${s}`).concat(`the-pact/gh-app/claude/token/${OWNER}/other/git`).sort());
});

// #602 C3: a cache entry that isn't the stored shape is a miss, never output.
test('mintToken treats a malformed cache entry as a miss and prints nothing of it', async t => {
  for (const bad of ['not json', '{"token":"x","expires_at":"2099-01-01T00:00:00Z"}', '{"token":"ghs_aaaaaaaaaaaaaaaaaaaaaaaaaaaa","expires_at":"soon"}', '{"token":"ghs_aaaaaaaaaaaaaaaaaaaaaaaaaaaa","expires_at":"2099-01-01T00:00:00Z","extra":1}', '[]']) {
    const w = world(t);
    w.store.set(`the-pact/gh-app/claude/token/${OWNER}/sandbox/git`, Buffer.from(bad));
    const token = await mint(w);
    assert.match(token, /^ghs_[0-9a-f]{48}$/, `minted fresh over ${bad.slice(0, 12)}`);
    assert.ok(!leakSurface(w).includes('ghs_aaaaaaaa'), 'the bad entry is never printed');
  }
});

// ---------------------------------------------------------------- the pin file (S4)

// #602 C2: a mint never runs on a pin that is not exactly the pinned shape.
test('the pin file is read strictly: exactly these fields', async t => {
  const entry = { app_id: IDS.app, slug: SLUG, bot_login: BOT, bot_id: IDS.bot };
  const owner = { login: OWNER, id: IDS.owner };
  const bad = [
    { owner, apps: { claude: entry }, extra: 1 },
    { owner: { ...owner, extra: 1 }, apps: { claude: entry } },
    { owner, apps: { claude: { ...entry, extra: 1 } } },
    { owner, apps: { claude: { ...entry, bot_login: 'other[bot]' } } },
    { owner, apps: { claude: { ...entry, bot_login: SLUG } } },
    { owner, apps: { claude: { ...entry, app_id: '2000001' } } },
    { owner, apps: { gemini: entry } },
    { owner: { login: 'bad login', id: 1 }, apps: { claude: entry } },
    { owner, apps: [] },
  ];
  for (const [i, body] of bad.entries()) {
    const w = world(t, { pin: false });
    writeFileSync(join(w.home, '.pact', 'github.json'), JSON.stringify(body));
    await refusesWith(mint(w), 'pin/missing');
    assert.equal(w.spy.fetches.length, 0, `case ${i}: refused before any call`);
  }
  const w = world(t, { pin: false });
  writeFileSync(join(w.home, '.pact', 'github.json'), '{not json');
  await refusesWith(mint(w), 'pin/missing');
});

// #602 C3: the pin reads carry no token and run from a fresh empty folder.
test('the pin reads go through gh api with the owner\'s own login: no token, stripped environment, fresh empty folder', async t => {
  const canary = `owner-${'x'.repeat(24)}`;
  const w = world(t, { env: { GH_TOKEN: canary, GITHUB_TOKEN: canary, GH_HOST: 'evil.example', GH_ENTERPRISE_TOKEN: canary, GH_DEBUG: 'api', DEBUG: '1', Path: 'C:\\x' } });
  await mint(w);
  const reads = w.spy.spawns.filter(s => s.gh);
  assert.deepEqual(reads.map(s => s.args.at(-1)), [`apps/${SLUG}`, `users/${BOT}`, 'user']);
  for (const s of reads) {
    assert.deepEqual(s.args.slice(0, 4), ['api', '--hostname', 'github.com', '--method']);
    for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_HOST', 'GH_ENTERPRISE_TOKEN', 'GH_DEBUG', 'DEBUG']) assert.equal(Object.hasOwn(s.env, k), false, `${k} stripped`);
    assert.equal(s.env.Path, 'C:\\x', 'other variables stay');
  }
  assert.ok(!leakSurface(w).includes(canary), 'the owner token canary shows in no output, argv or write');
  for (const c of w.spy.cwdChecks) {
    assert.deepEqual(c.entries, [], 'each spawn runs from an empty folder');
    assert.ok(c.underTmp, 'under the temp folder');
    assert.notEqual(c.cwd, process.cwd());
  }
});

// ---------------------------------------------------------------- git-credential

const ask = (w, lines, op = 'get', provider = 'claude') => {
  w.state.stdin = lines.join('\n') + '\n\n';
  return main(['git-credential', '--provider', provider, op], w.io);
};
const GOOD_ASK = ['protocol=https', 'host=github.com', `path=${REPO}.git`];

// #602 C3: get answers on git's pipe, and only there.
test('git-credential get prints username and password on stdout only for an https github.com <owner>/<name> path', async t => {
  for (const path of [`${REPO}.git`, REPO]) {
    const w = world(t);
    assert.equal(await ask(w, ['protocol=https', 'host=github.com', `path=${path}`]), 0);
    const { out, err } = printed(w);
    assert.match(out, /^username=x-access-token\npassword=ghs_[0-9a-f]{48}\n$/);
    assert.equal(err, '');
    assert.equal(w.spy.fetches.find(f => f.method === 'POST').body.repositories[0], 'sandbox', 'the .git suffix is dropped');
    assert.deepEqual(w.spy.fetches.find(f => f.method === 'POST').body.permissions, SETS.git, 'the git set');
  }
});

{
  const rows = [
    { id: 'http', lines: ['protocol=http', 'host=github.com', `path=${REPO}`], reason: 'repo/shape' },
    { id: 'other-host', lines: ['protocol=https', 'host=evil.example', `path=${REPO}`], reason: 'repo/shape' },
    { id: 'host-with-a-port', lines: ['protocol=https', 'host=github.com:444', `path=${REPO}`], reason: 'repo/shape' },
    { id: 'no-path', lines: ['protocol=https', 'host=github.com'], reason: 'repo/shape' },
    { id: 'path-with-a-subfolder', lines: ['protocol=https', 'host=github.com', `path=${REPO}/x`], reason: 'repo/shape' },
    { id: 'path-with-dotdot', lines: ['protocol=https', 'host=github.com', `path=${OWNER}/..`], reason: 'repo/shape' },
    // #PACT-125 C3: a helper reached through the owner's own fallback never answers again.
    { id: 'inside-the-owner-fallback', lines: GOOD_ASK, env: { [FALLBACK_ENV]: '1' }, reason: 'refused' },
    { id: 'ssl-verify-off', lines: GOOD_ASK, env: { GIT_SSL_NO_VERIFY: 'true' }, reason: 'tls' },
    { id: 'ssl-verify-off-empty-value', lines: GOOD_ASK, env: { GIT_SSL_NO_VERIFY: '' }, reason: 'tls' },
    { id: 'tls-off', lines: GOOD_ASK, env: { NODE_TLS_REJECT_UNAUTHORIZED: '0' }, reason: 'tls' },
    // `git -c http.sslVerify=false` reaches the helper only through these variables: git 2.31 and later write
    // 'key'='value' (key and value quoted apart), earlier git wrote 'key=value'.
    { id: 'ssl-verify-off-by-git-c', lines: GOOD_ASK, env: { GIT_CONFIG_PARAMETERS: "'http.sslVerify'='false'" }, reason: 'tls' },
    { id: 'ssl-verify-off-by-git-c-before-2-31', lines: GOOD_ASK, env: { GIT_CONFIG_PARAMETERS: "'http.sslverify=false'" }, reason: 'tls' },
    { id: 'ssl-verify-off-for-a-url-by-git-c', lines: GOOD_ASK, env: { GIT_CONFIG_PARAMETERS: "'user.name'='a' 'http.https://github.com/.sslVerify'='no'" }, reason: 'tls' },
    { id: 'ssl-verify-zero-by-git-c', lines: GOOD_ASK, env: { GIT_CONFIG_PARAMETERS: "'http.sslVerify'='00'" }, reason: 'tls' },
    { id: 'ssl-verify-empty-by-git-c', lines: GOOD_ASK, env: { GIT_CONFIG_PARAMETERS: "'http.sslVerify'=''" }, reason: 'tls' },
    { id: 'ssl-verify-off-by-config-count', lines: GOOD_ASK, env: { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.sslVerify', GIT_CONFIG_VALUE_0: 'false' }, reason: 'tls' },
    { id: 'another-platform', lines: GOOD_ASK, platform: 'freebsd', reason: 'platform' },
    { id: 'pin-fails', lines: GOOD_ASK, setup: w => { w.state.app.events = ['push']; }, reason: 'pin/check' },
  ];
  for (const r of rows) {
    // #602 C2: each refused request gets nothing on stdout and one fixed line on stderr.
    test(`git-credential get refuses: ${r.id}: nothing on stdout, one fixed line on stderr, exit 0`, async t => {
      const w = world(t, { env: r.env, platform: r.platform });
      r.setup?.(w);
      assert.equal(await ask(w, r.lines), 0);
      const { out, err } = printed(w);
      assert.equal(out, '');
      assert.equal(err, said(r.reason));
      assert.equal(w.spy.fetches.filter(f => f.method === 'POST').length, 0);
    });
  }
  // #602 C2: git-credential get refuses anything but an https github.com <owner>/<name> path, before any call.
  test('git-credential get refuses its protocol, host and path before any spawn', async t => {
    for (const r of rows.filter(x => /^(http|other-host|host-with|no-path|path-with)/.test(x.id))) {
      const w = world(t);
      await ask(w, r.lines);
      assert.equal(w.spy.spawns.length, 0, r.id);
      assert.equal(w.spy.fetches.length, 0, r.id);
    }
  });
}

// #PACT-125 C3: where no installation covers the repo, git gets the owner's own credential, from git under the owner's normal config.
test('git-credential get answers a repo the app is not installed on with the owner\'s own credential', async t => {
  const w = world(t, { env: { GIT_CONFIG_GLOBAL: 'C:/Users/x/.pact/gh-app-claude.gitconfig', git_config_global: 'also' } });
  w.state.notInstalled.add('someone-else/sandbox');
  const owned = `gho_${'k'.repeat(36)}`;
  w.state.git = args => (args[0] === 'credential' && args[1] === 'fill' ? { status: 0, stdout: `protocol=https\nhost=github.com\nusername=owner-login\npassword=${owned}\n`, stderr: '' } : { status: 1, stdout: '', stderr: '' });
  assert.equal(await ask(w, ['protocol=https', 'host=github.com', 'path=someone-else/sandbox.git']), 0);
  assert.equal(printed(w).out, `username=owner-login\npassword=${owned}\n`);
  assert.equal(printed(w).err, 'gh-app: the app is not installed on that repository; git used your own credentials\n');
  const fill = w.spy.spawns.find(s => s.file === 'git');
  assert.equal(fill.input, 'protocol=https\nhost=github.com\npath=someone-else/sandbox.git\n\n');
  assert.ok(Object.keys(fill.env).every(k => k.toUpperCase() !== 'GIT_CONFIG_GLOBAL'), 'the app\'s gitconfig is out of the chain');
  assert.equal(fill.env[FALLBACK_ENV], '1');
  assert.equal(fill.env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(fill.env.GCM_INTERACTIVE, 'never');
  assert.equal(w.spy.fetches.filter(f => f.method === 'POST').length, 0, 'no app token');
});

// #PACT-125 C3: a fallback that gets no credential, and every refusal but install/none, leave stdout empty and never ask the owner's git.
test('git-credential get falls back only for install/none, and prints nothing when the owner\'s git has no answer', async t => {
  const w = world(t);
  w.state.notInstalled.add('someone-else/sandbox');
  w.state.git = () => ({ status: 0, stdout: 'protocol=https\nhost=github.com\nusername=owner-login\n', stderr: '' });
  assert.equal(await ask(w, ['protocol=https', 'host=github.com', 'path=someone-else/sandbox']), 0);
  assert.equal(printed(w).out, '');
  assert.equal(printed(w).err, said('install/none'));
  for (const [why, change, id] of [['a refused mint', s => { s.state.mintStatus = 403; }, 'net'], ['a failed lookup', s => { s.state.lookupStatus = 500; }, 'net'], ['another app\'s installation', s => { s.state.installation.app_id = 77; }, 'install/owner'], ['a failed pin check', s => { s.state.app.events = ['push']; }, 'pin/check']]) {
    const v = world(t);
    change(v);
    v.state.git = () => { throw new Error('the owner\'s git ran'); };
    assert.equal(await ask(v, GOOD_ASK), 0);
    assert.equal(printed(v).out, '', why);
    assert.equal(printed(v).err, said(id), why);
  }
});

// #602 C3: store and erase print and write nothing, so no secret leaves through them.
test('git-credential store and erase do nothing', async t => {
  for (const op of ['store', 'erase']) {
    const w = world(t);
    assert.equal(await ask(w, [...GOOD_ASK, 'username=x-access-token', 'password=whatever'], op), 0);
    assert.equal(printed(w).out + printed(w).err, '');
    assert.equal(w.spy.spawns.length + w.spy.fetches.length, 0);
    assert.equal(w.store.size, 1, 'only the key is in the store');
  }
});

// #602 C3 (r3 X-N5): a fake app token in GH_TOKEN reaches nothing.
test('git-credential get with GH_TOKEN set calls the stubbed gh without it', async t => {
  const canary = `app-${'y'.repeat(30)}`;
  const w = world(t, { env: { GH_TOKEN: canary } });
  await ask(w, GOOD_ASK);
  assert.ok(w.spy.spawns.length >= 3);
  for (const s of w.spy.spawns) assert.equal(Object.hasOwn(s.env, 'GH_TOKEN'), false);
  assert.ok(!printed(w).out.includes(canary));
});

// ---------------------------------------------------------------- C3: the unknown modes and refused gh

// #602 C3: a `token` call is an unknown mode.
test('there is no mode that prints a token: `token` is an unknown mode, and so is anything else', async t => {
  for (const argv of [['token', '--provider', 'claude'], ['mint', '--provider', 'claude'], [], ['--help']]) {
    const w = world(t);
    assert.equal(await main(argv, w.io), 2);
    assert.equal(printed(w).out, '');
    assert.equal(printed(w).err, said('mode'));
  }
});

// #602 C3: `gh -- auth token` and the other management commands are refused.
test('gh refuses auth, extension, ext, alias and config as its first argument, even after --', async t => {
  for (const first of ['auth', 'Auth', 'extension', 'extensions', 'ext', 'alias', 'config']) {
    const w = world(t);
    assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', first, 'token'], w.io), 1, first);
    assert.equal(w.spy.fetches.length, 0, 'refused before any mint');
    assert.equal(printed(w).err, said('gh'));
  }
  const w = world(t);
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--'], w.io), 1, 'no gh command at all');
  // gh skips a leading flag to find its subcommand, so a flag first could hide a forbidden one.
  for (const lead of ['--hostname=github.com', '-h', '--version']) {
    const v = world(t);
    assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', lead, 'auth', 'token'], v.io), 1, lead);
    assert.equal(v.spy.fetches.length, 0, 'refused before any mint');
  }
});

// #602 C5 (added): gh mode narrows a call to one repo.
test('gh gives gh the one repo in GH_REPO', async t => {
  const w = world(t);
  let seen;
  w.state.gh = (args, opts) => { seen = opts.env; return { status: 0, stdout: '', stderr: '' }; };
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'issue', 'list'], w.io), 0);
  assert.equal(seen.GH_REPO, REPO);
});

// ---------------------------------------------------------------- the gh mode

// #602 C3: the token reaches only the child gh, and a line that holds it is withheld; PACT-185 S4: gh runs in the caller's folder, the owner's reads in an empty one.
test('gh runs gh with a gh-set token in GH_TOKEN in the caller\'s folder, strips the rest, and withholds a line that holds the token', async t => {
  const canary = `owner-${'z'.repeat(24)}`;
  const w = world(t, { env: { GH_TOKEN: canary, GITHUB_TOKEN: canary, GH_ENTERPRISE_TOKEN: canary, GITHUB_ENTERPRISE_TOKEN: canary, GH_DEBUG: '1', DEBUG: 'x', GH_HOST: 'evil.example' } });
  let seen;
  w.state.gh = (args, opts) => {
    seen = { args, env: opts.env };
    return { status: 0, stdout: `ok one\nthe token is ${opts.env.GH_TOKEN}\nok two\n`, stderr: `warn ${opts.env.GH_TOKEN}\nplain warning\n` };
  };
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'pr', 'merge', '7', '--match-head-commit', 'abc'], w.io), 0);
  assert.deepEqual(seen.args, ['pr', 'merge', '7', '--match-head-commit', 'abc']);
  assert.match(seen.env.GH_TOKEN, /^ghs_/);
  for (const k of ['GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'GH_DEBUG', 'DEBUG', 'GH_HOST']) assert.equal(Object.hasOwn(seen.env, k), false, k);
  assert.equal(w.spy.fetches.find(f => f.method === 'POST').body.permissions.administration, undefined);
  assert.deepEqual(w.spy.fetches.find(f => f.method === 'POST').body.permissions, { ...APP_PERMISSIONS }, 'the installation\'s grant');
  const { out, err } = printed(w);
  assert.equal(out, 'ok one\n(withheld)\nok two\n');
  assert.equal(err, '(withheld)\nplain warning\n');
  assert.ok(!leakSurface(w).includes(seen.env.GH_TOKEN));
  assert.ok(!leakSurface(w).includes(canary));
  const last = w.spy.cwdChecks.at(-1);
  assert.equal(last.cwd, w.cwd, 'gh runs in the caller\'s folder');
  const owner = w.spy.cwdChecks.slice(0, -1);
  assert.equal(owner.length, 3, 'the three pin reads');
  for (const c of owner) {
    assert.deepEqual(c.entries, [], 'each owner read runs from an empty folder');
    assert.ok(c.underTmp);
  }
});

// #602 C5 (added): gh mode's exit code follows gh's.
test('gh passes gh\'s failure on as exit 1', async t => {
  const w = world(t);
  w.state.gh = () => ({ status: 1, stdout: '', stderr: 'nope\n' });
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'issue', 'list'], w.io), 1);
});

// #PACT-125 C4: gh runs with the app's token where the app is installed, whoever owns the repo, and never as the owner where it is not.
test('gh uses the app on an installed repo of another account, refuses one it is not installed on, and refuses a missing -R', async t => {
  const w = world(t);
  w.state.gh = () => ({ status: 0, stdout: 'ok\n', stderr: '' });
  assert.equal(await main(['gh', '--provider', 'claude', '-R', 'someone-else/x', '--', 'issue', 'list'], w.io), 0);
  const withApp = w.spy.spawns.find(s => s.gh && s.args[0] === 'issue');
  assert.match(withApp.env.GH_TOKEN, /^ghs_/);
  assert.equal(withApp.env.GH_REPO, 'someone-else/x');
  const u = world(t);
  u.state.notInstalled.add('someone-else/x');
  assert.equal(await main(['gh', '--provider', 'claude', '-R', 'someone-else/x', '--', 'repo', 'edit', 'example-owner/private', '--visibility', 'public'], u.io), 1);
  assert.equal(u.spy.spawns.filter(s => s.gh && s.args[0] === 'repo').length, 0, 'gh never runs as the owner');
  assert.equal(printed(u).err, said('install/none'));
  const v = world(t);
  assert.equal(await main(['gh', '--provider', 'claude', '--', 'issue', 'list'], v.io), 1);
});

// PACT-229 C1, C2: a CI watch polling faster than once a minute is refused before any mint, in both entries; 60 s or more passes.
test('gh refuses run watch and pr checks --watch with no interval or one under 60 s, and passes 60 or more', async t => {
  const refused = [
    ['run', 'watch', '123'],
    ['run', 'watch', '123', '--interval', '59'],
    ['run', 'watch', '123', '-i', '30'],
    ['run', 'watch', '123', '-i3'],
    ['run', 'watch', '123', '--interval=abc'],
    ['run', 'watch', '123', '-i', '60.5'],
    ['run', 'watch', '123', '--interval', '120', '-i', '5'],
    ['pr', 'checks', '7', '--watch'],
    ['pr', 'checks', '7', '--watch=true', '--interval=10'],
  ];
  const passed = [
    ['run', 'watch', '123', '--interval', '60'],
    ['run', 'watch', '123', '-i=120'],
    ['run', 'watch', '123', '-i', '5', '--interval=90'],
    ['pr', 'checks', '7', '--watch', '-i', '60'],
    ['pr', 'checks', '7'],
    ['pr', 'checks', '7', '--watch=false'],
    ['run', 'view', '123'],
  ];
  for (const shim of [false, true]) {
    const entry = shim ? ['gh', '--provider', 'claude', '--shim', '--'] : ['gh', '--provider', 'claude', '-R', REPO, '--'];
    const repoArgs = shim ? ['-R', REPO] : [];
    for (const args of refused) {
      const w = world(t);
      assert.equal(await main([...entry, ...args, ...repoArgs], w.io), 1, args.join(' '));
      assert.equal(printed(w).err, said('gh/poll'), args.join(' '));
      assert.equal(w.spy.fetches.length, 0, `${args.join(' ')}: refused before any mint`);
      assert.equal(w.spy.spawns.filter(s => s.gh).length, 0, `${args.join(' ')}: gh never runs`);
      assert.equal(existsSync(join(w.home, '.pact', 'gh-app-calls.json')), false, 'a refused call is not counted');
    }
    for (const args of passed) {
      const w = world(t);
      w.state.gh = () => ({ status: 0, stdout: '', stderr: '' });
      assert.equal(await main([...entry, ...args, ...repoArgs], w.io), 0, `${args.join(' ')}: ${printed(w).err}`);
      assert.deepEqual(w.spy.spawns.filter(s => s.gh).at(-1).args, [...args, ...repoArgs]);
    }
  }
});

const callsFile = w => join(w.home, '.pact', 'gh-app-calls.json');
const runIssueList = w => main(['gh', '--provider', 'claude', '-R', REPO, '--', 'issue', 'list'], w.io);

// PACT-229 C4, C6: each gh run adds one to its UTC hour under <provider>/<session>, and the file holds nothing else.
test('gh counts each run per hour under its provider and session, keeps 48 hours, and holds no call text', async t => {
  const w = world(t, { env: { CLAUDE_CODE_SESSION_ID: 'abc-123' } });
  w.state.gh = () => ({ status: 0, stdout: 'ok\n', stderr: '' });
  assert.equal(await runIssueList(w), 0);
  assert.equal(await runIssueList(w), 0);
  w.io.env.CLAUDE_CODE_SESSION_ID = 'def-456';
  assert.equal(await runIssueList(w), 0);
  w.io.env.CLAUDE_CODE_SESSION_ID = '../not a session';
  assert.equal(await runIssueList(w), 0);
  delete w.io.env.CLAUDE_CODE_SESSION_ID;
  assert.equal(await runIssueList(w), 0);
  assert.deepEqual(JSON.parse(readFileSync(callsFile(w), 'utf8')), { hours: { '2026-11-21T12': { 'claude/abc-123': 2, 'claude/def-456': 1, 'claude/unknown': 2 } } });
  w.state.now += 47 * 3600 * 1000;
  assert.equal(await runIssueList(w), 0);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(callsFile(w), 'utf8')).hours).sort(), ['2026-11-21T12', '2026-11-23T11'], 'an hour 47 hours old is kept');
  w.state.now += 3600 * 1000;
  assert.equal(await runIssueList(w), 0);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(callsFile(w), 'utf8')).hours).sort(), ['2026-11-23T11', '2026-11-23T12'], 'an hour 48 hours old is dropped');
  // A run refused at the mint never reached gh, so it is not counted.
  const before = readFileSync(callsFile(w), 'utf8');
  w.state.notInstalled.add('someone-else/x');
  assert.equal(await main(['gh', '--provider', 'claude', '-R', 'someone-else/x', '--', 'issue', 'list'], w.io), 1);
  assert.equal(readFileSync(callsFile(w), 'utf8'), before, 'a refused mint leaves the count');
  const text = readFileSync(callsFile(w), 'utf8');
  for (const word of ['issue', 'list', 'ghs_', 'ok', 'sandbox']) assert.ok(!text.includes(word), word);
});

// PACT-229 C5: the count never stops a gh call: a corrupt file is started afresh, an unwritable one is skipped.
test('gh runs with gh\'s own exit code when the count file is corrupt or cannot be written', async t => {
  const w = world(t);
  w.state.gh = () => ({ status: 0, stdout: '', stderr: '' });
  writeFileSync(callsFile(w), '{"hours": [1, "x"');
  assert.equal(await runIssueList(w), 0);
  assert.deepEqual(JSON.parse(readFileSync(callsFile(w), 'utf8')), { hours: { '2026-11-21T12': { 'claude/unknown': 1 } } });
  const v = world(t);
  mkdirSync(callsFile(v));
  v.state.gh = () => ({ status: 0, stdout: '', stderr: '' });
  assert.equal(await runIssueList(v), 0);
  v.state.gh = () => ({ status: 1, stdout: '', stderr: '' });
  assert.equal(await runIssueList(v), 1);
  assert.equal(printed(v).err, '', 'nothing said about the count');
  // A count that throws past its own write (the temp file can't be made) still leaves gh's exit.
  const u = world(t);
  u.io.fs = { ...u.io.fs, mkdirSync: () => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); } };
  u.state.gh = () => ({ status: 0, stdout: '', stderr: '' });
  assert.equal(await runIssueList(u), 0);
  assert.equal(existsSync(callsFile(u)), false);
});

// ---------------------------------------------------------------- the command line

// #602 C6 (added): a malformed flag gives the usage fault and runs no mode.
test('parseArgs: each flag once, a value never starts with a dash, the provider is required and known', () => {
  assert.deepEqual(parseArgs(['status', '--provider', 'claude']).flags, { '--provider': 'claude' });
  assert.deepEqual(parseArgs(['gh', '--provider', 'codex', '-R', 'a/b', '--', 'issue', '--provider']).after, ['issue', '--provider']);
  for (const argv of [['status'], ['status', '--provider'], ['status', '--provider', 'claude', '--provider', 'claude'], ['status', '--provider', '--repo'], ['status', '--provider', 'claude', '--bogus'], ['forget', '--provider', 'claude', 'extra'], ['git-credential', '--provider', 'claude', 'get', 'extra']]) {
    assert.throws(() => parseArgs(argv), e => e instanceof Refusal, argv.join(' '));
  }
  assert.throws(() => parseArgs(['status', '--provider', 'gemini']), e => e.id === 'provider');
});

// #602 C2: a malformed repo never reaches a request.
test('parseRepo: owner/name only; a .git suffix is dropped only when asked', () => {
  assert.deepEqual(parseRepo('a-b/c.d_e'), { owner: 'a-b', name: 'c.d_e' });
  assert.deepEqual(parseRepo('a/b.git', true), { owner: 'a', name: 'b' });
  assert.equal(parseRepo('a/b.git').name, 'b.git');
  for (const bad of ['', 'a', 'a/', '/b', 'a/b/c', 'a b/c', '-a/b', 'a/..', 'a/.', 'a/b c', 'a/b;c', 5, null]) assert.throws(() => parseRepo(bad), e => e.id === 'repo/shape', String(bad));
});

// PACT-37 C8 (was #602 C6): the helper runs on Windows, macOS and Linux only, and a refusal prints nothing on stdout (#602 C3).
test('every mode refuses on another platform and names the platforms, and git-credential prints nothing on stdout', async t => {
  for (const argv of [['status'], ['forget'], ['gh', '-R', REPO, '--', 'issue', 'list'], ['setup', '--app-id', '1', '--key', 'x.pem']]) {
    const w = world(t, { platform: 'freebsd' });
    assert.equal(await main([argv[0], '--provider', 'claude', ...argv.slice(1)], w.io), 1, argv[0]);
    assert.equal(printed(w).err, said('platform'));
    assert.equal(w.spy.spawns.length + w.spy.fetches.length, 0);
  }
  assert.equal(REASONS.platform, 'this helper runs on Windows, macOS and Linux only');
});

// ---------------------------------------------------------------- the key and the JWT

// #602 C1: setup stores the key as PKCS#1 DER and refuses a key that is not RSA.
test('pemToDer turns a PKCS#1 or a PKCS#8 PEM into PKCS#1 DER under the credential size limit, and refuses a key that is not RSA or is small', () => {
  for (const pair of ['a', 'b']) {
    const der = pemToDer(keys()[pair].privateKey);
    assert.ok(der.length < 1400, `about 1.2 KB, got ${der.length}`);
    assert.equal(createPrivateKey({ key: der, format: 'der', type: 'pkcs1' }).asymmetricKeyType, 'rsa');
  }
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256', privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  assert.throws(() => pemToDer(ec.privateKey), e => e.id === 'key/not-rsa');
  const small = generateKeyPairSync('rsa', { modulusLength: 1024, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  assert.throws(() => pemToDer(small.privateKey), e => e.id === 'key/not-rsa');
  assert.throws(() => pemToDer('not a pem'), e => e.id === 'key/not-rsa');
  assert.throws(() => pemToDer(''), e => e.id === 'key/not-rsa');
});

// ---------------------------------------------------------------- the gitconfig text (S7)

const EXAMPLE = { home: 'C:\\Users\\alice', nodePath: 'C:\\Program Files\\nodejs\\node.exe', provider: 'claude', app: { app_id: 2000001, slug: 'example-owner-claude', bot_login: 'example-owner-claude[bot]', bot_id: 3000001 } };

// #602 C1: the gitconfig setup writes, and reads back, is this text.
test('gitconfigText is the spec\'s file: forward slashes, the include, the empty helper, then the pact helper', () => {
  assert.equal(gitconfigText(EXAMPLE), [
    '[include]',
    '  path = C:/Users/alice/.gitconfig',
    '[user]',
    '  name = example-owner-claude[bot]',
    '  email = 3000001+example-owner-claude[bot]@users.noreply.github.com',
    '[credential "https://github.com"]',
    '  helper =',
    '  helper = "!\\"C:/Program Files/nodejs/node.exe\\" \\"C:/Users/alice/.pact/tools/gh-app.mjs\\" git-credential --provider claude"',
    '  useHttpPath = true',
    '# pact: the lines below are yours; setup and refresh keep them',
    '',
  ].join('\n'));
  assert.match(gitconfigText({ ...EXAMPLE, xdg: true }), /\[include\]\n  path = C:\/Users\/alice\/\.gitconfig\n  path = C:\/Users\/alice\/\.config\/git\/config\n\[user\]/);
});

// #602 C1: a path with a quote, backslash or hash cannot break the helper line setup reads back.
test('gitconfigText quotes and escapes a path that holds a quote, a backslash or a hash, and refuses a line break', () => {
  const odd = gitconfigText({ ...EXAMPLE, home: 'C:\\Users\\alice "q" #1' });
  assert.match(odd, /^  path = "C:\/Users\/alice \\"q\\" #1\/\.gitconfig"$/m);
  assert.throws(() => gitconfigText({ ...EXAMPLE, home: 'C:\\Users\\a\nb' }), e => e.id === 'gitconfig');
});

// #602 C1: the helper line names the Node setup runs under.
test('gitconfigText names the Node setup runs under, wherever it is, with forward slashes', () => {
  const mise = 'C:\\Users\\alice\\AppData\\Local\\mise\\installs\\node\\24.22.0\\node.exe';
  assert.match(gitconfigText({ ...EXAMPLE, nodePath: mise }), /helper = "!\\"C:\/Users\/alice\/AppData\/Local\/mise\/installs\/node\/24\.22\.0\/node\.exe\\" /);
});

// ---------------------------------------------------------------- C1: setup

/** The fake git for setup's read-back: it answers `git config --file <f> --get-all ...` from the file's own text. */
const setupArgs = (w, provider = 'claude', extra = {}) => ['setup', '--provider', provider, '--app-id', String(extra.appId ?? IDS.app), '--key', extra.key ?? writePem(w, 'download.pem')];
const fresh = (t, o = {}) => {
  const w = world(t, { pin: false, key: false, ...o });
  readBack(w);
  return w;
};
const untouched = w => {
  assert.equal(w.store.size, 0, 'no credential written');
  assert.equal(existsSync(join(w.home, '.pact', 'github.json')), false, 'no pin file');
  assert.equal(existsSync(gitconfigFile(w)), false, 'no gitconfig');
};

// #602 C1: the whole happy path, step by step.
test('setup stores the key as DER, writes the pin and the gitconfig, reads the helper line back, and deletes the download last', async t => {
  const w = fresh(t);
  const argv = setupArgs(w);
  const pem = readFileSync(argv[argv.indexOf('--key') + 1], 'utf8');
  assert.equal(await main(argv, w.io), 0, printed(w).err);
  const stored = w.store.get('the-pact/gh-app/claude/key');
  assert.deepEqual(stored, derOf(pem), 'the key credential is the PKCS#1 DER');
  assert.ok(stored.length < 2560 && stored.length < Buffer.byteLength(pem, 'utf16le'));
  assert.deepEqual(readPinFile(w), { owner: { login: OWNER, id: IDS.owner }, apps: { claude: { app_id: IDS.app, slug: SLUG, bot_login: BOT, bot_id: IDS.bot } } });
  assert.equal(readFileSync(gitconfigFile(w), 'utf8'), gitconfigText({ home: w.home, nodePath: NODE, provider: 'claude', app: readPinFile(w).apps.claude, xdg: false }));
  const git = w.spy.spawns.find(s => s.file === 'git');
  assert.deepEqual(git.args.slice(0, 2), ['config', '--file']);
  assert.equal(git.args.at(-1), 'credential.https://github.com.helper');
  assert.equal(existsSync(argv.at(-1)), false, 'the download is deleted');
  assert.equal(w.store.size, 1, 'no token left in the cache');
  const test = w.spy.fetches.find(f => f.method === 'POST');
  assert.deepEqual(test.body, { permissions: { metadata: 'read' } }, 'the test token is metadata read, nothing more');
  assert.equal(w.state.revoked.length, 1, 'the test token is revoked');
  assert.match(printed(w).out, new RegExp(`SHA256:${createHash('sha256').update(createPublicKey(keys().a.publicKey).export({ type: 'spki', format: 'der' })).digest('base64').replace(/[+/]/g, '\\$&')}`));
  const order = w.spy.fetches.map(f => `${f.method} ${new URL(f.url).pathname}`);
  assert.deepEqual(order, ['GET /app', `GET /users/${OWNER}/installation`, `POST /app/installations/${IDS.inst}/access_tokens`, `GET /users/${SLUG}%5Bbot%5D`, 'DELETE /installation/token']);
});

// PACT-225 C2: setup pins an app whatever permissions the owner gave it, so setup is a way back after any change.
test('setup pins an app whose permissions differ from the gh set', async t => {
  const w = fresh(t);
  Object.assign(w.state.app.permissions, { actions: 'read', administration: 'write', emails: 'read' });
  delete w.state.app.permissions.checks;
  assert.equal(await main(setupArgs(w), w.io), 0, printed(w).err);
  assert.equal(readPinFile(w).apps.claude.app_id, IDS.app);
});

// #602 C1: setup writes the gitconfig, and its XDG include only when that config exists.
test('setup writes the XDG include only when that config exists', async t => {
  const w = fresh(t);
  const { mkdirSync } = await import('node:fs');
  mkdirSync(join(w.home, '.config', 'git'), { recursive: true });
  writeFileSync(join(w.home, '.config', 'git', 'config'), '[core]\n');
  assert.equal(await main(setupArgs(w), w.io), 0, printed(w).err);
  assert.match(readFileSync(gitconfigFile(w), 'utf8'), /\.config\/git\/config/);
});

// #602 C7, PACT-104: setup pins an app, stores its key and writes its own gitconfig for each provider.
for (const provider of ['codex', 'antigravity']) {
  test(`setup for ${provider} pins its app and key and writes its own gitconfig`, async t => {
    const w = fresh(t);
    w.state.app.slug = `example-owner-${provider}`;
    w.state.bot.login = `example-owner-${provider}[bot]`;
    writeFileSync(gitconfigFile(w), 'claude gitconfig\n');
    assert.equal(await main(setupArgs(w, provider), w.io), 0, printed(w).err);
    assert.ok(w.store.has(`the-pact/gh-app/${provider}/key`));
    const entry = readPinFile(w).apps[provider];
    assert.equal(entry.bot_login, `example-owner-${provider}[bot]`);
    assert.equal(readFileSync(join(w.home, '.pact', `gh-app-${provider}.gitconfig`), 'utf8'), gitconfigText({ home: w.home, nodePath: NODE, provider, app: entry, xdg: false }));
    assert.equal(readFileSync(gitconfigFile(w), 'utf8'), 'claude gitconfig\n', "claude's gitconfig is left alone");
  });

  // PACT-104 C1 and C3: a helper line that reads back wrong refuses, and puts back this provider's own gitconfig.
  for (const prior of [null, 'old gitconfig\n']) {
    test(`setup for ${provider} whose helper line reads back wrong refuses and ${prior ? 'puts back its old gitconfig' : 'leaves no gitconfig'}`, async t => {
      const w = fresh(t);
      const file = join(w.home, '.pact', `gh-app-${provider}.gitconfig`);
      if (prior) writeFileSync(file, prior);
      w.state.git = () => ({ status: 0, stdout: '\n!evil\n', stderr: '' });
      assert.equal(await main(setupArgs(w, provider), w.io), 1);
      assert.equal(existsSync(file) ? readFileSync(file, 'utf8') : null, prior);
      assert.equal(w.store.size, 0, 'no key kept');
      assert.equal(existsSync(join(w.home, '.pact', 'github.json')), false, 'no pin kept');
    });
  }
}

// #602 C1: every refusal writes nothing, deletes nothing it didn't write, and keeps the download.
{
  const rows = [
    { id: 'wrong-app-id', setup: w => { w.state.app.id = 5; } },
    { id: 'app-owner-is-another-account', setup: w => { w.state.app.owner.id = 5; } },
    { id: 'installation-on-another-account', setup: w => { w.state.installation.account.id = 5; } },
    { id: 'app-subscribes-an-event', setup: w => { w.state.app.events = ['issues']; } },
    { id: 'the-test-mint-fails', setup: w => { w.state.mintStatus = 403; } },
    { id: 'the-bot-is-not-a-bot', setup: w => { w.state.bot.type = 'User'; } },
    { id: 'key-is-not-rsa', pem: generateKeyPairSync('ec', { namedCurve: 'P-256', privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey },
    { id: 'key-is-not-a-pem', pem: 'hello' },
    { id: 'key-is-signed-by-another-app', pairOther: true },
    { id: 'the-readback-differs', setup: w => { w.state.git = () => ({ status: 0, stdout: '\n!evil\n', stderr: '' }); }, wrote: true },
    { id: 'the-readback-fails', setup: w => { w.state.git = () => ({ status: 1, stdout: '', stderr: '' }); }, wrote: true },
    { id: 'gh-cannot-read-the-owner', setup: w => { w.state.ghReadFails.add('user'); } },
  ];
  for (const r of rows) {
    // #602 C1: each refusal writes nothing and keeps the download.
    test(`setup refuses: ${r.id}: writes nothing, keeps the download, says where it is`, async t => {
      const w = fresh(t);
      const key = writePem(w, 'download.pem', r.pem ?? keys().a.privateKey);
      if (r.pairOther) {
        // The fake verifies JWTs against pair a; the download holds pair b.
        writeFileSync(key, keys().b.privateKey);
      }
      r.setup?.(w);
      const code = await main(setupArgs(w, 'claude', { key }), w.io);
      assert.equal(code, 1, printed(w).err);
      untouched(w);
      assert.ok(existsSync(key), 'the download is kept');
      if (r.wrote) assert.match(printed(w).err, /the key file is still at /);
      assert.ok(!leakSurface(w).includes(readFileSync(key, 'utf8').split('\n')[1]), 'no key text in any output');
    });
  }
}

// #602 C1: an owner other than this gh login is refused, writing nothing.
test('setup refuses a pin whose owner differs from this gh login, writing nothing new', async t => {
  const w = fresh(t);
  writePin(w);
  const pinBefore = readFileSync(join(w.home, '.pact', 'github.json'), 'utf8');
  w.state.me = { login: 'someone-else', id: 77 };
  assert.equal(await main(setupArgs(w), w.io), 1);
  assert.equal(readFileSync(join(w.home, '.pact', 'github.json'), 'utf8'), pinBefore);
  assert.equal(w.store.size, 0);
});

// #602 C1: setup refuses and writes nothing over a pin file that is not the pinned shape.
test('setup refuses a pin file that exists but is not the pinned shape, and writes nothing over it', async t => {
  const w = fresh(t);
  const file = join(w.home, '.pact', 'github.json');
  const body = `${JSON.stringify({ owner: { login: OWNER, id: IDS.owner }, apps: { codex: { app_id: 9, slug: 's', bot_login: 's[bot]', bot_id: 8 } }, extra: true })}\n`;
  writeFileSync(file, body);
  const key = writePem(w, 'download.pem');
  assert.equal(await main(setupArgs(w, 'claude', { key }), w.io), 1);
  assert.equal(readFileSync(file, 'utf8'), body, 'the other provider\'s entry is not dropped');
  assert.equal(w.store.size, 0);
  assert.ok(existsSync(key));
});

// Every request carries a credential, so none goes out with certificate checks off.
// #602 C2: no request goes out with certificate checks off, setup included.
test('setup refuses with Node\'s certificate checks off: no request is sent and nothing is written', async t => {
  const w = fresh(t, { env: { NODE_TLS_REJECT_UNAUTHORIZED: '0' } });
  const key = writePem(w, 'download.pem');
  assert.equal(await main(setupArgs(w, 'claude', { key }), w.io), 1);
  assert.equal(printed(w).err.includes(REASONS.tls), true);
  assert.equal(w.spy.fetches.length, 0, 'nothing was sent');
  untouched(w);
  assert.ok(existsSync(key));
});

// #602 C1 and C2: forget sends nothing with certificate checks off, says so, and still clears the cache.
test('forget with Node\'s certificate checks off sends no revoke, says it was not confirmed, and still clears the cache', async t => {
  const w = world(t, { env: { NODE_TLS_REJECT_UNAUTHORIZED: '0' } });
  const token = cachedToken(w, 'git');
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.equal(w.spy.fetches.length, 0, 'the token is not sent anywhere');
  assert.match(printed(w).out, /a token revoke was not confirmed/);
  assert.equal(w.store.size, 0);
  assert.ok(!leakSurface(w).includes(token));
});

// #602 C6 (added): a bad app id or key path is refused before anything is written.
test('setup prints a usage fault for a bad app id or a missing key path', async t => {
  for (const argv of [['setup', '--provider', 'claude', '--app-id', 'abc', '--key', 'x'], ['setup', '--provider', 'claude', '--app-id', '0', '--key', 'x'], ['setup', '--provider', 'claude', '--app-id', '1'], ['setup', '--provider', 'claude', '--key', 'x']]) {
    const w = fresh(t);
    assert.equal(await main(argv, w.io), 2);
    untouched(w);
  }
});

// #602 C1: a re-run swaps the key only after the new key's test mint succeeds.
const cachedToken = (w, set, n = 'sandbox') => {
  const token = `ghs_${'ab12'.repeat(8)}${n}${set}`.replace(/[^A-Za-z0-9_]/g, '');
  w.knownTokens.add(token);
  w.store.set(`the-pact/gh-app/claude/token/${OWNER}/${n}/${set}`, Buffer.from(JSON.stringify({ token, expires_at: new Date(w.state.now + 3600e3).toISOString() })));
  return token;
};
// A re-run over a different, older key and pin entry: the fake GitHub accepts JWTs of pair a (the new download),
// the store holds pair b's key and the pin names another app, so a swap, a keep and a rollback each show.
const KEY = 'the-pact/gh-app/claude/key';
const OLD_ENTRY = { app_id: 4242, slug: 'old-slug', bot_login: 'old-slug[bot]', bot_id: 4243 };
const rerun = async t => {
  const w = world(t, { keyPair: 'a' });
  readBack(w);
  const oldDer = Buffer.from(derOf(keys().b.privateKey));
  w.store.set(KEY, oldDer);
  writePin(w, { claude: OLD_ENTRY });
  const oldPin = readFileSync(join(w.home, '.pact', 'github.json'), 'utf8');
  const tokens = [cachedToken(w, 'git'), cachedToken(w, 'post'), cachedToken(w, 'gh', 'other')];
  const key = writePem(w, 'download.pem', keys().a.privateKey);
  return { w, oldDer, oldPin, tokens, key, code: () => main(setupArgs(w, 'claude', { key }), w.io) };
};
const newDer = () => derOf(keys().a.privateKey);

// #602 C1: a re-run swaps the key only after a new test mint succeeds.
test('a re-run whose new key fails its test mint keeps the old key, pin and cache, and revokes nothing', async t => {
  const { w, oldDer, oldPin, code, key } = await rerun(t);
  w.state.mintStatus = 403; // the new key signs, GitHub answers the key's own test mint with a refusal
  assert.equal(await code(), 1);
  assert.deepEqual(w.store.get(KEY), oldDer, 'a refused test mint leaves the old key');
  assert.equal(readFileSync(join(w.home, '.pact', 'github.json'), 'utf8'), oldPin, 'and the old pin');
  assert.equal(w.store.size, 4, 'and the cache');
  assert.equal(w.state.revoked.length, 0, 'none of the cached tokens is revoked');
  assert.ok(existsSync(key));
});

// #602 C1 (r3 A-N1): a re-run revokes the cached tokens before clearing them.
test('a re-run whose new key passes its test mint swaps the key and the pin entry, revokes each cached token, and clears the cache', async t => {
  const { w, oldDer, tokens, code, key } = await rerun(t);
  assert.equal(await code(), 0, printed(w).err);
  assert.deepEqual(w.store.get(KEY), newDer(), 'the new key');
  assert.notDeepEqual(w.store.get(KEY), oldDer);
  assert.deepEqual(readPinFile(w).apps.claude, { app_id: IDS.app, slug: SLUG, bot_login: BOT, bot_id: IDS.bot }, 'the new entry');
  assert.deepEqual(w.state.revoked.filter(x => tokens.includes(x)).sort(), [...tokens].sort(), 'each cached token is revoked');
  assert.deepEqual([...w.store.keys()], [KEY], 'the cache is empty');
  assert.equal(existsSync(key), false);
});

// #602 C1 (r4 X-N1): an expired cached token does not stop a re-run.
test('a re-run whose cached tokens answer 401 keeps the new key and empties the cache', async t => {
  const { w, code, key } = await rerun(t);
  w.state.revoked.push(...w.knownTokens);
  assert.equal(await code(), 0, printed(w).err);
  assert.deepEqual(w.store.get(KEY), newDer());
  assert.deepEqual([...w.store.keys()], [KEY]);
  assert.equal(existsSync(key), false);
  assert.doesNotMatch(printed(w).out, /not confirmed/, 'a 401 counts as already revoked: no warning');
});

// #602 C1 (r3 A-N1): a failed revoke prints one fixed line and the new key stays.
test('a re-run whose revoke fails otherwise prints one fixed line, keeps the new key, and empties the cache', async t => {
  const { w, code } = await rerun(t);
  // Setup's own test token is revoked first and succeeds; only the cached tokens' revokes fail.
  const real = w.io.fetch;
  let deletes = 0;
  w.io.fetch = async (url, init) => (init?.method === 'DELETE' && ++deletes > 1 ? { status: 500, text: async () => '' } : real(url, init));
  assert.equal(await code(), 0, printed(w).err);
  assert.equal(printed(w).out.split('a token revoke was not confirmed').length - 1, 1, 'one fixed line, once');
  assert.deepEqual(w.store.get(KEY), newDer(), 'a failed revoke never undoes the swap');
  assert.deepEqual([...w.store.keys()], [KEY]);
});

// #602 C1: setup says once when its own test token could not be revoked.
test('a re-run whose own test token cannot be revoked says so once, and keeps the new key', async t => {
  const { w, code } = await rerun(t);
  const real = w.io.fetch;
  let deletes = 0;
  w.io.fetch = async (url, init) => (init?.method === 'DELETE' && ++deletes === 1 ? { status: 500, text: async () => '' } : real(url, init));
  assert.equal(await code(), 0, printed(w).err);
  assert.equal(printed(w).out.split('a token revoke was not confirmed').length - 1, 1);
  assert.deepEqual(w.store.get(KEY), newDer());
});

// #602 C1: a re-run that fails after the first write restores the prior key and entry.
test('a re-run that fails after the key swap puts back the prior key and entry', async t => {
  const { w, oldDer, oldPin, code, key } = await rerun(t);
  writeFileSync(gitconfigFile(w), 'old gitconfig\n');
  w.state.git = () => ({ status: 0, stdout: '\n!wrong\n', stderr: '' });
  assert.equal(await code(), 1);
  assert.deepEqual(w.store.get(KEY), oldDer, 'the prior key, not the new one');
  assert.equal(readFileSync(join(w.home, '.pact', 'github.json'), 'utf8'), oldPin, 'the prior entry');
  assert.equal(readFileSync(gitconfigFile(w), 'utf8'), 'old gitconfig\n');
  assert.ok(existsSync(key));
});

// #602 C1: one failed put-back never skips the others, and the rollback says it was incomplete.
test('a rollback that cannot put the old key back still puts back the pin and the gitconfig, and says it was incomplete', async t => {
  const { w, oldPin, code, key } = await rerun(t);
  writeFileSync(gitconfigFile(w), 'old gitconfig\n');
  w.state.git = () => ({ status: 0, stdout: '\n!wrong\n', stderr: '' });
  const write = w.io.credStore.write;
  let keyWrites = 0;
  w.io.credStore.write = (tgt, b) => {
    if (tgt === KEY && ++keyWrites === 2) throw new Error('store failed');
    return write(tgt, b);
  };
  assert.equal(await code(), 1);
  assert.equal(readFileSync(join(w.home, '.pact', 'github.json'), 'utf8'), oldPin);
  assert.equal(readFileSync(gitconfigFile(w), 'utf8'), 'old gitconfig\n');
  assert.match(printed(w).err, /the rollback was incomplete/);
  assert.ok(existsSync(key));
});

// #602 C1: a first-run rollback that cannot remove what setup just wrote says it was incomplete.
test('a first-run rollback that cannot remove the new pin file says it was incomplete and keeps the download', async t => {
  const w = fresh(t);
  w.state.git = () => ({ status: 0, stdout: '\n!wrong\n', stderr: '' });
  const real = w.io.fs.unlinkSync;
  w.io.fs = { ...w.io.fs, unlinkSync: p => { if (String(p).endsWith('github.json')) throw Object.assign(new Error('denied'), { code: 'EPERM' }); return real(p); } };
  const key = writePem(w, 'download.pem');
  assert.equal(await main(setupArgs(w, 'claude', { key }), w.io), 1);
  assert.match(printed(w).err, /the rollback was incomplete/);
  assert.ok(existsSync(key));
});

// #602 C1: setup refuses and writes nothing when the owner cannot be read, and says why.
test('setup says the gh login could not be read, not that the pin check failed, and writes nothing', async t => {
  const w = fresh(t);
  w.state.ghReadFails.add('user');
  assert.equal(await main(setupArgs(w), w.io), 1);
  assert.equal(printed(w).err, said('owner/unavailable'));
  untouched(w);
});

// #602 C9 (added): setup revokes its test token whether or not the bot lookup works.
test('setup revokes its test token when the bot lookup throws or is refused, and says so if it cannot', async t => {
  for (const lookup of ['throws', 'answers 500', 'answers the wrong shape']) {
    for (const revokeFails of [false, true]) {
      const w = fresh(t);
      const real = w.io.fetch;
      w.io.fetch = async (url, init) => {
        if (String(url).includes('/users/') && String(url).includes('%5Bbot%5D')) {
          if (lookup === 'throws') throw new Error('timeout');
          return lookup === 'answers 500' ? { status: 500, text: async () => '' } : { status: 200, text: async () => '{}' };
        }
        if (revokeFails && init?.method === 'DELETE') return { status: 500, text: async () => '' };
        return real(url, init);
      };
      assert.equal(await main(setupArgs(w), w.io), 1);
      if (revokeFails) assert.match(printed(w).err, /revoke was not confirmed/, `${lookup}: says it`);
      else assert.equal(w.state.revoked.length, 1, `${lookup}: the test token was revoked`);
      untouched(w);
    }
  }
});

// The cache and the settings check, where nothing can be listed or read.
// #602 C1: forget says when it could not list the cached tokens, and still removes the key.
test('forget says so when the token cache cannot be listed, and still removes the key', async t => {
  const w = world(t);
  cachedToken(w, 'git');
  w.io.credStore.list = () => { throw new Error('list failed'); };
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.match(printed(w).out, /the token cache could not be listed/);
  assert.equal(w.store.has(KEY), false);
});

// #602 C1: an unreadable cached token is deleted and counted as a revoke not confirmed.
test('a cached token that cannot be read is deleted and counted as a revoke not confirmed', async t => {
  const w = world(t);
  cachedToken(w, 'git');
  const real = w.io.credStore.read;
  w.io.credStore.read = tgt => { if (tgt.includes('/token/')) throw new Error('read failed'); return real(tgt); };
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.match(printed(w).out, /a token revoke was not confirmed/);
  assert.equal([...w.store.keys()].some(k => k.includes('/token/')), false);
});

// ---------------------------------------------------------------- C1: forget

// #602 C1: forget revokes the cached tokens, deletes the credentials and removes the pin entry and the gitconfig.
test('forget revokes each cached token, deletes the credentials, and removes the pin entry and the gitconfig', async t => {
  const w = world(t);
  const tokens = [cachedToken(w, 'git'), cachedToken(w, 'gh')];
  // A cached token in the stateless format (long, dotted) is revoked and cleared too.
  const long = `ghs_123_${'a'.repeat(250)}.${'b'.repeat(250)}.${'c'.repeat(20)}`;
  w.knownTokens.add(long);
  w.store.set(`the-pact/gh-app/claude/token/${OWNER}/sandbox/post`, Buffer.from(JSON.stringify({ token: long, expires_at: new Date(w.state.now + 3600e3).toISOString() })));
  tokens.push(long);
  writeFileSync(gitconfigFile(w), 'x\n');
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.deepEqual(w.state.revoked.sort(), [...tokens].sort());
  assert.equal(w.store.size, 0);
  assert.deepEqual(readPinFile(w).apps, {});
  assert.equal(existsSync(gitconfigFile(w)), false);
});

// #602 C1 (r2 X-N3): forget refuses and keeps everything while the settings env points at the gitconfig.
test('forget refuses while the settings env points GIT_CONFIG_GLOBAL at the gitconfig, and keeps everything', async t => {
  for (const spell of [p => p, p => p.replaceAll('\\', '/'), p => p.toUpperCase()]) {
    const w = world(t);
    cachedToken(w, 'git');
    writeFileSync(gitconfigFile(w), 'x\n');
    writeFileSync(join(w.home, '.claude', 'settings.json'), JSON.stringify({ env: { GIT_CONFIG_GLOBAL: spell(gitconfigFile(w)) } }));
    assert.equal(await main(['forget', '--provider', 'claude'], w.io), 1);
    assert.equal(printed(w).err, said('settings'));
    assert.equal(w.store.size, 2);
    assert.deepEqual(Object.keys(readPinFile(w).apps), ['claude']);
    assert.ok(existsSync(gitconfigFile(w)));
    assert.equal(w.state.revoked.length, 0);
  }
});

// #602 C1 (r2 X-N3): the guard reads the settings file as the harness does: a byte-order mark is skipped, and a file that is there but cannot be read as settings refuses.
test('forget reads a settings file with a byte-order mark, and refuses one that exists but will not parse', async t => {
  const settingsFile = w => join(w.home, '.claude', 'settings.json');
  const pointing = w => JSON.stringify({ env: { GIT_CONFIG_GLOBAL: gitconfigFile(w) } });
  const cases = [
    { name: 'a byte-order mark before settings that point at the gitconfig', body: w => `\uFEFF${pointing(w)}`, refused: true },
    { name: 'a trailing comma', body: w => pointing(w).replace('}}', '},}'), refused: true },
    { name: 'text that is not JSON', body: () => 'not json', refused: true },
    { name: 'an empty file', body: () => '', refused: true },
    { name: 'a byte-order mark before settings that point elsewhere', body: () => `\uFEFF${JSON.stringify({ env: { GIT_CONFIG_GLOBAL: 'C:/other/config' } })}`, refused: false },
  ];
  for (const c of cases) {
    const w = world(t);
    cachedToken(w, 'git');
    writeFileSync(gitconfigFile(w), 'x\n');
    writeFileSync(settingsFile(w), c.body(w));
    const code = await main(['forget', '--provider', 'claude'], w.io);
    if (c.refused) {
      assert.equal(code, 1, c.name);
      assert.equal(printed(w).err, said('settings'), c.name);
      assert.equal(w.store.size, 2, `${c.name}: the key and the cache are kept`);
      assert.deepEqual(Object.keys(readPinFile(w).apps), ['claude'], c.name);
      assert.ok(existsSync(gitconfigFile(w)), c.name);
      assert.equal(w.state.revoked.length, 0, c.name);
    } else assert.equal(code, 0, `${c.name}: ${printed(w).err}`);
  }
});

// #602 C1: forget says it forgot only when it did.
test('forget does not say forgotten when the pin cannot be written or the gitconfig cannot be deleted', async t => {
  const pinFails = world(t);
  writeFileSync(gitconfigFile(pinFails), 'x\n');
  pinFails.io.fs = { ...pinFails.io.fs, renameSync: () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }); } };
  assert.equal(await main(['forget', '--provider', 'claude'], pinFails.io), 1);
  assert.equal(printed(pinFails).err, said('left'));
  assert.doesNotMatch(printed(pinFails).out, /forgotten/);

  const cfgFails = world(t);
  writeFileSync(gitconfigFile(cfgFails), 'x\n');
  const real = cfgFails.io.fs.unlinkSync;
  cfgFails.io.fs = { ...cfgFails.io.fs, unlinkSync: p => { if (String(p).endsWith('.gitconfig')) throw Object.assign(new Error('denied'), { code: 'EPERM' }); return real(p); } };
  assert.equal(await main(['forget', '--provider', 'claude'], cfgFails.io), 1);
  assert.equal(printed(cfgFails).err, said('left'));
});

// #602 C1 (r4 X-N1): forget completes with an expired cached token.
test('forget with an expired cached token (401 on revoke) completes', async t => {
  const w = world(t);
  const token = cachedToken(w, 'git');
  w.state.revoked.push(token);
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.equal(w.store.size, 0);
  assert.deepEqual(readPinFile(w).apps, {});
  assert.doesNotMatch(printed(w).out, /not confirmed/, 'a 401 counts as already revoked: no warning');
});

// #602 C1: a failed revoke does not stop forget deleting the credentials.
test('forget goes on when a revoke fails otherwise: it prints one fixed line and still deletes', async t => {
  const w = world(t);
  cachedToken(w, 'git');
  w.state.revokeStatus = 500;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.match(printed(w).out, /a token revoke was not confirmed/);
  assert.equal(w.store.size, 0);
});

// #602 C1: forget removes one provider's credentials and entry, and no other.
test('forget leaves the other providers\' entries and credentials', async t => {
  const w = world(t);
  w.store.set('the-pact/gh-app/codex/key', Buffer.from('k'));
  w.store.set('the-pact/gh-app/codex/token/a/b/git', Buffer.from('t'));
  writePin(w, { claude: { app_id: IDS.app, slug: SLUG, bot_login: BOT, bot_id: IDS.bot }, codex: { app_id: 9, slug: 'example-owner-codex', bot_login: 'example-owner-codex[bot]', bot_id: 8 } });
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0);
  assert.deepEqual([...w.store.keys()].sort(), ['the-pact/gh-app/codex/key', 'the-pact/gh-app/codex/token/a/b/git']);
  assert.deepEqual(Object.keys(readPinFile(w).apps), ['codex']);
});

// ---------------------------------------------------------------- the credential store's PowerShell call

// #602 C3: no secret is in argv or the PowerShell script text.
test('the credential store calls PowerShell by its fixed path with a fixed script; no secret is in argv or the script', () => {
  const calls = [];
  const secret = Buffer.from('s3cret-key-bytes-'.repeat(8));
  const reply = { value: 'OK' };
  const io = {
    platform: 'win32',
    env: { SystemRoot: 'C:\\Windows' },
    tmp: join(process.cwd(), '.'),
    fs: { mkdtempSync: () => 'tmp-run', rmSync: () => {} },
    spawn: (file, args, opts) => {
      calls.push({ file, args, input: opts.input, cwd: opts.cwd, shell: opts.shell });
      return { status: 0, stdout: reply.value, stderr: '' };
    },
  };
  const cs = makeCredStore(io);
  assert.equal(cs.kind, 'credential-manager');
  cs.write('the-pact/gh-app/claude/key', secret);
  reply.value = `OK ${secret.toString('base64')}`;
  assert.deepEqual(cs.read('the-pact/gh-app/claude/key'), secret);
  reply.value = 'NONE';
  assert.equal(cs.read('x'), null);
  reply.value = 'OK';
  cs.delete('x');
  reply.value = `OK\n${Buffer.from('the-pact/gh-app/claude/token/a/b/git').toString('base64')}\n`;
  assert.deepEqual(cs.list('the-pact/gh-app/claude/token/'), ['the-pact/gh-app/claude/token/a/b/git']);
  for (const c of calls) {
    assert.equal(c.file, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    assert.deepEqual(c.args, ['-NoProfile', '-NonInteractive', '-NoLogo', '-EncodedCommand', PS_ENCODED]);
    assert.equal(c.shell, false);
    assert.ok(!c.args.join(' ').includes(secret.toString('base64')));
  }
  assert.equal(calls[0].input, `write\n${Buffer.from('the-pact/gh-app/claude/key').toString('base64')}\n${secret.toString('base64')}\n`, 'the secret goes in on stdin as base64');
  assert.equal(Buffer.from(PS_ENCODED, 'base64').toString('utf16le'), PS_SCRIPT, 'the encoded command is the script');
  assert.ok(!PS_SCRIPT.includes(secret.toString('base64')));
  assert.match(PS_SCRIPT, /CredReadW/);
  assert.match(PS_SCRIPT, /c\.Persist = 2/, 'local-machine persistence');
  assert.doesNotMatch(PS_SCRIPT, /Write-Host|Write-Output|ConvertTo-SecureString|Out-File|Set-Content|\$input|Read-Host/, 'no cmdlet touches a secret');
});

// #602 C8 (added): a credential store that fails or answers off-shape refuses rather than carrying on.
test('the credential store refuses an error answer, a failed process and an answer that is not the shape', () => {
  for (const [stdout, status] of [['ERR 5', 0], ['OK', 1], ['', 0], ['garbage', 0]]) {
    const io = { platform: 'win32', env: {}, tmp: '.', fs: { mkdtempSync: () => 'x', rmSync: () => {} }, spawn: () => ({ status, stdout, stderr: '' }) };
    assert.throws(() => makeCredStore(io).read('t'), e => e instanceof Refusal && e.id === 'store', `${stdout}/${status}`);
  }
  const io = { platform: 'win32', env: {}, tmp: '.', fs: { mkdtempSync: () => 'x', rmSync: () => {} }, spawn: () => ({ status: 0, stdout: 'ERR 5', stderr: '' }) };
  assert.throws(() => makeCredStore(io).write('t', Buffer.from('x')), e => e.id === 'store');
});

// ---------------------------------------------------------------- C3: no secret in any output

// #602 C3: a spy over every mode, the cases the claim lists.
test('no key, JWT or token appears in any output, argv, file or request body but git-credential get\'s reply on git\'s pipe', async t => {
  const w = fresh(t);
  const pem = keys().a.privateKey;
  const key = writePem(w, 'download.pem', pem);
  await main(setupArgs(w, 'claude', { key }), w.io);
  w.spy.out.length = 0;
  w.spy.err.length = 0;
  await ask(w, GOOD_ASK);
  const reply = printed(w).out;
  const token = /password=(\S+)/.exec(reply)[1];
  w.state.gh = (args, opts) => ({ status: 0, stdout: `done ${opts.env.GH_TOKEN}\n`, stderr: '' });
  await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'pr', 'list'], w.io);
  await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'auth', 'token'], w.io);
  await main(['token', '--provider', 'claude'], w.io);
  await main(['status', '--provider', 'claude'], w.io);
  await main(['forget', '--provider', 'claude'], w.io);
  const jwtSeen = w.spy.fetches.map(f => (f.headers?.Authorization ?? '').replace('Bearer ', '')).filter(a => a.split('.').length === 3);
  assert.ok(jwtSeen.length >= 2, 'JWTs were sent');
  const secrets = [pem, pem.split('\n')[1], derOf(pem).toString('base64'), ...jwtSeen, ...w.knownTokens];
  const surface = leakSurface(w).replace(reply, '');
  for (const s of secrets) assert.ok(!surface.includes(s), `a secret of ${s.length} characters leaked`);
  assert.ok(reply.includes(token));
  assert.equal(w.spy.out.concat(w.spy.err).filter(l => /password=/.test(l)).length, 1, 'one password= line in the whole run: the reply');
  // The token is on git's pipe, and never in what the helper would write to a file or an argv.
  for (const s of w.spy.spawns) assert.ok(!`${s.file} ${s.args.join(' ')}`.includes(token));
});

// #602 C3: a malformed mint answer, even one that echoes a secret, gives only a fixed line.
test('a malformed mint answer, even one that echoes a secret, gives only a fixed line', async t => {
  const w = world(t);
  const echo = `{"token": "${'q'.repeat(10)}", "message": "${derOf(keys().a.privateKey).toString('base64')}"`;
  w.state.mintOverride = echo;
  w.state.stdin = GOOD_ASK.join('\n') + '\n\n';
  assert.equal(await main(['git-credential', '--provider', 'claude', 'get'], w.io), 0);
  assert.equal(printed(w).out, '');
  assert.equal(printed(w).err, said('shape'));
  assert.ok(!leakSurface(w).includes(echo.slice(-40)));
});

// #602 C3: an error's message never reaches the output.
test('an error with a message never reaches the output: a thrown Error prints the generic line', async t => {
  const w = world(t);
  w.io.fetch = async () => {
    throw new Error(`boom ${'k'.repeat(20)}`);
  };
  w.state.stdin = GOOD_ASK.join('\n') + '\n\n';
  assert.equal(await main(['git-credential', '--provider', 'claude', 'get'], w.io), 0);
  assert.ok(!leakSurface(w).includes('boom'));
  const v = world(t);
  v.io.credStore.read = () => {
    throw new Error('store failed kkkkkkkkkkkk');
  };
  await main(['status', '--provider', 'claude'], v.io);
  assert.ok(!leakSurface(v).includes('kkkkkkkk'));
});

// ---------------------------------------------------------------- PACT-104: refresh

const STALE = '[credential "https://github.com"]\n  helper =\n  helper = "!\\"C:/old/node.exe\\" x git-credential --provider claude"\n';
const refreshed = (t, prior = STALE) => {
  const w = world(t);
  readBack(w);
  if (prior !== null) writeFileSync(gitconfigFile(w), prior);
  return w;
};
const gitconfigNow = w => (existsSync(gitconfigFile(w)) ? readFileSync(gitconfigFile(w), 'utf8') : null);

// PACT-104 R1: refresh writes the gitconfig for the Node it runs under, stale or missing, from the pin and the stored key, and makes or mints nothing.
for (const prior of [STALE, null]) test(`refresh ${prior ? 'rewrites a stale' : 'writes a missing'} gitconfig for the Node it runs under, after the pin check, and mints no token and makes no key`, async t => {
  const w = refreshed(t, prior);
  const keyBefore = Buffer.from(w.store.get('the-pact/gh-app/claude/key'));
  const pinBefore = readFileSync(join(w.home, '.pact', 'github.json'), 'utf8');
  assert.equal(await main(['refresh', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.equal(readFileSync(gitconfigFile(w), 'utf8'), gitconfigText({ home: w.home, nodePath: NODE, provider: 'claude', app: readPinFile(w).apps.claude, xdg: false }));
  assert.ok(w.spy.spawns.some(s => s.gh && s.args.includes(`apps/${SLUG}`)), 'the pin was checked');
  assert.ok(w.spy.spawns.some(s => s.file === 'git' && s.args[0] === 'config'), 'the helper line was read back');
  assert.equal(w.spy.fetches.length, 0, 'no token minted');
  assert.deepEqual(w.store.get('the-pact/gh-app/claude/key'), keyBefore, 'the key is unchanged');
  assert.equal(w.store.size, 1, 'nothing else stored');
  assert.equal(readFileSync(join(w.home, '.pact', 'github.json'), 'utf8'), pinBefore, 'the pin is unchanged');
  assert.ok(!printed(w).out.includes(NODE.replaceAll('\\', '/')) &&!printed(w).out.includes(NODE), 'the Node path is not printed');
});

// PACT-104 R2: an existing gitconfig that can't be read is refused before anything is written, never taken as absent.
test('refresh refuses, writing nothing, when the existing gitconfig cannot be read', async t => {
  const w = refreshed(t);
  const fs = w.io.fs;
  w.io.fs = { ...fs, readFileSync: (p, ...a) => { if (p === gitconfigFile(w)) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return fs.readFileSync(p, ...a); } };
  assert.equal(await main(['refresh', '--provider', 'claude'], w.io), 1);
  assert.ok(printed(w).err.includes(REASONS.gitconfig), printed(w).err);
  assert.equal(readFileSync(gitconfigFile(w), 'utf8'), STALE);
  assert.ok(!w.spy.spawns.some(s => s.file === 'git'), 'nothing was written or read back');
});

// PACT-104 R2: refresh refuses, writing nothing, without a pinned entry, a key or a passing pin check.
{
  const rows = [
    { id: 'unpinned', reason: 'pin/unpinned', provider: 'codex', also: w => assert.equal(existsSync(join(w.home, '.pact', 'gh-app-codex.gitconfig')), false) },
    { id: 'no-key', reason: 'key/missing', setup: w => { w.store.delete('the-pact/gh-app/claude/key'); } },
    { id: 'pin-check-cannot-run', reason: 'pin/unavailable', setup: w => { w.state.ghReadFails.add('user'); } },
    { id: 'pin-check-fails', reason: 'pin/check', setup: w => { w.state.bot.type = 'User'; } },
  ];
  for (const r of rows) {
    test(`refresh refuses: ${r.id}: the gitconfig is left as it was`, async t => {
      const w = refreshed(t);
      r.setup?.(w);
      assert.equal(await main(['refresh', '--provider', r.provider ?? 'claude'], w.io), 1);
      assert.ok(printed(w).err.includes(REASONS[r.reason]), printed(w).err);
      assert.equal(readFileSync(gitconfigFile(w), 'utf8'), STALE);
      r.also?.(w);
    });
  }
}

// PACT-104 R3: a helper line that reads back wrong refuses and puts the old gitconfig back, or leaves none.
for (const prior of [STALE, null]) test(`refresh whose helper line reads back wrong refuses and ${prior ? 'puts the old gitconfig back' : 'leaves no gitconfig'}`, async t => {
  const w = refreshed(t, prior);
  w.state.git = () => ({ status: 0, stdout: '\n!evil\n', stderr: '' });
  assert.equal(await main(['refresh', '--provider', 'claude'], w.io), 1);
  assert.ok(printed(w).err.includes(REASONS.gitconfig));
  assert.equal(gitconfigNow(w), prior);
});

// #PACT-125 C5: setup and refresh keep the owner's lines below the marker, and in a file from before the marker, those after its last pact line.
test('setup and refresh keep the lines the owner\'s own git config --global wrote, with or without the marker', async t => {
  const mine = '[alias]\n\tco = checkout\n[filter "lfs"]\n\tclean = git-lfs clean -- %f\n';
  for (const prior of [`${STALE}  useHttpPath = true\n${OWNER_MARKER}\n${mine}`, `${STALE}  useHttpPath = true\n${mine}`]) {
    const w = refreshed(t, prior);
    assert.equal(await main(['refresh', '--provider', 'claude'], w.io), 0, printed(w).err);
    assert.equal(readFileSync(gitconfigFile(w), 'utf8'), gitconfigText({ home: w.home, nodePath: NODE, provider: 'claude', app: readPinFile(w).apps.claude, xdg: false }) + mine);
    const s = fresh(t);
    writeFileSync(gitconfigFile(s), prior);
    assert.equal(await main(setupArgs(s), s.io), 0, printed(s).err);
    assert.ok(readFileSync(gitconfigFile(s), 'utf8').endsWith(`\n${OWNER_MARKER}\n${mine}`), 'setup kept them');
  }
  // A file saved with Windows line endings keeps them too.
  const crlf = refreshed(t, `${STALE}  useHttpPath = true\n${OWNER_MARKER}\n${mine}`.replaceAll('\n', '\r\n'));
  assert.equal(await main(['refresh', '--provider', 'claude'], crlf.io), 0, printed(crlf).err);
  assert.ok(readFileSync(gitconfigFile(crlf), 'utf8').endsWith(mine.replaceAll('\n', '\r\n')));
});

// #PACT-125 C5: a section below the marker that could bring a credential helper, a URL rewrite, an http setting or another file back is refused, and the old file stays.
test('refresh refuses owner lines that open a credential, url, http or include section', async t => {
  for (const bad of ['[credential]\n\thelper = manager\n', '[credential "https://github.com/x"]\n\thelper = store\n', '[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n', '[http]\n\tsslVerify = false\n', '[includeIf "gitdir:~/"]\n\tpath = x\n', '[include]\n\tpath = x\n', '[core] [credential] helper = store\n', 'FIRST']) {
    // FIRST: a key straight under the marker, which git reads into the pact's own credential section.
    const prior = bad === 'FIRST' ? `${STALE}  useHttpPath = true\n${OWNER_MARKER}\n\thelper = store\n` : `${STALE}  useHttpPath = true\n${OWNER_MARKER}\n[alias]\n\tco = checkout\n${bad}`;
    const w = refreshed(t, prior);
    assert.equal(await main(['refresh', '--provider', 'claude'], w.io), 1, bad);
    assert.ok(printed(w).err.endsWith(said('gitconfig')), bad);
    assert.equal(gitconfigNow(w), prior, bad);
  }
});

// PACT-104 R1: refresh writes the XDG include when that config exists.
test('refresh writes the XDG include when that config exists', async t => {
  const w = refreshed(t);
  const { mkdirSync } = await import('node:fs');
  mkdirSync(join(w.home, '.config', 'git'), { recursive: true });
  writeFileSync(join(w.home, '.config', 'git', 'config'), '[core]\n');
  assert.equal(await main(['refresh', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.match(readFileSync(gitconfigFile(w), 'utf8'), /\.config\/git\/config/);
});

// ---------------------------------------------------------------- PACT-185: the gh shim

const shim = (w, ...args) => main(['gh', '--provider', 'claude', '--shim', '--', ...args], w.io);
const ghFileName = w => (w.io.platform === 'win32' ? 'gh.exe' : 'gh');
/** A .git/config in the world's caller's folder. */
const gitConfig = (dir, text) => {
  mkdirSync(join(dir, '.git'), { recursive: true });
  writeFileSync(join(dir, '.git', 'config'), text);
};
const origin = url => `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`;
/** A folder holding a stand-in for the shim, named as gh is, and its marker. */
const shimFolder = (t, name) => {
  const d = tempDir(t, 'pact-ghapp-shim-');
  writeFileSync(join(d, name), shimText());
  chmodSync(join(d, name), 0o755);
  writeFileSync(join(d, SHIM_MARKER), '');
  return d;
};
const ghSpawns = w => w.spy.spawns.filter(s => s.gh);
const refusedBeforeMint = (w, id, what) => {
  assert.equal(printed(w).err, said(id), what);
  assert.equal(printed(w).out, '', what);
  assert.equal(w.spy.fetches.length, 0, `${what}: no mint`);
  assert.equal(w.spy.spawns.filter(s => s.gh && s.args[0] !== 'api').length, 0, `${what}: gh never ran`);
};

// PACT-185 C1: the shim never loops: the search skips its folder, every gh run is the recorded one, and a nested gh is refused.
test('PACT-185 C1: with the shim and its marker first on PATH, setup records the real gh and gh mode and the pin check run it; a gh entered with PACT_GH_SHIM set is refused gh/loop', async t => {
  const w = fresh(t);
  const shimDir = shimFolder(t, ghFileName(w));
  w.io.env.PATH = [shimDir, w.bin].join(delimiter);
  writeFileSync(join(w.home, '.pact', 'gh-path.json'), '{}');
  assert.equal(await main(setupArgs(w), w.io), 0, printed(w).err);
  assert.deepEqual(JSON.parse(readFileSync(join(w.home, '.pact', 'gh-path.json'), 'utf8')), { gh: w.ghPath });
  assert.match(printed(w).out, /^setup: gh recorded at /m, 'setup prints the recorded path');
  w.state.gh = () => ({ status: 0, stdout: 'ok\n', stderr: '' });
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'issue', 'list'], w.io), 0, printed(w).err);
  assert.equal(await shim(w, 'issue', 'list', '-R', REPO), 0, printed(w).err);
  assert.ok(ghSpawns(w).some(s => s.args.at(-1) === `apps/${SLUG}`), 'the pin check ran the recorded gh');
  assert.equal(ghSpawns(w).filter(s => s.args[0] === 'issue').length, 2);
  assert.ok(w.spy.spawns.every(s => !String(s.file).startsWith(shimDir)), 'nothing ran from the shim\'s folder');
  for (const argv of [['-R', REPO, '--', 'issue', 'list'], ['--shim', '--', 'issue', 'list', '-R', REPO]]) {
    const v = world(t, { env: { PACT_GH_SHIM: '1' } });
    assert.equal(await main(['gh', '--provider', 'claude', ...argv], v.io), 1);
    assert.equal(printed(v).err, said('gh/loop'));
    assert.equal(v.spy.spawns.length + v.spy.fetches.length, 0, 'refused before anything else');
  }
});

// PACT-185 C2: through the shim a write needs -R, --repo or GH_REPO, even where origin reads; a read takes origin.
test('PACT-185 C2: a write through the shim with no -R, --repo or GH_REPO is refused repo/needed, repo flags are held to one plain owner/name, and a read takes origin', async t => {
  const writes = [
    ['pr', 'create', '-t', 'x', '-b', 'y'],
    ['pr', 'checkout', '7'],
    ['pr', 'frobnicate'],
    ['api', '-XPOST', 'repos/o/n/issues'],
    ['api', '-X', 'post', 'repos/o/n/issues'],
    ['api', '--method=DELETE', 'repos/o/n'],
    ['api', '-fk=v', 'repos/o/n/issues'],
    ['api', '--field=k=v', 'repos/o/n/issues'],
    ['api', '--input=f', 'repos/o/n/issues'],
    ['api', '-iXPOST', 'repos/o/n/issues'],
  ];
  const refused = [
    ...writes.map(args => ({ args, id: 'repo/needed' })),
    { args: ['pr', 'list', '-wR', `${OWNER}/x`], id: 'repo/shape' },
    { args: ['pr', 'list', '-R', `${OWNER}/x`, '-R', `${OWNER}/y`], id: 'repo/shape' },
    { args: ['pr', 'list', '--repo=a/b', `-R${OWNER}/y`], id: 'repo/shape' },
    { args: ['pr', 'list', '-R', `github.com/${OWNER}/x`], id: 'repo/shape' },
    { args: ['pr', 'list'], env: { GH_REPO: `github.com/${OWNER}/x` }, id: 'repo/shape' },
    { args: ['auth', 'status', '-t'], id: 'gh/local' },
    { args: ['pr', 'list', '--hostname', 'ghe.example'], id: 'gh' },
    { args: ['api', '--hostname=ghe.example', 'user'], id: 'gh' },
    { args: ['api', 'http://github.localhost/x'], id: 'gh' },
  ];
  for (const r of refused) {
    const w = world(t, { env: r.env });
    gitConfig(w.cwd, origin(`https://github.com/${OWNER}/sandbox.git`));
    assert.equal(await shim(w, ...r.args), 1, r.args.join(' '));
    refusedBeforeMint(w, r.id, r.args.join(' '));
  }
  // Today's entry takes no second repo in gh's own arguments.
  const today = world(t);
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'pr', 'list', '-R', `${OWNER}/other`], today.io), 1);
  refusedBeforeMint(today, 'repo/shape', 'today\'s entry');
  // Nor a full URL as gh api's endpoint, which would send the token to that host.
  const url = world(t);
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'api', 'http://github.localhost/x'], url.io), 1);
  refusedBeforeMint(url, 'gh', 'today\'s entry, a full URL');
  // The control: the same reads, and a write with a repo, run.
  for (const [args, env, repo] of [[['pr', 'list'], {}, REPO], [['api', 'repos/{owner}/{repo}', '-X', 'get', '--jq', '.name', '--hostname', 'GitHub.com'], {}, REPO], [['pr', 'create', '-t', 'x', '-b', 'y'], { GH_REPO: `${OWNER}/other` }, `${OWNER}/other`], [['pr', 'checkout', '7', '--repo', `${OWNER}/other`], {}, `${OWNER}/other`]]) {
    const w = world(t, { env });
    gitConfig(w.cwd, origin(`https://github.com/${REPO}.git`));
    assert.equal(await shim(w, ...args), 0, `${args.join(' ')}: ${printed(w).err}`);
    assert.equal(ghSpawns(w).at(-1).env.GH_REPO, repo, args.join(' '));
  }
});

// PACT-185 C3: a read mints the read-only set, a write the gh set, cached apart.
test('PACT-185 C3: a read through the shim mints exactly the gh-read set for one repo, a write the gh set, and the two cache under different keys', async t => {
  // PACT-301: the read set is the installation's grant at read, less the write-only workflows.
  const readSet = { contents: 'read', pull_requests: 'read', issues: 'read', actions: 'read', checks: 'read', statuses: 'read', metadata: 'read' };
  const w = world(t);
  assert.equal(await shim(w, 'pr', 'list', '-R', REPO), 0, printed(w).err);
  assert.equal(await shim(w, 'pr', 'create', '-R', REPO, '-t', 'x', '-b', 'y'), 0, printed(w).err);
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'pr', 'list'], w.io), 0, printed(w).err);
  const bodies = w.spy.fetches.filter(f => f.method === 'POST').map(f => f.body);
  assert.deepEqual(bodies, [{ repositories: ['sandbox'], permissions: readSet }, { repositories: ['sandbox'], permissions: { ...APP_PERMISSIONS } }], 'a read, then a write; today\'s entry reuses the gh token');
  assert.deepEqual([...w.store.keys()].filter(k => k.includes('/token/')).sort(), [`the-pact/gh-app/claude/token/${OWNER}/sandbox/gh`, `the-pact/gh-app/claude/token/${OWNER}/sandbox/gh-read`]);
  const [read, write] = ghSpawns(w).filter(s => s.args[0] === 'pr');
  assert.notEqual(read.env.GH_TOKEN, write.env.GH_TOKEN);
});

// ---------------------------------------------------------------- PACT-301: gh tokens take the installation's own permissions

const ghEntry = (w, ...args) => main(['gh', '--provider', 'claude', '-R', REPO, '--', ...args], w.io);
const mintedPermissions = w => w.spy.fetches.filter(f => f.method === 'POST' && f.url.endsWith('/access_tokens')).map(f => f.body.permissions);
// Every key on the never list, at a level the installation could hold.
const NEVER_HELD = { administration: 'write', repository_hooks: 'write', environments: 'write', secrets: 'write', dependabot_secrets: 'write', codespaces_secrets: 'write', repository_advisories: 'write', secret_scanning_alerts: 'read', actions_variables: 'read', members: 'read', team_discussions: 'read', custom_properties_for_organizations: 'write', organization_administration: 'write', enterprise_custom_properties_for_organizations: 'write' };

// PACT-301 C1: a gh-set mint asks for every installation key at its held level, through the -R entry and a shim write.
test('PACT-301 C1: a gh-set mint asks, on one repo, for each key the installation holds at its level, through -R and a shim write', async t => {
  const held = { ...APP_PERMISSIONS, security_events: 'write' };
  for (const [what, run] of [['-R entry', w => ghEntry(w, 'pr', 'list')], ['shim write', w => shim(w, 'pr', 'create', '-R', REPO, '-t', 'x', '-b', 'y')]]) {
    const w = world(t);
    w.state.installation.permissions = { ...held };
    assert.equal(await run(w), 0, `${what}: ${printed(w).err}`);
    assert.deepEqual(w.spy.fetches.find(f => f.method === 'POST').body, { repositories: ['sandbox'], permissions: held }, what);
    assert.match(ghSpawns(w).at(-1).env.GH_TOKEN, /^ghs_/, `${what}: gh ran with the token`);
  }
});

// PACT-301 C2: no key on the never list reaches either gh set, whatever the installation holds, and checks and statuses go no higher than read.
test('PACT-301 C2: no never-list key reaches a gh or gh-read token, and checks and statuses are capped at read', async t => {
  const w = world(t);
  w.state.installation.permissions = { contents: 'write', metadata: 'read', checks: 'write', statuses: 'write', ...NEVER_HELD };
  assert.equal(await ghEntry(w, 'pr', 'list'), 0, printed(w).err);
  assert.equal(await shim(w, 'pr', 'list', '-R', REPO), 0, printed(w).err);
  const read = { contents: 'read', metadata: 'read', checks: 'read', statuses: 'read' };
  assert.deepEqual(mintedPermissions(w), [{ ...read, contents: 'write' }, read]);
});

// PACT-301 C3: a shim read asks for exactly the installation's keys at read, less the write-only and never-list keys; the reported call gets security_events.
test('PACT-301 C3: a shim read of code-scanning alerts asks for the installation\'s keys at read, less write-only and never-list keys', async t => {
  const w = world(t);
  w.state.installation.permissions = { security_events: 'write', workflows: 'write', profile: 'write', contents: 'write', administration: 'write', metadata: 'read' };
  gitConfig(w.cwd, origin(`https://github.com/${REPO}.git`));
  assert.equal(await shim(w, 'api', `repos/${REPO}/code-scanning/alerts`), 0, printed(w).err);
  assert.deepEqual(mintedPermissions(w), [{ security_events: 'read', contents: 'read', metadata: 'read' }]);
});

// PACT-301 C4: malformed keys and values are skipped unprinted; nothing left asks for metadata; a missing or non-object grant is refused shape, nothing minted.
test('PACT-301 C4: both gh sets skip malformed keys and values silently, fall back to metadata, and refuse a grant that is not an object', async t => {
  const odd = JSON.parse(`{"__proto__":"write","Bad-Key":"write","${'k'.repeat(65)}":"read","contents":"superuser","issues":5,"pull_requests":null}`);
  for (const [what, perms] of [['malformed', odd], ['empty', {}], ['never only', { administration: 'write' }]]) {
    const w = world(t);
    w.state.installation.permissions = perms;
    assert.equal(await ghEntry(w, 'pr', 'list'), 0, `${what}: ${printed(w).err}`);
    assert.equal(await shim(w, 'pr', 'list', '-R', REPO), 0, `${what}: ${printed(w).err}`);
    assert.deepEqual(mintedPermissions(w), [{ metadata: 'read' }, { metadata: 'read' }], what);
    assert.ok(!/Bad-Key|kkkk|superuser/.test(leakSurface(w)), `${what}: a skipped key or value is never printed`);
  }
  for (const [what, perms] of [['missing', undefined], ['null', null], ['text', 'all'], ['array', ['contents']]]) {
    for (const run of [w => ghEntry(w, 'pr', 'list'), w => shim(w, 'pr', 'list', '-R', REPO)]) {
      const w = world(t);
      if (perms === undefined) delete w.state.installation.permissions;
      else w.state.installation.permissions = perms;
      assert.equal(await run(w), 1, what);
      assert.ok(printed(w).err.includes(REASONS.shape), `${what}: ${printed(w).err}`);
      assert.deepEqual(mintedPermissions(w), [], `${what}: nothing minted`);
    }
  }
});

// PACT-301 C5: the fixed sets keep their bodies.
test('PACT-301 C5: the git, post and pull-request sets are unchanged, whatever the installation holds', async t => {
  assert.deepEqual(Object.keys(SETS).sort(), ['git', 'post', 'pull-request']);
  assert.deepEqual({ ...SETS['pull-request'] }, { contents: 'read', issues: 'write', pull_requests: 'write' });
  for (const set of ['git', 'post', 'pull-request']) {
    const w = world(t);
    w.state.installation.permissions = { ...APP_PERMISSIONS, security_events: 'write', administration: 'write' };
    await mint(w, set);
    assert.deepEqual(mintedPermissions(w), [{ ...SETS[set] }], set);
  }
});

// A world with every provider pinned to the fake app, each holding the key and a cached gh token.
const allPinned = async t => {
  const w = world(t);
  readBack(w);
  const entry = { app_id: IDS.app, slug: SLUG, bot_login: BOT, bot_id: IDS.bot };
  writePin(w, Object.fromEntries(PROVIDERS.map(p => [p, entry])));
  const key = w.store.get('the-pact/gh-app/claude/key');
  for (const p of PROVIDERS) w.store.set(`the-pact/gh-app/${p}/key`, Buffer.from(key));
  const tokens = {};
  for (const p of PROVIDERS) tokens[p] = await mint(w, 'gh', REPO, p);
  return { w, tokens };
};
const cachedFor = (w, p) => [...w.store.keys()].filter(k => k.startsWith(`the-pact/gh-app/${p}/token/`));

// PACT-301 C6: refresh revokes and deletes its own provider's cached tokens after its writes, and leaves the others'.
test('PACT-301 C6: refresh revokes and deletes the provider\'s cached tokens, for each provider, and leaves the other providers\' alone', async t => {
  for (const p of PROVIDERS) {
    const { w, tokens } = await allPinned(t);
    // A remembered "not installed" entry sits under the same prefix and goes too.
    w.store.set(`the-pact/gh-app/${p}/token/${OWNER}/elsewhere/none`, Buffer.from('{"none":true}'));
    assert.equal(await main(['refresh', '--provider', p], w.io), 0, `${p}: ${printed(w).err}`);
    assert.deepEqual(w.state.revoked, [tokens[p]], `${p}: its token was revoked, no other`);
    assert.deepEqual(cachedFor(w, p), [], `${p}: its cache is empty`);
    for (const o of PROVIDERS.filter(x => x !== p)) assert.equal(cachedFor(w, o).length, 1, `${p}: ${o}'s cache is kept`);
    assert.doesNotMatch(printed(w).out, /not confirmed/, p);
  }
});

// PACT-301 C7: a refresh refused before its writes, or rolled back, revokes nothing; an unconfirmed revoke is said and refresh still exits 0.
test('PACT-301 C7: a refused or rolled-back refresh leaves the cache, and an unconfirmed revoke is said with exit 0', async t => {
  for (const [what, setup, wrote] of [['pin check fails', w => { w.state.bot.type = 'User'; }, false], ['writes roll back', w => { w.state.git = () => ({ status: 0, stdout: '\n!evil\n', stderr: '' }); }, true]]) {
    const { w } = await allPinned(t);
    setup(w);
    assert.equal(await main(['refresh', '--provider', 'claude'], w.io), 1, what);
    // The rollback case reached the write and its read-back; the pin-check case stopped before them.
    assert.equal(w.spy.spawns.some(s => s.file === 'git' && s.args[0] === 'config'), wrote, `${what}: the read-back ran`);
    assert.equal(existsSync(gitconfigFile(w)), false, `${what}: no gitconfig is left`);
    assert.deepEqual(w.state.revoked, [], `${what}: nothing revoked`);
    assert.equal(cachedFor(w, 'claude').length, 1, `${what}: the cache is kept`);
  }
  const { w } = await allPinned(t);
  w.state.revokeStatus = 500;
  assert.equal(await main(['refresh', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.ok(printed(w).out.includes('refresh: a token revoke was not confirmed; each lives at most an hour\n'), printed(w).out);
  assert.deepEqual(cachedFor(w, 'claude'), [], 'the entry is deleted anyway');
});

// PACT-185 C4: the owner's calls never see the session's gh config folder or the shim's variables.
test('PACT-185 C4: with GH_CONFIG_DIR at a placeholder and the shim first on PATH, setup, the pin check and the owner fallback run, and none of their children sees GH_CONFIG_DIR or PACT_GH_*', async t => {
  const placeholder = tempDir(t, 'pact-ghapp-placeholder-');
  const env = { GH_CONFIG_DIR: placeholder, gh_config_dir: placeholder, PACT_GH_PROVIDER: 'claude', pact_gh_shim: '1', PACT_GH_OTHER: 'x' };
  const w = fresh(t, { env });
  w.io.env.PATH = [shimFolder(t, ghFileName(w)), w.bin].join(delimiter);
  assert.equal(await main(setupArgs(w), w.io), 0, printed(w).err);
  const owned = `gho_${'k'.repeat(36)}`;
  w.state.git = args => (args[0] === 'credential' ? { status: 0, stdout: `username=owner-login\npassword=${owned}\n`, stderr: '' } : { status: 1, stdout: '', stderr: '' });
  assert.equal(await ask(w, GOOD_ASK), 0);
  assert.match(printed(w).out, /password=ghs_/, 'the pin check passed and a token was minted');
  w.state.notInstalled.add('someone-else/sandbox');
  assert.equal(await ask(w, ['protocol=https', 'host=github.com', 'path=someone-else/sandbox.git']), 0);
  assert.ok(printed(w).out.includes(owned), 'the owner fallback ran');
  const kinds = new Set(w.spy.spawns.map(s => (s.gh ? s.args.at(-1) : `${s.file} ${s.args[0]}`)));
  for (const k of ['user', `apps/${SLUG}`, 'git config', 'git credential']) assert.ok(kinds.has(k), `${k} ran`);
  for (const s of w.spy.spawns) {
    const seen = Object.keys(s.env).filter(k => k.toUpperCase() === 'GH_CONFIG_DIR' || (k.toUpperCase().startsWith('PACT_GH_') && k !== FALLBACK_ENV));
    assert.deepEqual(seen, [], `${s.file} ${s.args.join(' ')}`);
  }
  assert.equal(w.spy.spawns.find(s => s.args[0] === 'credential').env[FALLBACK_ENV], '1', 'the fallback marker is set after the drop');
});

// PACT-185 C5: gh mode runs the recorded gh by its full path in the caller's folder, with the chosen repo and token.
test('PACT-185 C5: gh mode runs the recorded absolute gh in the caller\'s folder with GH_REPO the chosen repo over the folder\'s remote, GH_TOKEN set and GH_CONFIG_DIR kept; a gh in the folder never runs, and an echoed token is withheld', async t => {
  const w = world(t, { env: { GH_CONFIG_DIR: 'C:\\placeholder', GH_REPO: REPO } });
  gitConfig(w.cwd, origin('https://github.com/someone-else/other.git'));
  for (const name of ['gh', 'gh.exe', 'gh.cmd']) writeFileSync(join(w.cwd, name), '');
  w.state.gh = (args, opts) => ({ status: 0, stdout: `made\n${opts.env.GH_TOKEN}\n`, stderr: '' });
  assert.equal(await shim(w, 'pr', 'create', '-t', 'x', '-b', 'y'), 0, printed(w).err);
  const [run] = ghSpawns(w).filter(s => s.args[0] === 'pr');
  assert.equal(run.file, w.ghPath);
  assert.ok(isAbsolute(run.file));
  assert.equal(run.cwd, w.cwd);
  assert.equal(run.env.GH_REPO, REPO);
  assert.match(run.env.GH_TOKEN, /^ghs_/);
  assert.equal(run.env.GH_CONFIG_DIR, 'C:\\placeholder');
  assert.equal(run.env.PACT_GH_SHIM, '1');
  assert.ok(w.spy.spawns.every(s => !String(s.file).startsWith(w.cwd)), 'no gh from the caller\'s folder ran');
  assert.equal(printed(w).out, 'made\n(withheld)\n');
  assert.ok(!leakSurface(w).includes(run.env.GH_TOKEN));
});

// PACT-185 C6: setup and refresh record the real gh: gh.exe only on Windows, empty and relative PATH entries skipped.
test('PACT-185 C6: refresh records the real gh: a gh.cmd ahead of gh.exe is skipped, and so are empty, relative and in-folder PATH entries', async t => {
  const w = world(t);
  readBack(w);
  const first = tempDir(t, 'pact-ghapp-cmd-');
  for (const name of ['gh.cmd', 'gh.bat', 'gh.ps1']) writeFileSync(join(first, name), '');
  mkdirSync(join(w.cwd, 'bin'));
  writeFileSync(join(w.cwd, 'bin', 'gh.exe'), '');
  // The empty and relative entries resolve under the process's folder, which holds a gh.exe for each: taking one changes the record.
  const here = tempDir(t, 'pact-ghapp-relcwd-');
  mkdirSync(join(here, 'rel-bin'));
  writeFileSync(join(here, 'gh.exe'), '');
  writeFileSync(join(here, 'rel-bin', 'gh.exe'), '');
  // The world's own gh.exe comes last; the record it had is gone, so refresh must find it.
  w.io.env.PATH = ['', 'rel-bin', join(w.cwd, 'bin'), first, w.bin].join(delimiter);
  writeFileSync(join(w.home, '.pact', 'gh-path.json'), '{}');
  const startedIn = process.cwd();
  process.chdir(here);
  try {
    assert.equal(await main(['refresh', '--provider', 'claude'], w.io), 0, printed(w).err);
  } finally {
    process.chdir(startedIn);
  }
  assert.deepEqual(JSON.parse(readFileSync(join(w.home, '.pact', 'gh-path.json'), 'utf8')), { gh: w.ghPath }, 'no empty, relative or in-folder entry was taken, and no .cmd');
});

// PACT-185 C6: elsewhere, a gh that is not executable is skipped (POSIX only: Windows has no executable bit).
test('PACT-185 C6: on POSIX, refresh skips a gh with no executable bit', { skip: process.platform === 'win32' }, async t => {
  const w = world(t, { platform: 'linux' });
  readBack(w);
  const first = tempDir(t, 'pact-ghapp-noexec-');
  writeFileSync(join(first, 'gh'), '');
  chmodSync(join(first, 'gh'), 0o644);
  w.io.env.PATH = [first, w.bin].join(delimiter);
  assert.equal(await main(['refresh', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.deepEqual(JSON.parse(readFileSync(join(w.home, '.pact', 'gh-path.json'), 'utf8')), { gh: w.ghPath });
});

// PACT-185 C6: a record that is not a usable gh is refused before any mint.
test('PACT-185 C6: a recorded .cmd, a symlink, a path in a marker folder, a missing or relative record are refused gh/unrecorded before any mint', async t => {
  const rows = [
    { id: 'a .cmd', path: w => { const p = join(tempDir(t, 'pact-ghapp-cmd-'), 'gh.cmd'); writeFileSync(p, ''); return p; } },
    { id: 'a marker folder', path: w => { const d = shimFolder(t, 'gh.exe'); return realpathSync.native(join(d, 'gh.exe')); } },
    { id: 'a symlink', path: w => { const p = join(tempDir(t, 'pact-ghapp-link-'), 'gh.exe'); try { symlinkSync(w.ghPath, p, 'file'); } catch { return null; } return p; } },
    { id: 'a missing file', path: w => join(w.bin, 'nothing.exe') },
    { id: 'a relative path', path: () => 'gh.exe' },
    { id: 'no record', path: () => undefined },
  ];
  for (const r of rows) {
    const w = world(t);
    const p = r.path(w);
    if (p === null) {
      t.diagnostic(`${r.id}: a symlink cannot be made here`);
      continue;
    }
    if (p === undefined) writeFileSync(join(w.home, '.pact', 'gh-path.json'), 'not json');
    else writeGhPath(w, p);
    assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'issue', 'list'], w.io), 1, r.id);
    refusedBeforeMint(w, 'gh/unrecorded', r.id);
    assert.equal(w.spy.spawns.length, 0, `${r.id}: nothing ran`);
  }
});

// PACT-185 C7: the copied reader refuses what it can't read for sure, and prints nothing of the URL.
test('PACT-185 C7: the .git reader refuses repo/unknown on include, insteadOf, two origin URLs and a URL with a token in it, and prints no part of the URL', async t => {
  const CANARY = `canary${'q'.repeat(18)}`;
  const rows = [
    { id: 'include', config: `[include]\n\tpath = ${CANARY}\n${origin(`https://github.com/${OWNER}/sandbox.git`)}` },
    { id: 'includeIf', config: `${origin(`https://github.com/${OWNER}/sandbox.git`)}[includeIf "gitdir:${CANARY}/"]\n\tpath = x\n` },
    { id: 'insteadOf', config: `${origin(`gh:${OWNER}/sandbox`)}[url "https://github.com/${CANARY}/"]\n\tinsteadOf = gh:\n` },
    { id: 'pushInsteadOf', config: `${origin(`https://github.com/${OWNER}/sandbox.git`)}[url "https://github.com/${CANARY}/"]\n\tpushInsteadOf = https://github.com/\n` },
    { id: 'two origin URLs', config: `${origin(`https://github.com/${OWNER}/sandbox.git`)}\turl = https://github.com/${CANARY}/x.git\n` },
    { id: 'a token in the URL', config: origin(`https://x-access-token:${CANARY}@github.com/${OWNER}/sandbox.git`) },
    { id: 'a port', config: origin(`https://github.com:443/${OWNER}/${CANARY}.git`) },
    { id: 'another host', config: origin(`https://gitlab.com/${OWNER}/${CANARY}.git`) },
    { id: 'plain http', config: origin(`http://github.com/${OWNER}/${CANARY}.git`) },
    { id: 'a user other than git over SSH', config: origin(`${CANARY}@github.com:${OWNER}/sandbox.git`) },
    { id: 'invalid config', config: `[remote "origin"\n\turl = https://github.com/${OWNER}/${CANARY}.git\n` },
    { id: 'no origin', config: '[core]\n\tbare = false\n' },
    // PACT-186 L3: no .git up the folders is a public read now, in the C16 test below.
  ];
  for (const r of rows) {
    const w = world(t);
    if (r.config !== null) gitConfig(w.cwd, r.config);
    assert.equal(await shim(w, 'pr', 'list'), 1, r.id);
    refusedBeforeMint(w, 'repo/unknown', r.id);
    assert.ok(!leakSurface(w).includes(CANARY), `${r.id}: nothing of the URL is printed`);
  }
  // A symlinked .git is refused too, where a link can be made.
  const s = world(t);
  const real = tempDir(t, 'pact-ghapp-realgit-');
  writeFileSync(join(real, 'config'), origin(`https://github.com/${REPO}.git`));
  try {
    symlinkSync(real, join(s.cwd, '.git'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.equal(await shim(s, 'pr', 'list'), 1);
    refusedBeforeMint(s, 'repo/unknown', 'a symlinked .git');
  } catch (e) {
    if (e?.code !== 'EPERM') throw e;
    t.diagnostic('a symlinked .git cannot be made here');
  }
  // The control: the three forms it takes, the host in any letter case, from a subfolder too.
  for (const url of [`https://github.com/${REPO}`, `git@github.com:${REPO}.git`, `ssh://git@github.com/${REPO}.git`, `https://GitHub.com/${REPO}.git`]) {
    const w = world(t);
    gitConfig(w.cwd, origin(url));
    mkdirSync(join(w.cwd, 'sub'));
    w.io.cwd = join(w.cwd, 'sub');
    assert.equal(await shim(w, 'pr', 'list'), 0, `${url}: ${printed(w).err}`);
    assert.equal(ghSpawns(w).at(-1).env.GH_REPO, REPO, url);
  }
});

// PACT-185 C8: the shim's text under a real sh passes its arguments through byte for byte.
test('PACT-185 C8: the shim text under sh passes a&b, "x", $HOME, * and a space byte for byte with NODE_OPTIONS unset, and exits 1 with no provider', { skip: process.platform === 'win32' }, t => {
  const home = tempDir(t, 'pact-ghapp-shimhome-');
  mkdirSync(join(home, '.pact', 'tools'), { recursive: true });
  writeFileSync(join(home, '.pact', 'tools', 'gh-app.mjs'), 'process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), nodeOptions: process.env.NODE_OPTIONS ?? null }));\n');
  const file = join(home, 'gh');
  writeFileSync(file, shimText());
  assert.ok(!shimText().includes(home) && !shimText().includes(process.env.HOME ?? '\0'), 'no home path in the text');
  const args = ['a&b', '"x"', '$HOME', '*', 'a b'];
  const base = { PATH: process.env.PATH, HOME: home };
  const r = spawnSync('sh', [file, ...args], { cwd: home, env: { ...base, PACT_GH_PROVIDER: 'claude', NODE_OPTIONS: '--max-old-space-size=256' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { argv: ['gh', '--provider', 'claude', '--shim', '--', ...args], nodeOptions: null });
  const off = spawnSync('sh', [file, 'pr', 'list'], { cwd: home, env: base, encoding: 'utf8' });
  assert.equal(off.status, 1);
  assert.equal(off.stdout, '');
  assert.equal(off.stderr.trim().split('\n').length, 1, 'one line');
});

// PACT-185 C9: the copied .git reader and the guard's agree on shared fixtures, through answerCall's outcomes.
test('PACT-185 C9: where gh-app reads owner O, a gh write there is denied with pin owner O and allowed with another; where gh-app refuses, the guard denies for both', async t => {
  const pinFor = login => {
    const home = tempDir(t, 'pact-ghapp-pin-');
    mkdirSync(join(home, '.pact', 'guard'), { recursive: true });
    writeFileSync(join(home, '.pact', 'guard', 'rules.json'), JSON.stringify({ rules: guardRules(['cleaner']), identity: { enabled: true, posterOn: true } }));
    writeFileSync(join(home, '.pact', 'github.json'), JSON.stringify({ owner: { login, id: 99 }, apps: { claude: { app_id: 13, slug: 'my-claude-app', bot_login: 'my-claude-app[bot]', bot_id: 24 } } }));
    return { home, tableFile: join(home, '.pact', 'guard', 'rules.json') };
  };
  const owners = { own: pinFor('OwnerLogin'), other: pinFor('SomeoneElse') };
  const denied = (cwd, pin) => answerCall({ command: 'gh pr create -t x -b y', provider: 'claude', cwd, canOverwrite: false, env: { HOME: pin.home }, tableFile: pin.tableFile, platform: process.platform })?.decision === 'deny';
  const fsIo = cwd => ({ cwd, fs: { lstatSync, realpathSync, openSync, readSync, closeSync } });
  // A copy of the guard test's makeGitRepo: a work folder whose .git is a folder, or a linked worktree's gitdir file.
  const repoAt = ({ config, worktreeConfig = null, linked = false, sub = false }) => {
    const root = tempDir(t, 'pact-ghapp-repo-');
    const work = join(root, 'repo');
    mkdirSync(work, { recursive: true });
    if (!linked) gitConfig(work, config);
    else {
      const common = join(root, 'main-git');
      const wt = join(common, 'worktrees', 'wt1');
      mkdirSync(wt, { recursive: true });
      writeFileSync(join(work, '.git'), `gitdir: ${wt}\n`);
      writeFileSync(join(wt, 'commondir'), '../..\n');
      writeFileSync(join(common, 'config'), config);
      if (worktreeConfig !== null) writeFileSync(join(wt, 'config.worktree'), worktreeConfig);
    }
    if (!sub) return work;
    mkdirSync(join(work, 'a', 'b'), { recursive: true });
    return join(work, 'a', 'b');
  };
  const reads = [
    { id: 'https', cwd: repoAt({ config: origin('https://github.com/OwnerLogin/my-repo.git') }) },
    { id: 'scp', cwd: repoAt({ config: origin('git@github.com:OwnerLogin/my-repo.git') }) },
    { id: 'ssh', cwd: repoAt({ config: origin('ssh://git@github.com/OwnerLogin/my-repo') }) },
    { id: 'a subfolder', cwd: repoAt({ config: origin('https://github.com/OwnerLogin/my-repo.git'), sub: true }) },
    { id: 'a linked worktree', cwd: repoAt({ config: origin('https://github.com/OwnerLogin/my-repo.git'), linked: true }) },
    { id: 'origin in config.worktree', cwd: repoAt({ config: '[extensions]\n\tworktreeConfig = true\n', worktreeConfig: origin('https://github.com/OwnerLogin/my-repo.git'), linked: true }) },
  ];
  for (const r of reads) {
    assert.deepEqual(originRepo(fsIo(r.cwd)), { owner: 'OwnerLogin', name: 'my-repo' }, r.id);
    assert.equal(denied(r.cwd, owners.own), true, `${r.id}: denied with pin owner O`);
    assert.equal(denied(r.cwd, owners.other), false, `${r.id}: allowed with another pin owner`);
  }
  const refusals = [
    { id: 'include', cwd: repoAt({ config: `[include]\n\tpath = x\n${origin('https://github.com/SomeoneElse/r.git')}` }) },
    { id: 'insteadOf', cwd: repoAt({ config: `${origin('https://github.com/SomeoneElse/r.git')}[url "https://github.com/"]\n\tinsteadOf = gh:\n` }) },
    { id: 'include in config.worktree', cwd: repoAt({ config: `[extensions]\n\tworktreeConfig = yes\n${origin('https://github.com/SomeoneElse/r.git')}`, worktreeConfig: '[include]\n\tpath = /x\n', linked: true }) },
  ];
  const linkRoot = tempDir(t, 'pact-ghapp-linked-');
  const target = repoAt({ config: origin('https://github.com/SomeoneElse/r.git') });
  try {
    mkdirSync(join(linkRoot, 'repo'));
    symlinkSync(join(target, '.git'), join(linkRoot, 'repo', '.git'), process.platform === 'win32' ? 'junction' : 'dir');
    refusals.push({ id: 'a symlinked .git', cwd: join(linkRoot, 'repo') });
  } catch (e) {
    if (e?.code !== 'EPERM') throw e;
    t.diagnostic('a symlinked .git cannot be made here');
  }
  for (const r of refusals) {
    assert.throws(() => originRepo(fsIo(r.cwd)), e => e instanceof Refusal && e.id === 'repo/unknown', r.id);
    assert.equal(denied(r.cwd, owners.own), true, `${r.id}: the guard denies for pin owner O`);
    assert.equal(denied(r.cwd, owners.other), true, `${r.id}: and for another pin owner`);
  }
});

const PUBLIC_READ_KEY = 'the-pact/gh-app/claude/token/-public/public-read';
const ANCHOR_KEY = 'the-pact/gh-app/claude/token/-public/anchor';
const WIDE_BODY = { permissions: { metadata: 'read' } };
const NARROW_BODY = name => ({ repositories: [name], permissions: { metadata: 'read' } });
/** Each call to GitHub but the pin's installation lookups, as "<method> <path>" with the token it carried, by name. */
const callsOf = (w, names) => w.spy.fetches
  .filter(f => !/\/installation$/.test(new URL(f.url).pathname))
  .map(f => {
    const auth = (f.headers?.Authorization ?? '').replace('Bearer ', '');
    const who = Object.entries(names).find(([, v]) => v === auth)?.[0] ?? (auth.split('.').length === 3 ? 'jwt' : 'other');
    return `${f.method} ${new URL(f.url).pathname}${new URL(f.url).search} as ${who}${f.body ? ` ${JSON.stringify(f.body)}` : ''}`;
  });

// PACT-185 C11: a shim read where the app isn't installed sees what the app sees, with a metadata token narrowed to one of the owner's repos; a write there stays refused.
test('PACT-185 C11: a shim read on a repo the app is not installed on finds an anchor with a wide token it revokes at once, runs with a metadata token narrowed to the anchor, caches both, and forget clears both; a write there stays install/none', async t => {
  const w = world(t);
  w.state.installationRepos = [{ name: 'private-repo', private: true }, { name: 'anchor-repo', private: false }, 'other-repo'];
  for (const r of ['someone-else/x', 'someone-else/y', 'someone-else/z']) w.state.notInstalled.add(r);
  w.state.gh = () => ({ status: 0, stdout: 'ok\n', stderr: '' });
  assert.equal(await shim(w, 'pr', 'list', '-R', 'someone-else/x'), 0, printed(w).err);
  const [wide, narrow] = w.state.minted.map(m => m.token);
  assert.deepEqual(callsOf(w, { wide, narrow }), [
    `POST /app/installations/${IDS.inst}/access_tokens as jwt ${JSON.stringify(WIDE_BODY)}`,
    'GET /installation/repositories?per_page=100 as wide',
    'DELETE /installation/token as wide',
    `POST /app/installations/${IDS.inst}/access_tokens as jwt ${JSON.stringify(NARROW_BODY('anchor-repo'))}`,
  ]);
  assert.ok(w.spy.fetches.some(f => new URL(f.url).pathname === `/users/${OWNER}/installation`), 'the owner\'s own installation');
  const run = () => ghSpawns(w).filter(s => s.args[0] !== 'api').at(-1);
  assert.equal(run().env.GH_TOKEN, narrow);
  assert.equal(run().env.GH_REPO, 'someone-else/x', 'GH_REPO stays the chosen repo');
  assert.deepEqual(w.state.revoked, [wide], 'the wide token is revoked, the narrow one kept');
  assert.deepEqual(JSON.parse(w.store.get(ANCHOR_KEY).toString('utf8')), { name: 'anchor-repo' }, 'the public repo, though a private one is listed first');
  assert.ok(![...w.store.values()].some(b => Buffer.from(b).toString('utf8').includes('private-repo')) && !leakSurface(w).includes('private-repo'), 'the other names are neither kept nor printed');
  // A second read reuses the cached token: no mint, no listing.
  const before = w.spy.fetches.length;
  assert.equal(await shim(w, 'issue', 'list', '-R', 'someone-else/y'), 0, printed(w).err);
  assert.equal(run().env.GH_TOKEN, narrow);
  assert.ok(w.spy.fetches.slice(before).every(f => f.method === 'GET' && /\/installation$/.test(new URL(f.url).pathname)), 'only the repo\'s own lookup');
  // With the token gone and the anchor kept, the next read mints narrow at once: no wide mint, no listing.
  w.store.delete(PUBLIC_READ_KEY);
  const mark = w.spy.fetches.length;
  assert.equal(await shim(w, 'issue', 'list', '-R', 'someone-else/z'), 0, printed(w).err);
  const third = w.state.minted.at(-1).token;
  assert.deepEqual(w.spy.fetches.slice(mark).filter(f => f.method !== 'GET' || !/\/installation$/.test(new URL(f.url).pathname)).map(f => `${f.method} ${JSON.stringify(f.body)}`), [`POST ${JSON.stringify(NARROW_BODY('anchor-repo'))}`]);
  assert.equal(run().env.GH_TOKEN, third);
  // A write there, and today's entry, stay refused, with no mint.
  w.spy.err.length = 0;
  const mints = w.state.minted.length;
  assert.equal(await shim(w, 'pr', 'create', '-R', 'someone-else/x', '-t', 'x', '-b', 'y'), 1);
  assert.equal(await main(['gh', '--provider', 'claude', '-R', 'someone-else/x', '--', 'pr', 'list'], w.io), 1);
  assert.equal(printed(w).err, said('install/none').repeat(2));
  assert.equal(w.state.minted.length, mints, 'no mint');
  assert.equal(ghSpawns(w).filter(s => s.args[0] === 'pr' && s.args[1] !== 'list').length, 0, 'gh never ran for the write');
  // forget clears the token and the anchor; the anchor is deleted, never sent as a token to revoke.
  w.spy.out.length = 0;
  w.spy.err.length = 0;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, printed(w).err);
  assert.equal(w.store.has(PUBLIC_READ_KEY) || w.store.has(ANCHOR_KEY), false, 'forget clears both');
  assert.ok(w.state.revoked.includes(third), 'and revokes the cached token');
  assert.doesNotMatch(printed(w).out, /not confirmed/, 'the anchor entry is not taken for a token');
});

// PACT-185 C11: the installation-wide token finds the anchor and nothing else: it is revoked, and reaches no child, output or cache, whatever happens.
test('PACT-185 C11: the wide token is revoked and is in no child env, output or cache when the listing fails, when it lists no repo, and when the narrowed mint names the wrong repo', async t => {
  const wrongToken = `ghs_${'n'.repeat(36)}`;
  const rows = [
    { id: 'the listing answers 500', setup: w => { w.state.listingStatus = 500; }, reason: 'net' },
    { id: 'the listing fetch rejects', setup: w => { w.state.listingStatus = 'throw'; }, reason: 'net' },
    { id: 'the listing names no repo', setup: w => { w.state.installationRepos = []; }, reason: 'install/none' },
    {
      id: 'the narrowed mint names another repo',
      setup: w => {
        w.knownTokens.add(wrongToken);
        w.state.mintOverride = body => (body.repositories ? { status: 201, body: { token: wrongToken, expires_at: new Date(w.state.now + 3.6e6).toISOString(), repositories: [{ name: 'not-the-anchor' }] } } : null);
      },
      reason: 'shape',
      alsoRevoked: wrongToken,
    },
  ];
  for (const r of rows) {
    const w = world(t);
    w.state.notInstalled.add('someone-else/x');
    r.setup(w);
    assert.equal(await shim(w, 'pr', 'list', '-R', 'someone-else/x'), 1, r.id);
    assert.equal(printed(w).err, said(r.reason), r.id);
    assert.equal(w.state.minted.length, 1, `${r.id}: one wide mint`);
    assert.deepEqual(w.state.minted[0].body, WIDE_BODY, r.id);
    const wide = w.state.minted[0].token;
    const bad = [wide, ...(r.alsoRevoked ? [r.alsoRevoked] : [])];
    assert.deepEqual(w.state.revoked, bad, `${r.id}: revoked`);
    assert.equal(ghSpawns(w).filter(s => s.args[0] === 'pr').length, 0, `${r.id}: gh never ran`);
    for (const tok of bad) {
      assert.ok(w.spy.spawns.every(s => !Object.values(s.env ?? {}).includes(tok)), `${r.id}: in no child env`);
      assert.ok(!leakSurface(w).includes(tok), `${r.id}: in no output`);
      assert.ok([...w.store.values()].every(b => !Buffer.from(b).toString('utf8').includes(tok)), `${r.id}: in no cache entry`);
    }
    assert.equal(w.store.has(PUBLIC_READ_KEY), false, `${r.id}: nothing cached`);
  }
});

// ---------------------------------------------------------------- PACT-186: T2's hand-ons (S2.1)

// PACT-186 C16: the scheme check reads gh api's endpoint and what comes before it, never a field after it.
test('PACT-186 C16: gh api is refused for a scheme in its endpoint or in a flag value before it, and runs with a URL in a field after the endpoint', async t => {
  for (const args of [['api', '-H', 'x: https://e', 'https://e/x'], ['api', '-H', 'x: https://e', 'repos/o/n'], ['api', '--method', 'GET', 'https://e/x']]) {
    const w = world(t);
    assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', ...args], w.io), 1, args.join(' '));
    refusedBeforeMint(w, 'gh', args.join(' '));
  }
  const w = world(t);
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'api', 'graphql', '-f', 'q=see https://x'], w.io), 0, printed(w).err);
  assert.deepEqual(ghSpawns(w).at(-1).args, ['api', 'graphql', '-f', 'q=see https://x']);
});

// PACT-186 C16: through the shim gh reads the caller's standard input; today's entry gives it none.
test('PACT-186 C16: through --shim gh inherits the caller\'s standard input with no input of its own; the -R entry keeps an empty one', async t => {
  const w = world(t);
  assert.equal(await shim(w, 'pr', 'list', '-R', REPO), 0, printed(w).err);
  const viaShim = ghSpawns(w).at(-1);
  assert.equal(viaShim.stdio?.[0], 'inherit');
  assert.equal(viaShim.input, undefined);
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'pr', 'list'], w.io), 0, printed(w).err);
  const today = ghSpawns(w).at(-1);
  assert.equal(today.input, '');
  assert.equal(today.stdio?.[0], 'pipe');
});

// PACT-259 C4 (PACT-254 S4.4): the shim runs gh's local commands with no token, against the placeholder alone, and keeps
// an allow-list for auth, config, alias and extension, so what changes who gh acts as or prints a credential still fails.
test('PACT-259 C4: through the shim gh\'s local commands run the recorded gh with no token minted, on the placeholder folder and four empty token keys whatever the caller set; the rest of auth, config, alias and extension is refused gh/local', async t => {
  const local = [
    ['--version'], ['--help'], ['-h'], ['help', 'pr'], ['completion', '-s', 'bash'],
    ['extension', 'list'], ['ext', 'ls'], ['extensions', 'list'], ['alias', 'list'], ['config', 'list'],
    ['config', 'get', 'git_protocol'], ['config', 'get', '-h', 'github.com', 'user'],
    ['auth', 'status'], ['Auth', 'status', '--hostname', 'github.com'], ['auth', 'status', '-h', 'github.com'], ['auth', 'status', '-a'],
  ];
  for (const args of local) {
    const w = world(t, { env: { GITHUB_TOKEN: 'caller-token-value', GH_REPO: `${OWNER}/x` } });
    delete w.io.env.GH_CONFIG_DIR;
    w.state.gh = () => ({ status: 0, stdout: 'local\n', stderr: '' });
    assert.equal(await shim(w, ...args), 0, `${args.join(' ')}: ${printed(w).err}`);
    assert.equal(w.spy.fetches.length, 0, `${args.join(' ')}: no token minted`);
    const run = ghSpawns(w);
    assert.equal(run.length, 1, args.join(' '));
    assert.deepEqual(run[0].args, args);
    assert.equal(run[0].env.GH_CONFIG_DIR, join(w.home, '.pact', 'gh-config'), args.join(' '));
    for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) assert.equal(run[0].env[k], '', `${args.join(' ')}: ${k}`);
    assert.equal(run[0].env.GH_REPO, undefined, args.join(' '));
    assert.equal(run[0].env.PACT_GH_SHIM, '1', 'a nested gh still meets gh/loop');
    assert.equal(printed(w).out, 'local\n');
  }
  // A caller's own gh config folder, in any letter case, is replaced, never kept beside the placeholder.
  const cased = world(t, { env: { gh_config_dir: 'C:/owner/gh', Gh_Token: 'x' } });
  assert.equal(await shim(cased, 'auth', 'status'), 0, printed(cased).err);
  const env = ghSpawns(cased)[0].env;
  assert.deepEqual(Object.keys(env).filter(k => /^(?:gh_config_dir|gh_token)$/i.test(k)).sort(), ['GH_CONFIG_DIR', 'GH_TOKEN']);
  const refused = [
    ['auth', 'token'], ['auth', 'status', '-t'], ['auth', 'status', '-at'], ['auth', 'status', '--show-token'], ['auth', 'status', '--show-token=x'],
    ['auth', '-t', 'status'], ['auth', 'login'], ['auth', 'git-credential', 'get'], ['auth'],
    ['config', 'get', 'oauth_token'], ['config', 'get', '-h', 'github.com', 'OAuth_Token'], ['config', 'set', 'editor', 'vim'], ['config', 'clear-cache'], ['config'],
    ['alias', 'set', 'x', 'pr list'], ['alias', 'import', 'f'],
    ['extension', 'install', 'o/gh-x'], ['extension', 'exec', 'x'], ['extension', 'browse'], ['ext', 'upgrade', '--all'],
    ['--version', 'auth', 'login'], ['--help', 'Config', 'set', 'x', 'y'], ['-h', 'extension', 'install', 'o/gh-x'],
  ];
  for (const args of refused) {
    const w = world(t);
    assert.equal(await shim(w, ...args), 1, args.join(' '));
    refusedBeforeMint(w, 'gh/local', args.join(' '));
  }
  // A leading flag that isn't --version or --help could still hide a subcommand, a local command naming another host is
  // refused as any gh call is, and today's entry keeps its own refusals.
  for (const args of [['--hostname=github.com', 'auth', 'token'], ['-R', REPO, 'auth', 'token'], ['auth', 'status', '--hostname', 'ghe.example'], ['--version', '--hostname=ghe.example']]) {
    const w = world(t);
    assert.equal(await shim(w, ...args), 1, args.join(' '));
    refusedBeforeMint(w, 'gh', args.join(' '));
  }
  const today = world(t);
  assert.equal(await main(['gh', '--provider', 'claude', '-R', REPO, '--', 'extension', 'list'], today.io), 1);
  refusedBeforeMint(today, 'gh', 'today\'s entry');
});

const UNCONFIRMED = 'gh-app: a token revoke was not confirmed; it lives at most an hour\n';

// PACT-186 C16: a cached anchor that turned private is found again, once; a fresh one is taken as found.
test('PACT-186 C16: a cached anchor the mint marks private has its token revoked and is found again once; a private-only listing\'s fresh anchor is taken; an unconfirmed revoke prints its line', async t => {
  const turned = revokeStatus => {
    const w = world(t);
    w.state.notInstalled.add('someone-else/x');
    w.state.installationRepos = [{ name: 'was-public', private: true }, { name: 'now-public', private: false }];
    w.store.set(ANCHOR_KEY, Buffer.from(JSON.stringify({ name: 'was-public' }), 'utf8'));
    w.state.revokeStatus = revokeStatus;
    return w;
  };
  const w = turned(null);
  assert.equal(await shim(w, 'pr', 'list', '-R', 'someone-else/x'), 0, printed(w).err);
  const [first, wide, second] = w.state.minted.map(m => m.token);
  assert.deepEqual(w.state.minted.map(m => m.body), [NARROW_BODY('was-public'), WIDE_BODY, NARROW_BODY('now-public')]);
  assert.deepEqual(w.state.revoked, [first, wide], 'the private anchor\'s token, then the listing\'s');
  assert.deepEqual(JSON.parse(w.store.get(ANCHOR_KEY).toString('utf8')), { name: 'now-public' });
  assert.equal(ghSpawns(w).filter(s => s.args[0] === 'pr').at(-1).env.GH_TOKEN, second);
  assert.equal(printed(w).err, '');
  // A revoke GitHub doesn't confirm says so: once for the private anchor's token, once for the listing's.
  const u = turned(500);
  assert.equal(await shim(u, 'pr', 'list', '-R', 'someone-else/x'), 0, printed(u).err);
  assert.equal(printed(u).err, UNCONFIRMED.repeat(2));
  // A private-only listing: the fresh anchor is taken as found, its token kept.
  const p = world(t);
  p.state.notInstalled.add('someone-else/x');
  p.state.installationRepos = [{ name: 'only-private', private: true }];
  assert.equal(await shim(p, 'pr', 'list', '-R', 'someone-else/x'), 0, printed(p).err);
  const [pWide, pNarrow] = p.state.minted.map(m => m.token);
  assert.deepEqual(p.state.revoked, [pWide]);
  assert.equal(ghSpawns(p).filter(s => s.args[0] === 'pr').at(-1).env.GH_TOKEN, pNarrow);
  assert.deepEqual(JSON.parse(p.store.get(ANCHOR_KEY).toString('utf8')), { name: 'only-private' });
});

// PACT-186 C16: the shim text can name the install's own Node.
test('PACT-186 C16: shimText with an absolute Node runs it single-quoted, without one stays T2\'s text, and refuses a relative one', t => {
  const plain = shimText();
  assert.match(plain, /^exec \/usr\/bin\/env -u NODE_OPTIONS node "\$HOME\/\.pact\/tools\/gh-app\.mjs" /m);
  assert.equal(shimText({}), plain);
  assert.equal(shimText({ node: "/opt/it's/node" }), plain.replace('NODE_OPTIONS node ', "NODE_OPTIONS '/opt/it'\\''s/node' "));
  assert.equal(shimText({ node: 'C:\\Program Files\\nodejs\\node.exe' }), plain.replace('NODE_OPTIONS node ', "NODE_OPTIONS 'C:\\Program Files\\nodejs\\node.exe' "));
  for (const node of ['node', 'bin/node', '/a\nb/node']) assert.throws(() => shimText({ node }), TypeError, JSON.stringify(node));
  // Windows has no sh by that name for spawnSync; there C10 runs the same shim under Git Bash, with the install's Node.
  if (process.platform === 'win32') return;
  // Under sh, the named Node runs with the arguments untouched.
  const home = tempDir(t, 'pact-ghapp-shimnode-');
  mkdirSync(join(home, '.pact', 'tools'), { recursive: true });
  writeFileSync(join(home, '.pact', 'tools', 'gh-app.mjs'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
  writeFileSync(join(home, 'gh'), shimText({ node: process.execPath }));
  const r = spawnSync('sh', [join(home, 'gh'), 'a b'], { cwd: home, env: { PATH: '/usr/bin:/bin', HOME: home, PACT_GH_PROVIDER: 'claude' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), ['gh', '--provider', 'claude', '--shim', '--', 'a b']);
});

// PACT-186 C16 (L3): a read outside any clone sees what the app sees.
test('PACT-186 C16: a shim read with no -R, no GH_REPO and no .git up the folders mints metadata: read on the anchor and sets no GH_REPO; an unreadable origin stays repo/unknown and a write repo/needed', async t => {
  const w = world(t);
  w.state.installationRepos = [{ name: 'anchor', private: false }];
  assert.equal(await shim(w, 'pr', 'list'), 0, printed(w).err);
  assert.deepEqual(w.state.minted.map(m => m.body), [WIDE_BODY, NARROW_BODY('anchor')]);
  const run = ghSpawns(w).filter(s => s.args[0] === 'pr').at(-1);
  assert.equal(run.env.GH_TOKEN, w.state.minted.at(-1).token);
  assert.equal(Object.keys(run.env).some(k => k.toUpperCase() === 'GH_REPO'), false, 'no GH_REPO');
  // A clone whose origin is rewritten by insteadOf is still unknown, and a write outside a clone still needs its repo.
  const c = world(t);
  gitConfig(c.cwd, `${origin(`gh:${OWNER}/sandbox`)}[url "https://github.com/"]\n\tinsteadOf = gh:\n`);
  assert.equal(await shim(c, 'pr', 'list'), 1);
  refusedBeforeMint(c, 'repo/unknown', 'insteadOf');
  const n = world(t);
  assert.equal(await shim(n, 'pr', 'create', '-t', 'x'), 1);
  refusedBeforeMint(n, 'repo/needed', 'a write');
});

// ---------------------------------------------------------------- PACT-186: on Windows, the real gh and the launchers

const WIN = process.platform === 'win32';
const winOnly = { skip: !WIN && 'the gh environment is measured on Windows only (gate-windows runs it)' };
const PWSH = WIN ? join(process.env.ProgramFiles ?? 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe') : '';

// PACT-186 C8: the real gh, under the gh environment's keys, answers the placeholder and writes nothing into its folder.
test('PACT-186 C8: with GH_CONFIG_DIR at the placeholder folder and the token keys empty, the real gh answers pact-no-login and leaves only hosts.yml', winOnly, async t => {
  const ghApp = await import('../../pact/tools/gh-app.mjs');
  const which = spawnSync('where.exe', ['gh'], { encoding: 'utf8' });
  // On CI (gate-windows) C8 must run, so a runner image without gh fails it rather than skipping.
  if (which.status !== 0) {
    assert.ok(!process.env.CI, 'gh is not installed on this CI runner, where C8 must run');
    return t.skip('gh is not installed here');
  }
  const cfg = tempDir(t, 'pact-gh-config-');
  writeFileSync(join(cfg, 'hosts.yml'), ghApp.GH_PLACEHOLDER_HOSTS);
  const env = { ...process.env, GH_CONFIG_DIR: cfg, GH_TOKEN: '', GITHUB_TOKEN: '', GH_ENTERPRISE_TOKEN: '', GITHUB_ENTERPRISE_TOKEN: '' };
  const token = spawnSync('gh', ['auth', 'token'], { env, encoding: 'utf8', cwd: cfg });
  const cred = spawnSync('gh', ['auth', 'git-credential', 'get'], { env, input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', cwd: cfg });
  // Compared here, so gh's own answer never reaches a message.
  assert.ok(String(token.stdout).trim() === 'pact-no-login', 'gh auth token does not answer the placeholder');
  assert.ok(/^password=pact-no-login$/m.test(String(cred.stdout)), 'gh auth git-credential does not answer the placeholder');
  assert.deepEqual(readdirSync(cfg), ['hosts.yml']);
  // The hook compares hosts.yml with the placeholder before each gh call, so gh must leave its bytes as they are.
  assert.ok(readFileSync(join(cfg, 'hosts.yml'), 'utf8') === ghApp.GH_PLACEHOLDER_HOSTS, 'gh rewrote hosts.yml');
});

/** A home with the installed gh.ps1 and a stand-in gh-app.mjs that prints its argv, stdin and NODE_OPTIONS. */
async function ps1Home(t) {
  const core = await import('../install-core.mjs');
  const home = tempDir(t, 'pact-ghps1-');
  const shimDir = join(home, '.pact', 'gh-shim');
  mkdirSync(shimDir, { recursive: true });
  mkdirSync(join(home, '.pact', 'tools'), { recursive: true });
  mkdirSync(join(home, '.pact', 'gh-config'), { recursive: true });
  for (const [rel, text] of core.ghEnvTexts(process.execPath)) writeFileSync(join(home, ...rel.split('/')), text);
  writeFileSync(join(home, '.pact', 'tools', 'gh-app.mjs'), "let i = '';\nprocess.stdin.on('data', d => { i += d; });\nprocess.stdin.on('end', () => process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), stdin: i, nodeOptions: process.env.NODE_OPTIONS ?? null })));\n");
  // A stand-in that prints its argv as node.exe gets it from the same line.
  writeFileSync(join(home, 'argv.mjs'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
  return { home, shimDir };
}

// PACT-186 C9: gh.ps1 is the gh PowerShell picks, and it hands node what a direct call would.
test('PACT-186 C9: pwsh resolves gh to gh.ps1 ahead of a gh.exe, passes node the argv a direct node call gets, pipes stdin, clears and restores NODE_OPTIONS, and refuses with no provider and under Windows PowerShell', winOnly, async t => {
  const { home, shimDir } = await ps1Home(t);
  const exeDir = tempDir(t, 'pact-ghexe-');
  writeFileSync(join(exeDir, 'gh.exe'), '');
  const base = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH')), USERPROFILE: home, HOME: home, PACT_GH_PROVIDER: 'claude', PATH: [shimDir, exeDir, dirname(process.execPath), join(process.env.SystemRoot, 'System32')].join(';') };
  const ps = (command, env = base, input) => spawnSync(PWSH, ['-NoProfile', '-NonInteractive', '-Command', command], { env, input, encoding: 'utf8' });
  assert.match(ps('(Get-Command gh).Source').stdout.trim(), /gh\.ps1$/i);
  const cases = ['"a b"', "'say \"hi\"'", "'x&y'", "'50%'", "'a^b'", "'wow!'", "''", '"line`nbreak"', 'number,title', "'-x:y'"];
  for (const c of cases) {
    const viaShim = ps(`gh pr list ${c}`);
    assert.equal(viaShim.status, 0, `${c}: ${viaShim.stderr}`);
    const direct = ps(`& '${process.execPath}' '${join(home, 'argv.mjs')}' pr list ${c}`);
    assert.deepEqual(JSON.parse(viaShim.stdout).argv, ['gh', '--provider', 'claude', '--shim', '--', ...JSON.parse(direct.stdout)], c);
  }
  // -R:x reaches a script split in two, as pwsh 7.6 measured, and gh mode refuses that shape, as it does the joined one.
  assert.deepEqual(JSON.parse(ps('gh pr list -R:x').stdout).argv.slice(-2), ['-R:', 'x']);
  for (const split of [['-R:', 'x'], ['-R:x']]) {
    const w = world(t);
    assert.equal(await shim(w, 'pr', 'list', ...split), 1);
    refusedBeforeMint(w, 'repo/shape', split.join(' '));
  }
  // NODE_OPTIONS: absent in the child, the caller's again after.
  const opts = ps("$env:NODE_OPTIONS = '--no-warnings'; $o = gh x | ConvertFrom-Json; \"$($o.nodeOptions)|$env:NODE_OPTIONS\"");
  assert.equal(opts.stdout.trim(), '|--no-warnings');
  // Piped text reaches stdin.
  assert.equal(JSON.parse(ps("'piped' | gh x").stdout).stdin.trim(), 'piped');
  // No provider: one line, exit 1.
  const noProvider = ps('gh x; exit $LASTEXITCODE', { ...base, PACT_GH_PROVIDER: '' });
  assert.equal(noProvider.status, 1);
  assert.equal(noProvider.stderr.trim().split(/\r?\n/).length, 1, noProvider.stderr);
  // Windows PowerShell 5.1, its policy bypassed: one line, exit 1.
  const old = spawnSync(join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(shimDir, 'gh.ps1'), 'x'], { env: base, encoding: 'utf8' });
  assert.equal(old.status, 1);
  assert.equal(old.stderr.trim(), 'run gh from pwsh 7, or use gh-app.mjs gh');
});

// PACT-186 C10: Git Bash runs the POSIX shim from the shim folder.
test('PACT-186 C10: Git Bash on Windows runs gh from the shim folder, and node gets the argv Git Bash would give gh.exe', winOnly, async t => {
  const { home, shimDir } = await ps1Home(t);
  const bash = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe');
  const env = { ...process.env, HOME: home, PACT_GH_PROVIDER: 'claude' };
  const posix = p => p.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replaceAll('\\', '/');
  const sh = command => spawnSync(bash, ['-c', `export PATH="${posix(shimDir)}:$PATH"; ${command}`], { env, encoding: 'utf8', input: '' });
  assert.equal(sh('type -P gh').stdout.trim(), `${posix(shimDir)}/gh`);
  for (const c of ['"a b"', "'x&y'", "''", 'number,title', '-R:x']) {
    const viaShim = sh(`gh pr list ${c}`);
    assert.equal(viaShim.status, 0, `${c}: ${viaShim.stderr}`);
    const direct = sh(`"${posix(process.execPath)}" "${posix(join(home, 'argv.mjs'))}" pr list ${c}`);
    assert.deepEqual(JSON.parse(viaShim.stdout).argv, ['gh', '--provider', 'claude', '--shim', '--', ...JSON.parse(direct.stdout)], c);
  }
});

// ---------------------------------------------------------------- PACT-215: gh-app.mjs git mode

function gitWorld(t, opts = {}) {
  const w = world(t, opts);
  const provider = opts.provider ?? 'antigravity';
  const pinPath = join(w.home, '.pact', 'github.json');
  if (opts.pin !== false) {
    const pin = JSON.parse(readFileSync(pinPath, 'utf8'));
    pin.apps[provider] = { app_id: IDS.app, slug: SLUG, bot_login: BOT, bot_id: IDS.bot };
    writeFileSync(pinPath, `${JSON.stringify(pin)}\n`);
  }
  if (opts.gitconfig !== false) {
    writeFileSync(join(w.home, '.pact', `gh-app-${provider}.gitconfig`), '[user]\n  name = bot\n');
  }
  w.state.git = () => ({ status: 0, stdout: '', stderr: '' });
  return w;
}

// PACT-215 C1: gh-app.mjs git happy path — sets GIT_CONFIG_GLOBAL, GIT_TERMINAL_PROMPT=0, strips override/trace/exec/NODE_OPTIONS/cleanEnv vars, resolves PATH git (never cwd), preserves exit code.
test('PACT-215 C1: gh-app.mjs git runs PATH-resolved git with pinned gitconfig, stripped env, inherited stdio, and exact exit code', async t => {
  const w = gitWorld(t, {
    env: {
      GH_TOKEN: 'secret-gh-tok',
      GITHUB_TOKEN: 'secret-github-tok',
      GH_DEBUG: 'api',
      DEBUG: '1',
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_PARAMETERS: "'credential.helper='",
      GIT_CONFIG_SYSTEM: '/tmp/evil',
      GIT_CONFIG: '/tmp/evil',
      GIT_ASKPASS: '/tmp/askpass',
      SSH_ASKPASS: '/tmp/ssh-askpass',
      GIT_SSH_COMMAND: 'evil',
      GIT_SSH: 'evil',
      GIT_EXEC_PATH: '/tmp/exec',
      GIT_PAGER: 'evil',
      GIT_EDITOR: 'evil',
      GIT_SEQUENCE_EDITOR: 'evil',
      GIT_EXTERNAL_DIFF: 'evil',
      GIT_CURL_VERBOSE: '1',
      GIT_TRACE_CURL: '1',
      GIT_TRACE_REDACT: '0',
      NODE_OPTIONS: '--require /tmp/evil.js',
      PACT_GH_APP_OWNER_FALLBACK: '1',
      KEEP_ME: 'ok',
    },
  });
  // Plant a fake git in cwd and prepend cwd to PATH: findGit must skip it.
  const gitName = w.io.platform === 'win32' ? 'git.exe' : 'git';
  writeFileSync(join(w.cwd, gitName), '');
  w.io.env.PATH = [w.cwd, w.bin].join(process.platform === 'win32' ? ';' : ':');
  w.state.git = () => ({ status: 0, stdout: '', stderr: '' });

  assert.equal(await main(['git', '--provider', 'antigravity', '--', 'commit', '-m', 'hello'], w.io), 0, printed(w).err);
  const run = w.spy.spawns.find(s => s.file === w.gitPath);
  assert.ok(run, 'spawned PATH-resolved git');
  assert.deepEqual(run.args, ['commit', '-m', 'hello']);
  assert.equal(run.cwd, w.cwd);
  assert.equal(run.stdio, 'inherit');
  assert.equal(run.shell, false);
  const expectedCfg = join(w.home, '.pact', 'gh-app-antigravity.gitconfig').replaceAll('\\', '/');
  assert.equal(run.env.GIT_CONFIG_GLOBAL, expectedCfg);
  assert.equal(run.env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(run.env.KEEP_ME, 'ok');
  for (const k of [
    'GH_TOKEN', 'GITHUB_TOKEN', 'GH_DEBUG', 'DEBUG',
    'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG',
    'GIT_ASKPASS', 'SSH_ASKPASS', 'GIT_SSH_COMMAND', 'GIT_SSH',
    'GIT_EXEC_PATH', 'GIT_PAGER', 'GIT_EDITOR', 'GIT_SEQUENCE_EDITOR', 'GIT_EXTERNAL_DIFF',
    'GIT_CURL_VERBOSE', 'GIT_TRACE_CURL', 'GIT_TRACE_REDACT', 'NODE_OPTIONS',
    'PACT_GH_APP_OWNER_FALLBACK',
  ]) {
    assert.equal(run.env[k], undefined, `${k} was stripped`);
  }

  // Exact non-zero exit code is preserved.
  w.state.git = () => ({ status: 128, stdout: '', stderr: '' });
  assert.equal(await main(['git', '--provider', 'antigravity', '--', 'status'], w.io), 128);

  // findGit resolves symlinks via realpath and skips symlinks pointing into cwd.
  const linkDir = tempDir(t, 'pact-gitlink-');
  const cwdLinkDir = tempDir(t, 'pact-cwdlink-');
  try {
    symlinkSync(w.gitPath, join(linkDir, gitName), 'file');
    symlinkSync(join(w.cwd, gitName), join(cwdLinkDir, gitName), 'file');
    w.io.env.PATH = [cwdLinkDir, linkDir].join(process.platform === 'win32' ? ';' : ':');
    assert.equal(findGit(w.io), w.gitPath);
  } catch (e) {
    if (e.code !== 'EPERM') throw e;
  }
});

// PACT-215 C1 (read-only git config allowed): pure read-only git config queries pass.
test('PACT-215 C1: gh-app.mjs git allows pure read-only git config queries and -C <dir>', async t => {
  for (const args of [
    ['-C', 'sub', 'status'],
    ['config', '--get', 'user.name'],
    ['config', '--list'],
    ['config', '-l'],
    ['config', 'get', 'user.name'],
    ['config', 'list'],
  ]) {
    const w = gitWorld(t);
    assert.equal(await main(['git', '--provider', 'antigravity', '--', ...args], w.io), 0, `${args.join(' ')}: ${printed(w).err}`);
  }
});

// PACT-259 (PACT-254 S12): checkGitArgs lets the editor keys through, and keeps every other key on its list.
test('PACT-259: gh-app.mjs git runs -c core.editor and -c sequence.editor, and still refuses the hooks, fsmonitor and credential keys', async t => {
  for (const args of [['-C', 'wt', '-c', 'core.editor=true', 'rebase', '--continue'], ['-c', 'Sequence.Editor=true', 'rebase', '-i', 'HEAD~2'], ['-c', 'CORE.EDITOR=true', 'commit']]) {
    const w = gitWorld(t);
    assert.equal(await main(['git', '--provider', 'antigravity', '--', ...args], w.io), 0, `${args.join(' ')}: ${printed(w).err}`);
    assert.deepEqual(w.spy.spawns.at(-1).args, args);
  }
  for (const args of [['-c', 'core.hooksPath=x', 'commit'], ['-c', 'core.fsmonitor=x', 'status'], ['-c', 'credential.helper=', 'push'], ['-c', 'core.editor=true', '-c', 'core.sshCommand=x', 'push']]) {
    const w = gitWorld(t);
    assert.equal(await main(['git', '--provider', 'antigravity', '--', ...args], w.io), 1, args.join(' '));
    assert.ok(printed(w).err.includes(REASONS['git/override']), args.join(' '));
  }
});

// PACT-215 C2: gh-app.mjs git refusals — usage, pin, gitconfig, tls, and git/override.
test('PACT-215 C2: gh-app.mjs git refuses bad usage, missing pin/gitconfig, tls off, and config/credential/exec overrides', async t => {
  // Usage refusals (exit 2)
  for (const argv of [
    ['git', '--provider', 'antigravity'],
    ['git', '--provider', 'antigravity', '--'],
    ['git', '--provider', 'bad', '--', 'status'],
    ['git', '--provider', 'antigravity', '--bogus', '1', '--', 'status'],
  ]) {
    const w = gitWorld(t);
    assert.equal(await main(argv, w.io), 2, argv.join(' '));
    assert.match(printed(w).err, /^NEXT: /m);
  }

  // Missing pin / unpinned / missing gitconfig / TLS off (exit 1)
  {
    const w = gitWorld(t, { pin: false });
    assert.equal(await main(['git', '--provider', 'antigravity', '--', 'status'], w.io), 1);
    assert.ok(printed(w).err.includes(REASONS['pin/missing']));
  }
  {
    const w = gitWorld(t);
    assert.equal(await main(['git', '--provider', 'codex', '--', 'status'], w.io), 1);
    assert.ok(printed(w).err.includes(REASONS['pin/unpinned']));
  }
  {
    const w = gitWorld(t, { gitconfig: false });
    assert.equal(await main(['git', '--provider', 'antigravity', '--', 'status'], w.io), 1);
    assert.ok(printed(w).err.includes(REASONS.gitconfig));
  }
  {
    const w = gitWorld(t, { gitconfig: false });
    const realCfg = join(w.home, 'real.gitconfig');
    writeFileSync(realCfg, '[user]\n  name = bot\n');
    const cfgLink = join(w.home, '.pact', 'gh-app-antigravity.gitconfig');
    try {
      symlinkSync(realCfg, cfgLink, 'file');
    } catch (e) {
      if (e.code !== 'EPERM') throw e;
      symlinkSync(w.home, cfgLink, 'junction');
    }
    assert.equal(await main(['git', '--provider', 'antigravity', '--', 'status'], w.io), 1);
    assert.ok(printed(w).err.includes(REASONS.gitconfig));
    assert.equal(w.spy.spawns.length, 0);
  }
  {
    const w = gitWorld(t, { env: { GIT_SSL_NO_VERIFY: 'true' } });
    assert.equal(await main(['git', '--provider', 'antigravity', '--', 'push'], w.io), 1);
    assert.ok(printed(w).err.includes(REASONS.tls));
  }

  // Override / credential / execution-hook / git config write refusals (exit 1, git/override)
  const badArgs = [
    ['-c', 'credential.helper=', 'push'],
    ['-c', 'user.name=evil', 'commit'],
    ['-c', 'author.email=evil@x', 'commit'],
    ['-c', 'committer.name=evil', 'commit'],
    ['-c', 'core.fsmonitor=evil', 'status'],
    ['-c', 'core.pager=evil', 'log'],
    ['-c', 'pager.version=evil', 'version'],
    ['-c', 'gpg.program=evil', 'commit'],
    ['-c', 'diff.external=evil', 'diff'],
    ['-c', 'protocol.file.allow=always', 'clone'],
    ['-c', 'badnoequals', 'status'],
    ['--config-env=credential.helper=X', 'push'],
    ['--exec-path=/tmp/evil', 'status'],
    ['--unknown-global-opt', 'status'],
    ['--', 'status'],
    ['credential', 'fill'],
    ['credential.exe', 'fill'],
    ['credential-manager', 'get'],
    ['config.exe', '--global', 'credential.helper', ''],
    ['config', '--global', 'credential.helper', ''],
    ['config', '--global', 'credential.helper', '--', '--list'],
    ['config', '--global', 'credential.helper', '!evil', 'list'],
    ['config', '--list', '--edit'],
    ['config', 'set', 'user.name', 'evil'],
    ['config', 'user.name', 'evil'],
  ];
  for (const args of badArgs) {
    const w = gitWorld(t);
    assert.equal(await main(['git', '--provider', 'antigravity', '--', ...args], w.io), 1, `should refuse: ${args.join(' ')}`);
    assert.ok(printed(w).err.includes(REASONS['git/override']), `${args.join(' ')}: ${printed(w).err}`);
    assert.match(printed(w).err, /^NEXT: /m);
    assert.equal(w.spy.spawns.length, 0, `nothing spawned for ${args.join(' ')}`);
  }
});
