// PACT-117 C2 to C4: what the owner's promote command does against a local
// stand-in for GitHub's API. Beta-tagger tests were removed with the beta
// workflow in PACT-238 T1; promote tests stay until T3.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { tokenFor } from '../release-promote.mjs';
import { judge, main as prTitleMain, makeApi } from '../../.github/scripts/check-pr-title.mjs';
import { REPO } from './text.mjs';

const PROMOTE = join(REPO, 'gate', 'release-promote.mjs');
const sha = c => c.repeat(40);

/**
 * One run of the owner's command, `node gate/release-promote.mjs <beta>`.
 * `refs` maps a tag name to its object; `tags` an annotated tag object's id to
 * the commit it names. Returns the code, the output, every tag the script
 * created and the tokens it sent.
 */
async function promote(t, beta, { refs = {}, tags = {}, token = 'test-token', fail = null, compare = 'ahead' } = {}) {
  const created = [];
  const requests = [];
  const sent = new Set();
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', d => (body += d));
    req.on('end', () => {
      sent.add(req.headers.authorization);
      const path = req.url.replace('/repos/o/r/', '');
      requests.push(`${req.method} ${path}`);
      const answer = (status, doc) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(doc));
      if (fail && path.startsWith(fail)) return answer(500, {});
      if (req.method === 'GET' && path === 'git/matching-refs/tags/v1.') return answer(200, Object.entries(refs).map(([name, object]) => ({ ref: `refs/tags/${name}`, object })));
      // The comparison of a beta's commit with main answers the status the test gives.
      if (req.method === 'GET' && /^compare\/[0-9a-f]{40}\.\.\.main$/.test(path)) return answer(200, { status: compare });
      const tag = /^git\/tags\/([0-9a-f]{40})$/.exec(path);
      // A tag object names a commit, given as its id, or another tag, given as { type: 'tag', sha }.
      if (req.method === 'GET' && tag) return answer(200, { object: typeof tags[tag[1]] === 'string' ? { type: 'commit', sha: tags[tag[1]] } : tags[tag[1]] });
      if (req.method === 'POST' && path === 'git/refs') {
        created.push(JSON.parse(body));
        return answer(201, {});
      }
      return answer(404, {});
    });
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const api = { GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GITHUB_REPOSITORY: 'o/r' };
  const env = { ...process.env, ...api };
  delete env.NODE_OPTIONS;
  // The owner's command reads the token from GH_TOKEN, and never from the workflow's variables.
  delete env.TOKEN;
  env.GH_TOKEN = token;
  const child = spawn(process.execPath, [PROMOTE, beta], { env, timeout: 60_000 });
  let out = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', d => (out += d));
  const code = await new Promise(done => child.on('close', done));
  return { code, out, created, sent: [...sent], requests };
}

const commit = c => ({ type: 'commit', sha: sha(c) });

test('promote command: tags the named beta\'s commit with its stable release, an annotated or legacy -rc one included, with the token it was given', async t => {
  const refs = { 'v1.1.0': commit('b'), 'v1.2.0-beta.1': commit('c'), 'v1.2.0-beta.2': commit('d') };
  const got = await promote(t, 'v1.2.0-beta.1', { refs });
  assert.equal(got.code, 0, got.out);
  assert.deepEqual(got.created, [{ ref: 'refs/tags/v1.2.0', sha: sha('c') }]);
  assert.match(got.out, /v1\.2\.0 on c{40}/);
  assert.deepEqual(got.sent, ['Bearer test-token']);
  const annotated = await promote(t, 'v1.2.0-beta.2', { refs: { ...refs, 'v1.2.0-beta.2': { type: 'tag', sha: sha('e') } }, tags: { [sha('e')]: sha('d') } });
  assert.deepEqual(annotated.created, [{ ref: 'refs/tags/v1.2.0', sha: sha('d') }], annotated.out);
  // A tag of a tag is followed to its commit.
  const nested = await promote(t, 'v1.2.0-beta.2', { refs: { ...refs, 'v1.2.0-beta.2': { type: 'tag', sha: sha('e') } }, tags: { [sha('e')]: { type: 'tag', sha: sha('f') }, [sha('f')]: sha('a') } });
  assert.deepEqual(nested.created, [{ ref: 'refs/tags/v1.2.0', sha: sha('a') }], nested.out);
  // Bad case: a chain of tags that reaches no commit within five levels tags nothing.
  const loop = await promote(t, 'v1.2.0-beta.2', { refs: { ...refs, 'v1.2.0-beta.2': { type: 'tag', sha: sha('e') } }, tags: { [sha('e')]: { type: 'tag', sha: sha('e') } } });
  assert.equal(loop.code, 1, loop.out);
  assert.deepEqual(loop.created, []);
  // Another beta that leads nowhere, under either name, doesn't stop the one named.
  const planted = await promote(t, 'v1.2.0-beta.2', { refs: { ...refs, 'v1.2.0-beta.9': { type: 'tag', sha: sha('e') } }, tags: { [sha('e')]: { type: 'tag', sha: sha('e') } } });
  assert.equal(planted.code, 0, planted.out);
  assert.equal(planted.created.length, 1);
  const stray = await promote(t, 'v1.2.0-beta.2', { refs: { ...refs, 'v1.2.0-rc.9': { type: 'tag', sha: sha('e') } }, tags: { [sha('e')]: { type: 'tag', sha: sha('e') } } });
  assert.equal(stray.created.length, 1, stray.out);
  // A legacy -rc promotes as a beta does.
  const legacy = await promote(t, 'v1.2.0-rc.1', { refs: { 'v1.1.0': commit('b'), 'v1.2.0-rc.1': commit('c') } });
  assert.deepEqual(legacy.created, [{ ref: 'refs/tags/v1.2.0', sha: sha('c') }], legacy.out);
  // With no stable release yet, the first minor is the next.
  assert.deepEqual((await promote(t, 'v1.1.0-beta.1', { refs: { 'v1.1.0-beta.1': commit('c') } })).created, [{ ref: 'refs/tags/v1.1.0', sha: sha('c') }]);
});

