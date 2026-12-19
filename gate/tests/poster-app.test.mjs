// The poster in app mode (#599, T3, #604, PACT-287): with an app pinned in
// ~/.pact/github.json and its gh-app-auth config in place, a post goes out as
// the app's bot through `gh app-auth exec`, and the checks compare against the
// bot and the pinned owner (S8, C6). Every case runs in-process against a fake
// gh that answers `app-auth list` from the config the environment selects and
// runs `app-auth exec`'s child as the app, so no case needs gh-app-auth, a key
// or the network. A few cases run the real file as a child, with a temp home.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXAMPLES, NEXT_FOR, SCHEMA, appConfigFile, ghConfigDir, hasHeard, pinFile, post, postAsApp, readText } from '../../pact/tools/poster.mjs';
import { childEnv } from './gate-run.mjs';
import { REPO } from './text.mjs';
import { tempDir, writeTree } from './tree.mjs';

const POSTER = join(REPO, 'pact', 'tools', 'poster.mjs');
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

const appEntry = (provider, appId = IDS.app) => ({ app_id: appId, slug: `example-owner-${provider}`, bot_login: `example-owner-${provider}[bot]`, bot_id: IDS.bot });
const pinText = apps => JSON.stringify({ owner: { login: OWNER, id: IDS.owner }, apps });

/**
 * A temp home with the pin and each provider's gh-app-auth config. The fake reads a config as JSON, standing in for
 * what `gh app-auth list --format json` reports from it; the poster only checks that the file is there.
 */
function makeHome(t, { apps = { claude: appEntry('claude') }, configs } = {}) {
  const home = tempDir(t, 'pact-poster-app-home-');
  writeFileSync(join(home, '.keep'), '');
  writeTree(home, { '.pact/github.json': pinText(apps) });
  for (const [provider, entry] of Object.entries(configs ?? apps)) {
    const rel = appConfigFile(home, provider).slice(home.length + 1).replaceAll('\\', '/');
    writeTree(home, { [rel]: JSON.stringify({ app_id: entry.app_id, bot: entry.bot_login, patterns: [`github.com/${LOWER}/`], ...entry.config }) });
  }
  return home;
}

/**
 * What the poster's gh calls see. A call is `app-auth list`, which answers from the config the environment selects
 * (GH_APP_AUTH_CONFIG, else gh-app-auth's default path); `app-auth exec`, whose child runs as that config's app; or a
 * bare gh, the owner's own. Every call is recorded with its environment. `items` is what the repo holds, by API path.
 */
