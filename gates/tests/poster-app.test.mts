// The poster in app mode (#599, T3, #604, PACT-287): with an app pinned in
// ~/.pact/github.json and its gh-app-auth config in place, a post goes out as
// the app's bot through `gh app-auth exec`, and the checks compare against the
// bot and the pinned owner (S8, C6). Every case runs in-process against a fake
// gh that answers `app-auth list` from the config the environment selects and
// runs `app-auth exec`'s child as the app, so no case needs gh-app-auth, a key
// or the network. A few cases run the real file as a child, with a temp home.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { NEXT_FOR, SCHEMA, appConfigFile, ghConfigDir, hasHeard, identityFile, pinFile, post, postAsApp, readText, realApp } from '../../pact/tools/poster.mts';
import { installedBytes } from './gate-files.mts';
import { childEnv } from './gate-run.mts';
import { REPO } from './text.mts';
import { tempDir, writeTree } from './tree.mts';

const POSTER = join(REPO, 'pact', 'tools', 'poster.mts');
// The pinned owner's login as GitHub writes it, and as the exec form and the config's pattern name it.
const OWNER = 'Example-Owner';
const LOWER = 'example-owner';
const IDS = Object.freeze({ owner: 1000001, app: 2000001, bot: 3000001 });
const SLUG = 'example-owner-claude';
const BOT = `${SLUG}[bot]`;
const TARGET = `${OWNER}/sandbox`;
const EXEC_REPO = `github.com/${LOWER}/sandbox`;
const API = `https://api.github.com/repos/${TARGET}`;
const LABEL = 'pact-604';
const WORDS = 'The owner said this plainly.';
const SAID = "Said in this session's chat, 2026-11-11.";
const MARK = 'Owner decision, from chat.';
const HEARD = `Heard in chat by ${LABEL}.`;
const DRY_APP = "dry-run: the app's config check did not run";
const TOKEN_KEYS = ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'];

// ---------------------------------------------------------------- a home, and a fake gh with gh-app-auth in it

const appEntry = (provider, appId: number = IDS.app) => ({ app_id: appId, slug: `example-owner-${provider}`, bot_login: `example-owner-${provider}[bot]`, bot_id: IDS.bot });
const pinText = apps => JSON.stringify({ owner: { login: OWNER, id: IDS.owner }, apps });

/** Where a test home's gh and gh-app-auth programs sit: files the install's record names, never run. */
const ghOf = home => join(home, 'bin', 'gh');
const appAuthOf = home => join(home, 'bin', 'gh-app-auth');
const recordText = home => JSON.stringify({ programs: { gh: ghOf(home), 'gh-app-auth': appAuthOf(home) } });

/**
 * A temp home with the pin, the install's record of gh and gh-app-auth, and each provider's gh-app-auth config. The
 * fake reads a config as JSON, standing in for what `gh-app-auth list --format json` reports from it; the poster only
 * checks that the file is there.
 */
function makeHome(t, { apps = { claude: appEntry('claude') }, configs, pin = pinText(apps) }: { apps?: any, configs?: any, pin?: string } = {}) {
  const home = tempDir(t, 'pact-poster-app-home-');
  writeFileSync(join(home, '.keep'), '');
  writeTree(home, { '.pact/github.json': pin, 'bin/gh': '', 'bin/gh-app-auth': '' });
  writeFileSync(identityFile(home), recordText(home));
  for (const [provider, entry] of Object.entries<any>(configs ?? apps)) {
    const rel = appConfigFile(home, provider).slice(home.length + 1).replaceAll('\\', '/');
    writeTree(home, { [rel]: JSON.stringify({ app_id: entry.app_id, bot: entry.bot_login, patterns: ['github.com/'], ...entry.config }) });
  }
  return home;
}

/**
 * What the poster's program calls see, by the file each runs. gh-app-auth's `list` answers from the config the
 * environment selects (GH_APP_AUTH_CONFIG, else gh-app-auth's default path), and its `exec` runs its child as that
 * config's app; any other file is a gh, the owner's own. Every call is recorded with its file and environment. `items`
 * is what the repo holds, by API path; `target` is the one repo there is, and `repoOwner` the owner GitHub gives for it.
 * `notInstalled` is a repo GitHub names no installation of the app for.
 */
function github(home, { target = TARGET, repoOwner = target.split('/')[0], items = {}, notInstalled = false, listFails = false, list }: { target?: string, repoOwner?: string, items?: Record<string, any>, notInstalled?: boolean, listFails?: boolean, list?: any } = {}) {
  const calls = [];
  const store = structuredClone(items);
  const configOf = env => {
    const path = env.GH_APP_AUTH_CONFIG ?? appConfigFile(home, 'antigravity');
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  };
  const runner = (env, file?) => (args, input) => {
    const ok = v => ({ ok: true, stdout: JSON.stringify(v), stderr: '' });
    const appAuth = file === appAuthOf(home);
    if (appAuth && args[0] === 'list') {
      calls.push({ kind: 'list', env, args, file });
      const c = configOf(env);
      if (listFails || !c) return { ok: false, stdout: '', stderr: 'no config' };
      return ok(list ?? { github_apps: [{ app_id: c.app_id, name: 'x', patterns: c.patterns, private_key_source: 'keyring' }], pats: null });
    }
    let as = 'owner';
    let gh = args;
    let bot = null;
    if (appAuth) {
      assert.deepEqual([args[0], args[1], args[3], args[4]], ['exec', '--repo', '--', ghOf(home)], 'the one exec form, its child the recorded gh');
      if (notInstalled) {
        calls.push({ kind: 'exec', env, args, file, method: 'FAILED' });
        return { ok: false, stdout: '', stderr: 'no installation for this repository' };
      }
      as = 'app';
      bot = configOf(env).bot;
      gh = args.slice(5);
    }
    const at = gh.indexOf('--method');
    const method = gh[at + 1];
    const path = gh[at + 2];
    calls.push({ kind: as === 'app' ? 'exec' : 'gh', as, env, args, file, method, path, input });
    const user = { login: as === 'app' ? bot : OWNER };
    if (method === 'GET' && path === 'user') return ok(user);
    if (method === 'GET' && path === `repos/${target}`) return ok({ owner: { login: repoOwner } });
    if (method === 'POST') {
      const req = JSON.parse(input);
      if (path === `repos/${TARGET}/issues`) {
        store[`${path}/42`] = { number: 42, title: req.title, body: req.body, labels: [], user };
        return ok(store[`${path}/42`]);
      }
      if (path === `repos/${TARGET}/pulls`) {
        store[`${path}/43`] = { number: 43, title: req.title, body: req.body, draft: req.draft === true, head: { ref: req.head, repo: { full_name: TARGET } }, base: { ref: req.base }, user };
        return ok(store[`${path}/43`]);
      }
      const m = path.match(/^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/comments$/);
      if (m) {
        store[`repos/${target}/issues/comments/9001`] = { id: 9001, body: req.body, issue_url: `${API.replace(TARGET, target)}/issues/${m[1]}`, user };
        return ok(store[`repos/${target}/issues/comments/9001`]);
      }
    }
    if (method === 'PATCH' && store[path]) {
      store[path] = { ...store[path], body: JSON.parse(input).body };
      return ok(store[path]);
    }
    if (method === 'GET' && store[path]) return ok(store[path]);
    return { ok: false, stdout: '', stderr: 'HTTP 404: Not Found' };
  };
  const writes = () => calls.filter(c => c.kind !== 'list' && c.method !== 'GET');
  const lists = () => calls.filter(c => c.kind === 'list');
  return { calls, store, runner, writes, lists };
}