test('promote command: refuses, and tags nothing, a missing token, an input that is not a beta tag, a beta that does not exist, a minor already released or one that is not the next', async t => {
  const refs = { 'v1.1.0': commit('b'), 'v1.2.0': commit('b'), 'v1.2.0-beta.1': commit('c'), 'v1.3.0-beta.1': commit('c'), 'v1.5.0-beta.1': commit('d') };
  // The fourth field marks a row refused before any request reaches the server.
  for (const [what, named, more, quiet] of [
    ['an empty token', 'v1.3.0-beta.1', { token: '' }, true],
    ['a stable tag', 'v1.3.0', undefined, true],
    ['a major beta', 'v2.3.0-beta.1', undefined, true],
    ['a zero beta number', 'v1.3.0-beta.0', undefined, true],
    ['a beta spelled without its dot', 'v1.3.0-beta1', undefined, true],
    ['another pre-release name', 'v1.3.0-alpha.1', undefined, true],
    ['a major legacy beta', 'v2.3.0-rc.1', undefined, true],
    ['a zero legacy beta number', 'v1.3.0-rc.0', undefined, true],
    ['a legacy beta spelled without its dot', 'v1.3.0-rc1', undefined, true],
    ['trailing text', 'v1.3.0-beta.1 ', undefined, true],
    ['a branch name', 'main', undefined, true],
    ['nothing', '', undefined, true],
    ['a beta that does not exist', 'v1.3.0-beta.2'],
    ['a minor already released', 'v1.2.0-beta.1'],
    ['a minor past the next', 'v1.5.0-beta.1'],
  ]) {
    const got = await promote(t, named, { refs, ...more });
    assert.equal(got.code, 1, `${what}: ${got.out}`);
    assert.deepEqual(got.created, [], what);
    assert.equal(got.out.trim().split('\n').length, 1, `${what}: one line`);
    assert.doesNotMatch(got.out, /test-token/);
    if (quiet) assert.deepEqual(got.sent, [], `${what}: no request was made`);
  }
  // Control: the next minor's beta passes against the same tags.
  assert.deepEqual((await promote(t, 'v1.3.0-beta.1', { refs })).created, [{ ref: 'refs/tags/v1.3.0', sha: sha('c') }]);
});

test('promote command: tags a commit that is main\'s own, and refuses one main does not hold, with no ref request', async t => {
  const refs = { 'v1.1.0-beta.1': commit('c') };
  const same = await promote(t, 'v1.1.0-beta.1', { refs, compare: 'identical' });
  assert.deepEqual(same.created, [{ ref: 'refs/tags/v1.1.0', sha: sha('c') }], same.out);
  assert.ok(same.requests.includes(`GET compare/${sha('c')}...main`), same.requests.join('\n'));
  // Bad cases: a commit that has left main's history, or that main is still behind.
  for (const status of ['diverged', 'behind']) {
    const got = await promote(t, 'v1.1.0-beta.1', { refs, compare: status });
    assert.equal(got.code, 1, `${status}: ${got.out}`);
    assert.equal(got.out.trim(), "v1.1.0-beta.1's commit is not on main.", status);
    assert.deepEqual(got.created, [], status);
    assert.ok(!got.requests.includes('POST git/refs'), `${status}: ${got.requests.join('\n')}`);
  }
});