function github(home, { ownerId = IDS.owner, items = {}, notInstalled = false, listFails = false, list } = {}) {
  const calls = [];
  const store = structuredClone(items);
  const configOf = env => {
    const path = env.GH_APP_AUTH_CONFIG ?? appConfigFile(home, 'antigravity');
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  };
  const runner = env => (args, input) => {
    const ok = v => ({ ok: true, stdout: JSON.stringify(v), stderr: '' });
    if (args[0] === 'app-auth' && args[1] === 'list') {
      calls.push({ kind: 'list', env, args });
      const c = configOf(env);
      if (listFails || !c) return { ok: false, stdout: '', stderr: 'no config' };
      return ok(list ?? { github_apps: [{ app_id: c.app_id, name: 'x', patterns: c.patterns, private_key_source: 'keyring' }], pats: null });
    }
    let as = 'owner';
    let gh = args;
    let bot = null;
    if (args[0] === 'app-auth') {
      assert.deepEqual([args[1], args[2], args[4], args[5]], ['exec', '--repo', '--', 'gh'], 'the one exec form');
      if (notInstalled) {
        calls.push({ kind: 'exec', env, args, method: 'FAILED' });
        return { ok: false, stdout: '', stderr: 'no installation for this repository' };
      }
      as = 'app';
      bot = configOf(env).bot;
      gh = args.slice(6);
    }
    const at = gh.indexOf('--method');
    const method = gh[at + 1];
    const path = gh[at + 2];
    calls.push({ kind: as === 'app' ? 'exec' : 'gh', as, env, args, method, path, input });
    const user = { login: as === 'app' ? bot : OWNER };
    if (method === 'GET' && path === 'user') return ok(user);
    if (method === 'GET' && path === `repos/${TARGET}`) return ok({ owner: { login: OWNER, id: ownerId } });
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
        store[`repos/${TARGET}/issues/comments/9001`] = { id: 9001, body: req.body, issue_url: `${API}/issues/${m[1]}`, user };
        return ok(store[`repos/${TARGET}/issues/comments/9001`]);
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
  const io = { gh: g.runner(env), env, home: '/srv/home/tester', tmp: '/tmp', user: 'tester', host: 'buildhost' };
  if (app) {
    io.app = {
      home,
      has: () => existsSync(pinFile(home)),
      readText: path => {
        const r = readText(path);
        return r.rule ? null : r.text;
      },
      isFile: path => existsSync(path),
      makeGh: e => g.runner(e),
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
const stopped = id => ['REFUSED pin/check pin', `NOTE: the app check said ${id}; nothing was sent, and nothing was posted as the owner`, NEXT_FOR['pin/check'], 'RESULT: refused 1'];
/** What a run may never do in app mode: send as the owner. */
const noOwnerWrite = s => assert.deepEqual(s.gh.writes().filter(c => c.kind !== 'exec'), [], 'no write goes out as the owner');
const sent = s => JSON.parse(s.gh.writes()[0].input);
/** What every app-mode run must show: it read, and each read was the owner's own gh, with no token, gh config or app key. */
const ownerReads = s => {
  const reads = s.gh.calls.filter(c => c.method === 'GET');
  assert.ok(reads.length > 0 && reads.every(c => c.as === 'owner'), 'every read is the owner\'s');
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
  assert.deepEqual(list.args, ['app-auth', 'list', '--format', 'json']);
  appEnvOk(s, list.env, 'claude');
  const writes = s.gh.writes();
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].args.slice(0, 6), ['app-auth', 'exec', '--repo', EXEC_REPO, '--', 'gh']);
  assert.equal(writes[0].path, `repos/${TARGET}/issues/5/comments`);
  appEnvOk(s, writes[0].env, 'claude');
  assert.equal(writes[0].env.PATH, '/bin');
  ownerReads(s);
});

// PACT-287 C10: each check before anything is sent refuses with its NEXT line, and nothing is written as anyone.
test('PACT-287 C10: a missing pin or config, a config naming another app, or a pattern that is not the one owner\'s stops the post with pin/check, and nothing is sent', async t => {
  const rows = [
    ['the pin is not the pinned shape', s => writeFileSync(pinFile(s.home), '{"owner":{"login":"x","id":1},"apps":{"claude":{"app_id":1}}}'), 'pin/shape'],
    ['the pin is not JSON', s => writeFileSync(pinFile(s.home), 'not json'), 'pin/shape'],
    ['the provider\'s config is missing', s => rmSync(appConfigFile(s.home, 'claude')), 'config/missing'],
    ['the list fails', null, 'config/list', { listFails: true }],
    ['the config names another app', null, 'config/app-id', { list: { github_apps: [{ app_id: 5, patterns: [`github.com/${LOWER}/`] }], pats: null } }],
    ['the config holds two apps', null, 'config/apps', { list: { github_apps: [{ app_id: IDS.app, patterns: [`github.com/${LOWER}/`] }, { app_id: 7, patterns: ['github.com/other/'] }], pats: null } }],
    ['the pattern names another owner', null, 'config/pattern', { list: { github_apps: [{ app_id: IDS.app, patterns: ['github.com/other/'] }], pats: null } }],
    ['the pattern names one repo', null, 'config/pattern', { list: { github_apps: [{ app_id: IDS.app, patterns: [`github.com/${LOWER}/sandbox`] }], pats: null } }],
    ['the config holds a second pattern', null, 'config/pattern', { list: { github_apps: [{ app_id: IDS.app, patterns: [`github.com/${LOWER}/`, 'github.com/other/'] }], pats: null } }],
  ];
  for (const [what, change, id, gh] of rows) {
    const s = setup(t, { gh });
    change?.(s);
    const r = await run(t, s, 'issue-comment', note);
    assert.deepEqual(r.lines, stopped(id), what);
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
  const cases = [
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

// PACT-104 C6: an item one app wrote can't be edited as another
test('PACT-104: an edit as the codex bot of a comment the claude bot wrote is refused edit/author, and nothing is sent', async t => {
  const item = `A part.\n\nSigned: ${LABEL}\n`;
  const { s, bot } = pinnedAs(t, 'codex', { items: { [`repos/${TARGET}/issues/comments/9001`]: { id: 9001, body: item, user: { login: OTHER_CLAUDE.bot_login }, issue_url: `${API}/issues/5` } } });
  const r = await run(t, s, 'issue-comment-edit', { issue: 5, comment: 9001 }, { as: bot });
  assert.ok(refusedBy(r, 'edit/author', 'item'), text(r));
  assert.equal(s.gh.writes().length, 0);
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

// #604 S8: the repo's owner is the pinned owner, by name and by id
test('S8: a repo whose owner is not the pinned owner is refused, by name before the post and by id from GitHub\'s own record', async t => {
  const wrongId = setup(t, { gh: { ownerId: 5 } });
  const a = await run(t, wrongId, 'issue-comment', note);
  assert.ok(refusedBy(a, 'owner/github', 'repo'), text(a));
  assert.equal(wrongId.gh.writes().length, 0);
  const named = setup(t);
  const dir = tempDir(t, 'pact-poster-app-');
  writeTree(dir, { 'body.md': 'A plain body.\n' });
  writeFileSync(join(dir, 'post.json'), JSON.stringify({ repo: `${LOWER}/sandbox`, signer: LABEL, body_file: 'body.md', as: BOT, ...note, kind: 'note' }));
  const d = await postAsApp(['issue-comment', '--post', join(dir, 'post.json')], named.io);
  assert.ok(refusedBy(d, 'owner/repo', 'repo'), text(d));
  assert.equal(named.gh.writes().length, 0);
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
  ]) {
    const w = editWorld(t, dec);
    const x = await run(t, w, 'issue-edit', confirmDoc);
    assert.ok(refusedBy(x, 'edit/confirm', 'intent.comment'), `${what}: ${text(x)}`);
    assert.equal(w.gh.writes().length, 0, what);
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

// ---------------------------------------------------------------- the file run as a child, with a temp home

/** Run the real poster file as a child on a dry run, with `home` as the home folder and nothing on PATH. */
function child(t, { pin, as = null } = {}) {
  const dir = tempDir(t, 'pact-poster-app-child-');
  const home = join(dir, 'home');
  const empty = join(dir, 'empty');
  const doc = { repo: TARGET, kind: 'note', issue: 5, signer: LABEL, body_file: 'body.md', ...(as ? { as } : {}) };
  writeTree(dir, { 'body.md': 'A plain body.\n', 'post.json': JSON.stringify(doc), 'empty/.keep': '', 'home/.keep': '' });
  if (pin !== undefined) writeTree(home, { '.pact/github.json': pin });
  const env = childEnv();
  for (const k of Object.keys(env)) if (/^(?:PATH|HOME|USERPROFILE|GH_TOKEN|GITHUB_TOKEN)$/i.test(k)) delete env[k];
  Object.assign(env, { PATH: empty, HOME: home, USERPROFILE: home });
  return spawnSync(process.execPath, [POSTER, 'issue-comment', '--post', join(dir, 'post.json'), '--dry-run'], { cwd: empty, env, encoding: 'utf8' });
}

// #604 C6: the real entry script reads the pin from its home and decides the mode
test('the poster file run as a child decides its mode from the pin file under its home', t => {
  const none = child(t);
  assert.equal(none.status, 0, none.stdout + none.stderr);
  assert.ok(!none.stdout.includes(DRY_APP));
  const pinned = child(t, { pin: pinText({ claude: appEntry('claude') }) });
  assert.equal(pinned.status, 2, pinned.stdout + pinned.stderr);
  assert.ok(pinned.stdout.split('\n').includes('REFUSED as/not-app as'), pinned.stdout);
  // PACT-209: the refusal names its way out, straight after the REFUSED line.
  const said = pinned.stdout.split('\n');
  assert.equal(said[said.indexOf('REFUSED as/not-app as') + 1], NEXT_FOR['as/not-app'], pinned.stdout);
  const asBot = child(t, { pin: pinText({ claude: appEntry('claude') }), as: BOT });
  assert.equal(asBot.status, 0, asBot.stdout + asBot.stderr);
  assert.ok(asBot.stdout.split('\n').includes(DRY_APP), asBot.stdout);
  const other = child(t, { pin: pinText({ codex: appEntry('codex') }) });
  assert.equal(other.status, 2, other.stdout + other.stderr);
  assert.ok(other.stdout.split('\n').includes('REFUSED as/not-app as'), other.stdout);
  const empty = child(t, { pin: pinText({}) });
  assert.equal(empty.status, 0, empty.stdout + empty.stderr);
  assert.ok(!empty.stdout.includes(DRY_APP));
  const bad = child(t, { pin: 'not json' });
  assert.equal(bad.status, 2, bad.stdout + bad.stderr);
  assert.ok(bad.stdout.split('\n').includes('REFUSED pin/check pin'), bad.stdout);
  assert.ok(!bad.stdout.includes('not json'));
});