/** One app-mode setup: the home, the fake gh, and the `io` the poster takes, its `io.app` the real file reads. */
function setup(t, { home = makeHome(t), gh = {}, app = true, env = {} } = {}) {
  const g = github(home, gh);
  const io: Record<string, any> = { gh: g.runner(env), env, home: '/srv/home/tester', tmp: '/tmp', user: 'tester', host: 'buildhost' };
  if (app) {
    io.app = {
      home,
      has: () => existsSync(pinFile(home)),
      elsewhere: () => false,
      readText: path => {
        const r = readText(path);
        return r.rule ? null : r.text;
      },
      isFile: path => existsSync(path),
      makeGh: (e, file) => g.runner(e, file),
    };
  }
  return { home, gh: g, io };
}

/** Run a post document through `postAsApp`, with its body file beside it. */
async function run(t, s, surface, doc, { body = 'A plain body.\n', dry = false, as = BOT } = {}) {
  const dir = tempDir(t, 'pact-poster-app-');
  writeTree(dir, { 'body.md': body });
  const file = join(dir, 'post.json');
  const full = { repo: TARGET, signer: LABEL, body_file: 'body.md', ...(as === null ? {} : { as }), ...doc };
  writeFileSync(file, JSON.stringify(full));
  return postAsApp([surface, '--post', file, ...(dry ? ['--dry-run'] : [])], s.io);
}

const note = { kind: 'note', issue: 5 };
const text = r => r.lines.join(' | ');
const last = r => r.lines.at(-1);
const refusedBy = (r, rule, where) => r.code === 2 && r.lines.some(l => l === `REFUSED ${rule} ${where}`);
const stopped = (id, rule = 'pin/check') => [`REFUSED ${rule} pin`, `NOTE: the app check said ${id}; nothing was sent, and nothing was posted as the owner`, NEXT_FOR[rule], 'RESULT: refused 1'];
/** What a run may never do in app mode: send as the owner. */
const noOwnerWrite = s => assert.deepEqual(s.gh.writes().filter(c => c.kind !== 'exec'), [], 'no write goes out as the owner');
const sent = s => JSON.parse(s.gh.writes()[0].input);
/** What every app-mode run must show: it read, and each read was the owner's own gh, with no token, gh config or app key. */
const ownerReads = s => {
  const reads = s.gh.calls.filter(c => c.method === 'GET');
  assert.ok(reads.length > 0 && reads.every(c => c.as === 'owner' && c.file === ghOf(s.home)), 'every read is the owner\'s, through the recorded gh');
  for (const c of reads) assert.deepEqual(Object.keys(c.env).filter(k => /^(?:GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN|GH_CONFIG_DIR|PACT_GH_.*|GH_APP_.*)$/i.test(k)), [], `${c.path}: no gh identity key`);
};
/** The environment the app's calls get (S3.D9): the placeholder gh config, the four token keys empty, the provider's config. */
const appEnvOk = (s, env, provider) => {
  assert.equal(env.GH_CONFIG_DIR, ghConfigDir(s.home));
  for (const k of TOKEN_KEYS) assert.equal(env[k], '', k);
  if (provider === 'antigravity') assert.ok(!Object.hasOwn(env, 'GH_APP_AUTH_CONFIG'));
  else assert.equal(env.GH_APP_AUTH_CONFIG, appConfigFile(s.home, provider));
  assert.deepEqual(Object.keys(env).filter(k => /^(?:GH_APP_|PACT_GH_|GH_DEBUG$|DEBUG$|GH_HOST$)/i.test(k) && k !== 'GH_APP_AUTH_CONFIG'), [], 'no other gh key');
};

// ---------------------------------------------------------------- PACT-287 C10: the post goes out through gh-app-auth

// PACT-287 C10: a post goes out as the bot through exec, in the placeholder gh environment, and every read is the owner's.
test('PACT-287 C10: in app mode a post goes out as the bot through gh app-auth exec, with the placeholder GH_CONFIG_DIR and empty token keys, and every read is the owner\'s', async t => {
  const env = { GH_TOKEN: 'owner-token-x', github_token: 'owner-token-y', GH_CONFIG_DIR: '/elsewhere', PACT_GH_PROVIDER: 'claude', GH_APP_OTHER: '1', gh_debug: '1', GH_HOST: 'example.org', PATH: '/bin' };
  const s = setup(t, { env });
  const r = await run(t, s, 'issue-comment', note);
  assert.equal(r.code, 0, text(r));
  assert.equal(last(r), `RESULT: verified issue-comment https://github.com/${TARGET}/issues/5#issuecomment-9001 as ${BOT}`);
  const [list] = s.gh.lists();
  assert.deepEqual([list.file, ...list.args], [appAuthOf(s.home), 'list', '--format', 'json']);
  appEnvOk(s, list.env, 'claude');
  const writes = s.gh.writes();
  assert.equal(writes.length, 1);
  assert.deepEqual([writes[0].file, ...writes[0].args.slice(0, 5)], [appAuthOf(s.home), 'exec', '--repo', EXEC_REPO, '--', ghOf(s.home)]);
  assert.equal(writes[0].path, `repos/${TARGET}/issues/5/comments`);
  appEnvOk(s, writes[0].env, 'claude');
  assert.equal(writes[0].env.PATH, '/bin');
  ownerReads(s);
});