test('promote command: a run that cannot read the tags fails and tags nothing', async t => {
  const got = await promote(t, 'v1.1.0-beta.1', { refs: { 'v1.1.0-beta.1': commit('c') }, fail: 'git/matching-refs' });
  assert.equal(got.code, 1, got.out);
  assert.deepEqual(got.created, []);
});

test('promote command: the token is GH_TOKEN when set, else what gh auth token prints, and an empty one or a failing gh is refused', () => {
  const asked = [];
  const gh = out => (program, args) => {
    asked.push([program, ...args]);
    if (out instanceof Error) throw out;
    return out;
  };
  assert.equal(tokenFor({ GH_TOKEN: 'given' }, gh(new Error('must not run gh'))), 'given');
  assert.deepEqual(asked, [], 'a given token never runs gh');
  // gh is asked for the host the requests go to: github.com by default, else the API URL's host.
  assert.equal(tokenFor({}, gh('from-gh\n')), 'from-gh');
  assert.deepEqual(asked, [['gh', 'auth', 'token', '--hostname', 'github.com']]);
  asked.length = 0;
  assert.equal(tokenFor({ GITHUB_API_URL: 'https://api.github.com' }, gh('from-gh\n')), 'from-gh');
  assert.deepEqual(asked, [['gh', 'auth', 'token', '--hostname', 'github.com']]);
  asked.length = 0;
  assert.equal(tokenFor({ GITHUB_API_URL: 'https://ghe.example.com/api/v3' }, gh('from-ghe\n')), 'from-ghe');
  assert.deepEqual(asked, [['gh', 'auth', 'token', '--hostname', 'ghe.example.com']]);
  // Bad cases: set but empty is not "unset", so gh's token is never swapped in; nor is an empty gh answer or a failed gh run accepted.
  assert.throws(() => tokenFor({ GH_TOKEN: '' }, gh('from-gh\n')), /No token/);
  assert.throws(() => tokenFor({}, gh('\n')), /No token/);
  assert.throws(() => tokenFor({}, gh(new Error('not signed in'))), /No token/);
});

// PACT-238 C3: pull request title and version-move check rules and pagination.
const OWNER_ID = 100;
const BOT_ID = 200;
const OTHER_ID = 300;
const WEB_FLOW_ID = 19864447;
const verifiedCommit = (authorId = BOT_ID, committerId = WEB_FLOW_ID, message = 'chore(main): release 1.1.0', verified = true) => ({
  sha: sha('1'),
  author: authorId === undefined ? null : { id: authorId },
  committer: committerId === undefined ? null : { id: committerId },
  commit: { message, verification: { verified } },
});