// PACT-287 C10: each check before anything is sent refuses with its NEXT line, and nothing is written as anyone.
test('PACT-287 C10: a missing pin or config, or a config naming another app or a second one stops the post with pin/check, and nothing is sent', async t => {
  const rows: [string, (((...args: any[]) => any) | null), string, any?, string?][] = [
    ['the pin is not the pinned shape', s => writeFileSync(pinFile(s.home), '{"owner":{"login":"x","id":1},"apps":{"claude":{"app_id":1}}}'), 'pin/shape'],
    ['the pin is not JSON', s => writeFileSync(pinFile(s.home), 'not json'), 'pin/shape'],
    ['the provider\'s config is missing', s => rmSync(appConfigFile(s.home, 'claude')), 'config/missing'],
    ['the list fails', null, 'config/list', { listFails: true }],
    ['the config names another app', null, 'config/app-id', { list: { github_apps: [{ app_id: 5, patterns: [`github.com/${LOWER}/`] }], pats: null } }],
    ['the config holds a token', null, 'config/apps', { list: { github_apps: [{ app_id: IDS.app, patterns: [`github.com/${LOWER}/`] }], pats: [{}] } }],
    ['the config holds two apps', null, 'config/apps', { list: { github_apps: [{ app_id: IDS.app, patterns: [`github.com/${LOWER}/`] }, { app_id: 7, patterns: ['github.com/other/'] }], pats: null } }],
  ];
  const CANARY = 'canary-read-8f3a';
  rows.push(
    ['the record of the programs is missing', s => rmSync(identityFile(s.home)), 'programs/missing', undefined, 'pin/programs'],
    ['the record names gh by name', s => writeFileSync(identityFile(s.home), JSON.stringify({ programs: { gh: 'gh', 'gh-app-auth': appAuthOf(s.home) } })), 'programs/missing', undefined, 'pin/programs'],
    ['the recorded gh is not there', s => rmSync(ghOf(s.home)), 'programs/file', undefined, 'pin/programs'],
    ['the recorded gh-app-auth is not there', s => rmSync(appAuthOf(s.home)), 'programs/file', undefined, 'pin/programs'],
    ['a file read throws', s => { s.io.app.readText = () => { throw new Error(CANARY); }; }, 'unknown'],
  );
  for (const [what, change, id, gh, rule] of rows) {
    const s = setup(t, { gh });
    change?.(s);
    const r = await run(t, s, 'issue-comment', note);
    assert.deepEqual(r.lines, stopped(id, rule), what);
    assert.ok(!text(r).includes(CANARY), what);
    assert.equal(r.code, 2, what);
    assert.deepEqual(s.gh.writes(), [], `${what}: nothing sent`);
    assert.ok(!text(r).includes('not json'), what);
  }
});

// PACT-287 C10, bad case: where the app is not installed, exec fails, and the poster never falls back to the owner.
test('PACT-287 C10: a post to a repo the app is not installed on fails, and nothing is written as the owner', async t => {
  const s = setup(t, { gh: { notInstalled: true } });
  const r = await run(t, s, 'issue-comment', note);
  assert.equal(r.code, 3, text(r));
  assert.equal(last(r), 'RESULT: failed');
  assert.deepEqual(s.gh.calls.filter(c => c.kind === 'exec').map(c => c.method), ['FAILED']);
  noOwnerWrite(s);
});

// #604 C6: a missing `as`, the owner's own login and another bot are refused as/not-app, with nothing run
test('C6: a post with no as, as the owner or as another bot is refused as/not-app, and nothing is run or sent', async t => {
  for (const as of [null, OWNER, 'another-app[bot]', BOT.replace('example', 'Example')]) {
    const s = setup(t);
    const r = await run(t, s, 'issue-comment', note, { as });
    assert.ok(refusedBy(r, 'as/not-app', 'as'), `${as}: ${text(r)}`);
    // PACT-209: the refusal names its way out, straight after the REFUSED line.
    assert.equal(r.lines[r.lines.indexOf('REFUSED as/not-app as') + 1], NEXT_FOR['as/not-app'], text(r));
    assert.equal(s.gh.calls.length, 0);
  }
});

// #604 C6: a dry run reads nothing and checks no config, and says the check did not run
test('C6: a dry run in app mode still checks as, runs nothing, and says the app\'s config check did not run', async t => {
  const s = setup(t);
  const r = await run(t, s, 'issue-comment', note, { dry: true });
  assert.equal(r.code, 0, text(r));
  assert.ok(r.lines.includes(DRY_APP), text(r));
  assert.equal(last(r), 'RESULT: dry-run issue-comment');
  assert.equal(s.gh.calls.length, 0);
  const bad = await run(t, setup(t), 'issue-comment', note, { dry: true, as: null });
  assert.ok(refusedBy(bad, 'as/not-app', 'as'), text(bad));
});

// #604 C6: with no io.app, no pin file, or no app in the pin, the poster is as it was
test('C6: with no io.app, no pin file, or a pin with no app in it, a post is the owner\'s, as before, with no gh-app-auth call', async t => {
  const cases: [string, { app?: boolean, prepare?: (...args: any[]) => any }][] = [
    ['no io.app, with a pin file present', { app: false }],
    ['no pin file', { prepare: s => rmSync(pinFile(s.home)) }],
    ['a pin with no app in it', { prepare: s => writeFileSync(pinFile(s.home), pinText({})) }],
  ];
  for (const [what, o] of cases) {
    const s = setup(t, { app: o.app });
    o.prepare?.(s);
    const r = await run(t, s, 'issue-comment', note, { as: null });
    assert.equal(r.code, 0, `${what}: ${text(r)}`);
    assert.equal(last(r), `RESULT: verified issue-comment https://github.com/${TARGET}/issues/5#issuecomment-9001 as ${OWNER}`, what);
    assert.ok(s.gh.calls.every(c => c.kind === 'gh'), `${what}: no gh-app-auth call`);
  }
  // `post` itself stays synchronous: a result, never a promise.
  const direct = post(['schema'], { gh: github('/nowhere').runner({}), env: {} });
  assert.equal(typeof direct.then, 'undefined');
  assert.equal(direct.code, 0);
});

// PACT-287 C10: the real app parts run each program by its recorded path in exactly the environment the poster built, and read only regular files.
test('PACT-287 C10: realApp runs gh-app-auth and gh by the recorded paths with the placeholder GH_CONFIG_DIR as given, and a link at the config path is no config', async t => {
  const home = makeHome(t);
  const g = github(home);
  const seen = [];
  // The process call's answer, as spawnSync gives it.
  const asSpawn = r => ({ status: r.ok ? 0 : 1, stdout: r.stdout, stderr: r.stderr });
  const spy = (args, opts, file) => (seen.push({ file, env: opts.env }), asSpawn(g.runner(opts.env, file)(args, opts.input)));
  const env = { PATH: '/bin', GH_DEBUG: '1' };
  const s = { home, gh: g, io: { gh: () => assert.fail('the owner\'s bare gh runs nothing in app mode'), env, app: realApp({ home, tmp: tempDir(t), run: spy }) } };
  const r = await run(t, s, 'issue-comment', note);
  assert.equal(r.code, 0, text(r));
  const appCalls = seen.filter(c => c.file === appAuthOf(home));
  assert.ok(appCalls.length >= 2 && appCalls.every(c => c.env.GH_CONFIG_DIR === ghConfigDir(home)), 'list and exec run with the placeholder config');
  for (const c of seen) assert.ok(!Object.hasOwn(c.env, 'GH_DEBUG') && c.env.PATH === '/bin', c.file);
  assert.ok(seen.every(c => c.file === appAuthOf(home) || c.file === ghOf(home)), 'no program by name');
  // A link where the config should be is not one: lstat reads the link itself.
  const linked = makeHome(t);
  const real = join(linked, 'elsewhere.yml');
  writeFileSync(real, readFileSync(appConfigFile(linked, 'claude')));
  rmSync(appConfigFile(linked, 'claude'));
  try {
    symlinkSync(real, appConfigFile(linked, 'claude'), 'file');
  } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') return t.skip('this account may not make a link here');
    throw e;
  }
  const lg = github(linked);
  const l = await run(t, { home: linked, gh: lg, io: { gh: () => assert.fail('nothing runs'), env: {}, app: realApp({ home: linked, tmp: tempDir(t), run: (a, o, f) => asSpawn(lg.runner(o.env, f)(a, o.input)) }) } }, 'issue-comment', note);
  assert.deepEqual(l.lines, stopped('config/missing'));
  assert.equal(lg.calls.length, 0);
});

// PACT-287 C10: a pin only under another home the account goes by stops a real post before any gh runs; with none there, the post is the owner's.
test('PACT-287 C10: realApp with no pin in its own pact folder stops the post when another home has one, and posts as the owner when none does', async t => {
  const own = tempDir(t, 'pact-poster-app-own-');
  const pinned = makeHome(t);
  const g = github(own);
  const fail = () => assert.fail('nothing runs');
  const r = await run(t, { home: own, gh: g, io: { gh: fail, env: {}, app: realApp({ home: own, others: [own, pinned], tmp: tempDir(t), run: fail }) } }, 'issue-comment', note);
  assert.deepEqual(r.lines, stopped('pin/elsewhere'), text(r));
  const plain = await run(t, { home: own, gh: g, io: { gh: g.runner({}), env: {}, app: realApp({ home: own, others: [own], tmp: tempDir(t), run: fail }) } }, 'issue-comment', note, { as: null });
  assert.equal(plain.code, 0, text(plain));
  assert.equal(g.writes()[0]?.as, 'owner');
});

// ---------------------------------------------------------------- PACT-104: the app the post names

/** A home where `provider`'s app is pinned with its own config, and `claude`, when `withClaude`, is pinned to another app. */
const OTHER_CLAUDE = appEntry('claude', 2000099);
function pinnedAs(t, provider, { withClaude = true, items = {} } = {}) {
  const entry = appEntry(provider);
  const home = makeHome(t, { apps: { ...(withClaude ? { claude: OTHER_CLAUDE } : {}), [provider]: entry } });
  return { s: setup(t, { home, gh: { items } }), bot: entry.bot_login };
}

// PACT-104 C1, C2, PACT-287 C10: a post whose as is a pinned app's bot runs under that app's config, with or without claude pinned
for (const provider of ['codex', 'antigravity']) {
  for (const withClaude of [true, false]) {
    test(`PACT-104: a post as the pinned ${provider} bot${withClaude ? ', with claude also pinned,' : ''} is checked against and posted through that app's config`, async t => {
      const { s, bot } = pinnedAs(t, provider, { withClaude });
      const r = await run(t, s, 'issue-comment', note, { as: bot });
      assert.equal(r.code, 0, text(r));
      assert.equal(last(r), `RESULT: verified issue-comment https://github.com/${TARGET}/issues/5#issuecomment-9001 as ${bot}`);
      assert.equal(s.gh.lists().length, 1);
      appEnvOk(s, s.gh.lists()[0].env, provider);
      assert.equal(s.gh.writes().length, 1);
      appEnvOk(s, s.gh.writes()[0].env, provider);
      noOwnerWrite(s);
      ownerReads(s);
    });
  }
}

// PACT-104 C3, C4: an as that matches no pinned app is refused as/not-app, with or without claude pinned
test('PACT-104: with codex pinned, alone or with claude, a post with no as, as the owner or as an unpinned bot is refused as/not-app', async t => {
  for (const withClaude of [true, false]) {
    for (const as of [null, OWNER, 'another-app[bot]', 'Example-owner-codex[bot]']) {
      const { s } = pinnedAs(t, 'codex', { withClaude });
      const r = await run(t, s, 'issue-comment', note, { as });
      assert.ok(refusedBy(r, 'as/not-app', 'as'), `${as}: ${text(r)}`);
      assert.equal(s.gh.calls.length, 0, `${as}: nothing run`);
    }
  }
});

// PACT-104 C5: a failed check for the picked app stops the run, with no fall back to claude or the owner
test('PACT-104: a failed config check for the picked app sends nothing, and falls back to neither claude nor the owner', async t => {
  const { s } = pinnedAs(t, 'codex');
  writeFileSync(appConfigFile(s.home, 'codex'), JSON.stringify({ app_id: 5, bot: 'x', patterns: [`github.com/${LOWER}/`] }));
  const r = await run(t, s, 'issue-comment', note, { as: 'example-owner-codex[bot]' });
  assert.deepEqual(r.lines, stopped('config/app-id'), text(r));
  assert.deepEqual(s.gh.lists().map(c => c.env.GH_APP_AUTH_CONFIG), [appConfigFile(s.home, 'codex')], 'claude\'s config is not tried');
  assert.equal(s.gh.writes().length, 0);
});

// ---------------------------------------------------------------- PACT-493: one pinned app edits what another posted

const THREE = Object.fromEntries(['claude', 'codex', 'antigravity'].map((p, i) => [p, { ...appEntry(p, 2000011 + i), bot_id: 3000011 + i }]));
const accountOf = provider => ({ login: THREE[provider].bot_login, id: THREE[provider].bot_id });
const SIGNED_ITEM = `A part.\n\nSigned: ${LABEL}\n`;
/** Each edit surface: the item it edits, by API path, and the fields that name it. */
const EDITED = {
  'issue-edit': { path: 'issues/5', item: { number: 5 }, doc: { issue: 5 } },
  'pull-request-edit': { path: 'pulls/7', item: { number: 7 }, doc: { pr: 7 } },
  'issue-comment-edit': { path: 'issues/comments/9001', item: { id: 9001, issue_url: `${API}/issues/5` }, doc: { issue: 5, comment: 9001 } },
  'review-thread-reply-edit': { path: 'pulls/comments/55', item: { id: 55, in_reply_to_id: 54, pull_request_url: `${API}/pulls/7` }, doc: { pr: 7, comment: 55 } },
};
/** The three apps pinned, and one item of `surface` that `user` wrote. */
function threeApps(t, surface, user, item = {}, pin = pinText(THREE)) {
  const e = EDITED[surface];
  const path = `repos/${TARGET}/${e.path}`;
  return { s: setup(t, { home: makeHome(t, { apps: THREE, pin }), gh: { items: { [path]: { ...e.item, body: SIGNED_ITEM, user, ...item } } } }), path, doc: e.doc };
}

// PACT-493 C1: the read-back runs here with the item's writer and its editor different
test('PACT-493: each pinned app edits an item each other one wrote, on every edit surface, as itself', async t => {
  for (const surface of Object.keys(EDITED)) {
    for (const writer of Object.keys(THREE)) {
      for (const editor of Object.keys(THREE).filter(p => p !== writer)) {
        const { s, path, doc } = threeApps(t, surface, accountOf(writer));
        const as = THREE[editor].bot_login;
        const r = await run(t, s, surface, doc, { as });
        const what = `${surface}, ${editor} on ${writer}'s: ${text(r)}`;
        assert.equal(r.code, 0, what);
        assert.ok(last(r).startsWith(`RESULT: verified ${surface} `) && last(r).endsWith(` as ${as}`), what);
        assert.equal(s.gh.writes().length, 1, what);
        appEnvOk(s, s.gh.writes()[0].env, editor);
        noOwnerWrite(s);
        assert.equal(s.gh.store[path].body, `A plain body.\n\nSigned: ${LABEL}`, what);
      }
    }
  }
});