test('check-pr-title: accepts Conventional Commit titles and rejects non-conventional ones', () => {
  const ok = judge({
    pull: { title: 'feat(PACT-238): add release-please', body: '', user: { id: OTHER_ID, login: 'dev' }, head: { ref: 'feat' } },
    files: [{ filename: 'README.md' }],
    commits: [verifiedCommit(OTHER_ID, WEB_FLOW_ID, 'feat(PACT-238): add release-please')],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(ok.ok, true);
  const bad = judge({
    pull: { title: 'PACT-238: old format', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.rule, 'pr-title/format');
  assert.match(bad.lines[1], /^NEXT: /);
});

test('check-pr-title: restricts "!" titles and release-please-config.json edits/renames to the owner', () => {
  const nonOwnerBang = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OTHER_ID, login: 'dev' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(nonOwnerBang.rule, 'pr-title/breaking-owner');
  const ownerAuthoredRenamedByOther = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    events: [{ event: 'renamed', actor: { id: OTHER_ID } }],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(ownerAuthoredRenamedByOther.rule, 'pr-title/breaking-owner');
  const ownerBang = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    events: [{ event: 'renamed', actor: { id: OWNER_ID } }],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(ownerBang.ok, true);
  const renameCfg = judge({
    pull: { title: 'chore(PACT-238): move config', body: '', user: { id: OTHER_ID, login: 'dev' }, head: { ref: 'feat' } },
    files: [{ filename: 'other.json', previous_filename: 'release-please-config.json' }],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(renameCfg.rule, 'pr-title/config-owner');
  const nonOwnerTriggerCfg = judge({
    pull: { title: 'chore(PACT-238): edit config', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [{ filename: 'release-please-config.json' }],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(nonOwnerTriggerCfg.rule, 'pr-title/config-owner');
});

test('check-pr-title: blocks forcing footers except verified release-please PR body', () => {
  const bodyFooter = judge({
    pull: { title: 'feat(PACT-238): change', body: 'Notes\n\nBREAKING CHANGE: drops flag', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(bodyFooter.rule, 'pr-title/forcing-footer');
  const commitReleaseAs = judge({
    pull: { title: 'feat(PACT-238): change', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [verifiedCommit(OWNER_ID, OWNER_ID, 'feat(PACT-238): change\n\nRelease-As: 2.0.0')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(commitReleaseAs.rule, 'pr-title/forcing-footer');
  const unverifiedRpBody = judge({
    pull: {
      title: 'chore(main): release 2.0.0',
      body: '## 2.0.0\n\nBREAKING CHANGE: prior change',
      user: { id: BOT_ID, login: 'github-actions[bot]' },
      head: { ref: 'release-please--branches--main' },
    },
    files: [{ filename: 'package.json' }],
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 2.0.0', false)],
    ownerId: OWNER_ID,
    actorId: BOT_ID,
    baseVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.1.0' },
    headVersions: { 'package.json': '2.0.0', '.release-please-manifest.json': '2.0.0' },
  });
  assert.equal(unverifiedRpBody.rule, 'pr-title/forcing-footer');
  const rpBody = judge({
    pull: {
      title: 'chore(main): release 2.0.0',
      body: '## 2.0.0\n\nBREAKING CHANGE: prior change',
      user: { id: BOT_ID, login: 'github-actions[bot]' },
      head: { ref: 'release-please--branches--main' },
    },
    files: [{ filename: 'package.json' }, { filename: '.release-please-manifest.json' }],
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 2.0.0')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
    baseVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.1.0' },
    headVersions: { 'package.json': '2.0.0', '.release-please-manifest.json': '2.0.0' },
  });
  assert.equal(rpBody.ok, true);
});

test('check-pr-title: allows single-step verified release-please version bumps and rejects all others', () => {
  const rpPull = ver => ({ title: `chore(main): release ${ver}`, body: '', user: { id: BOT_ID, login: 'github-actions[bot]' }, head: { ref: 'release-please--branches--main' } });
  const bothFiles = [{ filename: 'package.json' }, { filename: '.release-please-manifest.json' }];
  // Patch and minor pass.
  assert.equal(judge({
    pull: rpPull('1.0.1'),
    files: bothFiles,
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.0.1')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.0.1', '.release-please-manifest.json': '1.0.1' },
  }).ok, true);
  assert.equal(judge({
    pull: rpPull('1.1.0'),
    files: bothFiles,
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.1.0' },
  }).ok, true);
  const nonRelease = judge({
    pull: { title: 'feat(PACT-238): bump', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [{ filename: 'package.json' }],
    commits: [verifiedCommit(OWNER_ID, OWNER_ID, 'feat(PACT-238): bump')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
    baseVersions: { 'package.json': '1.0.0' },
    headVersions: { 'package.json': '1.0.1' },
  });
  assert.equal(nonRelease.rule, 'pr-title/version-not-release');
  // Unverified, empty commits, bad author alone, bad committer alone, missing ids.
  for (const commits of [
    [],
    [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0', false)],
    [verifiedCommit(OTHER_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
    [verifiedCommit(BOT_ID, OTHER_ID, 'chore(main): release 1.1.0')],
    [verifiedCommit(null, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
  ]) {
    assert.equal(judge({
      pull: rpPull('1.1.0'),
      files: bothFiles,
      commits,
      ownerId: OWNER_ID,
      actorId: BOT_ID,
      baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
      headVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.1.0' },
    }).rule, 'pr-title/version-commit');
  }
  const badStep = judge({
    pull: rpPull('1.2.0'),
    files: [{ filename: 'package.json' }],
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.2.0')],
    ownerId: OWNER_ID,
    actorId: BOT_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.2.0', '.release-please-manifest.json': '1.2.0' },
  });
  assert.equal(badStep.rule, 'pr-title/version-step');
  const titleMismatch = judge({
    pull: rpPull('1.1.0'),
    files: bothFiles,
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
    ownerId: OWNER_ID,
    actorId: BOT_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.0.1', '.release-please-manifest.json': '1.0.1' },
  });
  assert.equal(titleMismatch.rule, 'pr-title/version-step');
  const partialBump = judge({
    pull: rpPull('1.1.0'),
    files: [{ filename: 'package.json' }],
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
    ownerId: OWNER_ID,
    actorId: BOT_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.0.0' },
  });
  assert.equal(partialBump.rule, 'pr-title/version-step');
});

test('check-pr-title main: passes a reopened release-please PR end to end and refuses head-SHA drift', async () => {
  const headSha = sha('a');
  const baseSha = sha('b');
  const makeFetch = (pullHeadAt = () => headSha) => async url => {
    const u = new URL(url);
    const json = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body });
    if (u.pathname === '/repos/o/r/pulls/7') {
      return json(200, {
        title: 'chore(main): release 1.1.0',
        body: '## 1.1.0\n\nBREAKING CHANGE: from changelog',
        user: { id: BOT_ID, login: 'github-actions[bot]' },
        base: { sha: baseSha },
        head: { ref: 'release-please--branches--main', sha: pullHeadAt() },
        changed_files: 2,
        commits: 1,
      });
    }
    if (u.pathname === '/repos/o/r/pulls/7/files') return json(200, [{ filename: 'package.json' }, { filename: '.release-please-manifest.json' }]);
    if (u.pathname === '/repos/o/r/pulls/7/commits') return json(200, [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')]);
    if (u.pathname === '/repos/o/r/issues/7/events') return json(200, [{ event: 'reopened', actor: { id: OWNER_ID } }]);
    if (u.pathname === '/repos/o/r/contents/package.json') {
      const v = u.searchParams.get('ref') === baseSha ? '1.0.0' : '1.1.0';
      return json(200, { encoding: 'base64', content: Buffer.from(JSON.stringify({ version: v })).toString('base64') });
    }
    if (u.pathname === '/repos/o/r/contents/.release-please-manifest.json') {
      const v = u.searchParams.get('ref') === baseSha ? '1.0.0' : '1.1.0';
      return json(200, { encoding: 'base64', content: Buffer.from(JSON.stringify({ '.': v })).toString('base64') });
    }
    return json(404, {});
  };
  const baseEnv = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r', OWNER_ID: String(OWNER_ID), ACTOR_ID: String(OWNER_ID), PR_NUMBER: '7', DISPATCH_SHA: headSha };
  const okLines = [];
  assert.equal(await prTitleMain({ env: baseEnv, fetchImpl: makeFetch(), out: l => okLines.push(l) }), 0, okLines.join('\n'));
  const movedLines = [];
  let calls = 0;
  assert.equal(await prTitleMain({ env: baseEnv, fetchImpl: makeFetch(() => (calls++ === 0 ? headSha : sha('c'))), out: l => movedLines.push(l) }), 1);
  assert.match(movedLines[0], /^REFUSED pr-title\/head-moved:/);
  const emptyLines = [];
  assert.equal(await prTitleMain({ env: { ...baseEnv, OWNER_ID: '' }, fetchImpl: makeFetch(), out: l => emptyLines.push(l) }), 1);
  assert.match(emptyLines[0], /^REFUSED pr-title\/env:/);
});

test('check-pr-title makeApi: follows pagination, refuses cross-origin links, reads files, and flags short lists', async t => {
  const server = createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url === '/repos/o/r/pulls/1/files?per_page=100') {
      res.writeHead(200, { 'content-type': 'application/json', link: `<${base}/repos/o/r/pulls/1/files?page=2>; rel="next"` });
      res.end(JSON.stringify([{ filename: 'a' }]));
      return;
    }
    if (req.url === '/repos/o/r/pulls/1/files?page=2') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([{ filename: 'b' }]));
      return;
    }
    if (req.url === '/repos/o/r/pulls/2/files?per_page=100') {
      res.writeHead(200, { 'content-type': 'application/json', link: '<https://evil.example/next>; rel="next"' });
      res.end(JSON.stringify([{ filename: 'a' }]));
      return;
    }
    if (req.url === '/repos/o/r/contents/package.json?ref=abc') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ encoding: 'base64', content: Buffer.from('{"version":"1.0.0"}').toString('base64') }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const api = makeApi({ token: 't', repo: 'o/r', base: `http://127.0.0.1:${server.address().port}` });
  const ok = await api.listFiles(1, 2);
  assert.equal(ok.incomplete, false);
  assert.equal(ok.items.length, 2);
  const short = await api.listFiles(1, 3);
  assert.equal(short.incomplete, true);
  await assert.rejects(() => api.listFiles(2, 1), /cross-origin/);
  assert.equal(await api.getFileText('package.json', 'abc'), '{"version":"1.0.0"}');
  assert.equal(await api.getFileText('missing.json', 'abc'), null);
});