// PACT-493 C1, with an organization's app: the person's branch carries the other apps too
test('PACT-493: with a person pinned, an app still edits what another pinned app wrote', async t => {
  const pin = JSON.stringify({ owner: { login: OWNER, id: IDS.owner }, person: JO, apps: THREE });
  const { s, doc } = threeApps(t, 'pull-request-edit', accountOf('codex'), {}, pin);
  const r = await run(t, s, 'pull-request-edit', doc, { as: THREE.claude.bot_login });
  assert.equal(r.code, 0, text(r));
  assert.equal(s.gh.writes().length, 1);
});

// PACT-493 C2
test('PACT-493: an item by the owner, a stranger, an app that is not pinned, or a pinned app\'s name under another id is refused edit/author, and nothing is sent', async t => {
  const others: [string, any][] = [
    ['the owner', { login: OWNER, id: IDS.owner }],
    ['a stranger', { login: 'someone-else', id: 4000001 }],
    ['an app that is not pinned', { login: 'another-app[bot]', id: 4000002 }],
    ['a pinned app\'s name under another id', { ...accountOf('codex'), id: 4000003 }],
    ['a pinned app\'s name with no id', { login: THREE.codex.bot_login }],
    ['a pinned app\'s id under another name', { login: 'another-app[bot]', id: THREE.codex.bot_id }],
  ];
  for (const surface of Object.keys(EDITED)) {
    for (const [who, user] of others) {
      const { s, doc } = threeApps(t, surface, user);
      const r = await run(t, s, surface, doc, { as: THREE.claude.bot_login });
      assert.ok(refusedBy(r, 'edit/author', 'item'), `${surface}, ${who}: ${text(r)}`);
      assert.equal(s.gh.writes().length, 0, `${surface}, ${who}`);
    }
  }
});

// PACT-493 C3
test('PACT-493: another pinned app\'s item still meets the other checks of an edit', async t => {
  const read_at = '2026-12-26T10:00:00Z';
  for (const [rule, item, fields] of [
    ['edit/unsigned', { body: 'A part.\n' }, {}],
    ['edit/unsigned', { body: 'A part.\n\nSigned: another-label\n' }, {}],
    ['edit/decision', { body: `Owner decision, from chat.\n\n${SIGNED_ITEM}` }, {}],
    ['edit/changed', { updated_at: '2026-12-26T10:00:01Z' }, { read_at }],
    ['edit/target', { issue_url: `${API}/issues/6` }, {}],
  ] satisfies [string, any, any][]) {
    const { s, doc } = threeApps(t, 'issue-comment-edit', accountOf('codex'), item);
    const r = await run(t, s, 'issue-comment-edit', { ...doc, ...fields }, { as: THREE.claude.bot_login });
    assert.ok(refusedBy(r, rule, 'item'), `${rule}: ${text(r)}`);
    assert.equal(s.gh.writes().length, 0, rule);
  }
});

// PACT-493 C3: the owner's quoted words
test('PACT-493: an edit of another pinned app\'s item can\'t drop or change the owner\'s quoted words', async t => {
  const intent = { text: 'I read it so.', status: 'pending' };
  const quote = said => [{ text: said, source: 'chat', when: '2026-11-11' }];
  for (const [rule, where, fields] of [
    ['post/missing', 'quote', {}],
    ['edit/ask', 'quote[0]', { quote: quote('Other words.'), intent }],
  ] satisfies [string, string, any][]) {
    const { s, doc } = threeApps(t, 'issue-edit', accountOf('codex'), { body: ask() });
    const r = await run(t, s, 'issue-edit', { ...doc, ...fields }, { as: THREE.claude.bot_login });
    assert.ok(refusedBy(r, rule, where), `${rule}: ${text(r)}`);
    assert.equal(s.gh.writes().length, 0, rule);
  }
});

// PACT-493 C4
test('PACT-493: a read-back that names another author than the item had is a mismatch', async t => {
  const { s, path, doc } = threeApps(t, 'issue-comment-edit', accountOf('codex'));
  const { makeGh } = s.io.app;
  s.io.app.makeGh = (e, file) => {
    const gh = makeGh(e, file);
    return (args, input) => {
      const r = gh(args, input);
      if (args.includes('PATCH')) s.gh.store[path].user = accountOf('claude');
      return r;
    };
  };
  const r = await run(t, s, 'issue-comment-edit', doc, { as: THREE.claude.bot_login });
  assert.equal(r.code, 1, text(r));
  assert.ok(r.lines.some(l => l.startsWith('MISMATCH author: ')), text(r));
});

// #604 C6, PACT-287 S3.D2: the poster looks for the pin and each config where the install writes them
test('the poster looks for the pin file and each provider\'s gh-app-auth config where the install writes them', () => {
  const home = join('srv', 'home');
  assert.equal(pinFile(home), join(home, '.pact', 'github.json'));
  assert.equal(appConfigFile(home, 'claude'), join(home, '.pact', 'gh-app-auth', 'claude.yml'));
  assert.equal(appConfigFile(home, 'codex'), join(home, '.pact', 'gh-app-auth', 'codex.yml'));
  assert.equal(appConfigFile(home, 'antigravity'), join(home, '.config', 'gh', 'extensions', 'gh-app-auth', 'config.yml'));
});

// ---------------------------------------------------------------- S8: which login each check compares against

// #604 C6: post/tracker accepts a comment the owner wrote and refuses one an app wrote
test('C6: post/tracker refuses an app-written comment quoted as the owner\'s, and accepts a comment the owner wrote', async t => {
  const issue = { kind: 'issue', title: 'A plain title', quote: [{ text: WORDS, source: 'tracker', comment: 4001, when: '2026-11-11', role: 'both' }], intent: { text: 'I read it so.', status: 'pending' } };
  const comment = login => ({ [`repos/${TARGET}/issues/comments/4001`]: { id: 4001, user: { login }, issue_url: `${API}/issues/5`, body: `Before. ${WORDS} After.` } });
  const bad = setup(t, { gh: { items: comment(BOT) } });
  const by = await run(t, bad, 'issue', issue);
  assert.ok(refusedBy(by, 'post/tracker', 'quote[0].comment'), text(by));
  assert.equal(bad.gh.writes().length, 0);
  const good = setup(t, { gh: { items: comment(OWNER) } });
  const ok = await run(t, good, 'issue', issue);
  assert.equal(ok.code, 0, text(ok));
  assert.equal(good.gh.writes().length, 1);
  assert.ok(good.gh.calls.find(c => c.path?.endsWith('issues/comments/4001')).as === 'owner', 'the tracker comment is read as the owner');
});

// PACT-304: the poster refuses no owner in app mode either: GitHub decides, and nothing falls back to the owner's login.
test('PACT-304: a post to a repo an organization owns goes out once, as the bot', async t => {
  const target = 'some-org/sandbox';
  const s = setup(t, { gh: { target } });
  const r = await run(t, s, 'issue-comment', { ...note, repo: target });
  assert.equal(last(r), `RESULT: verified issue-comment https://github.com/${target}/issues/5#issuecomment-9001 as ${BOT}`, text(r));
  assert.equal(s.gh.writes().length, 1);
  noOwnerWrite(s);
});

// #280 C7, PACT-304: the renamed or moved repo is still noticed in app mode, before the write.
test('S8: a repo GitHub says another account owns now is refused before the post', async t => {
  const s = setup(t, { gh: { repoOwner: 'someone' } });
  const r = await run(t, s, 'issue-comment', note);
  assert.ok(refusedBy(r, 'owner/github', 'repo'), text(r));
  assert.equal(s.gh.writes().length, 0);
});

// ---------------------------------------------------------------- S8: decisions in app mode

const decision = { kind: 'decision', issue: 5, answers: 'issue 5', quote: [{ text: 'Yes, go ahead.', source: 'chat', when: '2026-11-11' }], intent: { text: 'Go ahead.', status: 'confirmed' } };

// #604 C6: a chat decision renders "Heard in chat by", never the owner's mark
test('C6: a decision from chat renders "Heard in chat by <signer>." in app mode, and never the owner\'s mark', async t => {
  const s = setup(t);
  const r = await run(t, s, 'issue-comment', decision);
  assert.equal(r.code, 0, text(r));
  const { body } = sent(s);
  assert.ok(body.startsWith(`${HEARD}\n\nAnswers: issue 5.\n\nA plain body.\n\n## Why this exists\n\nThe owner said:\n\n> Yes, go ahead.`), body);
  assert.ok(!/owner decision/i.test(body));
  // A relayed decision keeps its own mark.
  const relayed = setup(t);
  const rel = await run(t, relayed, 'issue-comment', { ...decision, quote: [{ text: 'Yes.', source: 'relayed', via: 'lead-1', when: '2026-11-11' }], intent: { text: 'Go ahead.', status: 'pending' } });
  assert.equal(rel.code, 0, text(rel));
  assert.ok(sent(relayed).body.startsWith('Relayed owner words, not a decision mark.'));
  // PACT-279 C9: a post without the owner's words says so in app mode too.
  const bare = await run(t, setup(t), 'issue-comment', { kind: 'spec', issue: 5, no_block: true });
  assert.equal(bare.code, 0, text(bare));
  assert.ok(bare.lines.includes("NOTE: posted without the owner's words"), text(bare));
});

// #604 S8: a body can't forge the line, and an item holding it is not edited
test('S8: a body file line that opens "Heard in chat by" is refused post/owned-line, and an item that holds one is refused edit/decision', async t => {
  const s = setup(t);
  const r = await run(t, s, 'issue-comment', note, { body: 'Heard in chat by someone-else.\n' });
  assert.ok(refusedBy(r, 'post/owned-line', 'body_file'), text(r));
  assert.equal(s.gh.calls.length, 0);
  assert.ok(hasHeard(`${HEARD}\n\nA body.`) && hasHeard('> * Heard  in chat by x.') && !hasHeard('We heard in chat by luck.'));
  const item = `${HEARD}\n\nAnswers: issue 5.\n\nA part.\n\nSigned: ${LABEL}\n`;
  const g = setup(t, { gh: { items: { [`repos/${TARGET}/issues/comments/9001`]: { id: 9001, body: item, user: { login: BOT }, issue_url: `${API}/issues/5` } } } });
  const e = await run(t, g, 'issue-comment-edit', { issue: 5, comment: 9001 });
  assert.ok(refusedBy(e, 'edit/decision', 'item'), text(e));
  assert.equal(g.gh.writes().length, 0);
});

const ask = (readback = 'Read-back: not yet confirmed.') => `## The ask\n\n> ${WORDS}\n\n${SAID}\n\n## Understood intent\n\nI read it so.\n\n${readback}\n\nA session part.\n\nSigned: ${LABEL}\n`;
const decisionItem = ({ mark = HEARD, signer = LABEL, login = BOT } = {}) => ({ id: 7001, user: { login }, issue_url: `${API}/issues/5`, body: `${mark}\n\nAnswers: issue 5.\n\n## The ask\n\n> Yes.\n\n${SAID}\n\n## Understood intent\n\nI read it so.\n\nRead-back: confirmed in this session's chat.\n\nThe decision's part.\n\nSigned: ${signer}\n` });
const confirmDoc = { issue: 5, quote: [{ text: WORDS, source: 'chat', when: '2026-11-11' }], intent: { text: 'I read it so.', status: 'confirmed', comment: 7001 } };
const editWorld = (t, dec) => setup(t, { gh: { items: { [`repos/${TARGET}/issues/5`]: { number: 5, body: ask(), user: { login: BOT } }, [`repos/${TARGET}/issues/comments/7001`]: dec } } });

// #604 S8: edit/confirm accepts the bot's own heard decision, and the owner's marked one, and no other pairing
test('S8: edit/confirm accepts the bot\'s "Heard in chat by" decision and the owner\'s marked one, and refuses a mark under the wrong author or naming another signer', async t => {
  const heard = editWorld(t, decisionItem());
  const r = await run(t, heard, 'issue-edit', confirmDoc);
  assert.equal(r.code, 0, text(r));
  const confirmed = `A plain body.\n\n## Why this exists\n\nThe owner said:\n\n> ${WORDS}\n\n${SAID}\n\n## Understood intent\n\nI read it so.\n\nRead-back: confirmed in comment 7001.\n\nSigned: ${LABEL}`;
  assert.equal(sent(heard).body, confirmed);
  assert.equal(heard.gh.writes()[0].kind, 'exec');
  ownerReads(heard);
  const owners = editWorld(t, decisionItem({ mark: MARK, login: OWNER }));
  const o = await run(t, owners, 'issue-edit', confirmDoc);
  assert.equal(o.code, 0, text(o));
  ownerReads(owners);
  assert.equal(sent(owners).body, confirmed);
  // PACT-279 C6: a decision in the new order, its words answering an offer, confirms an old item the same way.
  const after = editWorld(t, { ...decisionItem(), body: `${HEARD}\n\nAnswers: issue 5.\n\nThe decision's part.\n\n## Why this exists\n\nThe agent offered:\n\n> Shall I?\n\nThe owner answered:\n\n> Yes.\n\n${SAID}\n\n## Understood intent\n\nI read it so.\n\nRead-back: confirmed in this session's chat.\n\nSigned: ${LABEL}` });
  const n = await run(t, after, 'issue-edit', confirmDoc);
  assert.equal(n.code, 0, text(n));
  assert.equal(sent(after).body, confirmed);
  // An item in the new order moves too, read from its own block and not from a sample of a post in its text.
  const sample = '```text\n## Why this exists\n\n## Understood intent\n\nAnother reading.\n\nRead-back: not yet confirmed.\n\nSigned: x\n```';
  const item = confirmed.replace('A plain body.', sample).replace('confirmed in comment 7001', 'not yet confirmed');
  const late = setup(t, { gh: { items: { [`repos/${TARGET}/issues/5`]: { number: 5, body: item, user: { login: BOT } }, [`repos/${TARGET}/issues/comments/7001`]: decisionItem() } } });
  const l = await run(t, late, 'issue-edit', confirmDoc);
  assert.equal(l.code, 0, text(l));
  assert.equal(sent(late).body, confirmed);
  for (const [what, dec] of [
    ['the owner\'s mark under the bot', decisionItem({ mark: MARK })],
    ['the heard mark under the owner', decisionItem({ login: OWNER })],
    ['a heard mark naming another signer', decisionItem({ mark: 'Heard in chat by other-session.' })],
    ['another account', decisionItem({ login: 'someone-else' })],
  ] satisfies [string, any][]) {
    const w = editWorld(t, dec);
    const x = await run(t, w, 'issue-edit', confirmDoc);
    assert.ok(refusedBy(x, 'edit/confirm', 'intent.comment'), `${what}: ${text(x)}`);
    assert.equal(w.gh.writes().length, 0, what);
  }
});

// ---------------------------------------------------------------- PACT-418: an organization owns the app

const JO = Object.freeze({ login: 'jo', id: 1000005 });
const AT = '2026-11-11T01:02:03Z';
const LATER = '2026-11-12T01:02:03Z';
const personPin = (person: any = JO) => JSON.stringify({ owner: { login: OWNER, id: IDS.owner }, person, apps: { claude: appEntry('claude') } });
const quoting = { kind: 'issue', title: 'A plain title', quote: [{ text: WORDS, source: 'tracker', comment: 4001, when: '2026-11-11', role: 'both' }], intent: { text: 'I read it so.', status: 'pending' } };
/** A quoted comment and a cited decision, both by `user` and last changed at `updated`, under a pin that names a person. */
const personWorld = (t, user, { updated = AT as string | undefined, created = AT as string | undefined, mark = MARK, pin = personPin(), item = ask(), cited = {} } = {}) => setup(t, {
  home: makeHome(t, { pin }),
  gh: { items: {
    [`repos/${TARGET}/issues/5`]: { number: 5, body: item, user: { login: BOT } },
    [`repos/${TARGET}/issues/comments/4001`]: { id: 4001, user, issue_url: `${API}/issues/5`, body: WORDS, created_at: created, updated_at: updated },
    [`repos/${TARGET}/issues/comments/7001`]: { ...decisionItem({ mark }), user, created_at: created, updated_at: updated, ...cited },
  } },
});
/** An issue the poster wrote with the tracker quote, read-back pending, and the edit that carries that quote again. */
const requoting = { issue: 5, quote: quoting.quote, intent: quoting.intent };
const quotedItem = async t => {
  const s = personWorld(t, JO);
  const r = await run(t, s, 'issue', quoting);
  assert.equal(r.code, 0, text(r));
  return sent(s).body;
};

// PACT-418 C4
test('PACT-418 claim 4: with a person pinned, that person\'s unedited comment is taken for post/tracker and edit/confirm', async t => {
  const item = await quotedItem(t);
  for (const [surface, doc, opts] of [['issue', quoting, {}], ['issue-edit', requoting, { item }], ['issue-edit', confirmDoc, {}]] as const) {
    const s = personWorld(t, JO, opts);
    const r = await run(t, s, surface, doc);
    assert.equal(r.code, 0, `${surface}: ${text(r)}`);
    assert.equal(s.gh.writes().length, 1);
  }
});

// PACT-418 C4: a login a company manages
test('PACT-418 claim 4: a pinned person whose login a company manages counts, by login and id', async t => {
  const managed = { login: 'jo-b_corp', id: 1000005 };
  for (const [user, code] of [[managed, 0], [{ ...managed, id: 1000006 }, 2], [{ ...managed, login: 'jo-c_corp' }, 2]] as const) {
    const s = personWorld(t, user, { pin: personPin(managed) });
    const r = await run(t, s, 'issue', quoting);
    assert.equal(r.code, code, text(r));
  }
});

// PACT-418 C4, C9
test('PACT-418 claim 4: with a person pinned, another member, the person\'s login under another id, an edited comment and the bot are refused, each with its way out', async t => {
  const item = await quotedItem(t);
  const rows = [
    ['another member', { login: 'sam', id: 1000006 }, {}, 'quote[0].comment', 'intent.comment (person)'],
    ['the login under another id', { ...JO, id: 1000006 }, {}, 'quote[0].comment', 'intent.comment (person)'],
    ['the organization\'s own login', { login: OWNER, id: IDS.owner }, {}, 'quote[0].comment', 'intent.comment (person)'],
    ['an edited comment', JO, { updated: LATER }, 'quote[0].comment (edited)', 'intent.comment (edited)'],
    ['a comment with no times', JO, { created: null as any, updated: null as any }, 'quote[0].comment (edited)', 'intent.comment (edited)'],
    ['the bot, with its heard mark', { login: BOT, id: IDS.bot }, { mark: HEARD }, 'quote[0].comment', 'intent.comment (person)'],
  ] as const;
  for (const [what, user, opts, tracker, confirm] of rows) {
    for (const [surface, doc, rule, where] of [['issue', quoting, 'post/tracker', tracker], ['issue-edit', requoting, 'post/tracker', tracker], ['issue-edit', confirmDoc, 'edit/confirm', confirm]] as const) {
      const s = personWorld(t, user, doc === requoting ? { ...opts, item } : opts);
      const r = await run(t, s, surface, doc);
      assert.ok(refusedBy(r, rule, where), `${what}, ${surface}: ${text(r)}`);
      const next = NEXT_FOR[`${rule} ${where.replace('[0]', '[n]')}`] ?? NEXT_FOR[rule];
      assert.equal(r.lines.at(-2), next, `${what}, ${surface}`);
      assert.equal(s.gh.writes().length, 0, `${what}, ${surface}`);
    }
  }
  // The person's own comment in the wrong form gets the form, not the advice it just followed.
  for (const [what, cited] of [['a plain yes', { body: 'Yes, confirmed: that is what I meant.' }], ['another issue', { issue_url: `${API}/issues/6` }], ['another item answered', { body: decisionItem({ mark: MARK }).body.replace('Answers: issue 5.', 'Answers: issue 6.') }]] as const) {
    const s = personWorld(t, JO, { cited });
    const r = await run(t, s, 'issue-edit', confirmDoc);
    assert.ok(refusedBy(r, 'edit/confirm', 'intent.comment (form)'), `${what}: ${text(r)}`);
    assert.equal(r.lines.at(-2), NEXT_FOR['edit/confirm intent.comment (form)'], what);
    assert.equal(s.gh.writes().length, 0, what);
  }
  assert.match(NEXT_FOR['edit/confirm intent.comment (form)'], /Owner decision, from chat\..*Answers:.*Signed:/);
  assert.match(NEXT_FOR['post/tracker'], /the pinned person's/);
  assert.match(NEXT_FOR['post/tracker quote[n].comment (edited)'], /new comment/);
  assert.match(NEXT_FOR['edit/confirm intent.comment (edited)'], /new comment/);
  assert.match(NEXT_FOR['edit/confirm intent.comment (person)'], /pending/);
});

// PACT-418 C3
test('PACT-418 claim 3: with no person pinned, an edited comment by the owner\'s login under any id still passes, and the bot\'s heard decision still confirms', async t => {
  const pin = pinText({ claude: appEntry('claude') });
  const item = await quotedItem(t);
  for (const [surface, doc, user, mark] of [['issue', quoting, { login: OWNER, id: 5 }, MARK], ['issue-edit', requoting, { login: OWNER, id: 5 }, MARK], ['issue-edit', confirmDoc, { login: OWNER, id: 5 }, MARK], ['issue-edit', confirmDoc, { login: BOT, id: 5 }, HEARD]] as const) {
    const s = personWorld(t, user, { updated: LATER, mark, pin, ...(doc === requoting ? { item } : {}) });
    const r = await run(t, s, surface, doc);
    assert.equal(r.code, 0, `${surface} by ${user.login}: ${text(r)}`);
  }
});

// PACT-418 C8
test('PACT-418 claim 8: a person of the wrong shape, or an owner under a login only a person may have, stops the post with pin/check, and nothing is sent', async t => {
  const managedOwner = setup(t, { home: makeHome(t, { pin: personPin().replace(JSON.stringify(OWNER), '"jo_corp"') }) });
  assert.deepEqual((await run(t, managedOwner, 'issue-comment', note)).lines, stopped('pin/shape'));
  for (const bad of [null, 'jo', { login: 'jo' }, { ...JO, id: '1000005' }, { ...JO, login: 'bad login' }, { ...JO, login: 'jo_co' }, { ...JO, login: 'jo_ninechars' }, { login: 'jo_corp' }, { ...JO, type: 'User' }]) {
    const s = setup(t, { home: makeHome(t, { pin: personPin(bad) }) });
    const r = await run(t, s, 'issue-comment', note);
    assert.deepEqual(r.lines, stopped('pin/shape'), JSON.stringify(bad));
    assert.equal(s.gh.calls.length, 0);
  }
});

// #604 S8: an edit is of an item the bot wrote
test('S8: an edit refuses an item the owner\'s own account wrote, and carries one the bot wrote, as the bot', async t => {
  const item = login => ({ [`repos/${TARGET}/issues/5`]: { number: 5, body: `A plain body.\n\nSigned: ${LABEL}\n`, user: { login } } });
  const owned = setup(t, { gh: { items: item(OWNER) } });
  const r = await run(t, owned, 'issue-edit', { issue: 5 });
  assert.ok(refusedBy(r, 'edit/author', 'item'), text(r));
  assert.equal(owned.gh.writes().length, 0);
  const own = setup(t, { gh: { items: item(BOT) } });
  const ok = await run(t, own, 'issue-edit', { issue: 5 });
  assert.equal(ok.code, 0, text(ok));
  assert.equal(last(ok), `RESULT: verified issue-edit https://github.com/${TARGET}/issues/5 as ${BOT}`);
  assert.equal(own.gh.writes()[0].kind, 'exec');
  noOwnerWrite(own);
  ownerReads(own);
});

// ---------------------------------------------------------------- the schema

test('the schema\'s as field takes a login or a bot login, and nothing past [bot]', () => {
  const re = new RegExp(SCHEMA.properties.as.pattern);
  for (const ok of ['tester', 'a-b', 'example-owner-claude[bot]']) assert.ok(re.test(ok), ok);
  for (const bad of ['', '[bot]', 'a[bot]x', 'a[bot][bot]', 'a b[bot]', 'a[Bot]', `${'a'.repeat(40)}[bot]`]) assert.ok(!re.test(bad), bad);
});

// ---------------------------------------------------------------- the file run as a child

/**
 * Run a copy of the real poster file as a child on a dry run, installed in its own home's `.pact/tools` folder, with
 * HOME and USERPROFILE set to another home and nothing on PATH. `own` and `named` are each home's pin text, if any.
 */
function child(t, { own, named, as = null }: { own?: string, named?: string, as?: string | null } = {}) {
  const dir = tempDir(t, 'pact-poster-app-child-');
  const home = join(dir, 'own');
  const other = join(dir, 'named');
  const empty = join(dir, 'empty');
  const doc = { repo: TARGET, kind: 'note', issue: 5, signer: LABEL, body_file: 'body.md', ...(as ? { as } : {}) };
  writeTree(dir, { 'body.md': 'A plain body.\n', 'post.json': JSON.stringify(doc), 'empty/.keep': '', 'named/.keep': '' });
  // The install puts the argument reader beside the poster.
  writeTree(home, { '.pact/tools/poster.mjs': installedBytes('pact/tools/poster.mts'), '.pact/tools/args.mjs': installedBytes('pact/tools/args.mts') });
  // And the pact's packages in ~/.pact/deps, which the poster loads before it reads the post (PACT-294).
  writeTree(home, { '.pact/deps-load.mjs': installedBytes('pact/deps-load.mts') });
  for (const f of ['package.json', 'package-lock.json', 'node_modules']) cpSync(join(REPO, 'pact', 'deps', f), join(home, '.pact', 'deps', f), { recursive: true });
  if (own !== undefined) writeTree(home, { '.pact/github.json': own });
  if (named !== undefined) writeTree(other, { '.pact/github.json': named });
  const env = childEnv();
  for (const k of Object.keys(env)) if (/^(?:PATH|HOME|USERPROFILE|GH_TOKEN|GITHUB_TOKEN)$/i.test(k)) delete env[k];
  Object.assign(env, { PATH: empty, HOME: other, USERPROFILE: other });
  const r = spawnSync(process.execPath, [join(home, '.pact', 'tools', 'poster.mjs'), 'issue-comment', '--post', join(dir, 'post.json'), '--dry-run'], { cwd: empty, env, encoding: 'utf8' });
  // The child must have run to its result line, so what the lines say, or don't, means something.
  assert.match(r.stdout.trimEnd().split('\n').at(-1) ?? '', /^RESULT: /, `status ${r.status}: ${r.stdout}${r.stderr}`);
  return r;
}

// PACT-287 C10: the real entry script reads the pin in the pact folder it is installed in, which HOME and USERPROFILE don't move.
test('the poster file run as a child reads the pin in its own pact folder, not one under the home its environment names', t => {
  const r = child(t, { own: 'not json', named: pinText({ claude: appEntry('claude') }), as: BOT });
  assert.deepEqual(r.stdout.trimEnd().split('\n'), stopped('pin/shape'), r.stdout + r.stderr);
  assert.ok(!r.stdout.includes(DRY_APP));
});

// PACT-287 C10: with no pin in its own pact folder but one under the home the environment names, the run stops; it never posts as the owner.
test('the poster file run as a child stops when its own pact folder has no pin but the home its environment names has one', t => {
  const r = child(t, { named: pinText({ claude: appEntry('claude') }), as: BOT });
  assert.deepEqual(r.stdout.trimEnd().split('\n'), stopped('pin/elsewhere'), r.stdout + r.stderr);
  assert.equal(r.status, 2);
});
